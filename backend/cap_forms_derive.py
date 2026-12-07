"""Datos RECUPERADOS del sistema para los formularios CAP (el «engranaje»).

Cada fuente recibe las respuestas que ya tiene el formulario (célula, persona, período,
semana) y devuelve {"rows": [[etiqueta, valor], ...], "data": {...}, "note": str|None}.
`rows` es lo que ve la persona; `data` queda guardado en el envío para cálculos.
Nada de esto se escribe a mano: si el sistema no tiene el dato, se dice."""
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from server import db

STAGES = ["visitor_followup", "prayer", "invasion", "mcd", "npt", "welcome_party", "lbs_1", "lbs_2", "lbs_3", "retreat", "graduation", "discipleship_handoff"]
STAGE_LABELS = {"visitor_followup": "Nuevo y seguimiento", "prayer": "Oración", "invasion": "Invasión", "mcd": "Mi Conexión con Dios", "npt": "Nací Para Triunfar",
                "welcome_party": "Fiesta de Bienvenida", "lbs_1": "LBS 1", "lbs_2": "LBS 2", "lbs_3": "LBS 3", "retreat": "Retiro",
                "graduation": "Graduación", "discipleship_handoff": "Educación / Discipulado"}
ROLE_LABELS = {"cell_leader": "Líder", "assistant": "Colíder", "host": "Anfitrión", "intercessor": "Intercesor"}
NEED_OPEN = ["open", "assigned", "in_progress"]
NEED_DONE = ["resolved", "closed"]


def utc(value) -> Optional[datetime]:
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, date):
        return datetime(value.year, value.month, value.day, tzinfo=timezone.utc)
    if isinstance(value, str) and value:
        try:
            parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    return None


def fmt_day(value) -> str:
    moment = utc(value)
    return moment.strftime("%d/%m/%Y") if moment else "—"


def period_bounds(answers: dict, key: str = "periodo") -> Optional[tuple[datetime, datetime]]:
    period = answers.get(key) or {}
    start, end = utc(period.get("start")), utc(period.get("end"))
    if not start or not end or end < start:
        return None
    return start, end + timedelta(days=1)  # el día final completo


def week_bounds(answers: dict, key: str = "semana") -> Optional[tuple[datetime, datetime]]:
    start = utc(answers.get(key))
    return (start, start + timedelta(days=7)) if start else None


async def names(person_ids) -> dict:
    from front_groups import person_names
    return await person_names({item for item in person_ids if item})


def empty(note: str) -> dict:
    return {"rows": [], "data": {}, "note": note}


# ------------------------------------------------------------------ células
async def cell_roles(cell_id: str) -> dict:
    roles = await db.cell_role_assignments.find({"cell_id": cell_id, "active": True}, {"_id": 0, "role": 1, "person_id": 1}).to_list(20)
    people = await names(item["person_id"] for item in roles)
    return {item["role"]: people.get(item["person_id"]) for item in roles}


async def cell_supervisors(cell: dict) -> list[str]:
    rows = await db.cell_network_assignments.find({"network_id": cell.get("network_id"), "role": "supervisor", "active": True}, {"_id": 0, "person_id": 1}).to_list(20)
    people = await names(item["person_id"] for item in rows)
    return [people[item["person_id"]] for item in rows if people.get(item["person_id"])]


