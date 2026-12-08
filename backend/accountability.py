"""«¿Quién está al día?»: todo lo que se le asigna a cada persona, en un solo lugar.

Junta, por persona, lo que la plataforma ya sabe que se debía hacer y a tiempo:
  - Formularios CAP del calendario (semanales, mensuales…) vencidos o justificados.
  - Formularios que la coordinación pidió y siguen sin llenar después de su fecha.
  - Seguimiento a personas (visitas asignadas): rojo/amarillo del semáforo. Si una visita
    lleva días sin repartir, la responsabilidad es del líder del grupo de turno.
  - Trabajos asignados (al grupo o a la persona) vencidos sin «lo hice», o con «no lo hice».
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
    }


def classify_person(row: dict) -> tuple[str, int]:
    red = row["forms"]["overdue"] + row["requests"]["overdue"] + row["visits"]["red"] + row["work"]["overdue"] + row["work"]["not_done"]
    yellow = row["forms"]["excused"] + row["forms"]["late"] + row["visits"]["yellow"] + row["work"]["excused"]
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
        for visit in health["visits"]:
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
    }
    return {"scope": "iglesia" if scope is None else "mi_rama", "totals": totals, "people": rows[:500]}
