"""Células nacidas de un grupo frontal.

Quien lidera (o colidera) un grupo frontal puede abrir una célula desde su celular:
  1. «Crear célula»: nombre, casa (dirección), día y hora, quién la dirige y el anfitrión.
  2. Escoge los integrantes desde Persona 360.
  3. Cuando llega alguien nuevo a la casa, llena «Nueva persona»: se busca primero en
     Persona 360 (para no duplicar) y queda como integrante de esa célula.
Es la misma célula del Sistema Celular (misma colección, roles y membresías), así que
alimenta Mi Célula, el B-02 semanal del líder y las evaluaciones del supervisor.
Según el Manual CAP (B-01), la apertura formal la autoriza la pastora o la coordinación
general: la célula nace «En formación» (ya se puede llenar) y pasa a «Activa» al aprobarse.
"""
import logging
import re
import secrets
from datetime import date, datetime, timezone
from typing import Literal, Optional
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field

from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/front-group-cells", tags=["front-group-cells"])

NETWORK_NAME = "Red de Grupos Frontales"
DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(value):
    return value.isoformat() if isinstance(value, datetime) else value


def is_manager(user: dict) -> bool:
    from cap_forms import is_manager as cap_manager
    return cap_manager(user)


def may_open_any(user: dict) -> bool:
    """Quien recibió en Gestión de accesos «Administrar: Sistema Celular», «multiplicación» o «Grupos Frontales» abre células."""
    from access_control import CELLULAR_MANAGE, CELLULAR_MULTIPLY, FRONT_GROUPS_MANAGE, has_capability
    return is_manager(user) or any(has_capability(user, c) for c in (CELLULAR_MANAGE, CELLULAR_MULTIPLY, FRONT_GROUPS_MANAGE))


async def led_groups(user: dict) -> list[dict]:
    """Grupos frontales que la persona lidera o colidera directamente."""
    person_id = user.get("person_id")
    if not person_id:
        return []
    # Líder o colíder en la ficha del grupo, o con esa función en sus asignaciones (las dos fuentes valen).
    assigned = await db.front_group_assignments.distinct("front_group_id", {"person_id": person_id, "active": True, "role": {"$in": ["leader", "co_leader"]}})
    return await db.front_groups.find(
        {"status": {"$ne": "archived"}, "$or": [{"primary_leader_person_id": person_id}, {"co_leader_person_id": person_id}, {"front_group_id": {"$in": assigned}}]},
        {"_id": 0, "front_group_id": 1, "name": 1},
    ).to_list(50)


async def primary_led_groups(user: dict) -> list[dict]:
    """Grupos donde la persona es el LÍDER (no colíder): solo el líder abre células; el colíder las ve y ayuda."""
    person_id = user.get("person_id")
    if not person_id:
        return []
    assigned = await db.front_group_assignments.distinct("front_group_id", {"person_id": person_id, "active": True, "role": "leader"})
    return await db.front_groups.find({"status": {"$ne": "archived"}, "$or": [{"primary_leader_person_id": person_id}, {"front_group_id": {"$in": assigned}}]},
                                      {"_id": 0, "front_group_id": 1, "name": 1}).to_list(50)


async def person_name(person_id: Optional[str]) -> Optional[str]:
    if not person_id or not ObjectId.is_valid(person_id):
        return None
    doc = await db.persons.find_one({"_id": ObjectId(person_id)}, {"nombre": 1, "apellido": 1})
    return " ".join(filter(None, [(doc or {}).get("nombre"), (doc or {}).get("apellido")])) or None


async def ensure_person(person_id: str) -> None:
    if not ObjectId.is_valid(person_id) or not await db.persons.find_one({"_id": ObjectId(person_id)}, {"_id": 1}):
        raise HTTPException(status_code=404, detail="Esa persona no está en Persona 360")


async def default_network_id(actor_user_id: str) -> str:
    network = await db.cell_networks.find_one({"name": NETWORK_NAME}, {"_id": 0, "network_id": 1, "status": 1})
    if network:
        if network.get("status") != "active":
            await db.cell_networks.update_one({"network_id": network["network_id"]}, {"$set": {"status": "active", "updated_at": now_utc()}})
        return network["network_id"]
    network_id = str(uuid4())
    now = now_utc()
    await db.cell_networks.insert_one({"_id": network_id, "network_id": network_id, "name": NETWORK_NAME, "description": "Células abiertas por los grupos frontales",
                                       "campus_id": None, "status": "active", "created_by_user_id": actor_user_id, "created_at": now, "updated_at": now})
    return network_id