async def cell_profile(answers: dict, user: dict) -> dict:
    cell_id = answers.get("celula")
    if not cell_id:
        return empty("Escoge la célula para traer sus datos.")
    cell = await db.cells.find_one({"cell_id": cell_id}, {"_id": 0})
    if not cell:
        return empty("La célula no está en el sistema.")
    roles = await cell_roles(cell_id)
    network = await db.cell_networks.find_one({"network_id": cell.get("network_id")}, {"_id": 0, "name": 1})
    mother = await db.cells.find_one({"cell_id": cell.get("mother_cell_id")}, {"_id": 0, "name": 1}) if cell.get("mother_cell_id") else None
    members = await db.cell_memberships.count_documents({"cell_id": cell_id, "active": True, "membership_type": "primary"})
    opened = utc(cell.get("opened_at"))
    age_days = (datetime.now(timezone.utc) - opened).days if opened else None
    supervisors = await cell_supervisors(cell)
    rows = [
        ["Célula", f"{cell.get('name')} ({cell.get('code')})"], ["Red", (network or {}).get("name") or "—"],
        ["Estado", {"active": "Activa", "planned": "Planificada", "paused": "En pausa", "closed": "Cerrada"}.get(cell.get("status"), cell.get("status") or "—")],
        ["Día y hora", f"{cell.get('meeting_day') or '—'} {cell.get('meeting_time') or ''}".strip()], ["Lugar", cell.get("address") or "—"],
        ["Líder", roles.get("cell_leader") or "Sin asignar"], ["Colíder", roles.get("assistant") or "Sin asignar"], ["Anfitrión", roles.get("host") or "Sin asignar"],
        ["Supervisor", ", ".join(supervisors) or "Sin asignar"], ["Integrantes activos", members],
        ["Abierta el", fmt_day(opened)], ["Antigüedad", f"{age_days} días" + (" · primeros 90 días: acompañamiento intensivo" if age_days is not None and age_days <= 90 else "") if age_days is not None else "—"],
        ["Célula madre", (mother or {}).get("name") or "—"],
    ]
    return {"rows": rows, "data": {"cell_id": cell_id, "name": cell.get("name"), "code": cell.get("code"), "members": members, "age_days": age_days,
                                   "leader": roles.get("cell_leader"), "network_id": cell.get("network_id")}, "note": None}


async def meetings_between(cell_id: str, start: datetime, end: datetime) -> dict:
    meetings = await db.cell_meetings.find({"cell_id": cell_id, "status": "completed", "scheduled_at": {"$gte": start, "$lt": end}}, {"_id": 0, "meeting_id": 1, "conversion_person_ids": 1}).to_list(200)
    ids = [item["meeting_id"] for item in meetings]
    attendance = await db.cell_meeting_attendance.find({"meeting_id": {"$in": ids}}, {"_id": 0, "status": 1, "is_visitor": 1, "is_new": 1}).to_list(10000) if ids else []
    present = sum(1 for item in attendance if item.get("status") == "present")
    return {"meetings": len(meetings), "present": present, "average": round(present / len(meetings), 1) if meetings else 0,
            "visitors": sum(1 for item in attendance if item.get("is_visitor")), "new": sum(1 for item in attendance if item.get("is_new")),
            "conversions": sum(len(item.get("conversion_person_ids") or []) for item in meetings)}


async def b02_count(cell_id: str, start: datetime, end: datetime) -> int:
    return await db.cap_form_submissions.count_documents({"form_code": "B-02", "status": {"$in": ["submitted", "reviewed"]}, "answers.celula": cell_id,
                                                          "answers.fecha": {"$gte": start.date().isoformat(), "$lt": end.date().isoformat()}})


async def cell_trend(answers: dict, user: dict) -> dict:
    cell_id, bounds = answers.get("celula"), week_bounds(answers)
    if not cell_id or not bounds:
        return empty("Escoge la célula y la semana para traer la asistencia.")
    end = bounds[1]
    last4 = await meetings_between(cell_id, end - timedelta(days=28), end)
    prev4 = await meetings_between(cell_id, end - timedelta(days=56), end - timedelta(days=28))
    reports = await b02_count(cell_id, end - timedelta(days=28), end)
    open_needs = await db.cell_needs.count_documents({"cell_id": cell_id, "status": {"$in": NEED_OPEN}})
    open_followups = await db.cell_followups.count_documents({"cell_id": cell_id, "status": {"$in": ["open", "in_progress"]}})
    if prev4["average"]:
        change = round(100 * (last4["average"] - prev4["average"]) / prev4["average"])
        trend = f"{'Sube' if change > 0 else 'Baja' if change < 0 else 'Igual'} {abs(change)} % frente a las 4 semanas anteriores"
    else:
        trend = "Sin datos de las 4 semanas anteriores"
    rows = [["Reuniones registradas (últimas 4 semanas)", last4["meetings"]], ["Asistencia promedio", last4["average"]], ["Tendencia", trend],
            ["Visitantes / nuevos", f"{last4['visitors']} / {last4['new']}"], ["Conversiones", last4["conversions"]],
            ["Reportes B-02 enviados (4 semanas)", f"{reports} de 4"], ["Necesidades abiertas", open_needs], ["Seguimientos abiertos", open_followups]]
    return {"rows": rows, "data": {"last4": last4, "prev4": prev4, "b02_reports": reports, "open_needs": open_needs}, "note": None}


