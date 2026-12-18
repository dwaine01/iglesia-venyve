"""Camino del nuevo creyente y resumen semanal de la pastora.

Camino: cada persona que llega tiene una ruta con pasos marcados
  visita → llamada de bienvenida → consolidación → discipulado → bautismo → célula o grupo → miembro.
Se calcula con lo que ya registra la plataforma (no hay que llenar nada aparte). Si alguien se queda
trabado en un paso más tiempo del normal, el lunes se le avisa a quien la acompaña (su mentor o la
persona asignada a su visita); si no tiene a nadie, al coordinador/a.

Resumen semanal: cada lunes a las 8 de la mañana (Nueva York) a la pastora le llega un aviso con cómo fue
la semana, y lo puede abrir completo en «Resumen de la semana». Solo la pastora lo ve.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException

from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/journey", tags=["journey"])
TZ = ZoneInfo("America/New_York")

STEPS = [
    ("visita", "Visitó la iglesia"),
    ("llamada", "Llamada de bienvenida"),
    ("consolidacion", "Consolidación"),
    ("discipulado", "Discipulado"),
    ("bautismo", "Bautismo"),
    ("celula", "Célula o grupo"),
    ("miembro", "Miembro"),
]
LABEL = dict(STEPS)
# Días normales para pasar al siguiente paso; más que eso = trabado.
LIMIT_DAYS = {"visita": 3, "llamada": 7, "consolidacion": 60, "discipulado": 90, "bautismo": 45, "celula": 120}
ACTIVE_MEMBER = ("active", "activo", "activa", "member", "miembro")


def can_see(user: dict) -> bool:
    from reports import can_see as reports_can_see
    return reports_can_see(user)


def _d(value) -> Optional[date]:
    if not value:
        return None
    if isinstance(value, datetime):
        return (value if value.tzinfo else value.replace(tzinfo=timezone.utc)).astimezone(TZ).date()
    try:
        return date.fromisoformat(str(value)[:10])
    except ValueError:
        return None


async def journeys(person_ids: Optional[list[str]] = None) -> dict[str, dict]:
    """Camino de cada persona que ha empezado (vino por la tableta o está en un proceso)."""
    reg_q: dict = {"status": "complete", "test_data": {"$ne": True}, "person_id": {"$ne": None}}
    enr_q: dict = {"status": {"$nin": ["cancelled", "archived"]}}
    if person_ids is not None:
        reg_q["person_id"] = {"$in": person_ids}
        enr_q["person_id"] = {"$in": person_ids}
    first_visit: dict[str, date] = {}
    helper: dict[str, str] = {}
    async for v in db.visitor_registrations.find(reg_q, {"_id": 0, "person_id": 1, "service": 1, "created_at": 1, "followup": 1, "front_duty": 1}).sort("created_at", 1):
        pid = v["person_id"]
        d = _d((v.get("service") or {}).get("date")) or _d(v.get("created_at"))
        if d and (pid not in first_visit or d < first_visit[pid]):
            first_visit[pid] = d
        who = (v.get("front_duty") or {}).get("assigned_person_id") or (v.get("followup") or {}).get("assigned_person_id")
        if who:
            helper[pid] = who
    proc: dict[str, dict] = {}
    async for e in db.process_enrollments.find(enr_q, {"_id": 0, "person_id": 1, "process_key": 1, "status": 1, "started_at": 1, "created_at": 1, "updated_at": 1, "mentor_person_id": 1}):
        key = {"consolidation": "consolidacion", "discipleship": "discipulado", "seven_weeks": "discipulado"}.get(e.get("process_key"))
        if not key:
            continue
        slot = proc.setdefault(e["person_id"], {})
        start = _d(e.get("started_at") or e.get("created_at"))
        done = e.get("status") == "completed"
        prev = slot.get(key)
        if not prev or (done and not prev["done"]):
            slot[key] = {"start": start, "done": done, "end": _d(e.get("updated_at")) if done else None}
        if e.get("mentor_person_id") and key == "consolidacion":
            helper[e["person_id"]] = e["mentor_person_id"]
    ids = set(first_visit) | set(proc)
    if not ids:
        return {}
    idl = list(ids)
    called = {c["person_id"]: _d(c.get("at")) async for c in db.welcome_calls.find({"person_id": {"$in": idl}}, {"_id": 0, "person_id": 1, "at": 1})}
    baptized: dict[str, Optional[date]] = {}
    async for b in db.person_baptisms.find({"person_id": {"$in": idl}}, {"_id": 0, "person_id": 1, "status": 1, "baptized": 1, "baptism_date": 1}):
        if b.get("status") == "completed" or b.get("baptized"):
            baptized[b["person_id"]] = _d(b.get("baptism_date"))
    in_cell: dict[str, Optional[date]] = {}
    async for m in db.cell_memberships.find({"person_id": {"$in": idl}, "active": True}, {"_id": 0, "person_id": 1, "created_at": 1}):
        in_cell[m["person_id"]] = _d(m.get("created_at"))
    async for a in db.front_group_assignments.find({"person_id": {"$in": idl}, "active": True}, {"_id": 0, "person_id": 1, "created_at": 1}):
        in_cell.setdefault(a["person_id"], _d(a.get("created_at")))
    members: dict[str, Optional[date]] = {}
    async for m in db.person_memberships.find({"person_id": {"$in": idl}}, {"_id": 0, "person_id": 1, "status": 1, "regularized_at": 1, "historical_membership_date": 1, "created_at": 1}):
        if str(m.get("status") or "").lower() in ACTIVE_MEMBER:
            members[m["person_id"]] = _d(m.get("historical_membership_date") or m.get("regularized_at") or m.get("created_at"))
    oids = [ObjectId(i) for i in idl if ObjectId.is_valid(i)]
    names = {str(p["_id"]): " ".join(x for x in [p.get("nombre"), p.get("apellido")] if x) or "Persona"
             async for p in db.persons.find({"_id": {"$in": oids}, "is_archived": {"$ne": True}, "is_test": {"$ne": True}}, {"nombre": 1, "apellido": 1})}
    today = datetime.now(TZ).date()
    out: dict[str, dict] = {}
    for pid in ids:
        if pid not in names:
            continue
        p = proc.get(pid, {})
        state = {
            "visita": (pid in first_visit, first_visit.get(pid)),
            "llamada": (pid in called or "consolidacion" in p, called.get(pid) or (p.get("consolidacion") or {}).get("start")),
            "consolidacion": (bool((p.get("consolidacion") or {}).get("done")), (p.get("consolidacion") or {}).get("end")),
            "discipulado": (bool((p.get("discipulado") or {}).get("done")), (p.get("discipulado") or {}).get("end")),
            "bautismo": (pid in baptized, baptized.get(pid)),
            "celula": (pid in in_cell, in_cell.get(pid)),
            "miembro": (pid in members, members.get(pid)),
        }
        if pid not in first_visit and p:  # llegó directo a un proceso (no por la tableta): la visita se da por hecha
            state["visita"] = (True, (p.get("consolidacion") or p.get("discipulado") or {}).get("start"))
        steps = []
        last_date = None
        current = None
        for key, label in STEPS:
            done, when = state[key]
            started = key in p and not done
            steps.append({"key": key, "label": label, "done": done, "date": when.isoformat() if when else None, "in_progress": started})
            if done:
                last_date = when or last_date
            elif current is None:
                current = key
        since = last_date or first_visit.get(pid)
        # Si ya está dentro del proceso del paso actual, cuenta desde que empezó ese proceso.
        if current in ("consolidacion", "discipulado") and current in p and p[current].get("start"):
            since = p[current]["start"]
        days = (today - since).days if since else None
        prev = STEPS[[k for k, _ in STEPS].index(current) - 1][0] if current and current != "visita" else None
        limit = LIMIT_DAYS.get(current if current in ("consolidacion", "discipulado") and current in p else (prev or "visita"))
        out[pid] = {"person_id": pid, "name": names[pid], "steps": steps, "done_count": sum(1 for s in steps if s["done"]),
                    "current": current, "current_label": LABEL.get(current) if current else "Camino completo",
                    "days_here": days, "stuck": bool(current and current != "miembro" and days is not None and limit and days > limit),
                    "helper_person_id": helper.get(pid)}
    return out


@router.get("/person/{person_id}")
async def person_journey(person_id: str, current_user: dict = Depends(get_current_user)):
    if not can_see(current_user):
        raise HTTPException(status_code=403, detail="Sin permiso")
    j = (await journeys([person_id])).get(person_id)
    return {"journey": j}


@router.get("/board")
async def board(current_user: dict = Depends(get_current_user)):
    """Todas las personas en camino (que no son miembros todavía), agrupadas por el paso en que van."""
    if not can_see(current_user):
        raise HTTPException(status_code=403, detail="Sin permiso")
    all_j = [j for j in (await journeys()).values() if not any(s["key"] == "miembro" and s["done"] for s in j["steps"])]
    from front_group_visitor_duty import names_by_person
    helpers = await names_by_person({j["helper_person_id"] for j in all_j if j.get("helper_person_id")})
    cols = []
    for key, label in STEPS:
        people = sorted([dict(j, helper=helpers.get(j.get("helper_person_id"))) for j in all_j if j["current"] == key],
                        key=lambda j: (not j["stuck"], -(j["days_here"] or 0)))
        cols.append({"key": key, "label": f"Le falta: {label.lower()}" if key != "visita" else "Por registrar visita", "count": len(people),
                     "stuck": sum(1 for j in people if j["stuck"]), "people": people})
    return {"steps": [{"key": k, "label": l} for k, l in STEPS], "columns": [c for c in cols if c["key"] != "visita"],
            "total": len(all_j), "stuck": sum(1 for j in all_j if j["stuck"]), "limits": LIMIT_DAYS}


async def warn_stuck() -> int:
    """Lunes: avisa a quien acompaña a cada persona trabada (o al coordinador/a si no tiene a nadie)."""
    from portal_notifications import notify_persons, notify_users
    stuck = [j for j in (await journeys()).values() if j["stuck"]]
    by_helper: dict[str, list] = {}
    orphan = []
    for j in stuck:
        (by_helper.setdefault(j["helper_person_id"], []) if j.get("helper_person_id") else orphan).append(j)
    for helper, people in by_helper.items():
        names = ", ".join(p["name"] for p in people[:4]) + ("…" if len(people) > 4 else "")
        await notify_persons([helper], "journey_stuck", f"{len(people)} persona{'s' if len(people) > 1 else ''} de tu cuidado necesita{'n' if len(people) > 1 else ''} un empujón",
                             f"Se quedaron en un paso de su camino: {names}. Llámalas esta semana.", link="/camino")
    if orphan:
        users = await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "rol": 1, "role": 1, "access_level": 1}).to_list(5000)
        from access_control import is_general_coordinator
        coord = [str(u["_id"]) for u in users if is_general_coordinator({**u, "user_id": str(u["_id"])})]
        await notify_users(coord, "journey_stuck", f"{len(orphan)} persona{'s' if len(orphan) > 1 else ''} trabada{'s' if len(orphan) > 1 else ''} sin nadie que las acompañe",
                           "Están detenidas en su camino y no tienen mentor ni persona asignada. Asígnales a alguien.", link="/camino")
    return len(stuck)


# ------------------------------------------------------------------ resumen semanal (solo la pastora)
summary_router = APIRouter(prefix="/api/weekly-summary", tags=["weekly-summary"])


def _is_pastora(user: dict) -> bool:
    from activity_log import is_viewer
    return is_viewer(user)


async def build_summary(end: Optional[date] = None) -> dict:
    end = end or datetime.now(TZ).date()
    start = end - timedelta(days=7)
    s_dt = datetime(start.year, start.month, start.day, tzinfo=TZ).astimezone(timezone.utc)
    e_dt = datetime(end.year, end.month, end.day, tzinfo=TZ).astimezone(timezone.utc)
    rng = {"$gte": s_dt, "$lt": e_dt}
    visits = await db.visitor_registrations.count_documents({"status": "complete", "test_data": {"$ne": True}, "created_at": rng})
    first_time = await db.visitor_registrations.count_documents({"status": "complete", "test_data": {"$ne": True}, "created_at": rng, "visit.first_visit": True})
    calls = await db.welcome_calls.count_documents({"at": rng})
    handoffs = await db.person_handoffs.count_documents({"at": rng})
    consolid = await db.process_enrollments.count_documents({"process_key": "consolidation", "created_at": rng})
    consolid_done = await db.process_enrollments.count_documents({"process_key": "consolidation", "status": "completed", "updated_at": rng})
    disc = await db.process_enrollments.count_documents({"process_key": {"$in": ["discipleship", "seven_weeks"]}, "created_at": rng})
    bapt = await db.person_baptisms.count_documents({"$or": [{"status": "completed"}, {"baptized": True}], "baptism_date": {"$gte": start.isoformat(), "$lt": end.isoformat()}})
    forms = await db.cap_form_submissions.count_documents({"$or": [{"submitted_at": rng}, {"created_at": rng}]})
    coord_actions = await db.coordination_actions.count_documents({"at": rng})
    behind = red = None
    try:
        from accountability import build
        data = await build(None, {"user_id": "weekly-summary", "rol": "pastora", "access_level": "pastor"})
        behind = sum(1 for r in data["people"] if r["color"] in ("red", "yellow"))
        red = sum(1 for r in data["people"] if r["color"] == "red")
    except Exception:  # noqa: BLE001
        logger.exception("resumen semanal: atrasados")
    stuck = total_way = None
    try:
        js = [j for j in (await journeys()).values() if not any(s["key"] == "miembro" and s["done"] for s in j["steps"])]
        total_way, stuck = len(js), sum(1 for j in js if j["stuck"])
    except Exception:  # noqa: BLE001
        logger.exception("resumen semanal: camino")
    lines = [
        {"key": "visitas", "label": "Visitas que llenaron la tableta", "value": visits, "detail": f"{first_time} por primera vez" if first_time else None},
        {"key": "llamadas", "label": "Visitas llamadas y corroboradas", "value": calls},
        {"key": "entregas", "label": "Entregadas a Consolidación o Puerta 2", "value": handoffs},
        {"key": "consolidacion", "label": "Empezaron consolidación", "value": consolid, "detail": f"{consolid_done} la terminaron" if consolid_done else None},
        {"key": "discipulado", "label": "Empezaron discipulado", "value": disc},
        {"key": "bautismos", "label": "Bautizados", "value": bapt},
        {"key": "formularios", "label": "Formularios entregados por los líderes", "value": forms},
        {"key": "coordinacion", "label": "Cosas que atendió el coordinador/a", "value": coord_actions},
    ]
    if behind is not None:
        lines.append({"key": "atrasados", "label": "Líderes y miembros atrasados hoy", "value": behind, "detail": f"{red} en rojo" if red else None, "bad": True})
    if stuck is not None:
        lines.append({"key": "trabados", "label": "Personas trabadas en su camino", "value": stuck, "detail": f"de {total_way} en camino", "bad": True})
    headline = f"{visits} visita{'s' if visits != 1 else ''}, {calls} llamada{'s' if calls != 1 else ''}, {bapt} bautizado{'s' if bapt != 1 else ''}"
    if behind is not None:
        headline += f" y {behind} atrasado{'s' if behind != 1 else ''}"
    return {"start": start.isoformat(), "end": (end - timedelta(days=1)).isoformat(), "lines": lines, "headline": headline,
            "generated_at": datetime.now(timezone.utc).isoformat()}


@summary_router.get("")
async def weekly_summary(current_user: dict = Depends(get_current_user)):
    if not _is_pastora(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora")
    now = await build_summary(datetime.now(TZ).date() + timedelta(days=1))  # incluye hoy
    past = [d async for d in db.weekly_summaries.find({}, {"_id": 0}).sort("start", -1).limit(8)]
    return {"current": now, "past": past}


async def weekly_loop() -> None:
    """Cada lunes desde las 8 a. m. (Nueva York): resumen a la pastora y aviso de personas trabadas."""
    await asyncio.sleep(120)
    while True:
        try:
            now = datetime.now(TZ)
            if now.weekday() == 0 and 8 <= now.hour < 14:
                key = f"week:{now.date().isoformat()}"
                res = await db.reminder_runs.update_one({"_id": key}, {"$setOnInsert": {"at": datetime.now(timezone.utc)}}, upsert=True)
                if res.upserted_id is not None:
                    summary = await build_summary(now.date())
                    await db.weekly_summaries.update_one({"start": summary["start"]}, {"$set": summary}, upsert=True)
                    users = await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "rol": 1, "role": 1, "access_level": 1}).to_list(5000)
                    pastoras = [str(u["_id"]) for u in users if _is_pastora(u)]
                    from portal_notifications import notify_users
                    await notify_users(pastoras, "weekly_summary", "Resumen de la semana", summary["headline"] + ". Toca para ver todo.", link="/resumen-semanal")
                    n = await warn_stuck()
                    logger.info("resumen semanal enviado; %s personas trabadas", n)
        except Exception:  # noqa: BLE001
            logger.exception("resumen semanal")
        await asyncio.sleep(900)
