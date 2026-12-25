"""«¿Quién está al día?»: todo lo que se le asigna a cada persona, en un solo lugar.

Junta, por persona, lo que la plataforma ya sabe que se debía hacer y a tiempo:
  - Formularios CAP del calendario (semanales, mensuales…) vencidos o justificados.
  - Formularios que la coordinación pidió y siguen sin llenar después de su fecha.
  - Seguimiento a personas (visitas asignadas): rojo/amarillo del semáforo. Si una visita
    lleva días sin repartir, la responsabilidad es del líder del grupo de turno.
  - Trabajos asignados (al grupo o a la persona) vencidos sin «lo hice», o con «no lo hice».
  - Consolidación y «Mi Trabajo» del mentor: próxima acción vencida, persona parada (regla
    única de 7 días sin actividad), sin próxima acción, casas y visitas asignadas atrasadas.
Una misma persona no se cuenta dos veces para el mismo mentor (visita y expediente).
Lo ven la pastora, la coordinación general y Consolidación (toda la iglesia) y cada líder
de grupo frontal (su rama). No calcula nada nuevo: usa las mismas reglas de cada módulo.
"""
import logging
from collections import defaultdict
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/accountability", tags=["accountability"])


def aware(value) -> Optional[datetime]:
    if not isinstance(value, datetime):
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def blank(pid: str) -> dict:
    return {
        "person_id": pid, "name": None, "groups": [],
        "forms": {"overdue": 0, "excused": 0, "late": 0, "delivered": 0, "expected": 0, "pending": 0, "items": [], "done_items": [], "pending_items": []},
        "requests": {"overdue": 0, "items": []},
        "visits": {"red": 0, "yellow": 0, "green": 0, "total": 0, "items": []},
        "work": {"overdue": 0, "not_done": 0, "excused": 0, "done": 0, "items": []},
        "consolidation": {"overdue": 0, "stalled": 0, "no_next": 0, "total": 0, "items": []},
        "exams": {"overdue": 0, "reinforce": 0, "passed": 0, "items": []},
    }


def has_tasks(row: dict) -> bool:
    f, v, w, c, e = row["forms"], row["visits"], row["work"], row["consolidation"], row["exams"]
    return bool(f["expected"] + f["delivered"] + f["overdue"] + f["late"] + f["excused"] + f.get("pending", 0) + row["requests"]["overdue"] + v["total"]
                + w["done"] + w["not_done"] + w["overdue"] + w["excused"] + c["total"] + c["overdue"] + c["stalled"] + e["overdue"] + e["reinforce"] + e["passed"])


def classify_person(row: dict) -> tuple[str, int]:
    """red: algo vencido · yellow: algo tarde o justificado · green: cumplió (entregó o hizo algo y nada vencido) ·
    pending: le toca y está a tiempo, pero todavía no ha hecho nada (no cuenta como «bien») ·
    none: todavía no tiene nada asignado que medir."""
    if not has_tasks(row):
        return "none", 0
    c = row["consolidation"]
    red = row["forms"]["overdue"] + row["requests"]["overdue"] + row["visits"]["red"] + row["work"]["overdue"] + row["work"]["not_done"] + c["overdue"] + c["stalled"] + row["exams"]["overdue"]
    yellow = row["forms"]["excused"] + row["forms"]["late"] + row["visits"]["yellow"] + row["work"]["excused"] + c["no_next"] + row["exams"]["reinforce"]
    if red:
        return "red", red * 10 + yellow
    if yellow:
        return "yellow", yellow
    # Verde = CUMPLIÓ: ya entregó o hizo algo de lo que le tocaba. Tener tareas a tiempo sin haber
    # hecho nada todavía no es «bien»: es «por entregar» (gris).
    done = row["forms"]["delivered"] + row["visits"]["green"] + row["work"]["done"] + row["exams"]["passed"]
    if done:
        return "green", 0
    return "pending", 0


@router.get("", response_model=dict)
async def accountability(current_user: dict = Depends(get_current_user)):
    from cap_forms_schedule import viewer_scope
    scope = await viewer_scope(current_user)
    if scope is not None and not scope:
        raise HTTPException(status_code=403, detail="Esto lo ven la pastora, la coordinación general, Consolidación y los líderes de grupo frontal")
    return await build(scope, current_user)