async def cell_roster(cell_id: str, day: Optional[str]) -> dict:
    """Integrantes activos y, si la reunión de ese día ya se registró en Sistema Celular, su asistencia."""
    members = await db.cell_memberships.find({"cell_id": cell_id, "active": True}, {"_id": 0, "person_id": 1, "role": 1}).to_list(300)
    people = await names(item["person_id"] for item in members)
    recorded, meeting_id = {}, None
    start = utc(day)
    if start:
        meeting = await db.cell_meetings.find_one({"cell_id": cell_id, "scheduled_at": {"$gte": start, "$lt": start + timedelta(days=1)}}, {"_id": 0, "meeting_id": 1})
        if meeting:
            meeting_id = meeting["meeting_id"]
            async for item in db.cell_meeting_attendance.find({"meeting_id": meeting_id}, {"_id": 0, "person_id": 1, "status": 1}):
                recorded[item["person_id"]] = item["status"]
    items = [{"person_id": item["person_id"], "name": people.get(item["person_id"]) or "Persona", "role": item.get("role"), "recorded": recorded.get(item["person_id"])} for item in members]
    items.sort(key=lambda item: item["name"].lower())
    return {"items": items, "meeting_id": meeting_id, "from_system": bool(recorded)}


# ------------------------------------------------------------------ personas
async def person_journey(answers: dict, user: dict) -> dict:
    person_id = answers.get("persona")
    if not person_id:
        return empty("Escoge la persona para traer su recorrido.")
    registration = await db.visitor_registrations.find_one({"person_id": person_id, "status": {"$nin": ["discarded", "merged"]}}, {"_id": 0, "created_at": 1, "service": 1, "followup": 1, "front_duty": 1}, sort=[("created_at", 1)])
    enrollment = await db.process_enrollments.find_one({"process_key": "consolidation", "person_id": person_id, "status": {"$in": ["planned", "active", "paused", "completed"]}}, {"_id": 0}, sort=[("created_at", -1)])
    mentor_id = (enrollment or {}).get("mentor_person_id") or ((registration or {}).get("followup") or {}).get("assigned_person_id")
    membership = await db.cell_memberships.find_one({"person_id": person_id, "active": True, "membership_type": "primary"}, {"_id": 0, "cell_id": 1})
    cell = await db.cells.find_one({"cell_id": (membership or {}).get("cell_id")}, {"_id": 0, "name": 1}) if membership else None
    group = await db.front_groups.find_one({"front_group_id": ((registration or {}).get("front_duty") or {}).get("group_id")}, {"_id": 0, "name": 1}) if registration else None
    people = await names([mentor_id])
    steps = (((registration or {}).get("front_duty") or {}).get("steps") or {})
    done = [label for key, label in [("called", "llamado"), ("mcd", "Mi Conexión con Dios"), ("npt", "Nací Para Triunfar"), ("welcome_party", "Fiesta de Bienvenida")] if (steps.get(key) or {}).get("done")]
    stage = (enrollment or {}).get("current_stage_key")
    rows = [
        ["Origen", f"Visita del {fmt_day(registration['created_at'])}" + (f" · {registration.get('service', {}).get('label')}" if (registration or {}).get("service", {}).get("label") else "") if registration else "Sin registro de visita"],
        ["Grupo frontal de turno", (group or {}).get("name") or "—"], ["Mentor", people.get(mentor_id) or "Sin asignar"],
        ["Etapa en Consolidación", STAGE_LABELS.get(stage, "Aún no pasa a Consolidación") if enrollment else "Aún no pasa a Consolidación"],
        ["Pasos marcados por su mentor", ", ".join(done) or "Ninguno"], ["Célula", (cell or {}).get("name") or "Sin célula"],
    ]
    return {"rows": rows, "data": {"enrollment_id": (enrollment or {}).get("enrollment_id"), "stage": stage, "mentor_person_id": mentor_id}, "note": None}