async def cell_access(cell_id: str, user: dict, write: bool = False) -> dict:
    """Pueden ver/editar: la pastora y coordinación, quien dirige o asiste la célula y los líderes del grupo frontal que la abrió."""
    cell = await db.cells.find_one({"cell_id": cell_id}, {"_id": 0})
    if not cell:
        raise HTTPException(status_code=404, detail="Célula no encontrada")
    if is_manager(user):
        return cell
    person_id = user.get("person_id")
    if person_id and await db.cell_role_assignments.find_one({"cell_id": cell_id, "person_id": person_id, "active": True, "role": {"$in": ["cell_leader", "assistant"]}}, {"_id": 1}):
        return cell
    if cell.get("front_group_id") and cell["front_group_id"] in {g["front_group_id"] for g in await led_groups(user)}:
        return cell
    if not write and person_id and await db.cell_memberships.find_one({"cell_id": cell_id, "person_id": person_id, "active": True}, {"_id": 1}):
        return cell
    raise HTTPException(status_code=403, detail="Esta célula no está a tu cargo")


async def set_role(cell_id: str, person_id: str, role: str, actor: str) -> None:
    now = now_utc()
    await db.cell_role_assignments.update_many({"cell_id": cell_id, "role": role, "active": True}, {"$set": {"active": False, "ended_at": now}})
    role_id = str(uuid4())
    await db.cell_role_assignments.insert_one({"_id": role_id, "role_assignment_id": role_id, "cell_id": cell_id, "person_id": person_id, "role": role,
                                               "active": True, "started_at": now, "created_by_user_id": actor, "source": "front_group"})


async def current_cell_of(person_ids: list[str], exclude_cell_id: Optional[str] = None) -> dict:
    """person_id -> {cell_id, name, leader_name} de la célula a la que ya pertenece (una sola por persona)."""
    q: dict = {"person_id": {"$in": [p for p in person_ids if p]}, "membership_type": "primary", "active": True}
    if exclude_cell_id:
        q["cell_id"] = {"$ne": exclude_cell_id}
    rows = await db.cell_memberships.find(q, {"_id": 0, "person_id": 1, "cell_id": 1}).to_list(500)
    if not rows:
        return {}
    cells = {c["cell_id"]: c async for c in db.cells.find({"cell_id": {"$in": list({r["cell_id"] for r in rows})}, "status": {"$ne": "closed"}}, {"_id": 0, "cell_id": 1, "name": 1})}
    leaders = {a["cell_id"]: a["person_id"] async for a in db.cell_role_assignments.find({"cell_id": {"$in": list(cells)}, "role": "cell_leader", "active": True}, {"_id": 0, "cell_id": 1, "person_id": 1})}
    out = {}
    for r in rows:
        c = cells.get(r["cell_id"])
        if c:
            out[r["person_id"]] = {"cell_id": c["cell_id"], "name": c.get("name"), "leader_name": await person_name(leaders[c["cell_id"]]) if leaders.get(c["cell_id"]) else None}
    return out


def belongs_text(name: str, info: dict) -> str:
    return f"{name} ya pertenece a la célula «{info.get('name') or 'otra'}»" + (f" de {info['leader_name']}" if info.get("leader_name") else "") + \
        ". Una persona solo puede estar en una célula; si debe cambiarse, pídele el traslado a la pastora o a la coordinación."