async def build(scope: Optional[set], current_user: dict) -> dict:
    from cap_forms_schedule import iso_dt, obligations, person_names, today
    from cap_forms_catalog import FORMS_BY_CODE

    people: dict[str, dict] = {}
    counted_people: dict[str, set] = defaultdict(set)  # mentor → personas/expedientes ya contados (no repetir)

    def row(pid: Optional[str]) -> Optional[dict]:
        if not pid or (scope is not None and pid not in scope):
            return None
        return people.setdefault(pid, blank(pid))

    # 1) Formularios del calendario.
    try:
        for item in await obligations():
            if item["status"] == "pending":
                # Le toca entregar y todavía está a tiempo: SÍ tiene tarea (no es «sin tareas aún»), y va al día.
                for pid in item["people"]:
                    r = row(pid)
                    if r:
                        r["forms"]["pending"] += 1
                        r["forms"]["pending_items"].append({"form_code": item["form_code"], "title": FORMS_BY_CODE[item["form_code"]]["title"],
                                                            "period_label": item["period_label"], "due": item["due"]})
                continue
            for pid in item["people"]:
                r = row(pid)
                if not r:
                    continue
                f = r["forms"]
                f["expected"] += 1
                if item["status"] in ("on_time", "late"):
                    f["delivered"] += 1
                    f["done_items"].append({"form_code": item["form_code"], "title": FORMS_BY_CODE[item["form_code"]]["title"], "period_label": item["period_label"],
                                            "late": item["status"] == "late"})
                if item["status"] in ("overdue", "excused", "late"):
                    f[item["status"]] += 1
                if item["status"] in ("overdue", "excused"):
                    f["items"].append({"form_code": item["form_code"], "title": FORMS_BY_CODE[item["form_code"]]["title"], "period_label": item["period_label"],
                                       "ctx_label": item["ctx_label"], "status": item["status"], "due": item["due"],
                                       "note": (item.get("excuse") or {}).get("note")})
    except Exception:  # noqa: BLE001 - un módulo con problemas no debe esconder los demás
        logger.exception("accountability: formularios")

    # 2) Formularios pedidos por la coordinación y no llenados a tiempo.
    now_day = today().isoformat()
    async for req in db.cap_form_requests.find({"status": "pending", "due_date": {"$ne": None, "$lt": now_day}}, {"_id": 0}):
        r = row(req.get("assignee_person_id"))
        if r:
            r["requests"]["overdue"] += 1
            r["requests"]["items"].append({"form_code": req["form_code"], "title": FORMS_BY_CODE.get(req["form_code"], {}).get("title"),
                                           "due": req.get("due_date"), "requested_by": req.get("requested_by_name"),
                                           "note": (req.get("last_report") or {}).get("note")})

    # 3) Seguimiento a personas (semáforo de visitas).
    try:
        from front_group_health import followup_health
        health = await followup_health(group_id=None, days=60, current_user=current_user)
        leaders: dict[str, list[str]] = {}
        reg_ids = [v["registration_id"] for v in health["visits"]]
        links = {d["registration_id"]: d async for d in db.visitor_registrations.find(
            {"registration_id": {"$in": reg_ids}}, {"_id": 0, "registration_id": 1, "person_id": 1, "followup.enrollment_id": 1})}
        for visit in health["visits"]:
            link = links.get(visit["registration_id"]) or {}
            if visit.get("mentor_person_id"):
                counted_people[visit["mentor_person_id"]].update(filter(None, [link.get("person_id"), (link.get("followup") or {}).get("enrollment_id")]))
            pid = visit.get("mentor_person_id")
            reason = visit["reason"]
            if not pid and visit["color"] != "green" and not visit.get("delivered"):
                gid = visit["group_id"]
                if gid not in leaders:
                    leaders[gid] = await db.front_group_assignments.distinct("person_id", {"front_group_id": gid, "role": "leader", "active": True})
                targets = leaders[gid]
                reason = f"{reason} · le toca repartirla al líder del grupo"
            else:
                targets = [pid] if pid else []
            for target in targets:
                r = row(target)
                if not r:
                    continue
                v = r["visits"]
                v["total"] += 1
                v[visit["color"]] += 1
                if visit["color"] != "green":
                    v["items"].append({"name": visit["name"], "color": visit["color"], "reason": reason, "group_name": visit.get("group_name"),
                                       "registration_id": visit["registration_id"],
                                       "note": (visit.get("last_report") or {}).get("note")})
    except HTTPException:
        pass
    except Exception:  # noqa: BLE001
        logger.exception("accountability: visitas")

    # 4) Trabajos asignados.
    now = datetime.now(timezone.utc)
    works = await db.front_group_work_assignments.find({"active": True}, {"_id": 0, "assignment_id": 1, "title": 1, "assigned_group_id": 1,
                                                                         "assigned_person_id": 1, "due_at": 1, "reports": 1}).to_list(5000)
    members_cache: dict[str, list[str]] = {}
    for work in works:
        if work.get("assigned_person_id"):
            targets = [work["assigned_person_id"]]
        else:
            gid = work.get("assigned_group_id")
            if gid not in members_cache:
                members_cache[gid] = await db.front_group_assignments.distinct("person_id", {"front_group_id": gid, "active": True})
            targets = members_cache[gid]
        due = aware(work.get("due_at"))
        for pid in targets:
            r = row(pid)
            if not r:
                continue
            mine = [rep for rep in work.get("reports", []) if rep.get("by_person_id") == pid]
            last = mine[-1] if mine else None
            outcome = (last or {}).get("outcome")
            w = r["work"]
            status = None
            if outcome == "done":
                w["done"] += 1
            elif outcome == "not_done":
                w["not_done"] += 1
                status = "not_done"
            elif outcome == "excused":
                w["excused"] += 1
                status = "excused"
            elif due and due < now:
                w["overdue"] += 1
                status = "overdue"
            if status:
                w["items"].append({"title": work.get("title"), "status": status, "due": iso_dt(due), "note": (last or {}).get("note")})

    # 5) Consolidación y «Mi Trabajo» del mentor: personas en Consolidación, contactos con
    #    seguimiento, visitas asignadas y casas por regresar. Misma lista que ve el mentor.
    try:
        from count_rules import is_stalled, last_done_by_enrollment
        from my_work import _zone, pending_items
        mentor_ids = set(await db.mentor_badges.distinct("person_id", {"active": True}))
        mentor_ids |= set(await db.process_enrollments.distinct("mentor_person_id", {"process_key": "consolidation", "status": {"$in": ["active", "paused", "planned"]}}))
        mentor_ids = {pid for pid in mentor_ids if pid and (scope is None or pid in scope)}
        zone = await _zone()
        now_dt = datetime.now(timezone.utc)
        for mentor in mentor_ids:
            items = await pending_items(mentor, None, zone)
            enrollment_ids = [i["enrollment_id"] for i in items if i.get("kind") == "person"]
            last_done = await last_done_by_enrollment(enrollment_ids) if enrollment_ids else {}
            enrollments = {e["enrollment_id"]: e async for e in db.process_enrollments.find({"enrollment_id": {"$in": enrollment_ids}}, {"_id": 0})} if enrollment_ids else {}
            seen = set(counted_people.get(mentor, set()))
            r = row(mentor)
            if not r:
                continue
            c = r["consolidation"]
            for item in items:
                key = item.get("person_id") or item.get("enrollment_id") or item.get("id")
                if item.get("kind") != "household" and (key in seen or item.get("enrollment_id") in seen):
                    continue  # ya está contado (en el semáforo de visitas o en otra fuente)
                seen.add(key)
                status = None
                if item["bucket"] == "overdue":
                    status = "overdue"
                elif item.get("kind") == "person" and enrollments.get(item["enrollment_id"]) and is_stalled(enrollments[item["enrollment_id"]], last_done.get(item["enrollment_id"]), now_dt):
                    status = "stalled"
                elif item.get("kind") == "person" and not item.get("due_date"):
                    status = "no_next"
                c["total"] += 1  # también las casas: si no, lo vencido podía pasar del total y salir negativo
                if status:
                    c[status] += 1
                    c["items"].append({"title": item.get("title"), "kind": item.get("kind"), "status": status, "next_action": item.get("next_action"),
                                       "due": item.get("due_date"), "stage": item.get("subtitle") if item.get("kind") == "person" else None,
                                       # Para ir directo al caso desde «Le falta».
                                       "link": f"/procesos/consolidacion/{item['enrollment_id']}" if item.get("kind") == "person" and item.get("enrollment_id") else "/procesos/consolidacion/mi-panel"})
    except Exception:  # noqa: BLE001
        logger.exception("accountability: consolidación")

    # 6) Exámenes: no presentado después de la fecha límite (rojo) o «necesita reforzar» (amarillo).
    try:
        from exams import EXAMS, audience_people, exam_settings
        for exam in EXAMS:
            settings = await exam_settings(exam["exam_id"])
            results: dict[str, float] = {}
            async for res in db.exam_results.find({"exam_id": exam["exam_id"], "superseded": {"$ne": True}}, {"_id": 0, "person_id": 1, "pct": 1}):
                results[res["person_id"]] = max(results.get(res["person_id"], 0), res["pct"])
            for pid in set(await audience_people(exam)) | set(results):
                r = row(pid)
                if not r:
                    continue
                e = r["exams"]
                if pid in results:
                    from exams_catalog import band
                    b = band(results[pid])
                    if b["passed"]:
                        e["passed"] += 1
                    else:
                        e["reinforce"] += 1
                        e["items"].append({"title": exam["title"], "status": "reinforce", "pct": results[pid]})
                elif settings.get("due_date") and settings["due_date"] < now_day:
                    e["overdue"] += 1
                    e["items"].append({"title": exam["title"], "status": "overdue", "due": settings["due_date"]})
    except Exception:  # noqa: BLE001
        logger.exception("accountability: exámenes")

    # Nombres y grupo de cada persona.
    names = await person_names(set(people))
    memberships = await db.front_group_assignments.find({"person_id": {"$in": list(people)}, "active": True}, {"_id": 0, "person_id": 1, "front_group_id": 1, "role": 1}).to_list(10000)
    group_names = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({"front_group_id": {"$in": list({m["front_group_id"] for m in memberships})}}, {"_id": 0, "front_group_id": 1, "name": 1})}
    by_person = defaultdict(list)
    for m in memberships:
        label = group_names.get(m["front_group_id"]) or "Grupo frontal"
        by_person[m["person_id"]].append(f"{label}{' (líder)' if m.get('role') == 'leader' else ''}")

    from cap_forms_schedule import pastoral_person_ids
    pastoral = await pastoral_person_ids()
    rows = []
    for pid, r in people.items():
        if pid in pastoral:
            continue  # la pastora supervisa: no aparece como «atrasada»
        r["name"] = names.get(pid) or "Persona"
        r["groups"] = by_person.get(pid, [])
        r["color"], r["weight"] = classify_person(r)
        rows.append(r)
    order = {"red": 0, "yellow": 1, "pending": 2, "green": 3, "none": 4}
    rows.sort(key=lambda item: (order[item["color"]], -item["weight"], item["name"]))

    totals = {
        "people": len(rows), "red": sum(1 for r in rows if r["color"] == "red"), "yellow": sum(1 for r in rows if r["color"] == "yellow"),
        "green": sum(1 for r in rows if r["color"] == "green"), "pending": sum(1 for r in rows if r["color"] == "pending"),
        "none": sum(1 for r in rows if r["color"] == "none"),
        "forms_overdue": sum(r["forms"]["overdue"] for r in rows), "requests_overdue": sum(r["requests"]["overdue"] for r in rows),
        "visits_red": sum(r["visits"]["red"] for r in rows), "work_overdue": sum(r["work"]["overdue"] + r["work"]["not_done"] for r in rows),
        "exams_overdue": sum(r["exams"]["overdue"] for r in rows), "exams_reinforce": sum(r["exams"]["reinforce"] for r in rows),
        "consolidation_behind": sum(r["consolidation"]["overdue"] + r["consolidation"]["stalled"] for r in rows),
    }
    return {"scope": "iglesia" if scope is None else "mi_rama", "totals": totals, "people": rows[:500]}