async def leader_profile(answers: dict, user: dict) -> dict:
    person_id = answers.get("persona")
    if not person_id:
        return empty("Escoge la persona para traer sus funciones.")
    cell_roles_ = await db.cell_role_assignments.find({"person_id": person_id, "active": True}, {"_id": 0, "role": 1, "cell_id": 1}).to_list(20)
    cells = {item["cell_id"]: item.get("name") async for item in db.cells.find({"cell_id": {"$in": [r["cell_id"] for r in cell_roles_]}}, {"_id": 0, "cell_id": 1, "name": 1})}
    groups = await db.front_groups.find({"$or": [{"primary_leader_person_id": person_id}, {"co_leader_person_id": person_id}], "status": "active"}, {"_id": 0, "name": 1}).to_list(10)
    network = await db.cell_network_assignments.find({"person_id": person_id, "active": True}, {"_id": 0, "role": 1}).to_list(10)
    mentor = await db.mentor_badges.find_one({"person_id": person_id, "active": True}, {"_id": 1})
    evaluations = await db.cap_form_submissions.count_documents({"form_code": "D-03", "answers.persona": person_id, "status": {"$in": ["submitted", "reviewed"]}})
    rows = [["Funciones en células", ", ".join(f"{ROLE_LABELS.get(r['role'], r['role'])} de {cells.get(r['cell_id'], 'célula')}" for r in cell_roles_) or "Ninguna"],
            ["Grupos frontales que lidera", ", ".join(g.get("name") or "Grupo frontal" for g in groups) or "Ninguno"],
            ["Funciones de red", ", ".join({"supervisor": "Supervisor", "network_director": "Director de red", "general_coordinator": "Coordinación general"}.get(n["role"], n["role"]) for n in network) or "Ninguna"],
            ["Mentor activo", "Sí" if mentor else "No"], ["Evaluaciones D-03 anteriores", evaluations]]
    return {"rows": rows, "data": {}, "note": None}


async def my_week(answers: dict, user: dict) -> dict:
    bounds = week_bounds(answers)
    if not bounds:
        return empty("Escoge la semana.")
    start, end = bounds
    person_id = user.get("person_id")
    calls = {"reached": 0, "no_answer": 0, "other": 0}
    visits = await db.visitor_registrations.find({"followup.assigned_person_id": person_id}, {"_id": 0, "followup.results": 1, "front_duty.steps": 1}).to_list(300) if person_id else []
    steps = 0
    for doc in visits:
        for item in (doc.get("followup") or {}).get("results") or []:
            moment = utc(item.get("at"))
            if moment and start <= moment < end and item.get("by_user_id", user["user_id"]) == user["user_id"]:
                calls["reached" if item.get("outcome") in ("reached", "visit_done", "wants_more") else "no_answer" if item.get("outcome") == "no_answer" else "other"] += 1
        for value in ((doc.get("front_duty") or {}).get("steps") or {}).values():
            moment = utc((value or {}).get("at"))
            if (value or {}).get("done") and moment and start <= moment < end:
                steps += 1
    rows = [["Visitas a tu cargo", len(visits)], ["Contactos registrados (contestó)", calls["reached"]], ["Intentos sin respuesta", calls["no_answer"]],
            ["Otros contactos", calls["other"]], ["Pasos de seguimiento marcados", steps]]
    return {"rows": rows, "data": {"calls": calls, "steps": steps}, "note": None}


# ------------------------------------------------------------------ supervisor y puertas
async def supervisor_cells(answers: dict, user: dict) -> dict:
    bounds = period_bounds(answers)
    if not bounds:
        return empty("Escoge el período.")
    start, end = bounds
    networks = await db.cell_network_assignments.distinct("network_id", {"person_id": user.get("person_id"), "role": "supervisor", "active": True})
    cells = await db.cells.find({"network_id": {"$in": networks}, "status": {"$in": ["active", "planned", "paused"]}}, {"_id": 0, "cell_id": 1, "name": 1}).to_list(100) if networks else []
    if not cells:
        return empty("No tienes células asignadas como supervisor en el Sistema Celular.")
    weeks = max(1, round((end - start).days / 7))
    rows, data = [], []
    for cell in cells:
        stats = await meetings_between(cell["cell_id"], start, end)
        reports = await b02_count(cell["cell_id"], start, end)
        diag = await db.cap_form_submissions.find_one({"form_code": "C-001", "answers.celula": cell["cell_id"], "status": {"$in": ["submitted", "reviewed"]}}, {"_id": 0, "computed": 1}, sort=[("submitted_at", -1)])
        score = ((diag or {}).get("computed") or {}).get("matriz")
        rows.append([cell["name"], f"{stats['meetings']} reuniones · promedio {stats['average']} · B-02 {reports}/{weeks}" + (f" · C-001 {score['score']} ({score['band']})" if score else " · sin C-001")])
        data.append({"cell_id": cell["cell_id"], **stats, "b02_reports": reports, "c001": score})
    return {"rows": rows, "data": {"cells": data, "weeks": weeks}, "note": None}


