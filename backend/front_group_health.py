"""Semáforo del seguimiento a las visitas, de arriba hacia abajo.

Cada visita a cargo de un Grupo Frontal recibe un color según cuánto hace que alguien
la atendió (llamadas registradas y pasos marcados en «Mi inicio»):

- VERDE: entregada en la Fiesta de Bienvenida, seguimiento completado o contactada en
  los últimos 7 días.
- AMARILLO: sin contacto hace 8–14 días; asignada hace 3 días o menos y aún sin llamar;
  o sin repartir hace 2 días o menos.
- ROJO: sin contacto hace más de 14 días; asignada hace más de 3 días y nadie la ha
  llamado; o sin repartir hace más de 2 días.

Con eso se suman: el total, el % en verde (salud), el % contactado y el % entregado en la
Fiesta, por grupo, por mentor y por semana (tendencia), para ver dónde está el
estancamiento.

Quién ve qué: la pastora/pastor, el coordinador general, los encargados de
Consolidación y quien administra el seguimiento de visitantes ven toda la iglesia y
pueden entrar a cualquier grupo; un líder o colíder ve su grupo y las ramas que salen de él.
La lista de visitas muestra solo nombre, mentor, color y motivo (nunca teléfonos ni
respuestas del formulario)."""
import re
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query

from access_control import CONSOLIDATION_ASSIGN, has_capability
from front_group_tree import descendant_group_ids
from person_matching import normalize_text
from front_group_visitor_duty import HIDDEN_STATUSES, as_utc, group_card, is_global, iso, names_by_person, scope_group_ids, stage_with_steps
from server import db, get_current_user

router = APIRouter(prefix="/api/front-group-health", tags=["front-group-health"])

GREEN_DAYS, YELLOW_DAYS, FIRST_CALL_DAYS, UNASSIGNED_DAYS = 7, 14, 3, 2
COLORS = ("green", "yellow", "red")


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def to_dt(value) -> Optional[datetime]:
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return None
    return as_utc(value) if isinstance(value, datetime) else None


def plural_days(days: int) -> str:
    return "hoy" if days <= 0 else ("hace 1 día" if days == 1 else f"hace {days} días")


def last_contact(doc: dict) -> Optional[datetime]:
    moments = [to_dt(item.get("at")) for item in (doc.get("followup") or {}).get("results") or []]
    moments += [to_dt((value or {}).get("at")) for value in ((doc.get("front_duty") or {}).get("steps") or {}).values() if (value or {}).get("done")]
    moments = [item for item in moments if item]
    return max(moments) if moments else None


def was_contacted(doc: dict) -> bool:
    reached = any(item.get("outcome") in ("reached", "visit_done", "wants_more") for item in (doc.get("followup") or {}).get("results") or [])
    called = (((doc.get("front_duty") or {}).get("steps") or {}).get("called") or {}).get("done")
    return bool(reached or called)


def classify(doc: dict, delivered: bool, now: datetime) -> tuple[str, str]:
    followup = doc.get("followup") or {}
    if delivered:
        return "green", "Entregado en la Fiesta de Bienvenida"
    if followup.get("status") == "done":
        return "green", "Seguimiento completado"
    created = to_dt(doc.get("created_at")) or now
    if not followup.get("assigned_person_id"):
        days = (now - created).days
        return ("yellow" if days <= UNASSIGNED_DAYS else "red"), f"Sin repartir a un mentor ({plural_days(days)})"
    last = last_contact(doc)
    if not last:
        days = (now - (to_dt(followup.get("assigned_at")) or created)).days
        if days <= FIRST_CALL_DAYS:
            return "yellow", f"Asignado {plural_days(days)}, todavía sin llamar"
        return "red", f"Asignado {plural_days(days)} y nadie lo ha llamado"
    days = (now - last).days
    if days <= GREEN_DAYS:
        return "green", f"Contactado {plural_days(days)}"
    return ("yellow" if days <= YELLOW_DAYS else "red"), f"Sin contacto {plural_days(days)}"