# ------------------------------------------------------------------ avance personal
SYSTEM_VIEWER = {"user_id": "system", "rol": "pastor", "person_id": None, "nombre": "Sistema"}


def pct(part: float, whole: float) -> Optional[float]:
    return round(max(0.0, min(100.0, 100 * part / whole)), 1) if whole else None


def progress_scores(r: dict, exam_avg: Optional[float]) -> dict:
    """Cuánto aprende y cuánto responde a lo que se le asigna, en porcentajes (0–100)."""
    f, v, w, c = r["forms"], r["visits"], r["work"], r["consolidation"]
    parts = {
        "aprendizaje": {"label": "Aprendizaje (exámenes: presentó, a tiempo y nota)", "pct": exam_avg},
        "formularios": {"label": "Formularios entregados", "pct": pct(f["delivered"], f["expected"] + r["requests"]["overdue"])},
        "seguimiento": {"label": "Seguimiento a personas al día", "pct": pct(v["green"], v["total"])},
        "consolidacion": {"label": "Consolidación al día", "pct": pct(c["total"] - c["overdue"] - c["stalled"], c["total"])},
        "trabajos": {"label": "Trabajos hechos", "pct": pct(w["done"], w["done"] + w["not_done"] + w["overdue"] + w["excused"])},
    }
    values = [p["pct"] for p in parts.values() if p["pct"] is not None]
    overall = round(sum(values) / len(values), 1) if values else None
    from exams_catalog import band
    return {"overall": overall, "band": band(overall) if overall is not None else None, "parts": parts}


