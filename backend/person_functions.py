"""«Funciones y liderazgos» en la ficha de cada persona (pastora y coordinación general).

Desde la ficha se dice qué hace la persona: líder o integrante de un ministerio, supervisor / líder /
colaborador de una Puerta. Al guardarlo se escribe en el mismo lugar que usan los módulos
(ministry_assignments, door_assignments), así que el menú de esa persona se abre solo
(«Mis ministerios», «9 Puertas», el radio del ministerio…) y le llega un aviso.
"""
from datetime import date, datetime, timezone
from typing import Literal, Optional
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/person-functions", tags=["person-functions"])
DOOR_ROLE_LABELS = {"supervisor": "Coordinador/a de Puerta (Junta Directiva)", "door_leader": "Líder de Puerta", "assistant": "Asistente de Puerta",
                    "collaborator": "Colaborador de Puerta", "server": "Servidor de Puerta"}


def require_manager(user: dict) -> None:
    if not (is_global_pastoral_authority(user) or is_general_coordinator(user)):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación general asigna funciones")


async def person_or_404(person_id: str) -> dict:
    person = await db.persons.find_one({"_id": ObjectId(person_id)}, {"nombre": 1, "apellido": 1}) if ObjectId.is_valid(person_id) else None
    if not person:
        raise HTTPException(status_code=404, detail="Persona no encontrada")
    return person


async def role_ids_by_name() -> dict:
    from ministries import leadership_role_ids
    leaders = set(await leadership_role_ids())
    member_role = None
    async for r in db.ministry_roles.find({"activo": {"$ne": False}, "ministry_id": None}, {"nombre": 1}):
        if (r.get("nombre") or "").strip().lower() in ("miembro", "integrante", "servidor", "servidor/a"):
            member_role = r["_id"]
            break
    if not member_role:
        member_role = str(uuid4())
        await db.ministry_roles.insert_one({"_id": member_role, "nombre": "Integrante", "normalized_name": "integrante", "ministry_id": None, "activo": True,
                                           "created_at": datetime.now(timezone.utc)})
    from team_modules import leadership_role_id
    return {"leader": await leadership_role_id(), "member": member_role, "leaders": leaders}