def empty_counts() -> dict:
    return {"total": 0, "green": 0, "yellow": 0, "red": 0, "contacted": 0, "delivered": 0, "unassigned": 0}


def add(counts: dict, row: dict) -> None:
    counts["total"] += 1
    counts[row["color"]] += 1
    counts["contacted"] += int(row["contacted"])
    counts["delivered"] += int(row["delivered"])
    counts["unassigned"] += int(not row["mentor_person_id"])


def finish(counts: dict) -> dict:
    total = counts["total"]
    pct = (lambda value: round(100 * value / total) if total else 0)
    health = pct(counts["green"])
    return {**counts, "health_pct": health, "contacted_pct": pct(counts["contacted"]), "delivered_pct": pct(counts["delivered"]),
            "green_pct": health, "yellow_pct": pct(counts["yellow"]), "red_pct": pct(counts["red"]),
            "verdict": None if not total else ("green" if health >= 70 else "yellow" if health >= 50 else "red")}


def health_viewer(current_user: dict) -> bool:
    return is_global(current_user) or has_capability(current_user, CONSOLIDATION_ASSIGN)


@router.get("", response_model=dict)
async def followup_health(group_id: Optional[str] = None, days: int = Query(60, ge=7, le=365), current_user: dict = Depends(get_current_user)):
    whole_church = health_viewer(current_user)
    allowed = None if whole_church else await scope_group_ids(current_user)
    if allowed is not None and not allowed:
        raise HTTPException(status_code=403, detail="El semáforo lo ven la pastora, la coordinación, Consolidación y los líderes de grupo frontal")
    scope: Optional[set[str]] = allowed
    if group_id:
        if allowed is not None and group_id not in allowed:
            raise HTTPException(status_code=403, detail="Ese grupo no está en tu rama")
        scope = set(await descendant_group_ids(db, group_id))

    now = now_utc()
    query: dict = {"front_duty.group_id": {"$exists": True}, "status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True},
                   "followup.status": {"$ne": "not_requested"}, "created_at": {"$gte": now - timedelta(days=days)}}
    if scope is None:
        # Toda la iglesia: también las visitas que no quedaron a cargo de ningún grupo
        # (p. ej. antes de configurar la rotación), para que nadie quede fuera del semáforo.
        query.pop("front_duty.group_id")
    if scope is not None:
        query["front_duty.group_id"] = {"$in": sorted(scope)}
    docs = await db.visitor_registrations.find(query, {"_id": 0, "registration_id": 1, "first_name": 1, "last_name": 1, "created_at": 1, "service": 1,
                                                       "person_id": 1, "front_duty": 1, "followup.status": 1, "followup.assigned_person_id": 1,
                                                       "followup.assigned_at": 1, "followup.results": 1, "followup.enrollment_id": 1}).sort("created_at", -1).to_list(3000)

    rows = []
    for doc in docs:
        doc["front_duty"] = doc.get("front_duty") or {}
        stage = await stage_with_steps(doc)
        color, reason = classify(doc, stage["delivered"], now)
        last = last_contact(doc)
        rows.append({
            "registration_id": doc["registration_id"], "name": f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip(),
            "group_id": doc["front_duty"].get("group_id"), "week_key": doc["front_duty"].get("week_key"),
            "service_date": (doc.get("service") or {}).get("date"), "service_label": (doc.get("service") or {}).get("label"),
            "mentor_person_id": (doc.get("followup") or {}).get("assigned_person_id"), "color": color, "reason": reason,
            "contacted": was_contacted(doc), "delivered": stage["delivered"], "stage_label": stage.get("stage_label"),
            "last_contact_at": iso(last),
            "last_report": {"outcome": (doc["front_duty"].get("last_report") or {}).get("outcome"), "note": (doc["front_duty"].get("last_report") or {}).get("note"),
                            "by_name": (doc["front_duty"].get("last_report") or {}).get("by_name")} if doc["front_duty"].get("last_report") else None, "steps_done": sorted(key for key, value in ((doc["front_duty"].get("steps") or {}).items()) if (value or {}).get("done")),
        })

    totals = empty_counts()
    by_group: dict[str, dict] = defaultdict(empty_counts)
    by_mentor: dict[tuple, dict] = defaultdict(empty_counts)
    by_week: dict[str, dict] = defaultdict(empty_counts)
    for row in rows:
        add(totals, row)
        add(by_group[row["group_id"]], row)
        if row["mentor_person_id"]:
            add(by_mentor[(row["mentor_person_id"], row["group_id"])], row)
        if row["week_key"]:
            add(by_week[row["week_key"]], row)

    group_ids = set(by_group) | ({group_id} if group_id else set())
    cards = {gid: (await group_card(gid) if gid else {"name": "Sin grupo de turno (revisar la rotación)", "leader_name": None}) for gid in group_ids}
    names = await names_by_person({row["mentor_person_id"] for row in rows})
    for row in rows:
        row["mentor_name"] = names.get(row["mentor_person_id"])
        row["group_name"] = (cards.get(row["group_id"]) or {}).get("name")

    worst_first = (lambda item: (item["health_pct"], -item["red"], -item["total"]))
    groups = sorted([{**finish(counts), "front_group_id": gid, "name": (cards.get(gid) or {}).get("name") or "Grupo Frontal",
                      "leader_name": (cards.get(gid) or {}).get("leader_name"), "pastoral_main": (cards.get(gid) or {}).get("pastoral_main", False)}
                     for gid, counts in by_group.items()], key=worst_first)
    mentors = sorted([{**finish(counts), "person_id": pid, "name": names.get(pid) or "Persona", "group_name": (cards.get(gid) or {}).get("name")}
                      for (pid, gid), counts in by_mentor.items()], key=worst_first)
    trend = [{**finish(by_week[key]), "week_key": key} for key in sorted(by_week)[-8:]]
    color_order = {"red": 0, "yellow": 1, "green": 2}
    rows.sort(key=lambda row: (color_order[row["color"]], row["service_date"] or ""))
    return {
        "days": days, "rules": {"green_days": GREEN_DAYS, "yellow_days": YELLOW_DAYS, "first_call_days": FIRST_CALL_DAYS, "unassigned_days": UNASSIGNED_DAYS},
        "scope": {"whole_church": whole_church and not group_id, "group": cards.get(group_id) if group_id else None},
        "totals": finish(totals), "groups": groups, "mentors": mentors, "trend": trend, "visits": rows[:400],
    }


