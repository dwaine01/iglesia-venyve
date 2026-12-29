"""Grupo Frontal de turno para las visitas de la semana.

Cada semana la rotación (`front_group_routing`) escoge un Grupo Frontal. Toda visita
que se registra esa semana (domingo, miércoles o cualquier servicio) queda a cargo de
ese grupo en `front_duty`, un campo propio del registro que el formulario de la
tableta nunca toca. El líder (o colíder) del grupo de turno ve sus visitas y reparte
cada una a un integrante de su grupo; ese integrante la ve en «Seguimiento de
visitantes» como cualquier seguimiento asignado. El grupo la acompaña hasta
entregarla en la Fiesta de Bienvenida (etapa `welcome_party` de Consolidación).

Permisos: la pastora/pastor, el coordinador general y quien administra el
seguimiento ven todo; un líder o colíder ve las visitas de su grupo y de los grupos
que salen de él. Solo se asigna a integrantes de ese mismo grupo con cuenta activa.
No se muestra a nadie una visita marcada de prueba, descartada o que no pidió
seguimiento."""
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import VISITORS_FOLLOWUP_MANAGE, has_capability, is_general_coordinator, is_global_pastoral_authority
from front_group_tree import co_led_subtree_group_ids, led_subtree_group_ids, load_group
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/front-group-duty", tags=["front-group-duty"])

STAGES = ["visitor_followup", "prayer", "invasion", "mcd", "npt", "welcome_party", "lbs_1", "lbs_2", "lbs_3", "retreat", "graduation", "discipleship_handoff"]
STAGE_LABELS = {"visitor_followup": "Nuevo y seguimiento", "prayer": "Oración", "invasion": "Invasión", "mcd": "MCD", "npt": "Nací Para Triunfar",
                "welcome_party": "Fiesta de Bienvenida", "lbs_1": "LBS 1", "lbs_2": "LBS 2", "lbs_3": "LBS 3", "retreat": "Retiro",
                "graduation": "Graduación", "discipleship_handoff": "Educación / Discipulado"}
WELCOME_INDEX = STAGES.index("welcome_party")
FOLLOWUP_LABELS = {"pending": "Sin repartir", "assigned": "Asignada", "in_progress": "En contacto", "done": "Seguimiento completado"}
HIDDEN_STATUSES = ["discarded", "merged"]


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def as_utc(value):
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def iso(value) -> Optional[str]:
    value = as_utc(value)
    return value.isoformat() if isinstance(value, datetime) else value


# ------------------------------------------------------------------ asignar el grupo de turno
async def current_week() -> Optional[dict]:
    from front_group_routing import current_rotation
    rotation = await current_rotation()
    week = rotation["week"] if rotation else None
    # Si la Puerta 2 puso un grupo de guardia para esta semana en su calendario, ese es el de turno.
    if week:
        try:
            from door2_cap import guard_week_for
            from zoneinfo import ZoneInfo
            plan = await guard_week_for(datetime.now(ZoneInfo("America/New_York")).date())  # semana de guardia de hoy (lunes a domingo)
            if plan and plan.get("guard_group_id") and plan["guard_group_id"] != week.get("selected_group_id"):
                week = {**week, "selected_group_id": plan["guard_group_id"]}
        except Exception:  # noqa: BLE001
            logger.exception("Puerta 2: no se pudo leer el calendario de guardias")
    return week


def duty_from_week(week: dict, how: str) -> dict:
    return {"group_id": week["selected_group_id"], "week_key": week["week_key"], "rotation_week_id": week["rotation_week_id"],
            "stamped_at": now_utc(), "how": how}


async def stamp_registration(registration_id: str) -> None:
    """Al registrarse una visita, queda a cargo del grupo de turno. Nunca hace fallar el registro
    de la tableta: si no hay rotación configurada (o algo falla) la visita queda sin grupo y el
    equipo de seguimiento la reparte como siempre."""
    try:
        week = await current_week()
        if not week:
            return
        await db.visitor_registrations.update_one(
            {"registration_id": registration_id, "front_duty": {"$exists": False}},
            {"$set": {"front_duty": duty_from_week(week, "registered")}},
        )
    except Exception:  # noqa: BLE001 — el registro del visitante es lo primero
        logger.exception("No se pudo asignar el grupo de turno a la visita %s", registration_id)