async def door_activity(answers: dict, user: dict) -> dict:
    door_key, bounds = answers.get("puerta"), period_bounds(answers)
    if not door_key or not bounds:
        return empty("Escoge la puerta y el período.")
    start, end = bounds
    needs = await db.cell_needs.find({"assigned_door_key": door_key, "created_at": {"$gte": start, "$lt": end}}, {"_id": 0, "status": 1, "person_id": 1, "need_type": 1}).to_list(2000)
    pending_before = await db.cell_needs.count_documents({"assigned_door_key": door_key, "created_at": {"$lt": start}, "status": {"$in": NEED_OPEN}})
    done = sum(1 for item in needs if item.get("status") in NEED_DONE)
    people = len({item["person_id"] for item in needs if item.get("person_id")})
    rows = [["Solicitudes recibidas en el período", len(needs)], ["Atendidas", done], ["Pendientes", len(needs) - done],
            ["Pendientes de períodos anteriores", pending_before], ["Personas únicas atendidas", people]]
    return {"rows": rows, "data": {"received": len(needs), "done": done, "pending": len(needs) - done, "people": people}, "note": None}


# ------------------------------------------------------------------ dirección
async def cap_overview(answers: dict, user: dict) -> dict:
    bounds = period_bounds(answers)
    if not bounds:
        return empty("Escoge el período.")
    start, end = bounds
    active_cells = await db.cells.count_documents({"status": "active"})
    meetings = await db.cell_meetings.find({"status": "completed", "scheduled_at": {"$gte": start, "$lt": end}}, {"_id": 0, "meeting_id": 1, "conversion_person_ids": 1}).to_list(5000)
    ids = [item["meeting_id"] for item in meetings]
    present = await db.cell_meeting_attendance.count_documents({"meeting_id": {"$in": ids}, "status": "present"}) if ids else 0
    visitors = await db.visitor_registrations.count_documents({"created_at": {"$gte": start, "$lt": end}, "status": {"$nin": ["discarded", "merged"]}, "test_data": {"$ne": True}})
    new_cells = await db.cells.count_documents({"opened_at": {"$gte": start.date().isoformat(), "$lt": end.date().isoformat()}})
    stage_counts = {}
    async for item in db.process_enrollments.aggregate([{"$match": {"process_key": "consolidation", "status": {"$in": ["active", "planned", "paused"]}}}, {"$group": {"_id": "$current_stage_key", "n": {"$sum": 1}}}]):
        stage_counts[item["_id"]] = item["n"]
    completed = await db.process_enrollments.count_documents({"process_key": "consolidation", "status": "completed", "updated_at": {"$gte": start, "$lt": end}})
    needs = await db.cell_needs.find({"created_at": {"$gte": start, "$lt": end}, "assigned_door_key": {"$ne": None}}, {"_id": 0, "status": 1}).to_list(5000)
    health = None
    try:
        from front_group_health import followup_health
        report = await followup_health(group_id=None, days=max(7, min(365, (end - start).days)), current_user=user)
        health = report["totals"]
    except Exception:  # noqa: BLE001 — el semáforo es un dato más, no bloquea el formulario
        health = None
    in_route = sum(stage_counts.values())
    rows = [["Células activas", active_cells], ["Células nuevas en el período", new_cells], ["Reuniones de célula registradas", len(meetings)],
            ["Asistencias registradas", present], ["Conversiones en células", sum(len(m.get("conversion_person_ids") or []) for m in meetings)],
            ["Visitas registradas en la tableta", visitors],
            ["Personas en la ruta de consolidación", in_route],
            ["Por etapa", ", ".join(f"{STAGE_LABELS.get(k, k)}: {v}" for k, v in sorted(stage_counts.items(), key=lambda kv: STAGES.index(kv[0]) if kv[0] in STAGES else 99)) or "—"],
            ["Completaron la ruta en el período", completed],
            ["Solicitudes a las nueve puertas", f"{len(needs)} (atendidas {sum(1 for n in needs if n.get('status') in NEED_DONE)})"]]
    if health and health.get("total"):
        rows.append(["Seguimiento a visitas (semáforo)", f"{health['health_pct']} % al día · {health['red']} sin seguimiento · {health['delivered_pct']} % entregadas en la Fiesta"])
    return {"rows": rows, "data": {"active_cells": active_cells, "meetings": len(meetings), "present": present, "visitors": visitors, "stages": stage_counts, "health": health}, "note": None}