# ------------------------------------------------------------------ visitantes por día (pastora)
# «Lo que pidieron» en la tableta, para filtrar.
ASKED = {"oracion": "Oración", "consejeria": "Consejería", "visita": "Que lo visiten", "reunion_casa": "Reunión de oración en su casa",
         "info": "Saber más de la iglesia", "pertenecer": "Pertenecer a la iglesia", "servir": "Servir", "ayuda": "Otra ayuda",
         "aceptar_jesus": "Aceptar a Jesús", "no_seguimiento": "Dijo que no quiere seguimiento"}


def asked_keys(doc: dict) -> list:
    req = set(doc.get("requests") or [])
    out = []
    if req & {"prayer_me", "prayer_family", "call_prayer"}:
        out.append("oracion")
    if any(r.startswith("counseling") for r in req):
        out.append("consejeria")
    for key, flag in (("visita", "visit"), ("reunion_casa", "home_service"), ("info", "info"), ("pertenecer", "membership"), ("servir", "serve")):
        if flag in req:
            out.append(key)
    if req & {"support_child", "other_help"}:
        out.append("ayuda")
    if ((doc.get("faith") or {}).get("accept_jesus")):
        out.append("aceptar_jesus")
    if "no_followup" in req or (doc.get("consents") or {}).get("followup") is False:
        out.append("no_seguimiento")
    return out