@router.get("/{person_id}")
async def list_functions(person_id: str, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    await person_or_404(person_id)
    roles = await role_ids_by_name()
    role_names = {r["_id"]: r.get("nombre") async for r in db.ministry_roles.find({}, {"nombre": 1})}
    ministries = {m["_id"]: m["nombre"] async for m in db.ministry_catalog.find({"activo": True}, {"nombre": 1})}
    doors = {d["door_key"]: d async for d in db.door_catalog.find({"active": True}, {"_id": 0, "door_key": 1, "number": 1, "name": 1})}
    items = []
    async for a in db.ministry_assignments.find({"person_id": person_id, "activo": True}, {"_id": 1, "ministry_id": 1, "role_id": 1}):
        if a["ministry_id"] in ministries:
            lead = a["role_id"] in roles["leaders"]
            items.append({"kind": "ministry", "id": a["_id"], "label": f"{'Líder' if lead else (role_names.get(a['role_id']) or 'Integrante')} de {ministries[a['ministry_id']]}", "lead": lead})
    async for a in db.door_assignments.find({"person_id": person_id, "active": True}, {"_id": 0, "assignment_id": 1, "door_key": 1, "role": 1}):
        door = doors.get(a["door_key"])
        if door:
            items.append({"kind": "door", "id": a["assignment_id"], "label": f"{DOOR_ROLE_LABELS.get(a['role'], a['role'])} · Puerta {door.get('number') or ''} {door.get('name') or ''}".strip(),
                          "lead": a["role"] in ("supervisor", "door_leader")})
    return {"items": items,
            "options": {"ministries": [{"id": k, "name": v} for k, v in sorted(ministries.items(), key=lambda kv: kv[1])],
                        "doors": [{"id": d["door_key"], "name": f"Puerta {d.get('number') or ''} · {d.get('name') or ''}"} for d in sorted(doors.values(), key=lambda d: d.get("number") or 99)],
                        "ministry_roles": [{"id": "leader", "name": "Líder"}, {"id": "member", "name": "Integrante"}],
                        "door_roles": [{"id": k, "name": v} for k, v in DOOR_ROLE_LABELS.items()]}}


class FunctionInput(BaseModel):
    kind: Literal["ministry", "door"]
    target_id: str = Field(min_length=1, max_length=80)
    role: str = Field(min_length=1, max_length=40)


async def notify(person_id: str, title: str, message: str, link: str) -> None:
    try:
        from portal_notifications import notify_persons
        await notify_persons([person_id], "function_assigned", title, message, link=link, ref={"kind": "function"})
    except Exception:  # noqa: BLE001 — el aviso nunca impide guardar
        pass


@router.post("/{person_id}")
async def add_function(person_id: str, payload: FunctionInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    await person_or_404(person_id)
    now = datetime.now(timezone.utc)
    if payload.kind == "ministry":
        ministry = await db.ministry_catalog.find_one({"_id": payload.target_id, "activo": True}, {"nombre": 1})
        if not ministry or payload.role not in ("leader", "member"):
            raise HTTPException(status_code=422, detail="Escoge un ministerio y si es líder o integrante")
        roles = await role_ids_by_name()
        role_id = roles["leader"] if payload.role == "leader" else roles["member"]
        # Una sola asignación activa por ministerio: si ya estaba, se cambia su función.
        existing = await db.ministry_assignments.find_one({"person_id": person_id, "ministry_id": ministry["_id"], "activo": True}, {"_id": 1})
        if existing:
            await db.ministry_assignments.update_one({"_id": existing["_id"]}, {"$set": {"role_id": role_id, "updated_at": now}, "$inc": {"version": 1}})
        else:
            await db.ministry_assignments.insert_one({"_id": str(uuid4()), "person_id": person_id, "ministry_id": ministry["_id"], "role_id": role_id, "activo": True,
                                                      "fecha_inicio": date.today().isoformat(), "fecha_fin": None, "registered_by": current_user["user_id"],
                                                      "version": 1, "created_at": now, "updated_at": now})
        what = f"{'líder' if payload.role == 'leader' else 'integrante'} de {ministry['nombre']}"
        await notify(person_id, f"Ahora eres {what}", f"Te asignaron como {what}. Lo encuentras en «Mis ministerios».", "/mis-ministerios")
        return {"ok": True, "label": what}
    door = await db.door_catalog.find_one({"door_key": payload.target_id, "active": True}, {"_id": 0, "door_key": 1, "number": 1, "name": 1})
    if not door or payload.role not in DOOR_ROLE_LABELS:
        raise HTTPException(status_code=422, detail="Escoge una Puerta y la función")
    if payload.role == "supervisor":
        from door_board_engine import active_board_membership
        if not await active_board_membership(db, person_id):
            raise HTTPException(status_code=409, detail="El supervisor de una Puerta debe ser miembro activo de la Junta")
    if not await db.door_assignments.find_one({"door_key": door["door_key"], "person_id": person_id, "role": payload.role, "active": True}, {"_id": 1}):
        assignment_id = str(uuid4())
        await db.door_assignments.insert_one({"_id": assignment_id, "assignment_id": assignment_id, "door_key": door["door_key"], "person_id": person_id, "role": payload.role,
                                              "started_at": date.today().isoformat(), "notes": None, "active": True, "ended_at": None, "end_reason": None,
                                              "created_by_user_id": current_user["user_id"], "created_at": now, "updated_at": now})
    what = f"{DOOR_ROLE_LABELS[payload.role].lower()} · Puerta {door.get('number') or ''} {door.get('name') or ''}".strip()
    await notify(person_id, "Tienes una nueva función en las Puertas", f"Te asignaron como {what}.", f"/puertas/{door['door_key']}")
    return {"ok": True, "label": what}


class RemoveInput(BaseModel):
    kind: Literal["ministry", "door"]
    id: str
    reason: Optional[str] = Field(default=None, max_length=300)


@router.post("/{person_id}/remove")
async def remove_function(person_id: str, payload: RemoveInput, current_user: dict = Depends(get_current_user)):
    """Quitar una función: queda en el historial (no se borra), con fecha de fin."""
    require_manager(current_user)
    now = datetime.now(timezone.utc)
    if payload.kind == "ministry":
        result = await db.ministry_assignments.update_one({"_id": payload.id, "person_id": person_id, "activo": True},
                                                          {"$set": {"activo": False, "fecha_fin": date.today().isoformat(), "updated_at": now}, "$inc": {"version": 1}})
    else:
        result = await db.door_assignments.update_one({"assignment_id": payload.id, "person_id": person_id, "active": True},
                                                      {"$set": {"active": False, "ended_at": date.today().isoformat(), "end_reason": payload.reason or "Quitado desde la ficha", "updated_at": now}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Esa función ya no estaba activa")
    return {"ok": True}