async def exam_learning(person_id: str, exams: list[dict]) -> tuple[list[dict], Optional[float]]:
    """Puntos de aprendizaje por examen (0–100):
    20 por presentarlo + 20 por hacerlo a tiempo (antes de la fecha límite) + 60 × su nota.
    Un examen vencido y no presentado vale 0; uno sin vencer y sin presentar todavía no cuenta."""
    from cap_forms_schedule import today
    from exams import EXAMS, audience_people, exam_settings
    by_exam: dict[str, dict] = {}
    for e in exams:
        cur = by_exam.get(e["exam_id"])
        if not cur or e["pct"] > cur["pct"]:
            by_exam[e["exam_id"]] = e
    first_at = {}
    for e in exams:
        first_at.setdefault(e["exam_id"], e.get("created_at"))
    out = []
    for exam in EXAMS:
        settings = await exam_settings(exam["exam_id"])
        due = settings.get("due_date")
        taken = by_exam.get(exam["exam_id"])
        in_audience = person_id in await audience_people(exam)
        if not taken:
            if in_audience and due and due < today().isoformat():
                out.append({"exam_id": exam["exam_id"], "title": exam["title"], "presented": False, "on_time": False, "grade": 0, "points": 0})
            continue
        at = first_at.get(exam["exam_id"])
        day = at.date().isoformat() if hasattr(at, "date") else str(at or "")[:10]
        on_time = not due or (bool(day) and day <= due)
        points = round(20 + (20 if on_time else 0) + 0.6 * taken["pct"], 1)
        out.append({"exam_id": exam["exam_id"], "title": exam["title"], "presented": True, "on_time": on_time, "grade": taken["pct"], "points": points})
    avg = round(sum(x["points"] for x in out) / len(out), 1) if out else None
    return out, avg