STATE_LABELS = {"sin_asignar": "Sin asignar", "grupo": "En un grupo, sin mentor", "sin_contacto": "Con mentor, sin contacto",
                "seguimiento": "En seguimiento", "pausa": "No quieren llamadas ni seguimiento"}
NO_CONTACT_DAYS = 7


def visit_state(row: dict, followup: dict, last, now: datetime) -> str:
    """En qué está la visita: sin asignar → en un grupo → con mentor (con o sin contacto en 7 días) · en pausa."""
    if row.get("paused"):
        return "pausa"
    if row.get("delivered") or followup.get("status") == "done":
        return "seguimiento"
    if not followup.get("assigned_person_id"):
        return "grupo" if row.get("group_id") else "sin_asignar"
    if last and (now - last).days < NO_CONTACT_DAYS:
        return "seguimiento"
    return "sin_contacto"


async def state_summary(pool_query: dict, now: datetime) -> dict:
    """El número de cada botón, y las opciones de grupo frontal y mentor para filtrar."""
    docs = await db.visitor_registrations.find(pool_query, {"_id": 0}).to_list(2000)
    base_docs = await db.visitor_registrations.find({k: v for k, v in pool_query.items() if k not in ("front_duty.group_id", "followup.assigned_person_id")},
                                                    {"_id": 0, "front_duty.group_id": 1, "followup.assigned_person_id": 1}).to_list(2000)
    counts = {k: 0 for k in STATE_LABELS}
    for doc in docs:
        followup = doc.get("followup") or {}
        stage = await stage_with_steps(doc)
        row = {"paused": followup.get("status") in ("paused", "not_requested", "closed"), "group_id": (doc.get("front_duty") or {}).get("group_id"),
               "delivered": bool(stage.get("delivered"))}
        counts[visit_state(row, followup, last_contact(doc), now)] += 1
    gids = sorted({(d.get("front_duty") or {}).get("group_id") for d in base_docs} - {None})
    mids = sorted({(d.get("followup") or {}).get("assigned_person_id") for d in base_docs} - {None})
    cards = {gid: await group_card(gid) for gid in gids}
    mentor_names = await names_by_person(set(mids))
    asked = {k: 0 for k in ASKED}
    for doc in docs:
        for k in asked_keys(doc):
            asked[k] += 1
    return {"states": [{"key": k, "label": v, "count": counts[k]} for k, v in STATE_LABELS.items()],
            "asked_options": [{"key": k, "label": v, "count": asked[k]} for k, v in ASKED.items() if asked[k]],
            "group_options": sorted([{"id": g, "name": (cards.get(g) or {}).get("name") or "Grupo frontal"} for g in gids], key=lambda x: x["name"].lower()),
            "mentor_options": sorted([{"id": m, "name": mentor_names.get(m) or "Mentor"} for m in mids], key=lambda x: x["name"].lower())}


