"""Calendario general de la iglesia (un año eclesiástico entero, editable).

Reglas (pedidas por Coordinación General):
- Solo la pastora y la coordinadora general crean, cambian, aprueban o borran.
- Cada actividad tiene estado: «propuesta» (borrador, nadie recibe avisos), «confirmada»
  (fecha/lugar confirmados, todavía sin anunciar) y «aprobada» (la Junta la aprobó: se anuncia).
- Cada actividad dice a quién le toca (toda la iglesia, ministerios, Puertas, grupos frontales,
  Junta, equipo pastoral, líderes, supervisores, mentores). Al aprobarla, a esas personas les
  llega el aviso y la ven en «Mis próximas actividades»; y los días antes que se escojan
  (por omisión, la noche anterior) les llega un recordatorio a las 7 p. m.
- Reuniones que se repiten (Junta, supervisores, intercesión…) se guardan una vez con su
  frecuencia; si todavía no tienen día, quedan «por definir».
- Las invasiones que ya existen salen solas en el calendario.
"""
import calendar as pycal
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Literal, Optional
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from access_control import CALENDAR_MANAGE, has_capability, is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/calendar", tags=["calendar"])
logger = logging.getLogger(__name__)
STATUSES = ("proposed", "confirmed", "approved", "cancelled", "requested", "pending_pastor", "rejected")
STATUS_LABELS = {"proposed": "Propuesta", "confirmed": "Confirmada", "approved": "Aprobada", "cancelled": "Cancelada",
                 "requested": "Solicitada · la revisa la coordinación general", "pending_pastor": "Pasó el filtro · espera a la pastora", "rejected": "No aprobada"}
CATEGORIES = ("retiro", "invasion", "congreso", "reunion", "capacitacion", "celebracion", "escuela", "aniversario", "cierre", "encuentro", "taller", "otro")
ROLE_GROUPS = {"junta": "Junta Directiva", "pastoral": "Equipo pastoral", "lideres": "Líderes (grupos frontales y ministerios)",
               "supervisores": "Supervisores de Puertas", "mentores": "Mentores de Consolidación", "grupos_frontales": "Grupos frontales (todos sus integrantes)",
               "servidores": "Servidores (todos los integrantes de las Puertas)"}
WEEKDAYS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]


def is_manager(user: dict) -> bool:
    """La pastora, la coordinadora general y quien ellas autoricen (permiso «Administrar: Calendario 360»)."""
    return is_global_pastoral_authority(user) or is_general_coordinator(user) or has_capability(user, CALENDAR_MANAGE)


def require_manager(user: dict) -> None:
    if not is_manager(user):
        raise HTTPException(status_code=403, detail="Solo la pastora, la coordinadora general y quien ellas autoricen cambian el calendario")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


# ------------------------------------------------------------------ modelos
class Audience(BaseModel):
    all_church: bool = False
    ministry_ids: list[str] = Field(default_factory=list, max_length=60)
    door_keys: list[str] = Field(default_factory=list, max_length=12)
    roles: list[str] = Field(default_factory=list, max_length=10)
    cell_ids: list[str] = Field(default_factory=list, max_length=20)
    front_group_ids: list[str] = Field(default_factory=list, max_length=20)


class Recurrence(BaseModel):
    freq: Literal["weekly", "biweekly", "monthly"] = "monthly"
    weekday: Optional[int] = Field(default=None, ge=0, le=6)  # 0 = lunes
    nth: Optional[int] = Field(default=None, ge=1, le=5)      # mensual: 1.er, 2.º… ese día de la semana
    until: Optional[str] = None


class EventInput(BaseModel):
    title: str = Field(min_length=2, max_length=160)
    category: str = "otro"
    status: Literal["proposed", "confirmed", "approved", "cancelled"] = "proposed"
    start_date: Optional[str] = None   # YYYY-MM-DD; vacío = fecha por definir
    end_date: Optional[str] = None
    month_hint: Optional[str] = None   # «2027-03» cuando solo se sabe el mes
    start_time: Optional[str] = Field(default=None, max_length=5)
    end_time: Optional[str] = Field(default=None, max_length=5)
    location: Optional[str] = Field(default=None, max_length=200)
    responsible_person_id: Optional[str] = None
    responsible_name: Optional[str] = Field(default=None, max_length=120)
    description: Optional[str] = Field(default=None, max_length=3000)
    pending: list[str] = Field(default_factory=list, max_length=20)  # cosas por confirmar
    audience: Audience = Field(default_factory=Audience)
    recurrence: Optional[Recurrence] = None
    fixed: bool = False                       # fecha fija: nadie más la puede ocupar sin memorando
    override_memo: Optional[str] = Field(default=None, max_length=3000)  # memorando para usar una fecha ocupada
    remind_days: list[int] = Field(default_factory=lambda: [1], max_length=7)  # cuántos días antes se recuerda (a las 7 p. m.)


def _valid_day(value: Optional[str]) -> Optional[str]:
    if not value:
        return None
    try:
        return date.fromisoformat(value).isoformat()
    except ValueError:
        raise HTTPException(status_code=422, detail="Fecha inválida")


def clean_remind_days(value) -> list[int]:
    """Días antes en que llega el recordatorio (1 = la noche anterior). Vacío = sin recordatorio."""
    return sorted({int(d) for d in (value or []) if isinstance(d, int) and 1 <= d <= 7}, reverse=True)


def clean_input(payload: EventInput) -> dict:
    data = payload.model_dump()
    data["start_date"] = _valid_day(data.get("start_date"))
    data["end_date"] = _valid_day(data.get("end_date")) or data["start_date"]
    if data["start_date"] and data["end_date"] and data["end_date"] < data["start_date"]:
        raise HTTPException(status_code=422, detail="La fecha final es antes de la inicial")
    if data["category"] not in CATEGORIES:
        data["category"] = "otro"
    data["audience"]["roles"] = [r for r in data["audience"]["roles"] if r in ROLE_GROUPS]
    data["pending"] = [p.strip() for p in data["pending"] if p and p.strip()]
    data["remind_days"] = clean_remind_days(data.get("remind_days"))
    data.pop("override_memo", None)
    return data


# ------------------------------------------------------------------ fechas de reuniones que se repiten
def occurrences(rec: dict, start: date, end: date) -> list[date]:
    """Fechas de una reunión que se repite, dentro de [start, end]."""
    if not rec or rec.get("weekday") is None:
        return []
    until = date.fromisoformat(rec["until"]) if rec.get("until") else end
    out: list[date] = []
    if rec["freq"] in ("weekly", "biweekly"):
        step = 7 if rec["freq"] == "weekly" else 14
        day = start + timedelta(days=(rec["weekday"] - start.weekday()) % 7)
        while day <= min(end, until):
            out.append(day)
            day += timedelta(days=step)
        return out
    year, month = start.year, start.month
    while date(year, month, 1) <= min(end, until):
        days = [d for d in range(1, pycal.monthrange(year, month)[1] + 1) if date(year, month, d).weekday() == rec["weekday"]]
        nth = rec.get("nth") or 1
        if len(days) >= nth:
            day = date(year, month, days[nth - 1])
            if start <= day <= min(end, until):
                out.append(day)
        month += 1
        if month > 12:
            year, month = year + 1, 1
    return out


