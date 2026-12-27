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
    item["last_report"] = report_view((doc.get("front_duty") or {}).get("last_report"))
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
    due_reports = {"pending": 0, "overdue": 0}
    try:
        from cap_forms_schedule import my_obligations
        for item in (await my_obligations(current_user))["items"]:
            if item["status"] in due_reports:
                due_reports[item["status"]] += 1
    except Exception:  # noqa: BLE001 — el calendario no debe tumbar el inicio
        logger.exception("No se pudo calcular el calendario de entregas")
    work = await my_work(person_id, [g["front_group_id"] for g in groups if g.get("status") == "active"])
    team_reports = await team_news([g["front_group_id"] for g in led])
    visits = await my_visits(current_user)
    badge = await db.mentor_badges.find_one({"person_id": person_id, "active": True}, {"_id": 1}) if person_id else None
    my_doors = await doors_for_person(person_id)
    exams_pending = []
    if person_id:
        try:
            from exams import EXAMS, audience_people, exam_settings
            for exam in EXAMS:
                settings = await exam_settings(exam["exam_id"])
                if settings["open"] and person_id in await audience_people(exam) and not await db.exam_results.find_one(
                        {"exam_id": exam["exam_id"], "person_id": person_id, "superseded": {"$ne": True}}, {"_id": 1}):
                    exams_pending.append({"exam_id": exam["exam_id"], "title": exam["title"], "due_date": settings.get("due_date")})
        except Exception:  # noqa: BLE001 — los exámenes no deben tumbar el inicio
            logger.exception("No se pudieron calcular los exámenes pendientes")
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
        "due_reports": due_reports,
        "work": work,
        "team_reports": team_reports,
        "can_fill_forms": True,
        "doors": my_doors,
        "exams_pending": exams_pending,
        "welcome_team": await welcome_team(current_user),
    }


async def welcome_team(current_user: dict) -> bool:
    from front_group_visitor_duty import is_welcome_team
    try:
        return await is_welcome_team(current_user)
    except Exception:  # noqa: BLE001
        return False


DOOR_ROLE_LABELS = {
    "supervisor": "Coordinador/a de Puerta", "door_leader": "Líder operativo", "assistant": "Asistente/sublíder",
    "collaborator": "Colaborador", "server": "Servidor",
}


async def doors_for_person(person_id: Optional[str]) -> list[dict]:
    """Puertas donde sirve la persona, para que su inicio la lleve directo a su Puerta."""
    if not person_id:
        return []
    assignments = await db.door_assignments.find({"person_id": person_id, "active": True}, {"_id": 0, "door_key": 1, "role": 1}).to_list(50)
    result: dict[str, dict] = {}
    for item in assignments:
        key = item["door_key"]
        if key not in result:
            door = await db.door_catalog.find_one({"door_key": key, "active": True}, {"_id": 0, "name": 1, "number": 1})
            if not door:
                continue
            open_cases = await db.door_cases.count_documents({"door_key": key, "status": {"$nin": ["resolved", "closed"]}})
            result[key] = {"door_key": key, "name": door.get("name") or key, "number": door.get("number"), "roles": [], "open_cases": open_cases}
        result[key]["roles"].append(DOOR_ROLE_LABELS.get(item.get("role"), item.get("role")))
    return sorted(result.values(), key=lambda d: d.get("number") or 99)


@router.get("/my-doors", response_model=dict)
async def my_doors(current_user: dict = Depends(get_current_user)):
    """Para el menú: el botón «9 Puertas» solo lo tienen el supervisor y el líder de una Puerta
    (y la pastora/coordinación); un líder que no es de Puerta no lo ve."""
    person_id = current_user.get("person_id")
    leads = bool(person_id and await db.door_assignments.find_one({"person_id": person_id, "active": True, "role": {"$in": ["supervisor", "door_leader"]}}, {"_id": 1}))
    return {"leads_door": leads}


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