async def notify_joined(cell: dict, person_ids: list[str], actor_person_id: Optional[str], role_text: str = "integrante") -> None:
    """Aviso en el perfil: «Ya perteneces a la célula …» (solo a quien tiene cuenta)."""
    targets = [p for p in person_ids if p and p != actor_person_id]
    if not targets:
        return
    try:
        from portal_notifications import notify_persons
        leader = await db.cell_role_assignments.find_one({"cell_id": cell["cell_id"], "role": "cell_leader", "active": True}, {"_id": 0, "person_id": 1})
        lname = await person_name(leader["person_id"]) if leader else None
        await notify_persons(targets, "cell_member_joined", f"Ya perteneces a la célula «{cell.get('name')}»",
                             f"Como {role_text}" + (f", con {lname}" if lname else "") + f". Se reúnen los {cell.get('meeting_day', '')} a las {cell.get('meeting_time', '')}.",
                             "/mi-perfil", {"cell_id": cell["cell_id"]})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar a los integrantes de la célula")


async def add_member(cell: dict, person_id: str, actor: str, role: str = "member", source: str = "front_group") -> bool:
    from cellular_engine import record_cell_event
    if await db.cell_memberships.find_one({"cell_id": cell["cell_id"], "person_id": person_id, "membership_type": "primary", "active": True}, {"_id": 1}):
        return False
    now = now_utc()
    today = date.today().isoformat()
    await db.cell_memberships.update_many({"person_id": person_id, "membership_type": "primary", "active": True},
                                          {"$set": {"active": False, "left_at": today, "exit_reason": "Pasó a otra célula", "updated_at": now}})
    membership_id = str(uuid4())
    await db.cell_memberships.insert_one({"_id": membership_id, "membership_id": membership_id, "cell_id": cell["cell_id"], "network_id": cell["network_id"],
                                          "person_id": person_id, "membership_type": "primary", "role": role, "joined_at": today, "source": source,
                                          "active": True, "left_at": None, "exit_reason": None, "assignment_source_id": None,
                                          "created_by_user_id": actor, "created_at": now, "updated_at": now})
    await record_cell_event(db, cell["cell_id"], actor, "member_joined", "Persona vinculada a la célula", person_id=person_id)
    return True


async def cell_view(cell: dict) -> dict:
    roles = await db.cell_role_assignments.find({"cell_id": cell["cell_id"], "active": True}, {"_id": 0, "person_id": 1, "role": 1}).to_list(20)
    members = await db.cell_memberships.find({"cell_id": cell["cell_id"], "active": True}, {"_id": 0, "person_id": 1, "role": 1, "joined_at": 1}).sort("joined_at", 1).to_list(500)
    names = {pid: await person_name(pid) for pid in {*(r["person_id"] for r in roles), *(m["person_id"] for m in members)}}
    group = await db.front_groups.find_one({"front_group_id": cell.get("front_group_id")}, {"_id": 0, "name": 1}) if cell.get("front_group_id") else None
    role_of = {r["role"]: r["person_id"] for r in roles}
    return {
        "cell_id": cell["cell_id"], "code": cell.get("code"), "name": cell.get("name"), "address": cell.get("address"),
        "meeting_day": cell.get("meeting_day"), "meeting_time": cell.get("meeting_time"), "capacity": cell.get("capacity"),
        "status": cell.get("status"), "status_label": {"planned": "En formación (falta aprobar)", "active": "Activa", "paused": "En pausa", "closed": "Cerrada"}.get(cell.get("status"), cell.get("status")),
        "front_group_id": cell.get("front_group_id"), "front_group_name": (group or {}).get("name"), "opened_at": cell.get("opened_at"),
        "leader": {"person_id": role_of.get("cell_leader"), "name": names.get(role_of.get("cell_leader"))} if role_of.get("cell_leader") else None,
        "co_leader": {"person_id": role_of.get("assistant"), "name": names.get(role_of.get("assistant"))} if role_of.get("assistant") else None,
        "host": {"person_id": role_of.get("host"), "name": names.get(role_of.get("host"))} if role_of.get("host") else None,
        "members": [{"person_id": m["person_id"], "name": names.get(m["person_id"]) or "Persona", "role": m.get("role"), "joined_at": m.get("joined_at")} for m in members],
        "approval": {k: iso(v) for k, v in (cell.get("approval") or {}).items()},
        "place_reference": cell.get("place_reference"),
        "member_count": len(members),
        "forms": CELL_FORMS,
        "reports": await cell_reports(cell["cell_id"]),
    }