async def can_see_person(viewer: dict, person_id: str) -> bool:
    """Ve el avance: la persona, la pastora/coordinación, su líder de rama de grupo frontal, y los
    líderes directamente conectados (encargado/líder/asistente de su Puerta, líder de su célula).
    Departamentos aislados no."""
    from cap_forms_schedule import viewer_scope
    if person_id == viewer.get("person_id"):
        return True
    scope = await viewer_scope(viewer)
    if scope is None or person_id in scope:
        return True
    me = viewer.get("person_id")
    if not me:
        return False
    my_doors = await db.door_assignments.distinct("door_key", {"person_id": me, "active": True, "role": {"$in": ["supervisor", "door_leader", "assistant"]}})
    if my_doors and await db.door_assignments.find_one({"person_id": person_id, "active": True, "door_key": {"$in": my_doors}}, {"_id": 1}):
        return True
    my_cells = await db.cell_role_assignments.distinct("cell_id", {"person_id": me, "active": True, "role": {"$in": ["cell_leader", "assistant"]}})
    if my_cells and await db.cell_memberships.find_one({"person_id": person_id, "active": True, "cell_id": {"$in": my_cells}}, {"_id": 1}):
        return True
    return False


@router.get("/person/{person_id}", response_model=dict)
async def person_progress(person_id: str, current_user: dict = Depends(get_current_user)):
    """Avance de una persona: la propia persona, la pastora, la coordinación o su líder de rama."""
    if not await can_see_person(current_user, person_id):
        raise HTTPException(status_code=403, detail="Solo su líder inmediato, la pastora o la coordinación ven este avance")
    data = await build({person_id}, SYSTEM_VIEWER)
    row = next((r for r in data["people"] if r["person_id"] == person_id), None)
    exams = await db.exam_results.find({"person_id": person_id, "superseded": {"$ne": True}}, {"_id": 0, "exam_id": 1, "pct": 1, "created_at": 1}).sort("created_at", 1).to_list(200)
    exam_points, exam_avg = await exam_learning(person_id, exams)
    best = {e["exam_id"] for e in exams}
    if not row:
        from exams_catalog import band
        return {"person_id": person_id, "has_data": bool(best) or bool(exam_points), "exam_points": exam_points, "overall": exam_avg, "band": band(exam_avg) if exam_avg is not None else None,
                "parts": {"aprendizaje": {"label": "Aprendizaje (exámenes)", "pct": exam_avg}}, "color": "green", "row": None,
                "exam_history": [{"pct": e["pct"], "at": e["created_at"].isoformat() if hasattr(e.get("created_at"), "isoformat") else e.get("created_at")} for e in exams]}
    scores = progress_scores(row, exam_avg)
    return {"person_id": person_id, "has_data": row["color"] != "none" or bool(exam_points), "exam_points": exam_points, **scores, "color": row["color"], "row": row,
            "exam_history": [{"pct": e["pct"], "at": e["created_at"].isoformat() if hasattr(e.get("created_at"), "isoformat") else e.get("created_at")} for e in exams]}