# ------------------------------------------------------------------ «¿Lo hiciste?»: reporte de cumplimiento con nota
OUTCOMES = {"done": "Lo hice", "not_done": "No lo hice", "excused": "Justificado"}
PRIORITY = {"low": "Baja", "normal": "Normal", "high": "Alta", "urgent": "Urgente"}


def report_view(item: Optional[dict]) -> Optional[dict]:
    if not item:
        return None
    return {**item, "at": iso(item.get("at")), "label": OUTCOMES.get(item.get("outcome"), item.get("outcome"))}


async def my_work(person_id: Optional[str], group_ids: list[str]) -> list[dict]:
    """Trabajos activos asignados a mí o a mi grupo (sin persona), del más urgente al menos."""
    if not person_id:
        return []
    query = {"active": True, "$or": [{"assigned_person_id": person_id}, {"assigned_group_id": {"$in": group_ids}, "assigned_person_id": None}]}
    items = await db.front_group_work_assignments.find(query, {"_id": 0}).sort([("due_at", 1), ("created_at", -1)]).to_list(50)
    groups = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({"front_group_id": {"$in": list({i["assigned_group_id"] for i in items})}}, {"_id": 0, "front_group_id": 1, "name": 1})}
    result = []
    for item in items:
        mine = [r for r in item.get("reports", []) if r.get("by_person_id") == person_id]
        result.append({"assignment_id": item["assignment_id"], "title": item.get("title"), "description": item.get("description"), "priority": item.get("priority"),
                       "priority_label": PRIORITY.get(item.get("priority"), item.get("priority")), "due_at": iso(item.get("due_at")),
                       "for_group": not item.get("assigned_person_id"), "group_name": groups.get(item["assigned_group_id"]),
                       "my_report": report_view(mine[-1] if mine else None), "reports_count": len(item.get("reports", []))})
    return result


async def team_news(group_ids: list[str]) -> list[dict]:
    """Para el líder: lo que reportó su gente (hice / no hice / justificado) en trabajos y visitas."""
    if not group_ids:
        return []
    news = []
    async for item in db.front_group_work_assignments.find({"assigned_group_id": {"$in": group_ids}, "reports.0": {"$exists": True}}, {"_id": 0, "title": 1, "reports": {"$slice": -5}}).sort("updated_at", -1).limit(20):
        news += [{**report_view(r), "about": item.get("title"), "kind": "work"} for r in item.get("reports", [])]
    async for item in db.visitor_registrations.find({"front_duty.group_id": {"$in": group_ids}, "front_duty.reports.0": {"$exists": True}}, {"_id": 0, "first_name": 1, "last_name": 1, "front_duty.reports": 1}).limit(30):
        name = f"Visita: {item.get('first_name', '')} {item.get('last_name', '')}".strip()
        news += [{**report_view(r), "about": name, "kind": "visit"} for r in (item.get("front_duty") or {}).get("reports", [])[-3:]]
    news.sort(key=lambda r: r.get("at") or "", reverse=True)
    return news[:15]


class ReportInput(BaseModel):
    kind: Literal["work", "visit", "form_request", "obligation"]
    item_id: str = Field(min_length=1, max_length=160)
    outcome: Literal["done", "not_done", "excused"]
    note: Optional[str] = Field(default=None, max_length=1500)