async def inviter_group(person_id: str) -> Optional[str]:
    """La red de quien invitó: su grupo frontal (no el principal de la pastora) o, si es de una célula,
    el grupo frontal de esa célula."""
    from cap_forms_schedule import pastoral_person_ids
    pastoral = await pastoral_person_ids()
    if person_id in pastoral:
        return None
    groups = {g["front_group_id"]: g async for g in db.front_groups.find({"status": "active"}, {"_id": 0, "front_group_id": 1, "primary_leader_person_id": 1, "co_leader_person_id": 1})}

    def is_branch(gid: str) -> bool:
        g = groups.get(gid) or {}
        leaders = [x for x in (g.get("primary_leader_person_id"), g.get("co_leader_person_id")) if x]
        return gid in groups and not (leaders and all(x in pastoral for x in leaders))
    for a in await db.front_group_assignments.find({"person_id": person_id, "active": True}, {"_id": 0, "front_group_id": 1}).to_list(20):
        if is_branch(a["front_group_id"]):
            return a["front_group_id"]
    cells = await db.cell_memberships.distinct("cell_id", {"person_id": person_id, "active": True})
    cells += await db.cell_role_assignments.distinct("cell_id", {"person_id": person_id, "active": True})
    async for c in db.cells.find({"cell_id": {"$in": cells}, "front_group_id": {"$ne": None}}, {"_id": 0, "front_group_id": 1}):
        if is_branch(c["front_group_id"]):
            return c["front_group_id"]
    return None


async def route_to_inviter(registration_id: str) -> None:
    """La visita invitada por alguien de una red (su grupo frontal o su célula) pasa sola a esa red.
    El grupo de guardia queda mirándola hasta que esa red le asigne un mentor."""
    try:
        doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0, "visit": 1, "front_duty": 1, "followup": 1, "test_data": 1})
        duty = (doc or {}).get("front_duty") or {}
        inviter = ((doc or {}).get("visit") or {}).get("invited_by_person_id")
        if not inviter or not duty.get("group_id") or doc.get("test_data") or duty.get("how") in ("invited_by", "manual") \
                or (doc.get("followup") or {}).get("assigned_person_id") or (doc.get("followup") or {}).get("status") == "not_requested":
            return
        target = await inviter_group(inviter)
        if not target or target == duty["group_id"]:
            return
        await db.visitor_registrations.update_one({"registration_id": registration_id}, {"$set": {
            "front_duty.group_id": target, "front_duty.how": "invited_by", "front_duty.guard_group_id": duty["group_id"], "front_duty.moved_at": now_utc()}})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo pasar la visita %s a la red de quien la invitó", registration_id)


async def announce_visit(registration_id: str) -> None:
    """Visita registrada completa: avisa al líder y colíder del grupo de turno (una sola vez)."""
    await route_to_inviter(registration_id)
    try:
        doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0, "front_duty": 1, "followup.status": 1, "test_data": 1, "first_name": 1, "last_name": 1, "service": 1})
        duty = (doc or {}).get("front_duty") or {}
        if not duty.get("group_id") or duty.get("announced_at") or doc.get("test_data") or (doc.get("followup") or {}).get("status") == "not_requested":
            return
        group = await db.front_groups.find_one({"front_group_id": duty["group_id"]}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
        leaders = [item for item in [(group or {}).get("primary_leader_person_id"), (group or {}).get("co_leader_person_id")] if item]
        try:
            week = await current_week()
            if week and week.get("selected_group_id") == duty["group_id"]:
                leaders += [p["person_id"] for p in (await team_for_week(duty["group_id"], week))["people"] if p["person_id"] not in leaders]
        except Exception:  # noqa: BLE001
            logger.exception("No se pudo calcular la pareja de turno")
        await db.visitor_registrations.update_one({"registration_id": registration_id}, {"$set": {"front_duty.announced_at": now_utc()}})
        if leaders:
            from portal_notifications import notify_persons
            service = (doc.get("service") or {}).get("label") or "el servicio"
            await notify_persons(leaders, "front_duty_new_visit", "Llegó una visita para tu grupo",
                                 f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip() + f" ({service}). Entra a repartirla a un mentor de tu grupo.",
                                 link="/mi-inicio", ref={"registration_id": registration_id})
        welcome = [pid for pid in await db.door_assignments.distinct("person_id", {"door_key": WELCOME_DOOR_KEY, "active": True}) if pid and pid not in leaders]
        if welcome:
            from portal_notifications import notify_persons
            await notify_persons(welcome, "welcome_new_visit", "Nueva visita para recibir (Puerta 2)",
                                 f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip() + ". Entra a Mi inicio para entregarla a un mentor o al grupo de turno.",
                                 link="/mi-inicio", ref={"registration_id": registration_id})
    except Exception:  # noqa: BLE001 — avisar nunca hace fallar el registro
        logger.exception("No se pudo avisar la visita %s al grupo de turno", registration_id)


async def backfill_current_week() -> None:
    """Visitas de esta semana que entraron sin grupo (registro manual o antes de configurar la
    rotación): pasan al grupo de turno de esta misma semana."""
    week = await current_week()
    if not week:
        return
    start, end = as_utc(week["week_start"]), as_utc(week["week_end"])
    if isinstance(start, str):
        start = datetime.fromisoformat(start.replace("Z", "+00:00"))
    if isinstance(end, str):
        end = datetime.fromisoformat(end.replace("Z", "+00:00"))
    await db.visitor_registrations.update_many(
        {"front_duty": {"$exists": False}, "created_at": {"$gte": start, "$lt": end}, "test_data": {"$ne": True}},
        {"$set": {"front_duty": duty_from_week(week, "backfill")}},
    )


# ------------------------------------------------------------------ alcance
def is_global(current_user: dict) -> bool:
    return is_global_pastoral_authority(current_user) or is_general_coordinator(current_user) or has_capability(current_user, VISITORS_FOLLOWUP_MANAGE)


WELCOME_DOOR_KEY = "door_2"  # Puerta 2 · Fiesta de Bienvenida al Reino y Consolidación


async def is_welcome_team(current_user: dict) -> bool:
    """Quien sirve en la Puerta 2 recibe las visitas y las reparte (manual CAP: registra a la
    persona al inicio, inicia el contacto y confirma quién continuará acompañándola)."""
    person_id = current_user.get("person_id")
    return bool(person_id) and bool(await db.door_assignments.find_one(
        {"person_id": person_id, "door_key": WELCOME_DOOR_KEY, "active": True}, {"_id": 1}))


async def can_distribute_all(current_user: dict) -> bool:
    return is_global(current_user) or await is_welcome_team(current_user)


async def scope_group_ids(current_user: dict) -> Optional[set[str]]:
    """None = todo. Conjunto = grupos (y ramas) que la persona lidera o colidera."""
    if await can_distribute_all(current_user):
        return None
    led = await led_subtree_group_ids(db, current_user) or set()
    co_led = await co_led_subtree_group_ids(db, current_user) or set()
    # Los integrantes del grupo también ven las visitas de su grupo y pueden pedir un mentor cuando ya no dan abasto.
    member_of = set(await db.front_group_assignments.distinct("front_group_id", {"person_id": current_user.get("person_id"), "active": True})) if current_user.get("person_id") else set()
    return set(led) | set(co_led) | member_of


async def assert_in_scope(group_id: str, current_user: dict) -> None:
    allowed = await scope_group_ids(current_user)
    if allowed is not None and group_id not in allowed:
        raise HTTPException(status_code=403, detail="Solo quienes pertenecen al grupo de turno, la Puerta 2 o la pastora reparten estas visitas")


# ------------------------------------------------------------------ vistas
async def names_by_person(person_ids) -> dict:
    from front_groups import person_names
    return await person_names({item for item in person_ids if item})


async def group_card(group_id: str) -> Optional[dict]:
    group = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0, "front_group_id": 1, "name": 1, "primary_leader_person_id": 1, "co_leader_person_id": 1, "pastoral_main": 1})
    if not group:
        return None
    names = await names_by_person([group.get("primary_leader_person_id"), group.get("co_leader_person_id")])
    leader = names.get(group.get("primary_leader_person_id"))
    return {"front_group_id": group_id, "name": group.get("name") or (f"Equipo de {leader}" if leader else "Grupo Frontal"),
            "leader_name": leader, "co_leader_name": names.get(group.get("co_leader_person_id")), "pastoral_main": bool(group.get("pastoral_main"))}