# Formularios del Manual CAP que se llenan por célula (contexto «celula»).
CELL_FORMS = [
    {"code": "B-02", "title": "Reporte semanal de la reunión", "who": "Líder de la célula, cada semana", "main": True},
    {"code": "B-01", "title": "Apertura formal de célula", "who": "Una vez, al abrirla (lo revisa la dirección)", "main": False},
    {"code": "C-001", "title": "Evaluación celular", "who": "Supervisor, cada semana", "main": False},
]
STATUS_LABELS = {"draft": "Sin enviar", "submitted": "Enviado", "reviewed": "Revisado", "returned": "Devuelto para corregir"}


async def cell_reports(cell_id: str) -> list[dict]:
    docs = await db.cap_form_submissions.find(
        {"answers.celula": cell_id, "form_code": {"$in": [f["code"] for f in CELL_FORMS]}},
        {"_id": 0, "submission_id": 1, "form_code": 1, "status": 1, "answers.fecha": 1, "answers.realizada": 1, "author_name": 1, "submitted_at": 1, "created_at": 1},
    ).sort("created_at", -1).to_list(12)
    return [{"submission_id": d["submission_id"], "form_code": d["form_code"], "status": d.get("status"), "status_label": STATUS_LABELS.get(d.get("status"), d.get("status")),
             "date": (d.get("answers") or {}).get("fecha"), "held": (d.get("answers") or {}).get("realizada"), "author_name": d.get("author_name"),
             "submitted_at": iso(d.get("submitted_at")), "created_at": iso(d.get("created_at"))} for d in docs]


# ------------------------------------------------------------------ rutas
@router.get("/mine", response_model=dict)
async def my_cells(current_user: dict = Depends(get_current_user)):
    groups = await led_groups(current_user)
    person_id = current_user.get("person_id")
    query: dict = {"$or": [{"front_group_id": {"$in": [g["front_group_id"] for g in groups]}}]}
    if person_id:
        led = await db.cell_role_assignments.distinct("cell_id", {"person_id": person_id, "active": True, "role": {"$in": ["cell_leader", "assistant"]}})
        query["$or"].append({"cell_id": {"$in": led}})
    cells = await db.cells.find(query, {"_id": 0}).sort("created_at", -1).to_list(100)
    creatable = await primary_led_groups(current_user)
    if not creatable and may_open_any(current_user) and not is_manager(current_user):
        # Tiene el privilegio pero no lidera un grupo: escoge de qué grupo frontal sale la célula.
        creatable = await db.front_groups.find({"status": "active"}, {"_id": 0, "front_group_id": 1, "name": 1}).sort("name", 1).to_list(500)
    return {"can_create": bool(creatable) or is_manager(current_user), "groups": creatable if not is_manager(current_user) else groups, "days": DAYS,
            "cells": [await cell_view(c) for c in cells if c.get("status") != "closed"], "is_manager": is_manager(current_user)}