@router.get("/by-day", response_model=dict)
async def visitors_by_day(date_from: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"), date_to: Optional[str] = Query(None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
                          without_mentor: bool = False, q: Optional[str] = Query(None, max_length=80),
                          estado: Optional[str] = Query(None, pattern=r"^(sin_asignar|grupo|sin_contacto|seguimiento|pausa)$"),
                          group_id: Optional[str] = Query(None, max_length=80), mentor_id: Optional[str] = Query(None, max_length=40),
                          pidio: Optional[str] = Query(None, max_length=30),
                          current_user: dict = Depends(get_current_user)):
    """Visitantes nuevos por día de servicio, cada uno con su color y quién le da seguimiento.

    Sin fechas: el último día de servicio con visitas. `services` trae los días recientes
    (para los botones «Este domingo», «Domingo pasado», etc.).
    """
    if not health_viewer(current_user):
        raise HTTPException(status_code=403, detail="Esto lo ven la pastora, la coordinación general y Consolidación")
    base = {"status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True}}
    recent = await db.visitor_registrations.aggregate([
        {"$match": base}, {"$group": {"_id": "$service.date", "count": {"$sum": 1}, "label": {"$first": "$service.label"}}},
        {"$sort": {"_id": -1}}, {"$limit": 16},
    ]).to_list(16)
    services = [{"date": r["_id"], "label": r.get("label"), "count": r["count"]} for r in recent if r.get("_id")]
    words = [w for w in normalize_text(q or "").split() if w] if q else []
    # Botones por estado (con su número) y filtros por grupo frontal y mentor: miran las visitas de los últimos 6 meses.
    pool_since = (now_utc() - timedelta(days=180)).date().isoformat()
    pool_query = {**base, "service.date": {"$gte": pool_since}}
    if group_id:
        pool_query["front_duty.group_id"] = group_id
    if mentor_id:
        pool_query["followup.assigned_person_id"] = mentor_id
    if estado or group_id or mentor_id or pidio:
        docs = await db.visitor_registrations.find(pool_query, {"_id": 0}).sort("created_at", -1).to_list(1000)
        date_from = date_to = None
        without_mentor = False
        words = []
    if estado or group_id or mentor_id or pidio:
        if pidio in ASKED:
            docs = [d for d in docs if pidio in asked_keys(d)]
        pass  # ya se cargaron arriba
    elif words:
        # Buscar por nombre en todas las fechas (no hace falta saber el día en que vino).
        name_q = {"$and": [{"name_key": {"$regex": re.escape(w)}} for w in words]}
        docs = await db.visitor_registrations.find({**base, **name_q}, {"_id": 0}).sort("created_at", -1).to_list(60)
        if not docs:
            # Registros viejos sin clave de búsqueda: comparar el nombre normalizado.
            cands = await db.visitor_registrations.find(base, {"_id": 0}).sort("created_at", -1).to_list(3000)
            docs = [d for d in cands if all(w in normalize_text(" ".join(str(d.get(k) or "") for k in ("first_name", "last_name", "preferred_name"))) for w in words)][:60]
        date_from = date_to = None
    elif without_mentor:
        # Todas las visitas de los últimos 60 días que todavía no tienen mentor (sin importar el día).
        since = (now_utc() - timedelta(days=60)).date().isoformat()
        docs = await db.visitor_registrations.find({**base, "service.date": {"$gte": since}, "followup.assigned_person_id": None,
                                                    "followup.status": {"$nin": ["not_requested", "done", "closed"]}}, {"_id": 0}).sort("created_at", 1).to_list(500)
        date_from = date_to = None
    else:
        if not date_from:
            date_from = date_to = services[0]["date"] if services else None
        date_to = date_to or date_from
        if not date_from:
            return {"services": services, "date_from": None, "date_to": None, "items": [], "counts": finish(empty_counts())}
        docs = await db.visitor_registrations.find({**base, "service.date": {"$gte": date_from, "$lte": date_to}}, {"_id": 0}).sort("created_at", 1).to_list(500)
    names = await names_by_person({(d.get("followup") or {}).get("assigned_person_id") for d in docs})
    groups = {}
    now = now_utc()
    counts = empty_counts()
    items = []
    for doc in docs:
        followup = doc.get("followup") or {}
        stage = await stage_with_steps(doc)
        color, reason = classify(doc, stage.get("delivered"), now)
        gid = (doc.get("front_duty") or {}).get("group_id")
        if gid and gid not in groups:
            groups[gid] = await group_card(gid)
        steps = (doc.get("front_duty") or {}).get("steps") or {}
        last = last_contact(doc)
        row = {"registration_id": doc["registration_id"], "name": f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip(),
               "service": doc.get("service"), "phone": (doc.get("contact") or {}).get("phone"), "first_visit": (doc.get("visit") or {}).get("first_visit"),
               "color": color, "reason": reason, "contacted": was_contacted(doc), "delivered": bool(stage.get("delivered")),
               "mentor_person_id": followup.get("assigned_person_id"), "mentor_name": names.get(followup.get("assigned_person_id")),
               "group_name": (groups.get(gid) or {}).get("name") if gid else None, "status_label": followup.get("status", "pending"),
               "steps": {k: bool((steps.get(k) or {}).get("done")) for k in ("called", "mcd", "npt", "welcome_party")},
               "prayer": bool(set(doc.get("requests") or []) & {"prayer_me", "prayer_family", "call_prayer"}) or bool(doc.get("has_restricted")),
               "paused": followup.get("status") in ("paused", "not_requested", "closed")}
        row["group_id"] = gid
        row["asked"] = [ASKED[k] for k in asked_keys(doc)]
        row["state"] = visit_state(row, followup, last, now)
        if without_mentor and row["delivered"]:
            continue
        if estado and row["state"] != estado:
            continue
        add(counts, row)
        items.append(row)
    order = {"red": 0, "yellow": 1, "green": 2}
    items.sort(key=lambda r: (r["service"].get("date") if r.get("service") else "", order[r["color"]]))
    return {"services": services, "date_from": date_from, "date_to": date_to, "without_mentor": without_mentor, "items": items, "counts": finish(counts),
            **(await state_summary(pool_query, now))}


@router.get("/visitor/{registration_id}", response_model=dict)
async def visitor_detail(registration_id: str, current_user: dict = Depends(get_current_user)):
    """Todo lo de un visitante: qué pidió (oración…), quién lo atiende, llamadas, pasos y reportes."""
    from front_group_home import report_view, steps_view
    from visitor_registry import VISITORS_RESTRICTED_READ, can, followup_view, names_for
    doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Visitante no encontrado")
    if not health_viewer(current_user):
        # El líder de arriba también lo ve: si la visita es de su grupo o de una de sus ramas, o la atiende alguien de su equipo.
        allowed = False
        if current_user.get("person_id"):
            from front_group_tree import co_led_subtree_group_ids, led_subtree_group_ids
            led = set(await led_subtree_group_ids(db, current_user) or set()) | set(await co_led_subtree_group_ids(db, current_user) or set())
            gid = (doc.get("front_duty") or {}).get("group_id")
            assignee = (doc.get("followup") or {}).get("assigned_person_id")
            if gid in led:
                allowed = True
            elif assignee and led:
                allowed = bool(await db.front_group_assignments.find_one({"person_id": assignee, "front_group_id": {"$in": list(led)}, "active": True}, {"_id": 1}))
        if not allowed:
            raise HTTPException(status_code=403, detail="Esto lo ven la pastora, la coordinación general, Consolidación y el líder del equipo")
    names = await names_for([doc])
    item = followup_view(doc, current_user, names)
    stage = await stage_with_steps(doc)
    color, reason = classify(doc, stage.get("delivered"), now_utc())
    duty = doc.get("front_duty") or {}
    group = await group_card(duty["group_id"]) if duty.get("group_id") else None
    restricted = None
    if can(current_user, VISITORS_RESTRICTED_READ):
        restricted = await db.visitor_restricted.find_one({"registration_id": registration_id}, {"_id": 0, "prayer_request": 1, "counseling_note": 1, "needs_note": 1})
    prayer_text = (restricted or {}).get("prayer_request") or doc.get("prayer_request")
    return {**item, "color": color, "reason": reason, "stage": stage, "steps": steps_view(doc), "group_name": (group or {}).get("name"),
            "reports": [report_view(r) for r in duty.get("reports") or []][::-1],
            "prayer_request": prayer_text, "counseling_note": (restricted or {}).get("counseling_note"), "needs_note": (restricted or {}).get("needs_note"),
            "assigned_at": iso((doc.get("followup") or {}).get("assigned_at")), "delivered_by": None}
