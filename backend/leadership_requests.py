"""Solicitudes a la pastora o a la coordinación general, y «Mi día» de la dirección.

- Cualquier líder o servidor envía una solicitud (o le asigna una tarea) a la pastora o a la
  coordinación general: qué necesita, para cuándo y qué tan urgente es.
- La pastora/coordinación las ve en «Mi día» junto con todo lo que espera una decisión suya:
  formularios por revisar, células por aprobar, contraseñas olvidadas y visitas sin repartir.
- Responden (en proceso / resuelta / no procede) con una nota; a quien la envió le llega el aviso.
"""
import logging
import uuid
from datetime import date, datetime, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/leadership-requests", tags=["leadership-requests"])

TARGETS = {"pastora": "Pastora", "coordinacion": "Coordinador/a"}
STATUS = {"open": "Pendiente", "in_progress": "En proceso", "done": "Resuelta", "declined": "No procede"}
PRIORITY = {"normal": "Normal", "alta": "Urgente"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(value):
    return value.isoformat() if isinstance(value, datetime) else value


def is_the_pastor(user: dict) -> bool:
    """Solo la pastora/pastor (no administración ni superadmin): lo que le escriben a ella es confidencial."""
    from activity_log import is_viewer
    return is_viewer(user)


def targets_for(user: dict) -> list[str]:
    """A quién «es» esta cuenta como destinataria. Lo de la pastora SOLO lo ve la pastora."""
    out = []
    if is_the_pastor(user):
        out.append("pastora")
    if is_general_coordinator(user) or is_the_pastor(user):
        out.append("coordinacion")  # la pastora también ve lo que va al coordinador/a
    return out


async def recipients(target: str) -> list[str]:
    users = await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1}).to_list(5000)
    check = is_the_pastor if target == "pastora" else is_general_coordinator
    return [str(u["_id"]) for u in users if check({**u, "user_id": str(u["_id"])})]


async def sender_profile(user_id: Optional[str], person_id: Optional[str]) -> dict:
    """Nombre y desde qué función pide (su perfil): líder de grupo frontal, Puerta, célula, etc."""
    from bson import ObjectId
    name = None
    user = await db.users.find_one({"_id": ObjectId(user_id)}, {"nombre": 1, "name": 1, "email": 1, "access_level": 1, "rol": 1, "person_id": 1}) if user_id and ObjectId.is_valid(user_id) else None
    person_id = person_id or (user or {}).get("person_id")
    if person_id and ObjectId.is_valid(person_id):
        person = await db.persons.find_one({"_id": ObjectId(person_id)}, {"nombre": 1, "apellido": 1})
        if person:
            name = " ".join(filter(None, [person.get("nombre"), person.get("apellido")]))
    name = name or (user or {}).get("nombre") or (user or {}).get("name") or (user or {}).get("email")
    roles = []
    if person_id:
        led = await db.front_groups.find_one({"$or": [{"primary_leader_person_id": person_id}, {"co_leader_person_id": person_id}], "status": {"$ne": "archived"}}, {"_id": 0, "name": 1})
        if led:
            roles.append(f"Líder de {led.get('name') or 'un grupo frontal'}")
        door = await db.door_assignments.find_one({"person_id": person_id, "active": True}, {"_id": 0, "door_key": 1})
        if door:
            d = await db.door_catalog.find_one({"door_key": door["door_key"]}, {"_id": 0, "number": 1})
            roles.append(f"Puerta {(d or {}).get('number') or ''}".strip())
        cell = await db.cell_role_assignments.find_one({"person_id": person_id, "active": True, "role": "cell_leader"}, {"_id": 0, "cell_id": 1})
        if cell:
            c = await db.cells.find_one({"cell_id": cell["cell_id"]}, {"_id": 0, "name": 1})
            roles.append(f"Líder de célula {(c or {}).get('name') or ''}".strip())
    if (user or {}).get("access_level") == "coordinador_general":
        roles.insert(0, "Coordinación general")
    return {"name": name, "role": " · ".join(roles) or None, "person_id": person_id}


async def enrich(items: list[dict], docs: list[dict]) -> list[dict]:
    by_id = {d["request_id"]: d for d in docs}
    cache: dict = {}
    for item in items:
        d = by_id.get(item["request_id"]) or {}
        if not item.get("from_name") or not item.get("from_role"):
            key = (d.get("from_user_id"), d.get("from_person_id"))
            if key not in cache:
                cache[key] = await sender_profile(*key)
            item["from_name"] = item.get("from_name") or cache[key]["name"]
            item["from_role"] = item.get("from_role") or cache[key]["role"]
            item["from_person_id"] = item.get("from_person_id") or cache[key]["person_id"]
    return items