async def consolidation_stage(doc: dict) -> dict:
    """Dónde va la visita en Consolidación y si ya se entregó en la Fiesta de Bienvenida."""
    enrollment = None
    enrollment_id = (doc.get("followup") or {}).get("enrollment_id")
    if enrollment_id:
        enrollment = await db.process_enrollments.find_one({"enrollment_id": enrollment_id}, {"_id": 0, "enrollment_id": 1, "status": 1, "current_stage_key": 1})
    if not enrollment and doc.get("person_id"):
        enrollment = await db.process_enrollments.find_one({"process_key": "consolidation", "person_id": doc["person_id"], "status": {"$in": ["planned", "active", "paused", "completed"]}},
                                                           {"_id": 0, "enrollment_id": 1, "status": 1, "current_stage_key": 1}, sort=[("created_at", -1)])
    if not enrollment:
        return {"stage_key": None, "stage_label": "Aún no pasa a Consolidación", "at_welcome_party": False, "delivered": False}
    stage = enrollment.get("current_stage_key")
    index = STAGES.index(stage) if stage in STAGES else -1
    delivered = enrollment.get("status") == "completed" or index > WELCOME_INDEX
    if stage == "welcome_party" and not delivered:
        progress = await db.process_stage_progress.find_one({"enrollment_id": enrollment["enrollment_id"], "stage_key": "welcome_party"}, {"_id": 0, "status": 1})
        delivered = (progress or {}).get("status") in {"completed", "skipped"}
    return {"stage_key": stage, "stage_label": STAGE_LABELS.get(stage, "Consolidación"), "at_welcome_party": stage == "welcome_party" and not delivered, "delivered": delivered,
            "enrollment_id": enrollment["enrollment_id"]}


def visible_query(group_ids: Optional[set[str]]) -> dict:
    query: dict = {"front_duty.group_id": {"$exists": True}, "status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True},
                   "followup.status": {"$ne": "not_requested"}}
    if group_ids is not None:
        query.pop("front_duty.group_id")
        # Las de su grupo, y las que su grupo recibió de guardia y pasaron a otra red: las sigue mirando
        # hasta que esa red les asigne un mentor.
        query["$or"] = [{"front_duty.group_id": {"$in": sorted(group_ids)}},
                        {"front_duty.guard_group_id": {"$in": sorted(group_ids)}, "followup.assigned_person_id": None}]
    return query