# ------------------------------------------------------------------ «¿Cómo van mis líderes?»
import time as _time

_CACHE: dict = {"at": 0.0, "data": None}
CACHE_SECONDS = 60


async def church_progress() -> dict:
    """Avance de todas las personas (se reutiliza 60 s para que bajar de nivel sea rápido)."""
    if _CACHE["data"] is not None and _time.monotonic() - _CACHE["at"] < CACHE_SECONDS:
        return _CACHE["data"]
    from cap_forms_schedule import today
    from exams import EXAMS, audience_people, exam_settings
    data = await build(None, SYSTEM_VIEWER)
    rows = {r["person_id"]: r for r in data["people"]}
    # Exámenes en bloque: 20 presentó + 20 a tiempo + 60 × nota; vencido sin presentar = 0.
    points: dict[str, list[float]] = defaultdict(list)
    today_s = today().isoformat()
    for exam in EXAMS:
        settings = await exam_settings(exam["exam_id"])
        due = settings.get("due_date")
        best: dict[str, float] = {}
        first: dict[str, str] = {}
        async for res in db.exam_results.find({"exam_id": exam["exam_id"], "superseded": {"$ne": True}}, {"_id": 0, "person_id": 1, "pct": 1, "created_at": 1}).sort("created_at", 1):
            best[res["person_id"]] = max(best.get(res["person_id"], 0), res["pct"])
            at = res.get("created_at")
            first.setdefault(res["person_id"], at.date().isoformat() if hasattr(at, "date") else str(at or "")[:10])
        for pid, grade in best.items():
            on_time = not due or first.get(pid, "") <= due
            points[pid].append(20 + (20 if on_time else 0) + 0.6 * grade)
        if due and due < today_s:
            for pid in set(await audience_people(exam)) - set(best):
                points[pid].append(0)
    people: dict[str, dict] = {}
    for pid in set(rows) | set(points):
        exam_avg = round(sum(points[pid]) / len(points[pid]), 1) if points.get(pid) else None
        row = rows.get(pid)
        if row:
            scores = progress_scores(row, exam_avg)
            people[pid] = {"person_id": pid, "name": row["name"], "overall": scores["overall"], "band": scores["band"], "color": row["color"]}
        else:
            from exams_catalog import band
            people[pid] = {"person_id": pid, "name": None, "overall": exam_avg, "band": band(exam_avg) if exam_avg is not None else None, "color": "green"}
    result = {"people": people}
    _CACHE.update(at=_time.monotonic(), data=result)
    return result


def health_of(overall: Optional[float], counts: dict, total: int) -> str:
    if total == 0 and overall is None:
        return "none"
    if (overall is not None and overall < 70) or (total and counts["red"] / total >= 0.34):
        return "red"
    if (overall is not None and overall < 80) or counts["red"]:
        return "yellow"
    return "green"


def person_state(p: Optional[dict]) -> str:
    """green/yellow/red; «none» = todavía no tiene tareas que medir (no cuenta como «bien»).
    El color ya viene decidido por classify_person (que mira si tiene tareas, aunque estén a tiempo)."""
    if not p:
        return "none"
    return p.get("color") or "none"