@router.post("/report", response_model=dict)
async def report(payload: ReportInput, current_user: dict = Depends(get_current_user)):
    """«¿Lo hiciste?»: la persona dice si hizo, no hizo o tiene justificación, con una nota.
    Queda en el historial del trabajo (no se borra) y le avisa a quien lo pidió o lidera."""
    from portal_notifications import notify_persons
    person_id = current_user.get("person_id")
    note = (payload.note or "").strip() or None
    if payload.outcome in ("not_done", "excused") and not note:
        raise HTTPException(status_code=422, detail="Escribe el motivo en la nota")
    now = now_utc()
    entry = {"outcome": payload.outcome, "note": note, "by_person_id": person_id, "by_user_id": current_user["user_id"], "by_name": current_user.get("nombre"), "at": now}
    who = current_user.get("nombre") or "Alguien"
    told, title = [], ""
    if payload.kind == "work":
        item = await db.front_group_work_assignments.find_one({"assignment_id": payload.item_id, "active": True}, {"_id": 0})
        if not item:
            raise HTTPException(status_code=404, detail="Trabajo no encontrado")
        member = await db.front_group_assignments.find_one({"front_group_id": item["assigned_group_id"], "person_id": person_id, "active": True}, {"_id": 1}) if person_id else None
        allowed = item.get("assigned_person_id") == person_id or (not item.get("assigned_person_id") and member) or await scope_allows(item["assigned_group_id"], current_user)
        if not allowed:
            raise HTTPException(status_code=403, detail="Este trabajo no está asignado a ti")
        update = {"$push": {"reports": entry}, "$set": {"last_report": entry, "updated_at": now}}
        if payload.outcome == "done" and item.get("assigned_person_id") == person_id:
            update["$set"].update({"status": "completed", "active": False, "completed_at": now, "status_note": note})
        await db.front_group_work_assignments.update_one({"assignment_id": payload.item_id}, update)
        group = await db.front_groups.find_one({"front_group_id": item["assigned_group_id"]}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
        told = [(group or {}).get("primary_leader_person_id"), (group or {}).get("co_leader_person_id")]
        title = item.get("title") or "Trabajo"
    elif payload.kind == "visit":
        doc = await db.visitor_registrations.find_one({"registration_id": payload.item_id}, {"_id": 0})
        if not doc:
            raise HTTPException(status_code=404, detail="Visita no encontrada")
        if not await can_work_visit(doc, current_user):
            raise HTTPException(status_code=403, detail="Esta visita no está a tu cargo")
        await db.visitor_registrations.update_one({"registration_id": payload.item_id}, {"$push": {"front_duty.reports": entry}, "$set": {"front_duty.last_report": entry}})
        group = await db.front_groups.find_one({"front_group_id": (doc.get("front_duty") or {}).get("group_id")}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
        told = [(group or {}).get("primary_leader_person_id"), (group or {}).get("co_leader_person_id")]
        title = f"Visita de {doc.get('first_name', '')} {doc.get('last_name', '')}".strip()
    elif payload.kind == "obligation":
        from cap_forms import manager_person_ids
        from cap_forms_schedule import record_excuse
        title = await record_excuse(payload.item_id, entry, current_user)
        told = await manager_person_ids()
    else:
        request = await db.cap_form_requests.find_one({"request_id": payload.item_id, "assignee_user_id": current_user["user_id"]}, {"_id": 0})
        if not request:
            raise HTTPException(status_code=404, detail="Pedido no encontrado")
        await db.cap_form_requests.update_one({"request_id": payload.item_id}, {"$push": {"reports": entry}, "$set": {"last_report": entry}})
        from cap_forms import manager_person_ids
        told = await manager_person_ids()
        title = f"Formulario {request['form_code']}"
    told = [item for item in told if item and item != person_id]
    if told and payload.outcome != "done":
        try:
            await notify_persons(told, "work_report", f"{who}: {OUTCOMES[payload.outcome].lower()} · {title}", note or "", link="/mi-inicio", ref={"kind": payload.kind, "id": payload.item_id})
        except Exception:  # noqa: BLE001 — el reporte ya quedó guardado
            logger.exception("No se pudo avisar el reporte de %s", payload.item_id)
    return {"ok": True, "report": report_view(entry)}


async def scope_allows(group_id: str, current_user: dict) -> bool:
    """Mensajes y reportes del grupo: solo su líder/colíder (o autoridad global), no la Puerta 2."""
    from front_group_tree import co_led_subtree_group_ids, led_subtree_group_ids
    from front_group_visitor_duty import is_global
    if is_global(current_user):
        return True
    led = set(await led_subtree_group_ids(db, current_user) or set()) | set(await co_led_subtree_group_ids(db, current_user) or set())
    return group_id in led


async def ensure_front_group_home_indexes() -> None:
    await db.front_group_notes.create_index([("recipient_person_ids", 1), ("created_at", -1)])
    await db.front_group_notes.create_index("note_id", unique=True)