_USER_NAMES: dict[str, str] = {}


async def user_name(user_id: Optional[str]) -> Optional[str]:
    """Nombre de quien entregó la visita (para que el equipo vea quién la asignó)."""
    if not user_id:
        return None
    if user_id not in _USER_NAMES:
        from bson import ObjectId
        user = await db.users.find_one({"_id": ObjectId(user_id)}, {"nombre": 1}) if ObjectId.is_valid(user_id) else None
        _USER_NAMES[user_id] = (user or {}).get("nombre") or "Alguien"
    return _USER_NAMES[user_id]


async def visit_item(doc: dict, names: dict, groups: dict) -> dict:
    followup = doc.get("followup") or {}
    status = followup.get("status", "pending")
    duty = doc.get("front_duty") or {}
    return {
        "registration_id": doc["registration_id"], "visitor_number": doc.get("visitor_number"),
        "name": f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip(),
        "service": doc.get("service"), "created_at": iso(doc.get("created_at")), "invited_by": (doc.get("visit") or {}).get("invited_by"),
        "inviter_unmatched": bool((doc.get("visit") or {}).get("invited_by") and not (doc.get("visit") or {}).get("invited_by_person_id")),
        "duty_group": groups.get(duty.get("group_id")), "duty_week_key": duty.get("week_key"),
        "guard_group_id": duty.get("guard_group_id"), "routed_by_inviter": duty.get("how") == "invited_by",
        "assigned_person_id": followup.get("assigned_person_id"), "assigned_name": names.get(followup.get("assigned_person_id")),
        "assigned_by_name": await user_name(duty.get("assigned_by_user_id")) if followup.get("assigned_person_id") else None,
        "assigned_at": iso(duty.get("assigned_at")) if followup.get("assigned_person_id") else None,
        "followup_status": status, "followup_label": FOLLOWUP_LABELS.get(status, status),
        "stage": await stage_with_steps(doc),
        "steps_done": sorted(key for key, value in (duty.get("steps") or {}).items() if (value or {}).get("done")),
        "last_report": {**duty["last_report"], "at": iso(duty["last_report"].get("at"))} if duty.get("last_report") else None,
        # Última gestión (llamada o mensaje, también las registradas solas al tocar «Llamar»/«WhatsApp»).
        "last_contact": last_contact_view((followup.get("results") or [None])[-1]),
        "contacts": len(followup.get("results") or []),
    }


def last_contact_view(entry: Optional[dict]) -> Optional[dict]:
    if not entry:
        return None
    verb = {"call": "llamó", "whatsapp": "escribió por WhatsApp", "sms": "mandó un mensaje de texto", "message": "mandó un mensaje", "visit": "visitó"}.get(entry.get("kind"), "contactó")
    return {"by_name": entry.get("by_name"), "verb": verb, "outcome": entry.get("outcome"), "at": iso(entry.get("at"))}


async def stage_with_steps(doc: dict) -> dict:
    """Etapa de Consolidación; si el mentor ya marcó «Lo llevé a la Fiesta de Bienvenida», cuenta como entregada."""
    stage = await consolidation_stage(doc)
    if (((doc.get("front_duty") or {}).get("steps") or {}).get("welcome_party") or {}).get("done"):
        stage = {**stage, "delivered": True, "at_welcome_party": False}
    return stage


# ------------------------------------------------------------------ pareja (o equipo) de turno dentro del grupo
def _week_start_date(week: dict):
    ws = as_utc(week.get("week_start"))
    if isinstance(ws, str):
        ws = datetime.fromisoformat(ws.replace("Z", "+00:00"))
    return ws.date() if isinstance(ws, datetime) else None