def summarize(person_ids: list[str], progress: dict) -> dict:
    """Salud de un grupo = cuánta de su gente CON TAREAS está al día: verdes cuentan completo,
    amarillos la mitad, rojos nada. Quien aún no tiene tareas va aparte («sin tareas aún»)."""
    counts = {"red": 0, "yellow": 0, "green": 0, "pending": 0, "none": 0}
    for pid in person_ids:
        counts[person_state(progress.get(pid))] += 1
    # «Por entregar» cuenta como medido pero no suma: solo lo cumplido sube el porcentaje.
    measured = counts["green"] + counts["yellow"] + counts["red"] + counts["pending"]
    overall = round(100 * (counts["green"] + 0.5 * counts["yellow"]) / measured, 1) if measured else None
    return {"overall": overall, "counts": counts, "total": len(person_ids), "measured": measured, "health": health_of(overall, counts, measured)}


async def group_summary(group: dict, progress: dict, with_branch: bool = True) -> dict:
    from cap_forms_schedule import person_names
    members = await db.front_group_assignments.distinct("person_id", {"front_group_id": group["front_group_id"], "active": True})
    leaders = [x for x in [group.get("primary_leader_person_id"), group.get("co_leader_person_id")] if x]
    names = await person_names(set(leaders))
    children = await db.front_groups.count_documents({"parent_group_id": group["front_group_id"], "status": {"$ne": "archived"}})
    cells = await db.cells.count_documents({"front_group_id": group["front_group_id"], "status": {"$in": ["planned", "active", "paused"]}})
    stats = summarize([m for m in members if m], progress)
    return {"front_group_id": group["front_group_id"], "name": group.get("name"), "leaders": " y ".join(names.get(x) or "" for x in leaders).strip(" y") or None,
            "children": children, "cells": cells, **stats}


async def cell_summary(cell: dict, progress: dict) -> dict:
    from cap_forms_schedule import person_names, today
    # Solo cuentan los que trabajan en la célula: líder, colíder y obreros (marcados «dispuestos a trabajar»).
    # Los demás integrantes no entregan formularios: no suman ni restan.
    staff = await db.cell_role_assignments.distinct("person_id", {"cell_id": cell["cell_id"], "active": True, "role": {"$in": ["cell_leader", "assistant"]}})
    workers = await db.cell_memberships.distinct("person_id", {"cell_id": cell["cell_id"], "active": True, "precell_worker": True})
    members = list(set(staff) | set(workers))
    leader = await db.cell_role_assignments.find_one({"cell_id": cell["cell_id"], "role": "cell_leader", "active": True}, {"_id": 0, "person_id": 1})
    names = await person_names({leader["person_id"]} if leader else set())
    last = await db.cap_form_submissions.find_one({"answers.celula": cell["cell_id"], "form_code": "B-02", "status": {"$in": ["submitted", "reviewed"]}},
                                                  {"_id": 0, "answers.fecha": 1, "submitted_at": 1}, sort=[("submitted_at", -1)])
    last_day = ((last or {}).get("answers") or {}).get("fecha") or (iso_day(last.get("submitted_at")) if last else None)
    try:
        days = (today() - datetime.fromisoformat(str(last_day)[:10]).date()).days if last_day else None
    except ValueError:
        days = None
    stats = summarize([m for m in members if m], progress)
    report = "none" if days is None else ("red" if days > 14 else "yellow" if days > 7 else "green")
    health = stats["health"]
    if cell.get("status") == "active" and report in ("red", "none"):
        health = "red"
    elif report == "yellow" and health == "green":
        health = "yellow"
    return {"cell_id": cell["cell_id"], "name": cell.get("name"), "status": cell.get("status"), "meeting": f"{cell.get('meeting_day', '')} {cell.get('meeting_time', '')}".strip(),
            "leader": names.get(leader["person_id"]) if leader else None, "capacity": cell.get("capacity"), "last_report": last_day, "days_since_report": days,
            **stats, "health": health}


def iso_day(value) -> Optional[str]:
    return value.date().isoformat() if hasattr(value, "date") else (str(value)[:10] if value else None)


def is_pastoral_group(group: dict, pastoral: set) -> bool:
    leaders = [x for x in (group.get("primary_leader_person_id"), group.get("co_leader_person_id")) if x]
    return bool(leaders) and all(x in pastoral for x in leaders)