def view(doc: dict) -> dict:
    today = date.today().isoformat()
    return {
        "request_id": doc["request_id"], "target": doc["target"], "target_label": TARGETS.get(doc["target"]),
        "title": doc["title"], "detail": doc.get("detail"), "priority": doc.get("priority", "normal"), "priority_label": PRIORITY.get(doc.get("priority", "normal")),
        "due_date": doc.get("due_date"), "overdue": bool(doc.get("due_date") and doc["due_date"] < today and doc["status"] in ("open", "in_progress")),
        "status": doc["status"], "status_label": STATUS.get(doc["status"]), "answer": doc.get("answer"),
        "from_name": doc.get("from_name"), "from_role": doc.get("from_role"), "from_person_id": doc.get("from_person_id"), "person": doc.get("person"),
        "created_at": iso(doc.get("created_at")), "answered_at": iso(doc.get("answered_at")), "answered_by_name": doc.get("answered_by_name"),
    }


class RequestInput(BaseModel):
    target: Literal["pastora", "coordinacion"]
    title: str = Field(min_length=3, max_length=160)
    detail: Optional[str] = Field(default=None, max_length=2000)
    priority: Literal["normal", "alta"] = "normal"
    due_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    person_id: Optional[str] = Field(default=None, max_length=64)  # persona relacionada (p. ej. a quién llamar)


async def person_card(person_id: Optional[str]) -> Optional[dict]:
    from bson import ObjectId
    if not person_id or not ObjectId.is_valid(person_id):
        return None
    person = await db.persons.find_one({"_id": ObjectId(person_id)}, {"nombre": 1, "apellido": 1})
    if not person:
        return None
    phone = await db.person_contacts.find_one({"person_id": person_id, "tipo": "telefono"}, {"_id": 0, "valor": 1}, sort=[("es_principal", -1)])
    return {"person_id": person_id, "name": " ".join(filter(None, [person.get("nombre"), person.get("apellido")])), "phone": (phone or {}).get("valor")}


@router.post("", response_model=dict)
async def create_request(payload: RequestInput, current_user: dict = Depends(get_current_user)):
    sender = await sender_profile(current_user.get("user_id"), current_user.get("person_id"))
    doc = {"request_id": str(uuid.uuid4()), "target": payload.target, "title": payload.title.strip(), "detail": (payload.detail or "").strip() or None,
           "priority": payload.priority, "due_date": payload.due_date, "status": "open", "answer": None,
           "person": await person_card(payload.person_id),
           "from_user_id": current_user["user_id"], "from_person_id": sender["person_id"], "from_name": sender["name"], "from_role": sender["role"],
           "created_at": now_utc(), "updated_at": now_utc()}
    await db.leadership_requests.insert_one(dict(doc))
    try:
        from portal_notifications import notify_users
        urgent = "URGENTE · " if payload.priority == "alta" else ""
        await notify_users(await recipients(payload.target), "leadership_request", f"{urgent}Nueva solicitud de {sender['name'] or 'un líder'}",
                           payload.title.strip(), "/mi-dia", {"request_id": doc["request_id"]})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar la solicitud")
    return view(doc)


@router.get("/mine", response_model=dict)
async def my_requests(current_user: dict = Depends(get_current_user)):
    docs = await db.leadership_requests.find({"from_user_id": current_user["user_id"]}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"items": [view(d) for d in docs], "targets": TARGETS}


@router.get("/inbox", response_model=dict)
async def inbox(include_closed: bool = False, current_user: dict = Depends(get_current_user)):
    mine = targets_for(current_user)
    if not mine:
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    query: dict = {"target": {"$in": mine}}
    if not include_closed:
        query["status"] = {"$in": ["open", "in_progress"]}
    docs = await db.leadership_requests.find(query, {"_id": 0}).sort("created_at", -1).to_list(300)
    items = await enrich([view(d) for d in docs], docs)
    items.sort(key=lambda x: (not x["overdue"], x["priority"] != "alta", x["due_date"] or "9999", x["created_at"] or ""))
    return {"items": items}


class AnswerInput(BaseModel):
    status: Literal["in_progress", "done", "declined"]
    answer: Optional[str] = Field(default=None, max_length=2000)