def recurrence_text(rec: Optional[dict]) -> Optional[str]:
    if not rec:
        return None
    if rec.get("weekday") is None:
        return "Se repite · día por definir"
    day = WEEKDAYS[rec["weekday"]]
    if rec["freq"] == "weekly":
        return f"Cada {day}"
    if rec["freq"] == "biweekly":
        return f"Cada dos semanas, el {day}"
    return f"El {['primer', 'segundo', 'tercer', 'cuarto', 'quinto'][(rec.get('nth') or 1) - 1]} {day} de cada mes"


# ------------------------------------------------------------------ a quién le toca
async def audience_person_ids(aud: dict) -> set:
    people: set = set()
    if aud.get("cell_ids"):
        people |= set(await db.cell_memberships.distinct("person_id", {"cell_id": {"$in": aud["cell_ids"]}, "active": True}))
    if aud.get("front_group_ids"):
        people |= set(await db.front_group_assignments.distinct("person_id", {"front_group_id": {"$in": aud["front_group_ids"]}, "active": True}))
    if aud.get("ministry_ids"):
        people |= set(await db.ministry_assignments.distinct("person_id", {"ministry_id": {"$in": aud["ministry_ids"]}, "activo": True}))
    if aud.get("door_keys"):
        people |= set(await db.door_assignments.distinct("person_id", {"door_key": {"$in": aud["door_keys"]}, "active": True}))
    roles = set(aud.get("roles") or [])
    if "junta" in roles:
        people |= set(await db.board_memberships.distinct("person_id", {"active": True}))
    if "servidores" in roles:
        people |= set(await db.door_assignments.distinct("person_id", {"active": True}))
    if "supervisores" in roles:
        people |= set(await db.door_assignments.distinct("person_id", {"active": True, "role": "supervisor"}))
    if "mentores" in roles:
        people |= set(await db.mentor_badges.distinct("person_id", {"active": True}))
    if "grupos_frontales" in roles:
        people |= set(await db.front_group_assignments.distinct("person_id", {"active": True}))
    if "lideres" in roles:
        people |= set(await db.front_group_assignments.distinct("person_id", {"active": True, "role": {"$in": ["leader", "co_leader"]}}))
        from ministries import leadership_role_ids
        people |= set(await db.ministry_assignments.distinct("person_id", {"activo": True, "role_id": {"$in": await leadership_role_ids()}}))
    if "pastoral" in roles:
        async for u in db.users.find({"is_active": {"$ne": False}, "person_id": {"$nin": [None, ""]}}, {"_id": 0, "person_id": 1, "rol": 1, "role": 1, "access_level": 1}):
            if is_global_pastoral_authority(u):
                people.add(u["person_id"])
    return {p for p in people if p}


async def audience_text(aud: dict) -> str:
    parts = []
    if aud.get("all_church"):
        parts.append("Toda la iglesia")
    if aud.get("ministry_ids"):
        names = [m["nombre"] async for m in db.ministry_catalog.find({"_id": {"$in": aud["ministry_ids"]}}, {"nombre": 1})]
        parts += names
    if aud.get("door_keys"):
        doors = [f"Puerta {d.get('number')}" async for d in db.door_catalog.find({"door_key": {"$in": aud["door_keys"]}}, {"_id": 0, "number": 1})]
        parts += doors
    if aud.get("cell_ids"):
        parts += [f"Célula {c.get('name')}" async for c in db.cells.find({"cell_id": {"$in": aud["cell_ids"]}}, {"_id": 0, "name": 1})]
    if aud.get("front_group_ids"):
        parts += [f"Grupo frontal {g.get('name')}" async for g in db.front_groups.find({"front_group_id": {"$in": aud["front_group_ids"]}}, {"_id": 0, "name": 1})]
    parts += [ROLE_GROUPS[r] for r in aud.get("roles") or [] if r in ROLE_GROUPS]
    return ", ".join(parts) or "Sin destinatarios todavía"


async def concerns_me(event: dict, user: dict, cache: dict) -> bool:
    aud = event.get("audience") or {}
    if aud.get("all_church"):
        return True
    person_id = user.get("person_id")
    if not person_id:
        return False
    key = event["event_id"]
    if key not in cache:
        cache[key] = await audience_person_ids(aud)
    return person_id in cache[key]


def view(event: dict, extra: Optional[dict] = None) -> dict:
    out = {k: v for k, v in event.items() if k not in ("_id", "history", "notified_person_ids")}
    out["status_label"] = STATUS_LABELS.get(event.get("status"), event.get("status"))
    out["recurrence_text"] = recurrence_text(event.get("recurrence"))
    out["tbd"] = not event.get("start_date") and not (event.get("recurrence") or {}).get("weekday") is not None
    for k in ("created_at", "updated_at", "approved_at"):
        if isinstance(out.get(k), datetime):
            out[k] = out[k].isoformat()
    if extra:
        out.update(extra)
    return out


# ------------------------------------------------------------------ lectura
@router.get("")
async def list_calendar(year_from: str = Query("2026-12-01"), year_to: str = Query("2027-12-31"), current_user: dict = Depends(get_current_user)):
    """Todo el calendario entre dos fechas. La pastora y la coordinadora ven también lo propuesto;
    los demás ven solo lo aprobado que les toca (o que es para toda la iglesia)."""
    start, end = date.fromisoformat(year_from), date.fromisoformat(year_to)
    manager = is_manager(current_user)
    cache: dict = {}
    events, tbd, recurring = [], [], []
    async for ev in db.calendar_events.find({"deleted": {"$ne": True}, "status": {"$nin": ["requested", "pending_pastor", "rejected"]}, "request_type": {"$ne": "cell_schedule"}}, {"_id": 0}):
        if not manager and (ev.get("status") != "approved" or not await concerns_me(ev, current_user, cache)):
            continue
        text = await audience_text(ev.get("audience") or {})
        if ev.get("recurrence"):
            recurring.append(view(ev, {"audience_text": text}))
            for day in occurrences(ev["recurrence"], start, end):
                events.append(view(ev, {"audience_text": text, "start_date": day.isoformat(), "end_date": day.isoformat(), "occurrence": True}))
            continue
        if not ev.get("start_date"):
            tbd.append(view(ev, {"audience_text": text}))
            continue
        if ev["start_date"] <= end.isoformat() and (ev.get("end_date") or ev["start_date"]) >= start.isoformat():
            events.append(view(ev, {"audience_text": text}))
    # Las invasiones que ya existen salen solas.
    async for camp in db.outreach_campaigns.find({"start_date": {"$lte": end.isoformat()}, "status": {"$nin": ["cancelled", "archived"]}},
                                                 {"_id": 0, "campaign_id": 1, "name": 1, "start_date": 1, "end_date": 1, "location": 1}):
        if (camp.get("end_date") or camp["start_date"]) >= start.isoformat():
            events.append({"event_id": f"inv-{camp['campaign_id']}", "title": camp.get("name") or "Invasión", "category": "invasion", "status": "approved",
                           "status_label": "Invasión programada", "start_date": camp["start_date"], "end_date": camp.get("end_date") or camp["start_date"],
                           "location": camp.get("location"), "audience_text": "Participantes de la invasión", "link": f"/invasiones/{camp['campaign_id']}", "readonly": True})
    events.sort(key=lambda e: (e["start_date"], e.get("start_time") or ""))
    tbd.sort(key=lambda e: (e.get("month_hint") or "9999", e["title"]))
    meta = await db.calendar_meta.find_one({"_id": "board_decisions"}, {"_id": 0}) if manager else None
    return {"events": events, "tbd": tbd, "recurring": recurring, "can_manage": manager, "board_decisions": (meta or {}).get("items", []),
            "options": await options() if manager else None}


