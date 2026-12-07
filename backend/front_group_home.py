"""«Mi inicio» (celular): todo lo del Grupo Frontal en una sola pantalla.

Para cada persona con cuenta:
- las visitas que le asignaron, con su recuadro de seguimiento (lo llamé, Mi
  Conexión con Dios, Nací Para Triunfar, Fiesta de Bienvenida) — los pasos se
  guardan en `front_duty.steps` del mismo registro de visitante; las llamadas
  siguen usando el registro de intentos que ya existe en visitantes;
- los mensajes que le mandó su líder;
- los grupos a los que pertenece (y el botón «Crear mi grupo frontal»);
- si es líder o colíder: su grupo, sus casillas, si está de turno y cuántas
  visitas faltan por repartir.

No duplica datos: lee los mismos `front_groups`, `front_group_assignments` y
`visitor_registrations`. Los datos de cada visita salen de la misma vista de
seguimiento de visitantes (respeta lo confidencial)."""
import logging
from datetime import datetime, timezone
from typing import Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from front_group_visitor_duty import (
    HIDDEN_STATUSES, assert_in_scope, consolidation_stage, current_week, group_card, iso, scope_group_ids,
)
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/front-group-home", tags=["front-group-home"])

STEPS = [
    ("called", "Lo llamé"),
    ("mcd", "Le di Mi Conexión con Dios"),
    ("npt", "Le di Nací Para Triunfar"),
    ("welcome_party", "Lo llevé a la Fiesta de Bienvenida"),
]
STEP_KEYS = {key for key, _ in STEPS}
StepKey = Literal["called", "mcd", "npt", "welcome_party"]


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def steps_view(doc: dict) -> list[dict]:
    saved = (doc.get("front_duty") or {}).get("steps") or {}
    return [{"key": key, "label": label, "done": bool((saved.get(key) or {}).get("done")),
             "done_at": iso((saved.get(key) or {}).get("at")), "done_by": (saved.get(key) or {}).get("by_name")} for key, label in STEPS]


async def visit_card(doc: dict, current_user: dict, names: dict) -> dict:
    from visitor_registry import followup_view
    item = followup_view(doc, current_user, names)
    item["steps"] = steps_view(doc)
    stage = await consolidation_stage(doc)
    if any(step["key"] == "welcome_party" and step["done"] for step in item["steps"]):
        stage = {**stage, "delivered": True, "at_welcome_party": False}
    item["stage"] = stage
    attempts = item.get("attempts") or []
    item["last_attempt"] = attempts[-1] if attempts else None
    return item


async def my_visits(current_user: dict) -> list[dict]:
    from visitor_registry import names_for
    person_id = current_user.get("person_id")
    if not person_id:
        return []
    docs = await db.visitor_registrations.find(
        {"followup.assigned_person_id": person_id, "status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True}}, {"_id": 0},
    ).sort("created_at", -1).to_list(100)
    names = await names_for(docs)
    return [await visit_card(doc, current_user, names) for doc in docs]


async def can_work_visit(doc: dict, current_user: dict) -> bool:
    if current_user.get("person_id") and (doc.get("followup") or {}).get("assigned_person_id") == current_user["person_id"]:
        return True
    group_id = (doc.get("front_duty") or {}).get("group_id")
    allowed = await scope_group_ids(current_user)
    return allowed is None or bool(group_id and group_id in allowed)


# ------------------------------------------------------------------ inicio
@router.get("", response_model=dict)
async def home(current_user: dict = Depends(get_current_user)):
    from self_portal import my_front_groups
    person_id = current_user.get("person_id")
    groups = await my_front_groups(person_id) if person_id else []
    week = None
    try:
        week = await current_week()
    except HTTPException:
        week = None
    duty_group_id = (week or {}).get("selected_group_id")

    led = []
    for group in groups:
        if group.get("my_role") not in ("leader", "co_leader") or group.get("status") != "active":
            continue
        group_id = group["front_group_id"]
        doc = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0, "target_size": 1})
        members = await db.front_group_assignments.count_documents({"front_group_id": group_id, "role": "member", "active": True})
        pending = await db.visitor_registrations.count_documents({
            "front_duty.group_id": group_id, "followup.assigned_person_id": None, "status": {"$nin": HIDDEN_STATUSES},
            "test_data": {"$ne": True}, "followup.status": {"$nin": ["not_requested", "done"]},
        })
        led.append({**group, "member_count": members, "target_size": (doc or {}).get("target_size"), "on_duty": group_id == duty_group_id, "unassigned_visits": pending})

    notes = []
    if person_id:
        raw = await db.front_group_notes.find({"recipient_person_ids": person_id}, {"_id": 0}).sort("created_at", -1).to_list(15)
        notes = [{"note_id": item["note_id"], "message": item["message"], "author_name": item.get("author_name"), "group_name": item.get("group_name"),
                  "created_at": iso(item.get("created_at"))} for item in raw]

    pending_forms = await db.cap_form_requests.count_documents({"assignee_user_id": current_user["user_id"], "status": "pending"})
    visits = await my_visits(current_user)
    badge = await db.mentor_badges.find_one({"person_id": person_id, "active": True}, {"_id": 1}) if person_id else None
    return {
        "name": current_user.get("nombre"),
        "groups": groups,
        "led_groups": led,
        "duty": {"configured": bool(week), "week_start": iso((week or {}).get("week_start")), "group": await group_card(duty_group_id) if duty_group_id else None},
        "visits": [item for item in visits if not item["stage"]["delivered"]],
        "delivered_count": sum(1 for item in visits if item["stage"]["delivered"]),
        "notes": notes,
        "is_mentor": bool(badge),
        "pending_forms": pending_forms,
    }