@router.post("/{request_id}/answer", response_model=dict)
async def answer(request_id: str, payload: AnswerInput, current_user: dict = Depends(get_current_user)):
    doc = await db.leadership_requests.find_one({"request_id": request_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    if doc["target"] not in targets_for(current_user):
        raise HTTPException(status_code=403, detail="Esta solicitud no es para ti")
    if payload.status == "declined" and not (payload.answer or "").strip():
        raise HTTPException(status_code=422, detail="Explica por qué no procede")
    now = now_utc()
    await db.leadership_requests.update_one({"request_id": request_id}, {"$set": {
        "status": payload.status, "answer": (payload.answer or "").strip() or doc.get("answer"), "answered_at": now,
        "answered_by_user_id": current_user["user_id"], "answered_by_name": current_user.get("nombre"), "updated_at": now}})
    try:
        from portal_notifications import notify_users
        await notify_users([doc["from_user_id"]], "leadership_request_answer", f"Tu solicitud: {STATUS[payload.status]}",
                           f"«{doc['title']}»" + (f" — {payload.answer.strip()}" if payload.answer else ""), "/solicitudes", {"request_id": request_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar la respuesta")
    return view(await db.leadership_requests.find_one({"request_id": request_id}, {"_id": 0}))


# ------------------------------------------------------------------ «Mi día»
@router.get("/my-day", response_model=dict)
async def my_day(current_user: dict = Depends(get_current_user)):
    """Todo lo que espera una respuesta de la pastora o la coordinación, en un solo lugar."""
    mine = targets_for(current_user)
    if not mine and not is_global_pastoral_authority(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    today = date.today().isoformat()
    open_docs = await db.leadership_requests.find({"target": {"$in": mine}, "status": {"$in": ["open", "in_progress"]}}, {"_id": 0}).to_list(300)
    open_requests = await enrich([view(d) for d in open_docs], open_docs)
    blocks = []

    def block(key, label, count, link, detail=None, urgent=0):
        blocks.append({"key": key, "label": label, "count": count, "urgent": urgent, "link": link, "detail": detail})

    block("requests", "Solicitudes de líderes", len(open_requests), "/mi-dia#solicitudes",
          f"{sum(1 for r in open_requests if r['overdue'])} vencidas · {sum(1 for r in open_requests if r['priority'] == 'alta')} urgentes",
          urgent=sum(1 for r in open_requests if r["overdue"] or r["priority"] == "alta"))
    if is_global_pastoral_authority(current_user):
        pass  # la pastora ve el rendimiento de los reportes, no la bandeja; revisar es trabajo de coordinación
    else:
        forms = await db.cap_form_submissions.count_documents({"status": "submitted"})
        block("forms", "Formularios por revisar", forms, "/formularios?tab=recibidos", "Enviados por líderes y supervisores")
    cells = await db.cells.count_documents({"status": "planned", "created_source": "front_group"})
    block("cells", "Células por aprobar", cells, "/mis-celulas", "Apertura formal (B-01)")
    if is_global_pastoral_authority(current_user):
        to_delete = await db.cells.find({"deletion_request": {"$ne": None}, "deleted": {"$ne": True}}, {"_id": 0, "cell_id": 1, "name": 1}).to_list(20)
        to_delete = [c for c in to_delete if c.get("cell_id")]
        if to_delete:
            block("cell_deletions", "Células que piden eliminar", len(to_delete), f"/celulas/{to_delete[0]['cell_id']}",
                  "Las pidió la coordinación; tú apruebas o rechazas: " + ", ".join(c.get("name") or "—" for c in to_delete[:3]), urgent=len(to_delete))
    try:
        from password_recovery import is_access_admin
        if is_access_admin(current_user):
            pw = await db.password_reset_requests.count_documents({"status": "open"})
            block("passwords", "Contraseñas olvidadas", pw, "/nucleo", "Personas esperando su enlace")
    except Exception:  # noqa: BLE001
        logger.exception("Mi día: contraseñas")
    try:
        # Todas las visitas sin mentor de los últimos 60 días (tengan o no grupo de turno).
        from datetime import timedelta
        from front_group_visitor_duty import HIDDEN_STATUSES
        since = now_utc() - timedelta(days=60)
        query = {"status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True}, "created_at": {"$gte": since},
                 "followup.assigned_person_id": None, "followup.status": {"$nin": ["not_requested", "done", "closed"]}}
        unassigned = await db.visitor_registrations.count_documents(query)
        late = await db.visitor_registrations.count_documents({**query, "created_at": {"$gte": since, "$lt": now_utc() - timedelta(days=2)}})
        block("visits", "Visitas sin mentor", unassigned, "/visitantes-por-dia?sin_mentor=1",
              f"{late} con más de 2 días" if late else "Todas recientes", urgent=late)
    except Exception:  # noqa: BLE001
        logger.exception("Mi día: visitas")
    exams = 0
    try:
        from exams import EXAMS, audience_people, exam_settings
        for exam in EXAMS:
            settings = await exam_settings(exam["exam_id"])
            if settings.get("due_date") and settings["due_date"] < today:
                taken = set(await db.exam_results.distinct("person_id", {"exam_id": exam["exam_id"], "superseded": {"$ne": True}}))
                exams += len(set(await audience_people(exam)) - taken)
        if exams:
            block("exams", "Exámenes sin presentar (vencidos)", exams, "/examenes?tab=resultados", "Para dar seguimiento")
    except Exception:  # noqa: BLE001
        logger.exception("Mi día: exámenes")
    total = sum(b["count"] for b in blocks)
    return {"date": today, "total": total, "blocks": blocks, "requests": sorted(open_requests, key=lambda x: (not x["overdue"], x["priority"] != "alta", x["due_date"] or "9999"))}


async def ensure_indexes() -> None:
    await db.leadership_requests.create_index("request_id", unique=True)
    await db.leadership_requests.create_index([("target", 1), ("status", 1), ("created_at", -1)])
    await db.leadership_requests.create_index([("from_user_id", 1), ("created_at", -1)])