async def options() -> dict:
    return {"categories": list(CATEGORIES), "roles": [{"id": k, "name": v} for k, v in ROLE_GROUPS.items()],
            "ministries": [{"id": m["_id"], "name": m["nombre"]} async for m in db.ministry_catalog.find({"activo": True}, {"nombre": 1}).sort("nombre", 1)],
            "doors": [{"id": d["door_key"], "name": f"Puerta {d.get('number')} · {d.get('name')}"} async for d in db.door_catalog.find({"active": True}, {"_id": 0, "door_key": 1, "number": 1, "name": 1}).sort("number", 1)],
            "statuses": [{"id": k, "name": v} for k, v in STATUS_LABELS.items()]}


@router.get("/mine")
async def my_upcoming(current_user: dict = Depends(get_current_user)):
    """«Mis próximas actividades» (las aprobadas que me tocan, próximos 45 días)."""
    today = date.today()
    # Se mira como persona (no como administradora): solo lo aprobado que le toca.
    viewer = {**current_user, "rol": "_viewer", "role": "_viewer", "access_level": "_viewer", "capabilities": []}
    data = await list_calendar(today.isoformat(), (today + timedelta(days=45)).isoformat(), viewer)
    return {"items": [e for e in data["events"] if e.get("status") == "approved"][:8]}


# ------------------------------------------------------------------ fechas ocupadas (células, invasiones y actividades fijas)
DAY_NAMES = {"lunes": 0, "martes": 1, "miércoles": 2, "miercoles": 2, "jueves": 3, "viernes": 4, "sábado": 5, "sabado": 5, "domingo": 6}


def _minutes(hhmm: Optional[str]) -> Optional[int]:
    try:
        h, m = (hhmm or "").split(":")
        return int(h) * 60 + int(m)
    except ValueError:
        return None


def _clash_time(a: Optional[str], b: Optional[str]) -> bool:
    """Sin hora = todo el día (choca). Con horas: chocan si están a menos de 3 horas."""
    ma, mb = _minutes(a), _minutes(b)
    return ma is None or mb is None or abs(ma - mb) < 180


def candidate_days(data: dict) -> list[date]:
    rec = data.get("recurrence")
    if rec:
        if rec.get("weekday") is None:
            return []
        start = date.today()
        return occurrences(rec, start, start + timedelta(days=365))[:26]
    if not data.get("start_date"):
        return []
    start, end = date.fromisoformat(data["start_date"]), date.fromisoformat(data.get("end_date") or data["start_date"])
    return [start + timedelta(days=i) for i in range(min((end - start).days, 30) + 1)]


async def find_conflicts(data: dict, exclude_id: Optional[str] = None) -> dict:
    """Qué cosas fijas choca esta actividad y a cuánta gente/actividades impactaría."""
    days = candidate_days(data)
    if not days:
        return {"conflicts": [], "people": 0}
    aud = data.get("audience") or {}
    everyone = bool(aud.get("all_church"))
    people = set() if everyone else await audience_person_ids(aud)
    weekdays = {d.weekday() for d in days}
    conflicts: list[dict] = []
    affected: set = set()
    # 1) Reuniones de célula (fijas por su día de la semana).
    async for cell in db.cells.find({"status": {"$nin": ["closed", "deleted", "archived"]}, "meeting_day": {"$nin": [None, ""]}},
                                    {"_id": 0, "cell_id": 1, "name": 1, "meeting_day": 1, "meeting_time": 1}):
        wd = DAY_NAMES.get(str(cell["meeting_day"]).strip().lower())
        if wd is None or wd not in weekdays or not _clash_time(data.get("start_time"), cell.get("meeting_time")):
            continue
        members = set(await db.cell_memberships.distinct("person_id", {"cell_id": cell["cell_id"], "active": True}))
        hit = members if everyone else members & people
        if not hit:
            continue
        affected |= hit
        conflicts.append({"kind": "celula", "title": f"Célula {cell.get('name') or ''}".strip(), "when": f"{cell['meeting_day']} {cell.get('meeting_time') or ''}".strip(), "people": len(hit)})
    # 2) Invasiones (toda la iglesia).
    first, last = min(days).isoformat(), max(days).isoformat()
    async for camp in db.outreach_campaigns.find({"start_date": {"$lte": last}, "status": {"$nin": ["cancelled", "archived"]}},
                                                 {"_id": 0, "name": 1, "start_date": 1, "end_date": 1}):
        if (camp.get("end_date") or camp["start_date"]) >= first and any(camp["start_date"] <= d.isoformat() <= (camp.get("end_date") or camp["start_date"]) for d in days):
            conflicts.append({"kind": "invasion", "title": camp.get("name") or "Invasión", "when": f"{camp['start_date']} al {camp.get('end_date') or camp['start_date']}", "people": None})
    # 3) Actividades marcadas como fijas.
    day_set = {d.isoformat() for d in days}
    async for ev in db.calendar_events.find({"deleted": {"$ne": True}, "fixed": True, "status": {"$ne": "cancelled"}, "event_id": {"$ne": exclude_id}}, {"_id": 0}):
        ev_days = {d.isoformat() for d in candidate_days(ev)}
        if not (ev_days & day_set) or not _clash_time(data.get("start_time"), ev.get("start_time")):
            continue
        other = ev.get("audience") or {}
        if not (everyone or other.get("all_church")):
            hit = people & await audience_person_ids(other)
            if not hit:
                continue
            affected |= hit
        conflicts.append({"kind": "fija", "title": ev["title"], "when": recurrence_text(ev.get("recurrence")) or ev.get("start_date"), "people": None})
    return {"conflicts": conflicts, "people": len(affected)}


def can_unlock(user: dict) -> bool:
    """Usar una fecha ocupada es de fuerza mayor: solo la coordinadora general (o la pastora), con memorando."""
    return is_general_coordinator(user) or is_global_pastoral_authority(user)