# ------------------------------------------------------------------ recuadro de seguimiento
class StepInput(BaseModel):
    done: bool


@router.post("/visits/{registration_id}/steps/{step_key}", response_model=dict)
async def set_step(registration_id: str, step_key: StepKey, payload: StepInput, current_user: dict = Depends(get_current_user)):
    """La persona asignada (o su líder) marca un paso del seguimiento."""
    from visitor_registry import audit, names_for
    doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Visita no encontrada")
    if not await can_work_visit(doc, current_user):
        raise HTTPException(status_code=403, detail="Solo la persona asignada o su líder llenan este seguimiento")
    now = now_utc()
    value = {"done": payload.done, "at": now if payload.done else None, "by_user_id": current_user["user_id"], "by_name": current_user.get("nombre") if payload.done else None}
    update = {f"front_duty.steps.{step_key}": value}
    status = (doc.get("followup") or {}).get("status")
    if payload.done and status in ("pending", "assigned"):
        update["followup.status"] = "in_progress"
        update["followup.updated_at"] = now
    await db.visitor_registrations.update_one({"registration_id": registration_id}, {"$set": update})
    await audit("front_duty_step", current_user["user_id"], {"registration_id": registration_id, "step": step_key, "done": payload.done})
    doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0})
    return await visit_card(doc, current_user, await names_for([doc]))


# ------------------------------------------------------------------ mensajes del líder
class NoteInput(BaseModel):
    message: str = Field(min_length=2, max_length=1000)
    person_ids: list[str] = Field(default_factory=list, max_length=200)


@router.post("/groups/{group_id}/notes", response_model=dict, status_code=201)
async def send_note(group_id: str, payload: NoteInput, current_user: dict = Depends(get_current_user)):
    """El líder o colíder manda un mensaje a todo su grupo (o a algunas personas). Les llega
    en «Mi inicio» y como aviso en el celular si los avisos están activados."""
    from portal_notifications import notify_persons
    await assert_in_scope(group_id, current_user)
    card = await group_card(group_id)
    if not card:
        raise HTTPException(status_code=404, detail="Grupo Frontal no encontrado")
    members = set(await db.front_group_assignments.distinct("person_id", {"front_group_id": group_id, "active": True}))
    recipients = members & set(payload.person_ids) if payload.person_ids else members
    recipients.discard(current_user.get("person_id"))
    if not recipients:
        raise HTTPException(status_code=422, detail="El grupo todavía no tiene integrantes para recibir el mensaje")
    note_id = str(uuid4())
    document = {"_id": note_id, "note_id": note_id, "front_group_id": group_id, "group_name": card["name"], "message": payload.message.strip(),
                "author_user_id": current_user["user_id"], "author_person_id": current_user.get("person_id"), "author_name": current_user.get("nombre"),
                "recipient_person_ids": sorted(recipients), "created_at": now_utc()}
    await db.front_group_notes.insert_one(document)
    sent = 0
    try:
        sent = await notify_persons(sorted(recipients), "front_group_note", f"Mensaje de {current_user.get('nombre') or 'tu líder'}", payload.message.strip()[:180], link="/mi-inicio", ref={"note_id": note_id, "front_group_id": group_id})
    except Exception:  # noqa: BLE001 — el mensaje ya quedó guardado en «Mi inicio»
        logger.exception("No se pudo avisar el mensaje %s", note_id)
    return {"note_id": note_id, "recipients": len(recipients), "notified_accounts": sent}


async def ensure_front_group_home_indexes() -> None:
    await db.front_group_notes.create_index([("recipient_person_ids", 1), ("created_at", -1)])
    await db.front_group_notes.create_index("note_id", unique=True)