async def form_compliance(answers: dict, user: dict) -> dict:
    bounds = period_bounds(answers)
    if not bounds:
        return empty("Escoge el período.")
    start, end = bounds
    counts = {}
    async for item in db.cap_form_submissions.aggregate([{"$match": {"status": {"$in": ["submitted", "reviewed"]}, "submitted_at": {"$gte": start, "$lt": end}}}, {"$group": {"_id": "$form_code", "n": {"$sum": 1}}}]):
        counts[item["_id"]] = item["n"]
    pending = await db.cap_form_requests.count_documents({"status": "pending", "due_date": {"$lt": end.date().isoformat()}})
    weeks = max(1, round((end - start).days / 7))
    active_cells = await db.cells.count_documents({"status": "active"})
    expected_b02 = active_cells * weeks
    rows = [["B-02 recibidos / esperados", f"{counts.get('B-02', 0)} / {expected_b02}" + (f" · faltan {expected_b02 - counts.get('B-02', 0)}" if expected_b02 > counts.get("B-02", 0) else "")],
            ["Pedidos vencidos sin enviar", pending],
            ["Enviados por formulario", ", ".join(f"{k}: {v}" for k, v in sorted(counts.items())) or "Ninguno"]]
    return {"rows": rows, "data": {"counts": counts, "overdue_requests": pending, "expected_b02": expected_b02}, "note": None}


async def cycle_summary(answers: dict, user: dict) -> dict:
    bounds = period_bounds(answers)
    if not bounds:
        return empty("Escoge el período.")
    start, end = bounds
    base = {"status": {"$in": ["submitted", "reviewed"]}, "submitted_at": {"$gte": start, "$lt": end}}
    d01 = await db.cap_form_submissions.find({**base, "form_code": "D-01"}, {"_id": 0, "findings": 1}).to_list(100)
    findings = sum(len(item.get("findings") or []) for item in d01)
    d02 = await db.cap_form_submissions.find({**base, "form_code": "D-02"}, {"_id": 0, "answers.verificacion": 1}).to_list(1000)
    resolved = sum(1 for item in d02 if (item.get("answers") or {}).get("verificacion") == "Resuelto")
    d03 = await db.cap_form_submissions.count_documents({**base, "form_code": "D-03"})
    rows = [["Evaluaciones D-01", len(d01)], ["Hallazgos identificados", findings], ["Planes de acción D-02", len(d02)],
            ["Resueltos con evidencia", resolved], ["Pendientes o con ajuste", len(d02) - resolved], ["Evaluaciones de liderazgo D-03", d03]]
    return {"rows": rows, "data": {"d01": len(d01), "findings": findings, "d02": len(d02), "resolved": resolved, "d03": d03}, "note": None}


SOURCES = {
    "cell_profile": cell_profile, "cell_trend": cell_trend, "person_journey": person_journey, "leader_profile": leader_profile,
    "my_week": my_week, "supervisor_cells": supervisor_cells, "door_activity": door_activity, "cap_overview": cap_overview,
    "form_compliance": form_compliance, "cycle_summary": cycle_summary,
}


async def derive(source: str, answers: dict, user: dict) -> dict:
    handler = SOURCES.get(source)
    if not handler:
        return empty("Dato no disponible.")
    try:
        return await handler(answers or {}, user)
    except Exception:  # noqa: BLE001 — un dato del sistema que falla no impide llenar el formulario
        import logging
        logging.getLogger(__name__).exception("Fuente %s falló", source)
        return empty("No se pudo traer este dato del sistema en este momento.")