async def guard_conflicts(data: dict, payload: "EventInput", user: dict, exclude_id: Optional[str] = None) -> Optional[dict]:
    if data.get("status") == "cancelled":
        return None
    found = await find_conflicts(data, exclude_id)
    if not found["conflicts"]:
        return None
    memo = (payload.override_memo or "").strip()
    if not memo:
        raise HTTPException(status_code=409, detail={"message": "Esa fecha está ocupada por algo fijo. Para usarla hace falta un memorando de la coordinación general.", **found})
    if not can_unlock(user):
        raise HTTPException(status_code=403, detail="Solo la coordinadora general (o la pastora) puede desbloquear una fecha ocupada")
    if len(memo) < 20:
        raise HTTPException(status_code=422, detail="Escribe el memorando completo: por qué es de fuerza mayor y qué se hará con lo que se afecta")
    return {"at": now_utc(), "by": user.get("nombre"), "memo": memo, "conflicts": found["conflicts"], "people": found["people"]}


class CheckInput(EventInput):
    event_id: Optional[str] = None


@router.post("/check")
async def check_conflicts(payload: CheckInput, current_user: dict = Depends(get_current_user)):
    """Para el formulario (de quien administra o de quien solicita): avisa si la fecha está ocupada y cuánto impacta."""
    data = clean_input(payload)
    return {**await find_conflicts(data, payload.event_id), "can_unlock": can_unlock(current_user)}


@router.get("/cells-week")
async def cells_week(current_user: dict = Depends(get_current_user)):
    """Días fijos de las células (para verlos en el calendario)."""
    out: dict = {}
    async for cell in db.cells.find({"status": {"$nin": ["closed", "deleted", "archived"]}, "meeting_day": {"$nin": [None, ""]}}, {"_id": 0, "name": 1, "meeting_day": 1, "meeting_time": 1}):
        wd = DAY_NAMES.get(str(cell["meeting_day"]).strip().lower())
        if wd is not None:
            out.setdefault(wd, []).append({"name": cell.get("name"), "time": cell.get("meeting_time")})
    return {"by_weekday": out}


# ------------------------------------------------------------------ escritura
async def notify_audience(event: dict, title: str, message: str) -> int:
    from portal_notifications import notify_persons, notify_users
    link = "/calendario"
    aud = event.get("audience") or {}
    try:
        if aud.get("all_church"):
            users = [str(u["_id"]) async for u in db.users.find({"is_active": {"$ne": False}}, {"_id": 1})]
            await notify_users(users, "calendar_event", title, message, link=link, ref={"event_id": event["event_id"]})
            return len(users)
        people = list(await audience_person_ids(aud))
        if people:
            await notify_persons(people, "calendar_event", title, message, link=link, ref={"event_id": event["event_id"]})
        return len(people)
    except Exception:  # noqa: BLE001
        logger.exception("calendario: aviso")
        return 0


def when_text(ev: dict) -> str:
    if ev.get("recurrence"):
        return recurrence_text(ev["recurrence"]) or ""
    if not ev.get("start_date"):
        return "fecha por definir"
    d = date.fromisoformat(ev["start_date"])
    text = f"{WEEKDAYS[d.weekday()]} {d.day}/{d.month}/{d.year}"
    if ev.get("end_date") and ev["end_date"] != ev["start_date"]:
        e = date.fromisoformat(ev["end_date"])
        text += f" al {WEEKDAYS[e.weekday()]} {e.day}/{e.month}"
    if ev.get("start_time"):
        text += f", {ev['start_time']}"
    return text