async def skip_pastoral_groups(groups: list[dict], live: dict) -> list[dict]:
    """Cambia cada grupo dirigido solo por la pastora por sus ramas directas (hasta 3 niveles)."""
    from cap_forms_schedule import pastoral_person_ids
    pastoral = await pastoral_person_ids()
    for _ in range(3):
        if not any(is_pastoral_group(g, pastoral) for g in groups):
            break
        expanded = []
        for g in groups:
            if is_pastoral_group(g, pastoral):
                expanded += await db.front_groups.find({**live, "parent_group_id": g["front_group_id"]}, {"_id": 0}).sort("name", 1).to_list(200)
            else:
                expanded.append(g)
        groups = expanded
    seen: set = set()
    return [g for g in groups if not (g["front_group_id"] in seen or seen.add(g["front_group_id"]))]


@router.get("/tree", response_model=dict)
async def leaders_tree(group_id: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    """Pastora y coordinación: todos los grupos frontales; cada líder: su rama. Se baja hasta la célula."""
    from cap_forms_schedule import pastoral_person_ids, person_names, viewer_scope
    from front_group_tree import co_led_subtree_group_ids, led_subtree_group_ids
    whole = await viewer_scope(current_user) is None
    allowed = None if whole else set(await led_subtree_group_ids(db, current_user) or set()) | set(await co_led_subtree_group_ids(db, current_user) or set())
    if allowed is not None and not allowed:
        raise HTTPException(status_code=403, detail="Esto lo ven la pastora, la coordinación general y los líderes de grupo frontal")
    progress = (await church_progress())["people"]
    live = {"status": {"$ne": "archived"}}
    if group_id:
        if allowed is not None and group_id not in allowed:
            raise HTTPException(status_code=403, detail="Ese grupo no está en tu rama")
        group = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0})
        if not group:
            raise HTTPException(status_code=404, detail="Grupo no encontrado")
        children = await db.front_groups.find({**live, "parent_group_id": group_id}, {"_id": 0}).sort("name", 1).to_list(200)
        members = [m for m in await db.front_group_assignments.distinct("person_id", {"front_group_id": group_id, "active": True}) if m]
        names = await person_names(set(members))
        member_rows = sorted([{**(progress.get(pid) or {"person_id": pid, "overall": None, "band": None}), "color": person_state(progress.get(pid)), "name": names.get(pid) or "Persona"} for pid in members],
                             key=lambda x: ({"red": 0, "yellow": 1, "pending": 2, "green": 3, "none": 4}[x["color"]], x["overall"] if x["overall"] is not None else 101))
        cells = await db.cells.find({"front_group_id": group_id, "status": {"$in": ["planned", "active", "paused"]}}, {"_id": 0}).to_list(100)
        parent = group.get("parent_group_id")
        if parent and whole:
            parent_doc = await db.front_groups.find_one({"front_group_id": parent}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
            if parent_doc and is_pastoral_group(parent_doc, await pastoral_person_ids()):
                parent = None  # «volver» lleva a la lista de parejas, no al grupo de la pastora
        return {"group": await group_summary(group, progress), "parent_group_id": parent if (allowed is None or parent in (allowed or set())) else None,
                "groups": [await group_summary(c, progress) for c in children], "members": member_rows,
                "cells": [await cell_summary(c, progress) for c in cells], "whole_church": whole}
    if whole:
        roots = await db.front_groups.find({**live, "$or": [{"parent_group_id": None}, {"parent_group_id": {"$exists": False}}]}, {"_id": 0}).sort("name", 1).to_list(200)
        # El grupo de la pastora es la raíz del árbol y a ella no se le evalúa: en su lugar salen
        # directo sus ramas (las parejas de líderes), cada una con su color.
        roots = await skip_pastoral_groups(roots, live)
    else:
        person_id = current_user.get("person_id")
        roots = await db.front_groups.find({**live, "$or": [{"primary_leader_person_id": person_id}, {"co_leader_person_id": person_id}]}, {"_id": 0}).to_list(50)
    summaries = [await group_summary(g, progress) for g in roots]
    all_people = list(progress)
    return {"group": None, "groups": summaries, "members": [], "cells": [], "whole_church": whole,
            "church": summarize(all_people, progress) if whole else None}
