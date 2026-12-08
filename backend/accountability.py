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
        "forms": {"overdue": 0, "excused": 0, "late": 0, "delivered": 0, "expected": 0, "items": []},
        "requests": {"overdue": 0, "items": []},
        "visits": {"red": 0, "yellow": 0, "green": 0, "total": 0, "items": []},
        "work": {"overdue": 0, "not_done": 0, "excused": 0, "done": 0, "items": []},
        "consolidation": {"overdue": 0, "stalled": 0, "no_next": 0, "total": 0, "items": []},
        "exams": {"overdue": 0, "reinforce": 0, "passed": 0, "items": []},
    }


def classify_person(row: dict) -> tuple[str, int]:
    c = row["consolidation"]
    red = row["forms"]["overdue"] + row["requests"]["overdue"] + row["visits"]["red"] + row["work"]["overdue"] + row["work"]["not_done"] + c["overdue"] + c["stalled"] + row["exams"]["overdue"]
    yellow = row["forms"]["excused"] + row["forms"]["late"] + row["visits"]["yellow"] + row["work"]["excused"] + c["no_next"] + row["exams"]["reinforce"]
    if red:
        return "red", red * 10 + yellow
    if yellow:
        return "yellow", yellow
    return "green", 0


@router.get("", response_model=dict)
async def accountability(current_user: dict = Depends(get_current_user)):
    from cap_forms_schedule import iso_dt, obligations, person_names, viewer_scope, today
    from cap_forms_catalog import FORMS_BY_CODE

    scope = await viewer_scope(current_user)
    if scope is not None and not scope:
        raise HTTPException(status_code=403, detail="Esto lo ven la pastora, la coordinación general, Consolidación y los líderes de grupo frontal")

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
                continue
            for pid in item["people"]:
                r = row(pid)
                if not r:
                    continue
                f = r["forms"]
                f["expected"] += 1
                if item["status"] in ("on_time", "late"):
                    f["delivered"] += 1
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
                if item.get("kind") != "household":
                    c["total"] += 1
                if status:
                    c[status] += 1
                    c["items"].append({"title": item.get("title"), "kind": item.get("kind"), "status": status, "next_action": item.get("next_action"),
                                       "due": item.get("due_date"), "stage": item.get("subtitle") if item.get("kind") == "person" else None})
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

    rows = []
    for pid, r in people.items():
        r["name"] = names.get(pid) or "Persona"
        r["groups"] = by_person.get(pid, [])
        r["color"], r["weight"] = classify_person(r)
        rows.append(r)
    order = {"red": 0, "yellow": 1, "green": 2}
    rows.sort(key=lambda item: (order[item["color"]], -item["weight"], item["name"]))

    totals = {
        "people": len(rows), "red": sum(1 for r in rows if r["color"] == "red"), "yellow": sum(1 for r in rows if r["color"] == "yellow"),
        "green": sum(1 for r in rows if r["color"] == "green"),
        "forms_overdue": sum(r["forms"]["overdue"] for r in rows), "requests_overdue": sum(r["requests"]["overdue"] for r in rows),
        "visits_red": sum(r["visits"]["red"] for r in rows), "work_overdue": sum(r["work"]["overdue"] + r["work"]["not_done"] for r in rows),
        "exams_overdue": sum(r["exams"]["overdue"] for r in rows), "exams_reinforce": sum(r["exams"]["reinforce"] for r in rows),
        "consolidation_behind": sum(r["consolidation"]["overdue"] + r["consolidation"]["stalled"] for r in rows),
    }
    return {"scope": "iglesia" if scope is None else "mi_rama", "totals": totals, "people": rows[:500]}