@router.post("")
async def create_event(payload: EventInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    data = clean_input(payload)
    override = await guard_conflicts(data, payload, current_user)
    if override:
        data["overrides"] = [override]
    event = {"event_id": str(uuid4()), **data, "created_by": current_user["user_id"], "created_at": now_utc(), "updated_at": now_utc(),
             "history": [{"at": now_utc(), "by": current_user.get("nombre"), "what": "Creó la actividad"}]}
    await db.calendar_events.insert_one(event)
    if event["status"] == "approved":
        await notify_audience(event, f"Nueva actividad: {event['title']}", f"{when_text(event)}{' · ' + event['location'] if event.get('location') else ''}")
        await db.calendar_events.update_one({"event_id": event["event_id"]}, {"$set": {"approved_at": now_utc()}})
    return view(event)


@router.put("/{event_id}")
async def update_event(event_id: str, payload: EventInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    old = await db.calendar_events.find_one({"event_id": event_id, "deleted": {"$ne": True}}, {"_id": 0})
    if not old:
        raise HTTPException(status_code=404, detail="Actividad no encontrada")
    data = clean_input(payload)
    moved = any(data.get(k) != old.get(k) for k in ("start_date", "end_date", "start_time", "recurrence", "audience")) or (data.get("status") != old.get("status") and old.get("status") == "cancelled")
    override = await guard_conflicts(data, payload, current_user, event_id) if moved else None
    if override:
        data["overrides"] = (old.get("overrides") or []) + [override]
    changes = [k for k in ("title", "start_date", "end_date", "start_time", "location", "status") if data.get(k) != old.get(k)]
    await db.calendar_events.update_one({"event_id": event_id}, {"$set": {**data, "updated_at": now_utc()},
                                                                 "$push": {"history": {"at": now_utc(), "by": current_user.get("nombre"), "what": "Cambió " + ", ".join(changes) if changes else "Guardó"}}})
    new = {**old, **data}
    if data["status"] == "approved" and old.get("status") != "approved":
        await notify_audience(new, f"Actividad aprobada: {new['title']}", f"{when_text(new)}{' · ' + new['location'] if new.get('location') else ''}")
        await db.calendar_events.update_one({"event_id": event_id}, {"$set": {"approved_at": now_utc()}})
    elif old.get("status") == "approved" and data["status"] == "cancelled":
        await notify_audience(new, f"Se canceló: {new['title']}", f"La actividad del {when_text(old)} quedó cancelada.")
    elif old.get("status") == "approved" and data["status"] == "approved" and any(k in changes for k in ("start_date", "end_date", "start_time", "location")):
        await notify_audience(new, f"Cambio en: {new['title']}", f"Ahora es {when_text(new)}{' · ' + new['location'] if new.get('location') else ''}.")
    return view(new)


@router.delete("/{event_id}")
async def delete_event(event_id: str, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    result = await db.calendar_events.update_one({"event_id": event_id}, {"$set": {"deleted": True, "updated_at": now_utc()}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Actividad no encontrada")
    return {"ok": True}


class DecisionsInput(BaseModel):
    items: list[dict] = Field(default_factory=list, max_length=30)


@router.put("/meta/board-decisions")
async def set_decisions(payload: DecisionsInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    items = [{"text": str(i.get("text") or "")[:300], "done": bool(i.get("done"))} for i in payload.items if i.get("text")]
    await db.calendar_meta.update_one({"_id": "board_decisions"}, {"$set": {"items": items, "updated_at": now_utc()}}, upsert=True)
    return {"items": items}


# ------------------------------------------------------------------ recordatorios antes de la actividad
REMIND_HOUR = 19  # 7 p. m., hora de Nueva York


def time_text(hhmm: Optional[str]) -> str:
    if not hhmm or ":" not in hhmm:
        return ""
    h, m = (int(x) for x in hhmm.split(":")[:2])
    return f"{(h % 12) or 12}:{m:02d} {'a. m.' if h < 12 else 'p. m.'}"


def reminder_text(ev: dict, day: date, days_before: int) -> tuple[str, str]:
    if days_before == 1:
        title = f"Mañana: {ev['title']}"
    else:
        title = f"El {WEEKDAYS[day.weekday()]} {day.day}: {ev['title']}"
    bits = [b for b in (time_text(ev.get("start_time")), ev.get("location")) if b]
    return title, " · ".join(bits) or "Te esperamos."


async def send_reminders(today: Optional[date] = None) -> int:
    """Manda los recordatorios que tocan hoy: a cada actividad aprobada, los días antes que se escogieron.
    Le llega solo a quienes les toca la actividad (toda la iglesia, la Junta, un grupo frontal…)."""
    from zoneinfo import ZoneInfo
    today = today or datetime.now(ZoneInfo("America/New_York")).date()
    sent = 0
    async for ev in db.calendar_events.find({"deleted": {"$ne": True}, "status": "approved"}, {"_id": 0}):
        remind = clean_remind_days(ev.get("remind_days", [1]))
        if not remind:
            continue
        horizon = today + timedelta(days=max(remind))
        if ev.get("recurrence"):
            days = occurrences(ev["recurrence"], today + timedelta(days=1), horizon)
        else:
            try:
                days = [date.fromisoformat(ev["start_date"])] if ev.get("start_date") else []
            except ValueError:
                days = []
        for day in days:
            before = (day - today).days
            if before not in remind:
                continue
            marker = f"{ev['event_id']}:{day.isoformat()}:{before}"
            if await db.calendar_reminders.find_one({"_id": marker}):
                continue
            await db.calendar_reminders.insert_one({"_id": marker, "at": now_utc()})
            title, message = reminder_text(ev, day, before)
            sent += await notify_audience(ev, title, message)
    return sent


async def remind_tomorrow() -> int:  # nombre viejo, por si algo lo llama
    return await send_reminders()


async def reminder_loop() -> None:
    import asyncio
    from zoneinfo import ZoneInfo
    while True:
        try:
            if datetime.now(ZoneInfo("America/New_York")).hour >= REMIND_HOUR:
                await send_reminders()
        except Exception:  # noqa: BLE001
            logger.exception("calendario: recordatorios")
        await asyncio.sleep(15 * 60)


# ------------------------------------------------------------------ borrador 2027 (se carga una sola vez)
def _ev(title, category, start=None, end=None, month=None, pending=(), desc=None, roles=(), all_church=False, time=None, ministry_names=()):
    return {"title": title, "category": category, "start_date": start, "end_date": end or start, "month_hint": month, "start_time": time,
            "description": desc, "pending": list(pending), "status": "proposed", "_ministry_names": list(ministry_names),
            "audience": {"all_church": all_church, "ministry_ids": [], "door_keys": [], "roles": list(roles)}}


DRAFT_2027 = [
    _ev("Capacitación en consejería matrimonial", "capacitacion", month="2027-01", roles=["pastoral"],
        desc="Prioridad inmediata, antes del nuevo año eclesiástico. Para el equipo pastoral, por la necesidad actual. Atender en privado las solicitudes ya recibidas sin esperar al taller.",
        pending=["Confirmar fecha", "Facilitación", "Forma de atender en privado"]),
    _ev("Retiro del grupo frontal: Primero con Cristo", "retiro", "2027-01-09", roles=["grupos_frontales"], pending=["Confirmar disponibilidad", "Lugar"]),
    _ev("Apertura de la Escuela El Alfarero", "escuela", "2027-01-16", all_church=True, pending=["Hora", "Lugar", "Responsables"]),
    _ev("Primer retiro juvenil: Identidad en Cristo (liberación y sanidad interior)", "retiro", "2027-01-30", ministry_names=["Jóvenes", "Jovenes", "Juventud"],
        pending=["Confirmar el sábado con el equipo de Jóvenes", "Definir el acompañamiento posterior"]),
    _ev("Congreso de mujeres", "congreso", month="2027-02", ministry_names=["Mujeres", "Damas"], desc="Un día, aproximadamente seis horas.", pending=["Fecha"]),
    _ev("Cierre del año fiscal vigente", "cierre", "2027-02-28", roles=["junta", "pastoral"], desc="Reservar tiempo para completar los informes."),
    _ev("Inicio del nuevo año eclesiástico", "celebracion", "2027-03-01", all_church=True),
    _ev("Aniversario de la iglesia", "aniversario", "2027-03-10", all_church=True, desc="10 de marzo, fecha histórica.", pending=["Fecha de la celebración"]),
    _ev("Primera invasión evangelística (una semana)", "invasion", month="2027-03", all_church=True,
        desc="Incluir preparación, salida y visitas de seguimiento.", pending=["Fecha"]),
    _ev("Retiro del ministerio de adoración (3 días)", "retiro", "2027-04-02", "2027-04-04", ministry_names=["Adoración", "Alabanza", "Alabanza y Adoración"],
        pending=["Horarios", "Lugar"]),
    _ev("Preparar el segundo calendario eclesiástico (sept. 2027 – feb. 2028)", "reunion", month="2027-04", roles=["junta", "pastoral"],
        desc="Después del retiro de adoración. Ubicar tres invasiones en el segundo semestre y el congreso de líderes (tentativo octubre o noviembre de 2027)."),
    _ev("Seguimiento y preparación para la invasión", "invasion", month="2027-05", roles=["lideres"], desc="Mayo y junio."),
    _ev("Segunda invasión evangelística (una semana)", "invasion", month="2027-07", all_church=True,
        desc="Con visitas de seguimiento. Marzo y julio son las únicas invasiones del primer semestre.", pending=["Fecha"]),
    _ev("Primera celebración de células (cierre del semestre)", "celebracion", month="2027-08", all_church=True,
        desc="Se propone para la segunda mitad de agosto. El espacio propio queda pequeño: se considerará pedir prestada la Iglesia de Westerville.",
        pending=["Fecha", "Duración", "Lugar (consultar a la Iglesia de Westerville)"]),
    _ev("Encuentro de Hombres", "encuentro", month="2027-03", ministry_names=["Hombres", "Caballeros"], desc="Posible en el primer trimestre eclesiástico (marzo a mayo).", pending=["Formato", "Fecha"]),
    _ev("Cuidar como Cristo (retiro-taller)", "taller", roles=["grupos_frontales", "pastoral"], desc="Para el grupo frontal y el equipo pastoral, con prácticas según las responsabilidades de cada grupo.", pending=["Fecha", "Lugar"]),
    _ev("Escuchar antes de corregir: taller para padres y adolescentes", "taller", all_church=True, desc="Un día.", pending=["Fecha"]),
    _ev("Generación 318 · Hijos de la casa, llamados a servir (segundo retiro juvenil)", "retiro", ministry_names=["Jóvenes", "Jovenes", "Juventud"], pending=["Lugar", "Día"]),
    _ev("Retiro de nuevos creyentes", "retiro", roles=["mentores"], desc="Definir cuántos y cuándo, según el seguimiento de las personas nuevas y la capacidad del equipo.", pending=["Cantidad", "Fechas"]),
]

# Reuniones que se repiten: el borrador no dice el día; quedan «por definir» hasta que la coordinadora lo ponga.
RECURRING = [
    ("Reunión de la Junta Directiva", ["junta"]), ("Reunión de supervisores de grupo frontal", ["lideres"]), ("Reunión del equipo pastoral", ["pastoral"]),
    ("Reunión de intercesión", []), ("Reunión de oración", []), ("Reunión de líderes y mentores", ["lideres", "mentores"]),
    ("Reunión de capacitación", ["lideres"]), ("Reunión de los equipos de Puertas (CAP)", ["supervisores"]),
    ("Reunión de cada grupo frontal", ["grupos_frontales"]), ("Reunión de cada ministerio", []),
]

BOARD_DECISIONS = [
    "Confirmar las fechas propuestas y revisar que retiros, invasiones y actividades de cierre no se superpongan.",
    "Nombrar a una persona responsable por actividad y confirmar lugar, duración y recursos necesarios.",
    "Acordar quién consulta la disponibilidad del espacio para la celebración de células y cuándo informa a la Junta.",
    "Dejar por escrito las fechas aprobadas y los asuntos pendientes antes de anunciar el calendario.",
]


async def seed_draft_2027() -> None:
    if await db.calendar_meta.find_one({"_id": "seed_2027"}):
        return
    ministries = {m["nombre"].strip().lower(): m["_id"] async for m in db.ministry_catalog.find({"activo": True}, {"nombre": 1})}
    now = now_utc()
    docs = []
    for item in DRAFT_2027:
        ev = {k: v for k, v in item.items() if k != "_ministry_names"}
        ids = [ministries[n.lower()] for n in item["_ministry_names"] if n.lower() in ministries]
        ev["audience"] = {**ev["audience"], "ministry_ids": ids[:1]}
        if item["_ministry_names"] and not ids:
            ev["pending"] = ev["pending"] + [f"Escoger el ministerio ({item['_ministry_names'][0]}) a quien le toca"]
        # Aprobado oficialmente por la Junta: lo que ya tiene fecha queda «aprobado»; lo demás queda por ubicar.
        ev["status"] = "approved" if ev.get("start_date") else "proposed"
        docs.append({"event_id": str(uuid4()), **ev, "location": None, "end_time": None, "responsible_person_id": None, "responsible_name": None,
                     "recurrence": None, "source": "borrador_2027", "created_at": now, "updated_at": now, "history": [{"at": now, "by": "Sistema", "what": "Cargado del borrador 2027"}]})
    for title, roles in RECURRING:
        docs.append({"event_id": str(uuid4()), "title": title, "category": "reunion", "status": "proposed", "start_date": None, "end_date": None, "month_hint": None,
                     "start_time": None, "end_time": None, "location": None, "responsible_person_id": None, "responsible_name": None, "description": None,
                     "pending": ["Día y frecuencia"], "audience": {"all_church": False, "ministry_ids": [], "door_keys": [], "roles": roles},
                     # Supervisores: cada quince días (lo dijo Coordinación General); las demás, a definir.
                     "recurrence": {"freq": "biweekly" if "supervisores" in title.lower() else "monthly", "weekday": None, "nth": 1, "until": None}, "source": "borrador_2027", "created_at": now, "updated_at": now,
                     "history": [{"at": now, "by": "Sistema", "what": "Reunión por definir"}]})
    if docs:
        await db.calendar_events.insert_many(docs)
    await db.calendar_meta.update_one({"_id": "board_decisions"}, {"$setOnInsert": {"items": [{"text": t, "done": t.startswith("Confirmar") or t.startswith("Dejar")} for t in BOARD_DECISIONS]}}, upsert=True)
    await db.calendar_meta.insert_one({"_id": "seed_2027", "at": now})



# ------------------------------------------------------------------ solicitudes: toda actividad pasa por el calendario
# Cualquiera (un líder de célula, un ministerio…) pide su actividad aquí. Primero la filtra la
# coordinadora general; la última palabra es de la pastora. Nada se anuncia hasta que se aprueba.
class RequestInput(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    category: str = "otro"
    start_date: str
    end_date: Optional[str] = None
    start_time: Optional[str] = Field(default=None, max_length=5)
    location: Optional[str] = Field(default=None, max_length=200)
    description: Optional[str] = Field(default=None, max_length=2000)
    audience: Audience = Field(default_factory=Audience)


def is_filter(user: dict) -> bool:
    """Primera instancia: la coordinadora general (o quien ellas autoricen para el calendario)."""
    return is_general_coordinator(user) or has_capability(user, CALENDAR_MANAGE) or is_global_pastoral_authority(user)


async def user_ids_where(check) -> list[str]:
    out = []
    async for u in db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1}):
        try:
            if check(u):
                out.append(str(u["_id"]))
        except Exception:  # noqa: BLE001
            continue
    return out


async def notify_ids(user_ids: list, title: str, message: str, event_id: str) -> None:
    try:
        from portal_notifications import notify_users
        if user_ids:
            await notify_users(user_ids, "calendar_request", title, message, link="/calendario?tab=solicitudes", ref={"event_id": event_id})
    except Exception:  # noqa: BLE001
        logger.exception("calendario: aviso de solicitud")


@router.get("/request-options")
async def request_options(current_user: dict = Depends(get_current_user)):
    """A quién puede invitar quien pide: sus células, sus grupos frontales y sus ministerios."""
    pid = current_user.get("person_id")
    cell_ids = list(set(await db.cell_memberships.distinct("cell_id", {"person_id": pid, "active": True})) |
                    set(await db.cell_role_assignments.distinct("cell_id", {"person_id": pid, "active": True}))) if pid else []
    group_ids = await db.front_group_assignments.distinct("front_group_id", {"person_id": pid, "active": True}) if pid else []
    ministry_ids = await db.ministry_assignments.distinct("ministry_id", {"person_id": pid, "activo": True}) if pid else []
    return {"cells": [{"id": c["cell_id"], "name": c.get("name")} async for c in db.cells.find({"cell_id": {"$in": cell_ids}}, {"_id": 0, "cell_id": 1, "name": 1})],
            "front_groups": [{"id": g["front_group_id"], "name": g.get("name")} async for g in db.front_groups.find({"front_group_id": {"$in": group_ids}}, {"_id": 0, "front_group_id": 1, "name": 1})],
            "ministries": [{"id": m["_id"], "name": m["nombre"]} async for m in db.ministry_catalog.find({"_id": {"$in": ministry_ids}, "activo": True}, {"nombre": 1})],
            "categories": list(CATEGORIES)}


@router.post("/requests")
async def create_request(payload: RequestInput, current_user: dict = Depends(get_current_user)):
    data = payload.model_dump()
    data["start_date"] = _valid_day(data["start_date"])
    data["end_date"] = _valid_day(data.get("end_date")) or data["start_date"]
    if data["category"] not in CATEGORIES:
        data["category"] = "otro"
    found = await find_conflicts(data)
    now = now_utc()
    event = {"event_id": str(uuid4()), **data, "status": "requested", "month_hint": None, "end_time": None, "responsible_person_id": current_user.get("person_id"),
             "responsible_name": current_user.get("nombre"), "pending": [], "recurrence": None, "fixed": False,
             "requested_by_user_id": current_user["user_id"], "requested_by_name": current_user.get("nombre"), "request_conflicts": found,
             "created_at": now, "updated_at": now, "history": [{"at": now, "by": current_user.get("nombre"), "what": "Solicitó la actividad"}]}
    await db.calendar_events.insert_one(event)
    await notify_ids(await user_ids_where(lambda u: is_general_coordinator(u) or has_capability(u, CALENDAR_MANAGE)),
                     "Nueva solicitud de actividad", f"{current_user.get('nombre') or 'Alguien'} pide «{event['title']}» para el {when_text(event)}" +
                     (" · choca con fechas ocupadas" if found["conflicts"] else ""), event["event_id"])
    return {**view(event, {"audience_text": await audience_text(event["audience"])}), "conflicts": found}


@router.get("/requests")
async def list_requests(current_user: dict = Depends(get_current_user)):
    """Las mías (cualquiera) y, para quien filtra o aprueba, las que esperan."""
    mine = [view(e, {"audience_text": await audience_text(e.get("audience") or {})})
            async for e in db.calendar_events.find({"requested_by_user_id": current_user["user_id"], "deleted": {"$ne": True}}, {"_id": 0}).sort("created_at", -1).limit(50)]
    waiting = []
    if is_filter(current_user) or is_global_pastoral_authority(current_user):
        states = ["requested", "pending_pastor"]
        waiting = [view(e, {"audience_text": await audience_text(e.get("audience") or {})})
                   async for e in db.calendar_events.find({"status": {"$in": states}, "deleted": {"$ne": True}}, {"_id": 0}).sort("start_date", 1)]
    return {"mine": mine, "waiting": waiting, "is_filter": is_filter(current_user), "is_pastor": is_global_pastoral_authority(current_user),
            "can_unlock": can_unlock(current_user)}


class ReviewInput(BaseModel):
    action: Literal["forward", "approve", "reject"]
    note: Optional[str] = Field(default=None, max_length=1000)
    memo: Optional[str] = Field(default=None, max_length=3000)


@router.post("/requests/{event_id}/review")
async def review_request(event_id: str, payload: ReviewInput, current_user: dict = Depends(get_current_user)):
    ev = await db.calendar_events.find_one({"event_id": event_id, "deleted": {"$ne": True}}, {"_id": 0})
    if not ev or ev.get("status") not in ("requested", "pending_pastor"):
        raise HTTPException(status_code=404, detail="Esa solicitud ya no está esperando")
    pastor = is_global_pastoral_authority(current_user)
    now = now_utc()
    if payload.action == "reject":
        if not (pastor or (ev["status"] == "requested" and is_filter(current_user))):
            raise HTTPException(status_code=403, detail="No te toca decidir esta solicitud")
        await db.calendar_events.update_one({"event_id": event_id}, {"$set": {"status": "rejected", "decision_note": payload.note, "updated_at": now},
                                                                     "$push": {"history": {"at": now, "by": current_user.get("nombre"), "what": f"No aprobó: {payload.note or ''}"}}})
        await notify_ids([ev["requested_by_user_id"]], "Tu actividad no fue aprobada", f"«{ev['title']}»" + (f": {payload.note}" if payload.note else ""), event_id)
        return {"ok": True}
    found = await find_conflicts(ev, event_id)
    override = None
    if found["conflicts"]:
        memo = (payload.memo or "").strip()
        if not can_unlock(current_user) or len(memo) < 20:
            raise HTTPException(status_code=409, detail={"message": "La fecha está ocupada. Solo se puede seguir con un memorando completo de la coordinación general.", **found})
        override = {"at": now, "by": current_user.get("nombre"), "memo": memo, "conflicts": found["conflicts"], "people": found["people"]}
    if payload.action == "forward":
        if not is_filter(current_user) or ev["status"] != "requested":
            raise HTTPException(status_code=403, detail="El filtro lo hace la coordinadora general")
        update = {"status": "pending_pastor", "filter_note": payload.note, "updated_at": now}
        if override:
            update["overrides"] = (ev.get("overrides") or []) + [override]
        await db.calendar_events.update_one({"event_id": event_id}, {"$set": update, "$push": {"history": {"at": now, "by": current_user.get("nombre"), "what": "Pasó el filtro de la coordinación general"}}})
        await notify_ids(await user_ids_where(is_global_pastoral_authority), "Actividad para aprobar", f"La coordinación general pasó «{ev['title']}» ({when_text(ev)}). Te toca la última palabra.", event_id)
        await notify_ids([ev["requested_by_user_id"]], "Tu actividad pasó el primer filtro", f"«{ev['title']}» ahora espera la aprobación de la pastora.", event_id)
        return {"ok": True}
    if not pastor:
        raise HTTPException(status_code=403, detail="La última palabra la tiene la pastora")
    if ev.get("request_type") == "cell_schedule":
        await apply_cell_schedule(ev)
        await db.calendar_events.update_one({"event_id": event_id}, {"$set": {"status": "approved", "approved_at": now, "applied": True, "decision_note": payload.note, "updated_at": now},
                                                                     "$push": {"history": {"at": now, "by": current_user.get("nombre"), "what": "Aprobó el cambio de día"}}})
        await notify_ids([ev["requested_by_user_id"]], "Cambio de día aprobado", f"La célula ahora se reúne el {ev['new_meeting_day']} {ev.get('new_meeting_time') or ''}.", event_id)
        return {"ok": True}
    update = {"status": "approved", "approved_at": now, "decision_note": payload.note, "updated_at": now}
    if override:
        update["overrides"] = (ev.get("overrides") or []) + [override]
    await db.calendar_events.update_one({"event_id": event_id}, {"$set": update, "$push": {"history": {"at": now, "by": current_user.get("nombre"), "what": "Aprobó la actividad"}}})
    await notify_ids([ev["requested_by_user_id"]], "¡Tu actividad fue aprobada!", f"«{ev['title']}» quedó en el Calendario 360 para el {when_text(ev)}.", event_id)
    await notify_audience({**ev, **update}, f"Nueva actividad: {ev['title']}", f"{when_text(ev)}{' · ' + ev['location'] if ev.get('location') else ''}")
    return {"ok": True}


# ------------------------------------------------------------------ cambio del día oficial de una célula (con protocolo)
WEEKDAY_TITLES = {"lunes": "Lunes", "martes": "Martes", "miércoles": "Miércoles", "miercoles": "Miércoles", "jueves": "Jueves", "viernes": "Viernes",
                  "sábado": "Sábado", "sabado": "Sábado", "domingo": "Domingo"}


async def hold_cell_schedule_change(cell: dict, update: dict, user: dict) -> Optional[str]:
    """Si alguien que no es la pastora cambia el día u hora oficial de una célula, NO se cambia: se crea una
    solicitud (filtro de la coordinadora general, última palabra de la pastora). Devuelve el texto para el líder."""
    new_day = update.get("meeting_day") or cell.get("meeting_day")
    new_time = update.get("meeting_time") or cell.get("meeting_time")
    if (new_day == cell.get("meeting_day") and new_time == cell.get("meeting_time")) or not cell.get("meeting_day"):
        return None  # sin cambio, o la célula todavía no tenía día oficial
    if is_global_pastoral_authority(user):
        return None
    update.pop("meeting_day", None)
    update.pop("meeting_time", None)
    wd = DAY_NAMES.get(str(new_day).strip().lower())
    nxt = date.today() + timedelta(days=((wd - date.today().weekday()) % 7) if wd is not None else 0)
    now = now_utc()
    title = f"Cambio de día de la célula {cell.get('name') or ''}: de {cell.get('meeting_day')} {cell.get('meeting_time') or ''} a {new_day} {new_time or ''}".replace("  ", " ").strip()
    data = {"title": title, "category": "reunion", "start_date": nxt.isoformat(), "end_date": nxt.isoformat(), "start_time": new_time, "location": None,
            "description": "Cambio del día oficial de reunión. Si se aprueba, se cambia en la célula y se avisa a sus integrantes.",
            "audience": {"all_church": False, "cell_ids": [cell["cell_id"]], "front_group_ids": [], "ministry_ids": [], "door_keys": [], "roles": []}}
    probe = {**data, "recurrence": {"freq": "weekly", "weekday": wd}} if wd is not None else data
    found = await find_conflicts({**probe, "audience": {**data["audience"], "cell_ids": []}}) if wd is not None else {"conflicts": [], "people": 0}
    found["conflicts"] = [c for c in found["conflicts"] if c.get("title") != f"Célula {cell.get('name') or ''}".strip()]
    await db.calendar_events.update_many({"request_type": "cell_schedule", "cell_id": cell["cell_id"], "status": {"$in": ["requested", "pending_pastor"]}},
                                         {"$set": {"status": "rejected", "decision_note": "Reemplazada por una solicitud nueva", "updated_at": now}})
    event = {"event_id": str(uuid4()), **data, "status": "requested", "request_type": "cell_schedule", "cell_id": cell["cell_id"],
             "new_meeting_day": WEEKDAY_TITLES.get(str(new_day).strip().lower(), new_day), "new_meeting_time": new_time, "month_hint": None, "end_time": None,
             "responsible_person_id": user.get("person_id"), "responsible_name": user.get("nombre"), "pending": [], "recurrence": None, "fixed": False,
             "requested_by_user_id": user["user_id"], "requested_by_name": user.get("nombre"), "request_conflicts": found,
             "created_at": now, "updated_at": now, "history": [{"at": now, "by": user.get("nombre"), "what": "Pidió cambiar el día oficial de la célula"}]}
    await db.calendar_events.insert_one(event)
    await notify_ids(await user_ids_where(lambda u: is_general_coordinator(u) or has_capability(u, CALENDAR_MANAGE)),
                     "Pedido de cambio de día de célula", f"{user.get('nombre') or 'Un líder'}: {title}", event["event_id"])
    return "El día oficial de la célula no se cambia directamente: se envió la solicitud. La revisa la coordinación general y la pastora tiene la última palabra."


async def apply_cell_schedule(ev: dict) -> None:
    await db.cells.update_one({"cell_id": ev["cell_id"]}, {"$set": {"meeting_day": ev["new_meeting_day"], "meeting_time": ev["new_meeting_time"], "updated_at": now_utc()}})
    people = list(await db.cell_memberships.distinct("person_id", {"cell_id": ev["cell_id"], "active": True}))
    if people:
        try:
            from portal_notifications import notify_persons
            await notify_persons(people, "calendar_event", "Nuevo día de reunión de tu célula", f"Desde ahora: {ev['new_meeting_day']} {ev['new_meeting_time'] or ''}".strip(),
                                 link="/calendario", ref={"event_id": ev["event_id"]})
        except Exception:  # noqa: BLE001
            logger.exception("calendario: aviso de cambio de célula")


# ------------------------------------------------------------------ pantalla de la iglesia (TV / proyector)
PRIVATE_ROLES = {"junta", "pastoral", "supervisores"}


@router.get("/display")
async def display(current_user: dict = Depends(get_current_user)):
    """Lo que se puede proyectar en la iglesia: actividades APROBADAS y públicas (toda la iglesia o
    ministerios). No muestra reuniones internas (Junta, equipo pastoral, supervisores) ni solicitudes."""
    today = date.today()
    end = today + timedelta(days=75)
    items = []
    async for ev in db.calendar_events.find({"deleted": {"$ne": True}, "status": "approved", "request_type": {"$ne": "cell_schedule"}}, {"_id": 0}):
        aud = ev.get("audience") or {}
        public = aud.get("all_church") or aud.get("ministry_ids") or aud.get("front_group_ids") or "grupos_frontales" in (aud.get("roles") or []) or "lideres" in (aud.get("roles") or [])
        if not public or (set(aud.get("roles") or []) & PRIVATE_ROLES and not aud.get("all_church")):
            continue
        days = occurrences(ev["recurrence"], today, end)[:3] if ev.get("recurrence") else ([date.fromisoformat(ev["start_date"])] if ev.get("start_date") else [])
        for d in days:
            last = date.fromisoformat(ev.get("end_date") or d.isoformat()) if not ev.get("recurrence") else d
            if last < today or d > end:
                continue
            items.append({"title": ev["title"], "category": ev.get("category"), "start_date": d.isoformat(), "end_date": (ev.get("end_date") if not ev.get("recurrence") else d.isoformat()) or d.isoformat(),
                          "start_time": ev.get("start_time"), "location": ev.get("location"), "audience_text": await audience_text(aud), "description": (ev.get("description") or "")[:220]})
    async for camp in db.outreach_campaigns.find({"start_date": {"$lte": end.isoformat()}, "status": {"$nin": ["cancelled", "archived"]}}, {"_id": 0, "name": 1, "start_date": 1, "end_date": 1, "location": 1}):
        if (camp.get("end_date") or camp["start_date"]) >= today.isoformat():
            items.append({"title": camp.get("name") or "Invasión evangelística", "category": "invasion", "start_date": camp["start_date"], "end_date": camp.get("end_date") or camp["start_date"],
                          "start_time": None, "location": camp.get("location"), "audience_text": "Toda la iglesia", "description": ""})
    items.sort(key=lambda e: (e["start_date"], e.get("start_time") or ""))
    return {"items": items[:40], "today": today.isoformat()}
