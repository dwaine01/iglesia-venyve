"""Calendario de entregas de los formularios CAP: quién debe entregar qué y cuándo.

Nadie tiene que esperar a que se lo pidan: según el cuaderno, cada formulario periódico tiene
frecuencia y responsable. El sistema calcula las entregas que tocan y las cruza con lo enviado:
  - Entregado (a tiempo o tarde), Pendiente (todavía en plazo), ATRASADO (venció y no se envió),
    Justificado (no se envió y la persona dejó el motivo).
Lo ven la coordinación general, la pastora y quienes coordinan Consolidación (toda la iglesia) y
cada líder de grupo frontal (su gente). Cada persona ve las suyas en «Mi inicio» y «Formularios».

Los formularios por evento (A-01, B-01, B-03, D-02, D-03) no tienen calendario: se llenan cuando
ocurre el hecho o cuando la coordinación los pide. Cada calendario se puede apagar desde
«Formularios CAP → Cumplimiento» y cuenta solo desde el día en que se activó (nada de atrasos viejos).
"""
from datetime import date, datetime, timedelta, timezone
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from access_control import CONSOLIDATION_ASSIGN, has_capability, is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/cap-forms", tags=["cap-forms-schedule"])

SCHEDULES = {
    "B-002": {"freq": "weekly", "who": "each_front_member", "grace": 2, "label": "Semanal · cada integrante de grupo frontal", "date_field": "semana"},
    "B-02": {"freq": "weekly", "who": "per_cell_leader", "grace": 2, "label": "Semanal · líder de cada célula", "date_field": "fecha"},
    "C-001": {"freq": "weekly", "who": "per_cell_supervisor", "grace": 3, "label": "Semanal · supervisor de cada célula", "date_field": "semana"},
    "C-01": {"freq": "biweekly", "who": "each_supervisor", "grace": 3, "label": "Cada dos semanas · cada supervisor", "date_field": "periodo"},
    "C-02": {"freq": "monthly", "who": "per_door", "grace": 5, "label": "Mensual · coordinador y líder de cada puerta", "date_field": "periodo"},
    "D-01": {"freq": "monthly", "who": "direction", "grace": 7, "label": "Mensual · Dirección General CAP", "date_field": "periodo"},
    "D-04": {"freq": "quarterly", "who": "direction", "grace": 10, "label": "Trimestral · Dirección General CAP", "date_field": "periodo"},
}
FREQ_HISTORY = {"weekly": 8, "biweekly": 6, "monthly": 4, "quarterly": 2}
BIWEEK_ANCHOR = date(2026, 1, 5)  # lunes
MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
SETTINGS_ID = "cap_form_schedules"


def today() -> date:
    return datetime.now(timezone.utc).date()


def to_date(value) -> Optional[date]:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    if isinstance(value, str) and len(value) >= 10:
        try:
            return date.fromisoformat(value[:10])
        except ValueError:
            return None
    return None