async def team_for_week(group_id: str, week: dict) -> dict:
    """Cada semana le toca a una pareja (o persona) de la lista del grupo, en el orden de la lista; al terminar,
    vuelve a empezar. La pastora, la coordinación o el líder pueden cambiar el turno de una semana."""
    from front_groups import roster_view
    group = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0})
    if not group:
        return {"people": [], "options": []}
    roster = await roster_view(group)
    options = [{"key": "+".join(sorted(p["person_id"] for p in e["people"])), "people": [{"person_id": p["person_id"], "name": p.get("name") or "Persona"} for p in e["people"]]}
               for e in roster["entries"] if e["people"]]
    override = await db.front_duty_teams.find_one({"_id": f"{group_id}:{week['week_key']}"}, {"_id": 0})
    if override and override.get("person_ids"):
        ids = override["person_ids"]
        names = await names_by_person(ids)
        return {"people": [{"person_id": pid, "name": names.get(pid) or "Persona"} for pid in ids], "options": options, "chosen_by_hand": True}
    if not options:
        return {"people": [], "options": options}
    start = _week_start_date(week)
    anchor_doc = await db.front_duty_team_anchor.find_one({"_id": group_id})
    if not anchor_doc and start:
        anchor_doc = {"_id": group_id, "anchor": start.isoformat()}
        await db.front_duty_team_anchor.update_one({"_id": group_id}, {"$setOnInsert": {"anchor": start.isoformat()}}, upsert=True)
    try:
        from datetime import date as _date
        weeks = ((start - _date.fromisoformat(anchor_doc["anchor"])).days // 7) if start and anchor_doc else 0
    except Exception:  # noqa: BLE001
        weeks = 0
    pick = options[weeks % len(options)]
    return {"people": pick["people"], "options": options, "chosen_by_hand": False}


class TeamChoice(BaseModel):
    group_id: str = Field(..., max_length=80)
    person_ids: list[str] = Field(default_factory=list, max_length=6)


# ------------------------------------------------------------------ rutas
@router.get("/current", response_model=dict)
async def duty_current(current_user: dict = Depends(get_current_user)):
    """Qué grupo está de turno esta semana (para mostrarlo a líderes y a la pastora)."""
    week = await current_week()
    if not week:
        return {"configured": False}
    allowed = await scope_group_ids(current_user)
    group_id = week["selected_group_id"]
    team = await team_for_week(group_id, week)
    me = current_user.get("person_id")
    can_change = is_global(current_user) or bool(me and await db.front_group_assignments.find_one({"front_group_id": group_id, "person_id": me, "role": {"$in": ["leader", "co_leader"]}, "active": True}, {"_id": 1}))
    return {"configured": True, "week_key": week["week_key"], "week_start": iso(week["week_start"]), "week_end": iso(week["week_end"]),
            "group": await group_card(group_id), "mine": allowed is not None and group_id in allowed,
            "team": team["people"], "team_is_me": bool(me and any(p["person_id"] == me for p in team["people"])),
            "team_options": team["options"] if can_change else [], "can_change_team": can_change, "team_chosen_by_hand": team.get("chosen_by_hand", False)}


@router.put("/team", response_model=dict)
async def set_team(payload: TeamChoice, current_user: dict = Depends(get_current_user)):
    """Cambiar a quién le toca esta semana (la pastora, la coordinación o el líder del grupo)."""
    week = await current_week()
    if not week:
        raise HTTPException(status_code=409, detail="La rotación semanal no está configurada")
    me = current_user.get("person_id")
    leads = bool(me and await db.front_group_assignments.find_one({"front_group_id": payload.group_id, "person_id": me, "role": {"$in": ["leader", "co_leader"]}, "active": True}, {"_id": 1}))
    if not (is_global(current_user) or leads):
        raise HTTPException(status_code=403, detail="Solo la pastora, la coordinación o el líder del grupo cambian el turno")
    key = f"{payload.group_id}:{week['week_key']}"
    if payload.person_ids:
        await db.front_duty_teams.update_one({"_id": key}, {"$set": {"person_ids": payload.person_ids, "set_by": current_user["user_id"], "set_at": now_utc()}}, upsert=True)
        from portal_notifications import notify_persons
        await notify_persons(payload.person_ids, "front_duty_team", "Esta semana te toca darle seguimiento a las visitas",
                             "Entra a «Mi inicio»: ahí están las visitas de esta semana. Si no das abasto, toca «Asignarle un mentor».", link="/mi-inicio")
    else:
        await db.front_duty_teams.delete_one({"_id": key})  # vuelve al orden de la lista
    return await duty_current(current_user)


@router.get("/inbox", response_model=dict)
async def duty_inbox(group_id: Optional[str] = None, include_delivered: bool = False, current_user: dict = Depends(get_current_user)):
    """Visitas a cargo de los grupos de turno que la persona lidera (o todas para la pastora)."""
    allowed = await scope_group_ids(current_user)
    if allowed is not None and not allowed:
        return {"items": [], "groups": [], "can_see_all": False}
    await backfill_current_week()
    scope = allowed
    if group_id:
        await assert_in_scope(group_id, current_user)
        scope = {group_id}
    docs = await db.visitor_registrations.find(visible_query(scope), {"_id": 0}).sort("created_at", -1).to_list(300)
    group_ids = {(doc.get("front_duty") or {}).get("group_id") for doc in docs}
    groups = {gid: await group_card(gid) for gid in group_ids if gid}
    names = await names_by_person((doc.get("followup") or {}).get("assigned_person_id") for doc in docs)
    items = [await visit_item(doc, names, groups) for doc in docs]
    # Mientras la visita no tiene mentor, su líder o colíder la puede llamar o escribir (teléfono solo para ellos).
    me = current_user.get("person_id")
    leads = set(await db.front_group_assignments.distinct("front_group_id", {"person_id": me, "active": True, "role": {"$in": ["leader", "co_leader"]}})) if me else set()
    for doc, item in zip(docs, items):
        gid = (doc.get("front_duty") or {}).get("group_id")
        if not item["assigned_person_id"] and (allowed is None or gid in leads):
            item["phone"] = (doc.get("contact") or {}).get("phone")
    if not include_delivered:
        items = [item for item in items if not item["stage"]["delivered"]]
    totals = {"total": len(items), "unassigned": sum(1 for item in items if not item["assigned_person_id"]),
              "at_welcome_party": sum(1 for item in items if item["stage"]["at_welcome_party"])}
    return {"items": items, "totals": totals, "groups": sorted([item for item in groups.values() if item], key=lambda item: item["name"]),
            "can_see_all": allowed is None, "welcome_team": await is_welcome_team(current_user)}


@router.get("/groups/{group_id}/members", response_model=dict)
async def duty_members(group_id: str, current_user: dict = Depends(get_current_user)):
    """Integrantes del grupo (con cuenta activa) a quienes el líder puede entregar una visita."""
    await assert_in_scope(group_id, current_user)
    await load_group(db, group_id)
    assignments = await db.front_group_assignments.find({"front_group_id": group_id, "active": True}, {"_id": 0, "person_id": 1, "role": 1}).to_list(500)
    roles: dict[str, str] = {}
    for item in assignments:
        if item["person_id"] not in roles or item.get("role") in ("leader", "co_leader"):
            roles[item["person_id"]] = item.get("role")
    with_account = set(await db.users.distinct("person_id", {"person_id": {"$in": list(roles)}, "is_active": {"$ne": False}}))
    mentors = set(await db.mentor_badges.distinct("person_id", {"person_id": {"$in": list(roles)}, "active": True}))
    names = await names_by_person(roles)
    order = {"leader": 0, "co_leader": 1}
    items = [{"person_id": pid, "name": names.get(pid) or "Persona", "role": role, "has_account": pid in with_account, "is_mentor": pid in mentors} for pid, role in roles.items()]
    items.sort(key=lambda item: (order.get(item["role"], 2), item["name"].lower()))
    # «Necesito un mentor»: cualquier grupo puede pedir ayuda a los mentores de la iglesia (los que la pastora o la
    # coordinación nombraron mentores), aunque no sean de su grupo ni de una célula. Se muestra cuántas visitas tiene cada uno.
    if True:
        others = [pid for pid in await db.mentor_badges.distinct("person_id", {"active": True}) if pid and pid not in roles]
        other_accounts = set(await db.users.distinct("person_id", {"person_id": {"$in": others}, "is_active": {"$ne": False}}))
        other_names = await names_by_person(others)
        load: dict[str, int] = {}
        async for x in db.visitor_registrations.aggregate([{"$match": {"followup.assigned_person_id": {"$in": others}, "followup.status": {"$in": ["assigned", "in_progress"]}}},
                                                           {"$group": {"_id": "$followup.assigned_person_id", "n": {"$sum": 1}}}]):
            load[x["_id"]] = x["n"]
        # Primero los mentores que la pastora o la Puerta 2 le asignaron a este grupo; después los demás de la iglesia.
        mine = set(await db.mentor_group_assignments.distinct("person_id", {"front_group_id": group_id, "active": True}))
        extra = [{"person_id": pid, "name": other_names.get(pid) or "Persona", "role": "mentor_group" if pid in mine else "mentor_outside",
                  "has_account": pid in other_accounts, "is_mentor": True, "open_visits": load.get(pid, 0)} for pid in others]
        items += sorted(extra, key=lambda item: (item["role"] != "mentor_group", item["open_visits"], item["name"].lower()))  # primero los del grupo y los más libres
    # Pamela, la pastora y quien reparte todas las visitas pueden entregarla a alguien de CUALQUIER grupo frontal.
    if await can_distribute_all(current_user):
        taken = {item["person_id"] for item in items}
        groups = {g["front_group_id"]: g.get("name") or "Grupo frontal" async for g in db.front_groups.find({"status": "active", "front_group_id": {"$ne": group_id}}, {"_id": 0, "front_group_id": 1, "name": 1})}
        rest: dict[str, str] = {}
        async for a in db.front_group_assignments.find({"active": True, "front_group_id": {"$in": list(groups)}}, {"_id": 0, "person_id": 1, "front_group_id": 1}):
            if a.get("person_id") and a["person_id"] not in taken:
                rest.setdefault(a["person_id"], groups[a["front_group_id"]])
        if rest:
            rest_accounts = set(await db.users.distinct("person_id", {"person_id": {"$in": list(rest)}, "is_active": {"$ne": False}}))
            rest_names = await names_by_person(rest)
            rest_load: dict[str, int] = {}
            async for x in db.visitor_registrations.aggregate([{"$match": {"followup.assigned_person_id": {"$in": list(rest)}, "followup.status": {"$in": ["assigned", "in_progress"]}}},
                                                               {"$group": {"_id": "$followup.assigned_person_id", "n": {"$sum": 1}}}]):
                rest_load[x["_id"]] = x["n"]
            others_groups = [{"person_id": pid, "name": rest_names.get(pid) or "Persona", "role": "other_group", "group_name": gname, "has_account": pid in rest_accounts,
                              "is_mentor": False, "open_visits": rest_load.get(pid, 0)} for pid, gname in rest.items()]
            items += sorted(others_groups, key=lambda item: (item["group_name"].lower(), item["name"].lower()))
    return {"items": items}


class DutyAssign(BaseModel):
    person_id: Optional[str] = Field(default=None, max_length=80)
    group_id: Optional[str] = Field(default=None, max_length=80)  # entregarla a un grupo frontal entero (su líder la reparte)


@router.get("/pickable", response_model=dict)
async def pickable(current_user: dict = Depends(get_current_user)):
    """Para quien reparte todas las visitas (pastora, coordinación, Puerta 2): todos los integrantes de
    los grupos frontales y todos los mentores, con cuántas visitas acompaña cada uno, y los grupos."""
    if not await can_distribute_all(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora, la coordinación o la Puerta 2 reparten todas las visitas")
    groups = {g["front_group_id"]: g.get("name") or "Grupo frontal" async for g in db.front_groups.find({"status": "active"}, {"_id": 0, "front_group_id": 1, "name": 1})}
    teams = await branch_groups()
    person_group: dict[str, str] = {}
    async for a in db.front_group_assignments.find({"active": True, "front_group_id": {"$in": list(groups)}}, {"_id": 0, "person_id": 1, "front_group_id": 1}):
        if a.get("person_id"):
            person_group.setdefault(a["person_id"], groups[a["front_group_id"]])
    mentors = set(await db.mentor_badges.distinct("person_id", {"active": True}))
    people = set(person_group) | {m for m in mentors if m}
    accounts = set(await db.users.distinct("person_id", {"person_id": {"$in": list(people)}, "is_active": {"$ne": False}}))
    names = await names_by_person(people)
    load: dict[str, int] = {}
    async for x in db.visitor_registrations.aggregate([{"$match": {"followup.assigned_person_id": {"$in": list(people)}, "followup.status": {"$in": ["assigned", "in_progress"]}}},
                                                       {"$group": {"_id": "$followup.assigned_person_id", "n": {"$sum": 1}}}]):
        load[x["_id"]] = x["n"]
    items = [{"person_id": p, "name": names.get(p) or "Persona", "group_name": person_group.get(p), "is_mentor": p in mentors, "has_account": p in accounts,
              "open_visits": load.get(p, 0)} for p in people]
    items.sort(key=lambda i: (not i["is_mentor"], i["open_visits"], i["name"].lower()))
    return {"people": items, "groups": teams}


@router.get("/branches", response_model=dict)
async def branches(current_user: dict = Depends(get_current_user)):
    """Ramas a las que el grupo de guardia puede pasar una visita (p. ej. la invitó alguien de esa red)."""
    return {"groups": await branch_groups()}


async def branch_groups() -> list[dict]:
    """Los grupos frontales a los que se les entrega una visita: las ramas, con el nombre de sus líderes
    («Yuri y Josué»). El grupo principal que dirige la pastora no se muestra: sus ramas son las que trabajan."""
    from cap_forms_schedule import pastoral_person_ids
    pastoral = await pastoral_person_ids()
    docs = await db.front_groups.find({"status": "active"}, {"_id": 0, "front_group_id": 1, "name": 1, "primary_leader_person_id": 1, "co_leader_person_id": 1}).to_list(500)
    leader_ids = {x for d in docs for x in (d.get("primary_leader_person_id"), d.get("co_leader_person_id")) if x}
    names = await names_by_person(leader_ids)
    out = []
    for d in docs:
        leaders = [x for x in (d.get("primary_leader_person_id"), d.get("co_leader_person_id")) if x]
        if leaders and all(x in pastoral for x in leaders):
            continue  # grupo de la pastora
        known = [names[x] for x in leaders if names.get(x)]
        # Dos líderes: «Yokeimy y Denis». Uno solo: nombre y apellido («José Orozco»), para no confundirlo con otro.
        who = " y ".join(n.split(" ")[0] for n in known) if len(known) > 1 else " ".join((known[0] if known else "").split(" ")[:2])
        out.append({"id": d["front_group_id"], "name": f"{who} · {d.get('name')}" if who and d.get("name") else (who or d.get("name") or "Grupo frontal"), "group_name": d.get("name")})
    out.sort(key=lambda g: g["name"].lower())
    return out


@router.post("/registrations/{registration_id}/assign", response_model=dict)
async def duty_assign(registration_id: str, payload: DutyAssign, current_user: dict = Depends(get_current_user)):
    """El líder del grupo de turno entrega la visita a un integrante de su grupo (o la deja sin repartir)."""
    from visitor_registry import audit
    doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Visita no encontrada")
    group_id = (doc.get("front_duty") or {}).get("group_id")
    distributor = await can_distribute_all(current_user)
    if payload.group_id:
        # Entregarla a un grupo frontal entero: su líder la reparte a alguien de su grupo.
        me = current_user.get("person_id")
        leads_current = bool(group_id and me and await db.front_group_assignments.find_one(
            {"front_group_id": group_id, "person_id": me, "role": {"$in": ["leader", "co_leader"]}, "active": True}, {"_id": 1}))
        if not (distributor or leads_current):
            raise HTTPException(status_code=403, detail="La pasa a otro grupo el líder del grupo de guardia, la Puerta 2 o la pastora")
        if not await db.front_groups.find_one({"front_group_id": payload.group_id, "status": "active"}, {"_id": 1}):
            raise HTTPException(status_code=422, detail="Ese grupo frontal no está activo")
        now = now_utc()
        await db.visitor_registrations.update_one({"registration_id": registration_id}, {"$set": {
            "front_duty.group_id": payload.group_id, "front_duty.how": "manual", "front_duty.moved_by_user_id": current_user["user_id"], "front_duty.moved_at": now,
            "front_duty.moved_from_group_id": group_id,
            # Si la persona pidió no recibir seguimiento, sigue así aunque cambie de grupo.
            "followup.assigned_person_id": None, "followup.status": "not_requested" if (doc.get("followup") or {}).get("status") == "not_requested" else "pending"}})
        await audit("front_duty_moved", current_user["user_id"], {"registration_id": registration_id, "front_group_id": payload.group_id, "from_group_id": group_id})
        try:
            from portal_notifications import notify_persons
            leads = await db.front_group_assignments.distinct("person_id", {"front_group_id": payload.group_id, "role": {"$in": ["leader", "co_leader"]}, "active": True})
            visitor = f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip() or "una visita"
            await notify_persons(leads, "front_duty_visit_moved", "Le entregaron una visita a tu grupo", f"Repártele {visitor} a alguien de tu grupo para darle seguimiento.", link="/mi-inicio")
        except Exception:  # noqa: BLE001
            logger.exception("No se pudo avisar el cambio de grupo de %s", registration_id)
        doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0})
        return await visit_item(doc, {}, {payload.group_id: await group_card(payload.group_id)})
    if not group_id and not distributor:
        raise HTTPException(status_code=409, detail="Esta visita no está a cargo de ningún grupo de turno")
    if group_id:
        await assert_in_scope(group_id, current_user)
    if payload.person_id:
        in_group = await db.front_group_assignments.find_one({"front_group_id": group_id, "person_id": payload.person_id, "active": True}, {"_id": 1}) if group_id else None
        any_mentor = await db.mentor_badges.find_one({"person_id": payload.person_id, "active": True}, {"_id": 1})
        if not in_group and not any_mentor and await can_distribute_all(current_user):
            in_group = await db.front_group_assignments.find_one({"person_id": payload.person_id, "active": True}, {"_id": 1})
        if not in_group and not any_mentor:
            raise HTTPException(status_code=422, detail="Solo se reparte a integrantes del grupo de turno o a un mentor activo")
        if not await db.users.find_one({"person_id": payload.person_id, "is_active": {"$ne": False}}, {"_id": 1}):
            raise HTTPException(status_code=422, detail="Esa persona necesita una cuenta activa en la plataforma para ver la visita")
    status = (doc.get("followup") or {}).get("status", "pending")
    if status in ("pending", "assigned") or not payload.person_id:
        status = "assigned" if payload.person_id else "pending"
    now = now_utc()
    await db.visitor_registrations.update_one({"registration_id": registration_id}, {"$set": {
        "followup.assigned_person_id": payload.person_id, "followup.status": status, "followup.assigned_at": now, "followup.assigned_by": current_user["user_id"],
        "front_duty.assigned_by_user_id": current_user["user_id"], "front_duty.assigned_at": now,
    }})
    await audit("front_duty_assigned", current_user["user_id"], {"registration_id": registration_id, "front_group_id": group_id, "person_id": payload.person_id})
    previous = (doc.get("followup") or {}).get("assigned_person_id")
    if payload.person_id and payload.person_id != previous:
        try:
            from portal_notifications import notify_persons
            visitor = f"{doc.get('first_name', '')} {doc.get('last_name', '')}".strip() or "una visita"
            await notify_persons([payload.person_id], "front_duty_visit_assigned", "Te asignaron una visita",
                                 f"Dale seguimiento a {visitor}. Entra a «Mi inicio» para llamarle y llenar su seguimiento.",
                                 link="/mi-inicio", ref={"registration_id": registration_id})
        except Exception:  # noqa: BLE001
            logger.exception("No se pudo avisar la asignación de %s", registration_id)
    doc = await db.visitor_registrations.find_one({"registration_id": registration_id}, {"_id": 0})
    names = await names_by_person([payload.person_id])
    return await visit_item(doc, names, {group_id: await group_card(group_id)} if group_id else {})


async def ensure_front_group_duty_indexes() -> None:
    await db.visitor_registrations.create_index([("front_duty.group_id", 1), ("created_at", -1)])
    # Quien pidió no recibir seguimiento y perdió la pausa al pasar de grupo (error ya corregido): se la devuelve.
    await db.visitor_registrations.update_many(
        {"requests": "no_followup", "followup.status": "pending", "followup.assigned_person_id": None, "front_duty.how": "manual"},
        {"$set": {"followup.status": "not_requested"}})