class CellCreateInput(BaseModel):
    front_group_id: str = Field(min_length=3, max_length=80)
    name: str = Field(min_length=2, max_length=140)
    address: str = Field(min_length=3, max_length=500)
    meeting_day: Literal["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
    meeting_time: str = Field(pattern=r"^\d{2}:\d{2}$")
    leader_person_id: Optional[str] = Field(default=None, max_length=64)
    co_leader_person_id: Optional[str] = Field(default=None, max_length=64)  # colíder (p. ej. la esposa que la dirige con él)
    host_person_id: str = Field(min_length=3, max_length=64)  # anfitrión: obligatorio (puede ser el mismo líder)
    place_reference: Optional[str] = Field(default=None, max_length=300)  # «casa de la familia…, apto 2B, portón azul»
    member_person_ids: list[str] = Field(default=[], max_length=60)
    capacity: int = Field(default=15, ge=3, le=60)


@router.post("", response_model=dict)
async def create_cell(payload: CellCreateInput, background_tasks: BackgroundTasks, current_user: dict = Depends(get_current_user)):
    from cellular_engine import record_cell_event
    from geo_service import enqueue_geo_job, pending_geo_fields, process_geo_job
    groups = {g["front_group_id"]: g for g in await primary_led_groups(current_user)}
    if payload.front_group_id not in groups and not may_open_any(current_user):
        raise HTTPException(status_code=403, detail="La célula la abre el líder del grupo frontal; el colíder la ve y ayuda a dirigirla")
    group = groups.get(payload.front_group_id) or await db.front_groups.find_one({"front_group_id": payload.front_group_id}, {"_id": 0, "front_group_id": 1, "name": 1})
    if not group:
        raise HTTPException(status_code=404, detail="Grupo frontal no encontrado")
    leader = payload.leader_person_id or current_user.get("person_id")
    if not leader:
        raise HTTPException(status_code=422, detail="Escoge quién va a dirigir la célula")
    co_leader = payload.co_leader_person_id if payload.co_leader_person_id != leader else None
    for pid in {leader, co_leader, payload.host_person_id, *payload.member_person_ids} - {None}:
        await ensure_person(pid)
    # Los integrantes no pueden estar ya en otra célula (el líder, colíder y anfitrión sí pueden pasar a dirigir/recibir esta).
    taken = await current_cell_of(list(payload.member_person_ids))
    if taken:
        pid, info = next(iter(taken.items()))
        raise HTTPException(status_code=409, detail=belongs_text(await person_name(pid) or "Esta persona", info))
    network_id = await default_network_id(current_user["user_id"])
    code = None
    for _ in range(6):
        candidate = f"GF-{secrets.token_hex(2).upper()}"
        if not await db.cells.find_one({"code": candidate}, {"_id": 1}):
            code = candidate
            break
    cell_id = str(uuid4())
    now = now_utc()
    doc = {"_id": cell_id, "cell_id": cell_id, "name": payload.name.strip(), "code": code, "network_id": network_id, "campus_id": None,
           "address": payload.address.strip(), "meeting_day": payload.meeting_day, "meeting_time": payload.meeting_time, "capacity": payload.capacity,
           "opened_at": date.today().isoformat(), "mother_cell_id": None, "place_reference": (payload.place_reference or "").strip() or None, "notes": f"Abierta desde el grupo frontal «{group.get('name')}»",
           "status": "planned", "front_group_id": payload.front_group_id, "created_source": "front_group",
           "created_by_user_id": current_user["user_id"], "created_at": now, "updated_at": now, **pending_geo_fields(1)}
    await db.cells.insert_one(doc)
    await record_cell_event(db, cell_id, current_user["user_id"], "cell_created", "Célula creada desde grupo frontal", payload.name)
    await set_role(cell_id, leader, "cell_leader", current_user["user_id"])
    if co_leader:
        await set_role(cell_id, co_leader, "assistant", current_user["user_id"])
    if payload.host_person_id:
        await set_role(cell_id, payload.host_person_id, "host", current_user["user_id"])
    cell = {k: v for k, v in doc.items() if k != "_id"}
    await add_member(cell, leader, current_user["user_id"], "leader")
    if co_leader:
        await add_member(cell, co_leader, current_user["user_id"], "assistant")
    if payload.host_person_id:
        await add_member(cell, payload.host_person_id, current_user["user_id"], "host")
    for pid in payload.member_person_ids:
        await add_member(cell, pid, current_user["user_id"])
    if co_leader:
        await notify_joined(cell, [co_leader], current_user.get("person_id"), "colíder")
    await notify_joined(cell, [p for p in payload.member_person_ids if p not in (leader, co_leader)], current_user.get("person_id"))
    try:
        job_id = await enqueue_geo_job(db, "cell", cell_id, 1, current_user["user_id"])
        background_tasks.add_task(process_geo_job, db, job_id)
    except Exception:  # noqa: BLE001 - ubicar en el mapa nunca impide abrir la célula
        logger.exception("No se pudo ubicar la célula %s", cell_id)
    try:
        from password_recovery import access_admin_user_ids
        from portal_notifications import notify_persons, notify_users
        await notify_users(await access_admin_user_ids(), "cell_opening_request", "Nueva célula para aprobar",
                           f"«{payload.name}» del grupo frontal {group.get('name')}. Revísala y apruébala (B-01).", "/mis-celulas", {"cell_id": cell_id})
        others = [p for p in (leader, co_leader) if p and p != current_user.get("person_id")]
        if others:
            await notify_persons(others, "cell_leader_assigned", "Vas a dirigir una célula", f"«{payload.name}». Ábrela en «Mis células».", "/mis-celulas", {"cell_id": cell_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar la célula nueva")
    return await cell_view(cell)


@router.get("/{cell_id}", response_model=dict)
async def get_cell(cell_id: str, current_user: dict = Depends(get_current_user)):
    return await cell_view(await cell_access(cell_id, current_user))


class CellEdit(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=140)
    place_reference: Optional[str] = Field(default=None, max_length=300)
    capacity: Optional[int] = Field(default=None, ge=3, le=60)
    meeting_day: Optional[Literal["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]] = None
    meeting_time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    host_person_id: Optional[str] = Field(default=None, max_length=64)
    leader_person_id: Optional[str] = Field(default=None, max_length=64)
    co_leader_person_id: Optional[str] = Field(default=None, max_length=64)


@router.put("/{cell_id}", response_model=dict)
async def edit_cell(cell_id: str, payload: CellEdit, current_user: dict = Depends(get_current_user)):
    cell = await cell_access(cell_id, current_user, write=True)
    update = {k: v for k, v in payload.model_dump(exclude_none=True).items() if k in ("name", "meeting_day", "meeting_time", "place_reference", "capacity")}
    from church_calendar import hold_cell_schedule_change
    held = await hold_cell_schedule_change(cell, update, current_user)  # el día oficial se cambia con protocolo
    if update:
        await db.cells.update_one({"cell_id": cell_id}, {"$set": {**update, "updated_at": now_utc()}})
    for field, role, member_role in (("host_person_id", "host", "host"), ("leader_person_id", "cell_leader", "leader"), ("co_leader_person_id", "assistant", "assistant")):
        pid = getattr(payload, field)
        if pid:
            await ensure_person(pid)
            await set_role(cell_id, pid, role, current_user["user_id"])
            if await add_member(cell, pid, current_user["user_id"], member_role):
                await notify_joined(cell, [pid], current_user.get("person_id"), {"host": "anfitrión", "cell_leader": "líder", "assistant": "colíder"}[role])
    view = await cell_view(await db.cells.find_one({"cell_id": cell_id}, {"_id": 0}))
    return {**view, "schedule_request": held} if held else view


class MemberInput(BaseModel):
    person_id: str = Field(min_length=3, max_length=64)


@router.post("/{cell_id}/members", response_model=dict)
async def add_existing(cell_id: str, payload: MemberInput, current_user: dict = Depends(get_current_user)):
    cell = await cell_access(cell_id, current_user, write=True)
    await ensure_person(payload.person_id)
    other = (await current_cell_of([payload.person_id], exclude_cell_id=cell_id)).get(payload.person_id)
    if other and not is_manager(current_user):
        raise HTTPException(status_code=409, detail=belongs_text(await person_name(payload.person_id) or "Esta persona", other))
    added = await add_member(cell, payload.person_id, current_user["user_id"])
    note = f"Estaba en la célula «{other.get('name')}» y la pasaste a esta (traslado)." if other else None
    if added:
        await notify_joined(cell, [payload.person_id], current_user.get("person_id"))
    return {"added": added, "note": note, "cell": await cell_view(cell)}


class NewPersonInput(BaseModel):
    nombre: str = Field(min_length=1, max_length=120)
    apellido: str = Field(min_length=1, max_length=120)
    telefono: Optional[str] = Field(default=None, max_length=40)
    email: Optional[str] = Field(default=None, max_length=200)
    fecha_nacimiento: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    direccion: Optional[str] = Field(default=None, max_length=300)
    como_llego: Optional[str] = Field(default=None, max_length=300)
    idempotency_key: str = Field(min_length=8, max_length=120)
    confirm_distinct_person: bool = False
    distinct_reason: Optional[str] = Field(default=None, max_length=300)


@router.post("/{cell_id}/members/new", response_model=dict)
async def add_new_person(cell_id: str, payload: NewPersonInput, current_user: dict = Depends(get_current_user)):
    """Persona nueva en la casa: se busca en Persona 360 y, si no existe, se crea y queda en la célula."""
    from person_matching import PersonQuickCreate, quick_create_person
    cell = await cell_access(cell_id, current_user, write=True)
    query = PersonQuickCreate(nombre=payload.nombre.strip(), apellido=payload.apellido.strip(), telefono=payload.telefono or None, email=payload.email or None,
                              fecha_nacimiento=payload.fecha_nacimiento, idempotency_key=f"cell:{cell_id}:{payload.idempotency_key}",
                              confirm_distinct_person=payload.confirm_distinct_person, distinct_reason=payload.distinct_reason)
    result = await quick_create_person(db, query, current_user["user_id"], "front_group_cell")
    if result["status"] != "created":
        return {"status": result["status"], "candidates": result.get("candidates", []),
                "message": "Ya hay alguien parecido en Persona 360. Si es la misma persona, tócala para agregarla; si no, confirma que es otra persona."
                if result["status"] == "possible_match" else "Esta persona ya está en Persona 360 (mismo teléfono o correo). Tócala para agregarla a la célula."}
    person_id = result["person"]["person_id"]
    extra = {k: v for k, v in {"direccion_texto": payload.direccion, "como_llego_celula": payload.como_llego}.items() if v}
    if extra and result.get("created"):
        await db.persons.update_one({"_id": ObjectId(person_id)}, {"$set": {**extra, "updated_at": now_utc()}})
    other = (await current_cell_of([person_id], exclude_cell_id=cell_id)).get(person_id)
    if other and not is_manager(current_user):
        raise HTTPException(status_code=409, detail=belongs_text(await person_name(person_id) or "Esta persona", other))
    await add_member(cell, person_id, current_user["user_id"], "member", "front_group_cell_new")
    await notify_joined(cell, [person_id], current_user.get("person_id"))
    return {"status": "added", "person_id": person_id, "cell": await cell_view(cell)}


@router.delete("/{cell_id}/members/{person_id}", response_model=dict)
async def remove_member(cell_id: str, person_id: str, reason: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    from cellular_engine import record_cell_event
    cell = await cell_access(cell_id, current_user, write=True)
    res = await db.cell_memberships.update_many({"cell_id": cell_id, "person_id": person_id, "active": True},
                                                {"$set": {"active": False, "left_at": date.today().isoformat(), "exit_reason": (reason or "Ya no asiste")[:200], "updated_at": now_utc()}})
    if res.modified_count:
        await record_cell_event(db, cell_id, current_user["user_id"], "member_left", "Persona salió de la célula", person_id=person_id)
    return {"removed": res.modified_count, "cell": await cell_view(cell)}


class ApprovalInput(BaseModel):
    approve: bool
    note: Optional[str] = Field(default=None, max_length=500)


@router.post("/{cell_id}/approval", response_model=dict)
async def approve_cell(cell_id: str, payload: ApprovalInput, current_user: dict = Depends(get_current_user)):
    if not is_manager(current_user):
        raise HTTPException(status_code=403, detail="La apertura la aprueban la pastora o la coordinación general")
    cell = await cell_access(cell_id, current_user)
    status = "active" if payload.approve else "closed"
    await db.cells.update_one({"cell_id": cell_id}, {"$set": {"status": status, "updated_at": now_utc(), "approval": {
        "approved": payload.approve, "by_user_id": current_user["user_id"], "by_name": current_user.get("nombre"), "at": now_utc(), "note": (payload.note or "").strip() or None}}})
    leader = await db.cell_role_assignments.find_one({"cell_id": cell_id, "role": "cell_leader", "active": True}, {"_id": 0, "person_id": 1})
    try:
        from portal_notifications import notify_persons
        if leader:
            await notify_persons([leader["person_id"]], "cell_opening_decision", "Célula aprobada" if payload.approve else "Célula no aprobada",
                                 f"«{cell.get('name')}»" + (f": {payload.note}" if payload.note else ""), "/mis-celulas", {"cell_id": cell_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar la decisión de la célula")
    return await cell_view(await db.cells.find_one({"cell_id": cell_id}, {"_id": 0}))


@router.get("/admin/pending", response_model=dict)
async def pending_cells(current_user: dict = Depends(get_current_user)):
    if not is_manager(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    cells = await db.cells.find({"status": "planned", "created_source": "front_group"}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"items": [await cell_view(c) for c in cells]}