# ------------------------------------------------------------------ períodos
def period_of(freq: str, day: date) -> tuple[date, date]:
    if freq == "weekly":
        start = day - timedelta(days=day.weekday())
        return start, start + timedelta(days=7)
    if freq == "biweekly":
        index = (day - BIWEEK_ANCHOR).days // 14
        start = BIWEEK_ANCHOR + timedelta(days=14 * index)
        return start, start + timedelta(days=14)
    if freq == "monthly":
        start = day.replace(day=1)
        return start, (start + timedelta(days=32)).replace(day=1)
    quarter_month = 3 * ((day.month - 1) // 3) + 1
    start = date(day.year, quarter_month, 1)
    end_month = quarter_month + 3
    return start, date(day.year + (end_month > 12), (end_month - 1) % 12 + 1, 1)


def recent_periods(freq: str, since: date) -> list[tuple[date, date]]:
    """Períodos desde la activación (o el historial máximo) hasta el actual."""
    periods, cursor = [], today()
    for _ in range(FREQ_HISTORY[freq] + 1):
        start, end = period_of(freq, cursor)
        if end <= since:
            break
        periods.append((start, end))
        cursor = start - timedelta(days=1)
    return list(reversed(periods))


def period_label(freq: str, start: date, end: date) -> str:
    last = end - timedelta(days=1)
    if freq == "monthly":
        return f"{MONTHS[start.month - 1]} {start.year}"
    if freq == "quarterly":
        return f"Trimestre {(start.month - 1) // 3 + 1} · {start.year}"
    return f"{start.day} {MONTHS[start.month - 1]} – {last.day} {MONTHS[last.month - 1]}"


# ------------------------------------------------------------------ responsables
async def account_people() -> set[str]:
    return set(await db.users.distinct("person_id", {"is_active": {"$ne": False}, "person_id": {"$nin": [None, ""]}}))


async def person_names(ids) -> dict:
    from front_groups import person_names as resolve
    return await resolve({item for item in ids if item})


async def pastoral_person_ids() -> set[str]:
    """Personas con cuenta pastoral: la pastora supervisa, no entrega reportes de integrante ni se evalúa."""
    users = await db.users.find({"is_active": {"$ne": False}, "person_id": {"$ne": None}}, {"_id": 0, "person_id": 1, "rol": 1, "role": 1, "access_level": 1}).to_list(5000)
    return {u["person_id"] for u in users if u.get("person_id") and is_global_pastoral_authority(u)}


async def responsibles(who: str) -> list[dict]:
    """Lista de «contextos» que deben entregar: {ctx, ctx_label, people:[person_id]}."""
    if who == "each_front_member":
        # Se trabaja de dos en dos: los integrantes de un equipo (pareja de la lista del grupo) y el líder con su
        # colíder comparten la entrega. Si uno la llena, cuenta para los dos.
        active = set(await db.front_groups.distinct("front_group_id", {"status": "active"}))
        pastoral = await pastoral_person_ids()
        assigns = await db.front_group_assignments.find({"active": True, "front_group_id": {"$in": list(active)}}, {"_id": 0, "person_id": 1, "pair_id": 1, "role": 1, "front_group_id": 1}).to_list(20000)
        partner: dict[str, set] = {}
        by_pair: dict[str, set] = {}
        lead: dict[str, dict] = {}
        for a in assigns:
            pid = a.get("person_id")
            if not pid or pid in pastoral:
                continue
            partner.setdefault(pid, set())
            if a.get("pair_id"):
                by_pair.setdefault(a["pair_id"], set()).add(pid)
            if a.get("role") in ("leader", "co_leader"):
                lead.setdefault(a["front_group_id"], {})[a["role"]] = pid
        for members in by_pair.values():
            for pid in members:
                partner[pid] |= members - {pid}
        for roles in lead.values():
            if roles.get("leader") and roles.get("co_leader"):
                partner.setdefault(roles["leader"], set()).add(roles["co_leader"])
                partner.setdefault(roles["co_leader"], set()).add(roles["leader"])
        # Obreros de célula: integrantes que el líder marcó como «dispuestos a trabajar». También entregan su B-002.
        for pid in await db.cell_memberships.distinct("person_id", {"active": True, "precell_worker": True}):
            if pid and pid not in pastoral:
                partner.setdefault(pid, set())
        seen: set = set()
        result = []
        for pid in sorted(partner):
            if pid in seen:
                continue
            # Une a la pareja (y a quien esté unido a ella) en un solo «contexto».
            team, stack = set(), [pid]
            while stack:
                x = stack.pop()
                if x in team:
                    continue
                team.add(x)
                stack.extend(partner.get(x, set()) - team)
            seen |= team
            people = sorted(team)
            result.append({"ctx": "team:" + "+".join(people) if len(people) > 1 else f"person:{pid}", "ctx_label": None, "people": people})
        return result
    if who in ("per_cell_leader", "per_cell_supervisor"):
        cells = await db.cells.find({"status": "active"}, {"_id": 0, "cell_id": 1, "name": 1, "network_id": 1}).to_list(2000)
        result = []
        for cell in cells:
            if who == "per_cell_leader":
                # Líder y colíder de la célula: el reporte que llene uno cuenta para los dos.
                people = await db.cell_role_assignments.distinct("person_id", {"cell_id": cell["cell_id"], "role": {"$in": ["cell_leader", "assistant"]}, "active": True})
            else:
                people = await db.cell_network_assignments.distinct("person_id", {"network_id": cell.get("network_id"), "role": "supervisor", "active": True})
            result.append({"ctx": f"cell:{cell['cell_id']}", "ctx_label": cell.get("name"), "people": sorted(people)})
        return result
    if who == "each_supervisor":
        people = await db.cell_network_assignments.distinct("person_id", {"role": "supervisor", "active": True})
        return [{"ctx": f"person:{pid}", "ctx_label": None, "people": [pid]} for pid in sorted(people)]
    if who == "per_door":
        doors = await db.door_catalog.find({"active": True}, {"_id": 0, "door_key": 1, "number": 1, "name": 1}).sort("number", 1).to_list(20)
        result = []
        for door in doors:
            people = await db.door_assignments.distinct("person_id", {"door_key": door["door_key"], "role": {"$in": ["supervisor", "door_leader"]}, "active": True})
            if people:  # una puerta sin coordinador asignado no genera atrasos (se avisa aparte)
                result.append({"ctx": f"door:{door['door_key']}", "ctx_label": f"Puerta {door.get('number')} · {door.get('name')}", "people": sorted(people)})
        return result
    # direction: Dirección General CAP (coordinación general)
    people = []
    async for user in db.users.find({"is_active": {"$ne": False}, "person_id": {"$nin": [None, ""]}}, {"_id": 0, "person_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1}):
        if is_general_coordinator(user):
            people.append(user["person_id"])
    return [{"ctx": "direction", "ctx_label": "Dirección General CAP", "people": sorted(set(people))}]


# ------------------------------------------------------------------ configuración
async def schedule_settings() -> dict:
    doc = await db.app_settings.find_one({"_id": SETTINGS_ID}, {"_id": 0}) or {}
    saved = doc.get("forms") or {}
    if not saved:
        # Primera vez: todo activo desde la semana actual (no hay atrasos viejos).
        since = (today() - timedelta(days=today().weekday())).isoformat()
        saved = {code: {"enabled": True, "since": since} for code in SCHEDULES}
        await db.app_settings.update_one({"_id": SETTINGS_ID}, {"$set": {"forms": saved, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return {code: saved.get(code) or {"enabled": False, "since": today().isoformat()} for code in SCHEDULES}


def obligation_key(code: str, start: date, ctx: str) -> str:
    return f"{code}|{start.isoformat()}|{ctx}"


# ------------------------------------------------------------------ cálculo de entregas
def submission_day(doc: dict, date_field: str) -> Optional[date]:
    value = (doc.get("answers") or {}).get(date_field)
    if isinstance(value, dict):
        value = value.get("start")
    return to_date(value) or to_date(doc.get("submitted_at"))


def submission_ctx(doc: dict, who: str) -> Optional[str]:
    answers = doc.get("answers") or {}
    if who in ("per_cell_leader", "per_cell_supervisor"):
        return f"cell:{answers['celula']}" if answers.get("celula") else None
    if who == "per_door":
        return f"door:{answers['puerta']}" if answers.get("puerta") else None
    if who == "direction":
        return "direction"
    return f"person:{doc['author_person_id']}" if doc.get("author_person_id") else None


async def obligations(codes: Optional[list[str]] = None) -> list[dict]:
    settings = await schedule_settings()
    excuses = {item["key"]: item async for item in db.cap_form_excuses.find({}, {"_id": 0})}
    with_account = await account_people()
    pastoral = await pastoral_person_ids()  # la pastora recibe reportes, no los entrega
    now = today()
    result = []
    for code, rule in SCHEDULES.items():
        conf = settings.get(code) or {}
        if not conf.get("enabled") or (codes and code not in codes):
            continue
        since = to_date(conf.get("since")) or now
        periods = recent_periods(rule["freq"], since)
        if not periods:
            continue
        contexts = await responsibles(rule["who"])
        docs = await db.cap_form_submissions.find({"form_code": code, "status": {"$in": ["submitted", "reviewed", "returned"]}}, {"_id": 0, "submission_id": 1, "answers": 1, "author_person_id": 1, "submitted_at": 1, "status": 1}).to_list(20000)
        delivered: dict[tuple, dict] = {}
        ctx_of_person = {pid: c["ctx"] for c in contexts for pid in c["people"]} if rule["who"] == "each_front_member" else {}
        for doc in docs:
            day, ctx = submission_day(doc, rule["date_field"]), submission_ctx(doc, rule["who"])
            if ctx_of_person and doc.get("author_person_id") in ctx_of_person:
                ctx = ctx_of_person[doc["author_person_id"]]  # la entrega de uno cuenta para su pareja
            if not day or not ctx:
                continue
            start, _ = period_of(rule["freq"], day)
            key = (start, ctx)
            if key not in delivered or (doc.get("submitted_at") and delivered[key].get("submitted_at") and doc["submitted_at"] < delivered[key]["submitted_at"]):
                delivered[key] = doc
        for start, end in periods:
            if start < period_of(rule["freq"], since)[0]:
                continue
            due = end - timedelta(days=1) + timedelta(days=rule["grace"])
            for context in contexts:
                people = [pid for pid in context["people"] if pid and pid not in pastoral]
                key = obligation_key(code, start, context["ctx"])
                doc = delivered.get((start, context["ctx"]))
                sent_day = to_date((doc or {}).get("submitted_at"))
                if doc and doc.get("status") != "returned":
                    status = "late" if sent_day and sent_day > due else "on_time"
                elif key in excuses and now > due:
                    status = "excused"
                elif now > due:
                    status = "overdue"
                elif now >= start:
                    status = "pending"
                else:
                    continue
                result.append({
                    "key": key, "form_code": code, "freq": rule["freq"], "period_start": start.isoformat(), "period_end": (end - timedelta(days=1)).isoformat(),
                    "period_label": period_label(rule["freq"], start, end), "due": due.isoformat(), "ctx": context["ctx"], "ctx_label": context["ctx_label"],
                    "people": people, "no_responsible": not people, "without_account": [pid for pid in people if pid not in with_account],
                    "status": status, "submission_id": (doc or {}).get("submission_id"), "returned": bool(doc and doc.get("status") == "returned"),
                    "excuse": {k: v for k, v in excuses[key].items() if k in ("outcome", "note", "by_name", "at")} if key in excuses else None,
                })
    return result


def iso_dt(value):
    if isinstance(value, datetime):
        return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).isoformat()
    return value


def prefill_for(item: dict) -> dict:
    rule = SCHEDULES[item["form_code"]]
    prefill = {}
    if rule["date_field"] == "periodo":
        prefill["periodo"] = {"start": item["period_start"], "end": item["period_end"]}
    elif rule["date_field"] == "semana":
        prefill["semana"] = item["period_start"]
    if item["ctx"].startswith("cell:"):
        prefill["celula"] = item["ctx"].split(":", 1)[1]
    if item["ctx"].startswith("door:"):
        prefill["puerta"] = item["ctx"].split(":", 1)[1]
    return prefill


# ------------------------------------------------------------------ quién ve el cumplimiento
async def viewer_scope(user: dict) -> Optional[set[str]]:
    """None = toda la iglesia. Conjunto = personas de los grupos frontales que lidera."""
    if is_global_pastoral_authority(user) or is_general_coordinator(user) or has_capability(user, CONSOLIDATION_ASSIGN):
        return None
    # Solo su rama de grupos frontales (líder o colíder). Ojo: la Puerta 2 ve todas las VISITAS
    # para entregarlas, pero eso no le da acceso al cumplimiento de toda la iglesia.
    from front_group_tree import co_led_subtree_group_ids, led_subtree_group_ids
    groups = set(await led_subtree_group_ids(db, user) or set()) | set(await co_led_subtree_group_ids(db, user) or set())
    if not groups:
        return set()
    return set(await db.front_group_assignments.distinct("person_id", {"front_group_id": {"$in": list(groups)}, "active": True}))


# ------------------------------------------------------------------ rutas
@router.get("/obligations/mine", response_model=dict)
async def my_obligations(current_user: dict = Depends(get_current_user)):
    person_id = current_user.get("person_id")
    if not person_id:
        return {"items": []}
    items = [item for item in await obligations() if person_id in item["people"] and item["status"] in ("pending", "overdue", "excused")]
    from cap_forms_catalog import FORMS_BY_CODE
    order = {"overdue": 0, "pending": 1, "excused": 2}
    items.sort(key=lambda item: (order[item["status"]], item["due"]))
    return {"items": [{**item, "form_title": FORMS_BY_CODE[item["form_code"]]["title"], "prefill": prefill_for(item)} for item in items]}


@router.get("/compliance", response_model=dict)
async def compliance(form_code: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    scope = await viewer_scope(current_user)
    if scope is not None and not scope:
        raise HTTPException(status_code=403, detail="El cumplimiento lo ven la coordinación general, la pastora, Consolidación y los líderes de grupo frontal")
    items = await obligations([form_code] if form_code in SCHEDULES else None)
    if scope is not None:
        items = [item for item in items if set(item["people"]) & scope]
    names = await person_names({pid for item in items for pid in item["people"]})
    from cap_forms_catalog import FORMS_BY_CODE
    due_items = [item for item in items if item["status"] != "pending"]
    def pct(n, d):
        return round(100 * n / d) if d else None
    counts = {key: sum(1 for item in items if item["status"] == key) for key in ("on_time", "late", "overdue", "excused", "pending")}
    by_form = []
    for code, rule in SCHEDULES.items():
        rows = [item for item in due_items if item["form_code"] == code]
        if not rows and not any(item["form_code"] == code for item in items):
            continue
        done = sum(1 for item in rows if item["status"] in ("on_time", "late"))
        by_form.append({"form_code": code, "title": FORMS_BY_CODE[code]["title"], "rule": rule["label"], "expected": len(rows), "delivered": done,
                        "on_time": sum(1 for item in rows if item["status"] == "on_time"), "overdue": sum(1 for item in rows if item["status"] == "overdue"),
                        "excused": sum(1 for item in rows if item["status"] == "excused"), "compliance_pct": pct(done, len(rows))})
    people: dict[str, dict] = {}
    for item in due_items:
        for pid in item["people"] or [None]:
            if scope is not None and pid not in scope:
                continue
            row = people.setdefault(pid or "—", {"person_id": pid, "name": names.get(pid) if pid else "Sin responsable asignado", "expected": 0, "delivered": 0, "overdue": 0, "excused": 0, "late": 0, "overdue_items": []})
            row["expected"] += 1
            if item["status"] in ("on_time", "late"):
                row["delivered"] += 1
            row["late"] += item["status"] == "late"
            row["excused"] += item["status"] == "excused"
            if item["status"] in ("overdue", "excused"):
                row["overdue"] += item["status"] == "overdue"
                row["overdue_items"].append({"form_code": item["form_code"], "period_label": item["period_label"], "ctx_label": item["ctx_label"], "status": item["status"], "due": item["due"],
                                             "excuse": {**item["excuse"], "at": iso_dt(item["excuse"].get("at"))} if item.get("excuse") else None})
    person_rows = sorted(people.values(), key=lambda row: (-row["overdue"], -(row["expected"] - row["delivered"]), row["name"] or ""))
    for row in person_rows:
        row["compliance_pct"] = pct(row["delivered"], row["expected"])
    total_due = len(due_items)
    delivered = counts["on_time"] + counts["late"]
    gaps = sorted({item["ctx_label"] or item["form_code"] for item in items if item["no_responsible"]})
    no_account = sorted({names.get(pid) or "Persona" for item in items for pid in item["without_account"]})
    return {
        "scope": "iglesia" if scope is None else "mi_grupo", "counts": counts, "expected": total_due, "delivered": delivered,
        "compliance_pct": pct(delivered, total_due), "on_time_pct": pct(counts["on_time"], total_due),
        "by_form": by_form, "people": person_rows[:300], "without_responsible": gaps, "without_account": no_account[:50],
    }


@router.get("/schedules", response_model=dict)
async def get_schedules(current_user: dict = Depends(get_current_user)):
    from cap_forms_catalog import FORMS_BY_CODE
    settings = await schedule_settings()
    return {"items": [{"form_code": code, "title": FORMS_BY_CODE[code]["title"], "label": rule["label"], "grace_days": rule["grace"], **settings[code]} for code, rule in SCHEDULES.items()],
            "can_edit": is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)}


class ScheduleToggle(BaseModel):
    form_code: str
    enabled: bool


@router.put("/schedules", response_model=dict)
async def set_schedule(payload: ScheduleToggle, current_user: dict = Depends(get_current_user)):
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la coordinación general o la pastora")
    if payload.form_code not in SCHEDULES:
        raise HTTPException(status_code=404, detail="Ese formulario no tiene calendario")
    settings = await schedule_settings()
    current = settings[payload.form_code]
    since = current.get("since") if current.get("enabled") and payload.enabled else (today() - timedelta(days=today().weekday())).isoformat()
    await db.app_settings.update_one({"_id": SETTINGS_ID}, {"$set": {f"forms.{payload.form_code}": {"enabled": payload.enabled, "since": since}, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return await get_schedules(current_user)


class RemindInput(BaseModel):
    form_code: Optional[str] = None


@router.post("/compliance/remind", response_model=dict)
async def remind_overdue(payload: RemindInput, current_user: dict = Depends(get_current_user)):
    """Avisar a todos los atrasados (o los de un formulario) con un toque."""
    scope = await viewer_scope(current_user)
    if scope is not None and not scope:
        raise HTTPException(status_code=403, detail="Sin permiso")
    items = [item for item in await obligations([payload.form_code] if payload.form_code in SCHEDULES else None) if item["status"] == "overdue"]
    by_person: dict[str, list] = {}
    for item in items:
        for pid in item["people"]:
            if scope is None or pid in scope:
                by_person.setdefault(pid, []).append(item)
    from portal_notifications import notify_persons
    sent = 0
    for pid, pending in by_person.items():
        forms = ", ".join(sorted({f"{item['form_code']} ({item['period_label']})" for item in pending}))[:180]
        sent += await notify_persons([pid], "cap_form_overdue", "Tienes reportes atrasados", f"Falta enviar: {forms}. Entra a «Formularios CAP».", link="/formularios?tab=mios", ref={"kind": "overdue"})
    return {"people": len(by_person), "notified_accounts": sent}


async def record_excuse(key: str, entry: dict, user: dict) -> str:
    """«¿Lo hiciste?» sobre una entrega del calendario: solo un responsable de esa entrega."""
    try:
        code, start, ctx = key.split("|", 2)
    except ValueError:
        raise HTTPException(status_code=404, detail="Entrega no encontrada")
    if code not in SCHEDULES:
        raise HTTPException(status_code=404, detail="Entrega no encontrada")
    contexts = {item["ctx"]: item for item in await responsibles(SCHEDULES[code]["who"])}
    if user.get("person_id") not in (contexts.get(ctx) or {}).get("people", []):
        raise HTTPException(status_code=403, detail="Esta entrega no te corresponde")
    await db.cap_form_excuses.update_one({"key": key}, {"$set": {"key": key, **entry}, "$push": {"history": entry}}, upsert=True)
    return f"Formulario {code}"


async def ensure_cap_form_schedule_indexes() -> None:
    await db.cap_form_excuses.create_index("key", unique=True)


# ------------------------------------------------------------------ rendimiento (vista de la pastora)
@router.get("/performance", response_model=dict)
async def performance(current_user: dict = Depends(get_current_user)):
    """Rendimiento de los reportes por equipo frontal, sin tener que abrir formulario por formulario.

    Cada entrega esperada (del calendario) se cuenta en el equipo frontal de quien la debe entregar;
    los reportes por célula cuentan en el equipo que abrió la célula.
    """
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    from cap_forms_catalog import FORMS_BY_CODE
    all_items = await obligations()
    items = [i for i in all_items if i["status"] != "pending"]
    pending_total = sum(1 for i in all_items if i["status"] == "pending")
    assignments = await db.front_group_assignments.find({"active": True}, {"_id": 0, "person_id": 1, "front_group_id": 1}).to_list(20000)
    group_of: dict[str, str] = {}
    for a in assignments:
        group_of.setdefault(a["person_id"], a["front_group_id"])
    cell_group = {c["cell_id"]: c.get("front_group_id") async for c in db.cells.find({}, {"_id": 0, "cell_id": 1, "front_group_id": 1})}
    groups = {g["front_group_id"]: g async for g in db.front_groups.find({"status": {"$ne": "archived"}}, {"_id": 0, "front_group_id": 1, "name": 1, "primary_leader_person_id": 1, "co_leader_person_id": 1})}
    stats: dict[str, dict] = {}

    def bucket(gid: Optional[str]) -> dict:
        key = gid if gid in groups else "_otros"
        return stats.setdefault(key, {"expected": 0, "on_time": 0, "late": 0, "overdue": 0, "excused": 0, "by_form": {}})

    for item in items:
        if item["ctx"].startswith("cell:"):
            gid = cell_group.get(item["ctx"][5:])
        else:
            gid = next((group_of.get(p) for p in item["people"] if group_of.get(p)), None)
        b = bucket(gid)
        b["expected"] += 1
        b[item["status"]] = b.get(item["status"], 0) + 1
        f = b["by_form"].setdefault(item["form_code"], {"code": item["form_code"], "title": FORMS_BY_CODE[item["form_code"]]["title"], "expected": 0, "delivered": 0})
        f["expected"] += 1
        if item["status"] in ("on_time", "late"):
            f["delivered"] += 1
    leaders = {pid for g in groups.values() for pid in (g.get("primary_leader_person_id"), g.get("co_leader_person_id")) if pid}
    names = await person_names(leaders)
    rows = []
    for key, b in stats.items():
        g = groups.get(key)
        delivered = b["on_time"] + b["late"]
        pct = round(100 * delivered / b["expected"], 1) if b["expected"] else None
        on_time_pct = round(100 * b["on_time"] / b["expected"], 1) if b["expected"] else None
        health = "none" if pct is None else ("green" if pct >= 90 and b["overdue"] == 0 else "yellow" if pct >= 70 else "red")
        rows.append({"front_group_id": key if g else None, "name": g.get("name") if g else "Otros (Puertas, dirección, células sin grupo)",
                     "leaders": " y ".join(filter(None, [names.get(g.get("primary_leader_person_id")), names.get(g.get("co_leader_person_id"))])) if g else None,
                     **{k: b[k] for k in ("expected", "on_time", "late", "overdue", "excused")}, "delivered": delivered, "pct": pct, "on_time_pct": on_time_pct,
                     "health": health, "by_form": sorted(b["by_form"].values(), key=lambda x: x["code"])})
    rows.sort(key=lambda r: ({"red": 0, "yellow": 1, "green": 2, "none": 3}[r["health"]], r["pct"] if r["pct"] is not None else 101))
    total = {k: sum(r[k] for r in rows) for k in ("expected", "on_time", "late", "overdue", "excused", "delivered")}
    total["pct"] = round(100 * total["delivered"] / total["expected"], 1) if total["expected"] else None
    total["pending"] = pending_total  # por entregar, todavía a tiempo (no cuentan como atraso)
    return {"groups": rows, "total": total}


@router.get("/performance/{group_id}/reports", response_model=dict)
async def group_reports(group_id: str, current_user: dict = Depends(get_current_user)):
    """Los formularios enviados por la gente de un equipo frontal (y sus células), para entrar al detalle."""
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    from cap_forms import add_context, submission_view
    members = await db.front_group_assignments.distinct("person_id", {"front_group_id": group_id, "active": True})
    cells = await db.cells.distinct("cell_id", {"front_group_id": group_id})
    docs = await db.cap_form_submissions.find(
        {"status": {"$in": ["submitted", "reviewed", "returned"]}, "$or": [{"author_person_id": {"$in": members}}, {"answers.celula": {"$in": cells}}]},
        {"_id": 0, "derived": 0}).sort("submitted_at", -1).to_list(100)
    return {"items": await add_context([submission_view(d, include_answers=False) for d in docs], docs)}
