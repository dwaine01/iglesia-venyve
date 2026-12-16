"""«Resolver hoy»: la lista de trabajo de la coordinación general (Pamela) para mantener la iglesia en verde.

1) Personas atrasadas (rojo/amarillo): qué les falta, botón para recordarles (aviso al celular), su teléfono
   para llamar, y «Lo resolví» con lo que hizo (llamé, escribí, le recordé…). Queda registrado y la pastora
   recibe el aviso de lo que Pamela atendió.
2) Fichas incompletas de Persona 360: foto, teléfono, dirección, fecha de nacimiento, género, estado civil,
   membresía, esposo/a, célula o grupo, carné. Si un dato no se puede conseguir, se justifica y deja de pedirse.
La ven la coordinación general y la pastora."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from server import db, get_current_user

router = APIRouter(prefix="/api/resolve-today", tags=["resolve-today"])
TZ = ZoneInfo("America/New_York")

FIELDS = {
    "foto": "Foto", "telefono": "Teléfono", "direccion": "Dirección", "fecha_nacimiento": "Fecha de nacimiento",
    "genero": "Género", "estado_civil": "Estado civil", "membresia": "¿Es miembro? (membresía)", "conyuge": "Esposo/a (relación familiar)",
    "asignacion": "Célula o grupo frontal", "carne": "Carné de miembro",
    "llamada": "Llamarla y corroborar sus datos", "traspaso": "Pasarla a Consolidación o a la Puerta 2",
}
# Persona nueva (visita o nuevo creyente): todavía no se le exige foto, membresía, carné ni célula.
NEW_PERSON_SKIP = {"foto", "membresia", "carne", "asignacion"}
HANDOFF_TO = {"consolidacion": "Consolidación", "puerta2": "Puerta 2", "grupo_frontal": "Grupo frontal de turno", "otro": "Otro"}
DONE_KINDS = {"called": "Le llamé", "wrote": "Le escribí", "reminded": "Le recordé", "resolved": "Ya lo resolvió", "justified": "Tiene justificación", "handoff": "La entregó", "other": "Otra cosa"}


def can_use(user: dict) -> bool:
    from access_control import is_general_coordinator, is_global_pastoral_authority
    return is_general_coordinator(user) or is_global_pastoral_authority(user)


def guard(user: dict) -> None:
    if not can_use(user):
        raise HTTPException(status_code=403, detail="Solo la coordinación general y la pastora")


def today() -> str:
    return datetime.now(TZ).date().isoformat()


async def phones_of(ids: list[str]) -> dict:
    out = {}
    async for c in db.person_contacts.find({"person_id": {"$in": ids}, "tipo": "telefono"}, {"_id": 0, "person_id": 1, "valor": 1, "es_principal": 1}).sort("es_principal", -1):
        out.setdefault(c["person_id"], c.get("valor"))
    return out


@router.get("")
async def overview(current_user: dict = Depends(get_current_user)):
    guard(current_user)
    from accountability import build
    data = await build(None, current_user)
    day = today()
    done_today = {a["person_id"]: a async for a in db.coordination_actions.find({"day": day, "kind_area": "behind"}, {"_id": 0})}
    behind = []
    for r in data["people"]:
        if r["color"] not in ("red", "yellow"):
            continue
        f, c, v, w, e, q = r["forms"], r["consolidation"], r["visits"], r["work"], r["exams"], r["requests"]
        what = []
        if f["overdue"]: what.append(f"{f['overdue']} formulario{'s' if f['overdue'] > 1 else ''} vencido{'s' if f['overdue'] > 1 else ''}: " + ", ".join(sorted({i['form_code'] for i in f['items'] if i.get('status') == 'overdue'})))
        if q["overdue"]: what.append(f"{q['overdue']} formulario{'s' if q['overdue'] > 1 else ''} que se le pidió")
        if c["overdue"] or c["stalled"]: what.append(f"{c['overdue'] + c['stalled']} caso{'s' if c['overdue'] + c['stalled'] > 1 else ''} de consolidación atrasado{'s' if c['overdue'] + c['stalled'] > 1 else ''}")
        if v["red"]: what.append(f"{v['red']} visita{'s' if v['red'] > 1 else ''} sin seguimiento")
        if w["overdue"] + w["not_done"]: what.append(f"{w['overdue'] + w['not_done']} trabajo{'s' if w['overdue'] + w['not_done'] > 1 else ''} asignado{'s' if w['overdue'] + w['not_done'] > 1 else ''} sin hacer")
        if e["overdue"]: what.append(f"{e['overdue']} examen{'es' if e['overdue'] > 1 else ''} vencido{'s' if e['overdue'] > 1 else ''}")
        if not what:
            continue
        behind.append({"person_id": r["person_id"], "name": r["name"], "color": r["color"], "groups": r["groups"], "what": what,
                       "done_today": ({k: done_today[r["person_id"]].get(k) for k in ("kind", "note", "by_name", "at")} if r["person_id"] in done_today else None)})
    phones = await phones_of([b["person_id"] for b in behind])
    for b in behind:
        b["phone"] = phones.get(b["person_id"])
    await apply_ladder(behind, current_user)
    # Las fichas incompletas por ahora solo las ve la pastora (el equipo las completa; Pamela no las ve todavía).
    from activity_log import is_viewer as _is_pastora_view
    # Las fichas para la coordinación quedan APAGADAS hasta que la pastora (o administración) las active.
    profiles_on = await profiles_enabled()
    show_profiles = _is_pastora_view(current_user) or profiles_on
    incomplete = await incomplete_profiles() if show_profiles else []
    log = [{k: a.get(k) for k in ("person_name", "kind", "note", "by_name", "at", "field")} async for a in db.coordination_actions.find({"day": day}, {"_id": 0}).sort("at", -1).limit(60)]
    by_field: dict[str, int] = {}
    for p in incomplete:
        for m in p["missing"]:
            by_field[m["field"]] = by_field.get(m["field"], 0) + 1
    by_field_list = [{"field": f, "label": FIELDS[f], "count": n} for f, n in sorted(by_field.items(), key=lambda kv: -kv[1])]
    # La valoración del trabajo de la coordinación la ve SOLO la pastora (Pamela no ve su calificación).
    from activity_log import is_viewer as _is_pastora
    health = await coordination_health(behind, len(incomplete), profiles_on) if _is_pastora(current_user) else None
    return {"day": day, "behind": behind, "incomplete": incomplete[:400], "incomplete_total": len(incomplete), "log": log, "by_field": by_field_list, "new_people": sum(1 for p in incomplete if p.get("is_new")), "health": health, "show_profiles": show_profiles, "profiles_for_coordination": profiles_on,
            "can_toggle_profiles": __import__("access_control").is_global_pastoral_authority(current_user),
            "kinds": DONE_KINDS, "fields": FIELDS}


# ------------------------------------------------------------------ escalera: aviso → llamada → pastora
STEP_TEXT = {
    1: "Paso 1: mándale un aviso o escríbele",
    2: "Paso 2: ya le escribiste y todavía no lo ha hecho. Ahora llámalo",
    3: "Paso 3: ya lo llamaste y sigue pendiente. Pásaselo a la pastora",
}


async def apply_ladder(behind: list[dict], user: dict) -> None:
    """Cada persona atrasada lleva su «caso»: qué se ha hecho (con fecha) y cuál es el siguiente paso.
    Cuando la persona se pone al día, el caso se cierra solo."""
    behind_ids = {b["person_id"] for b in behind}
    closed = {c["person_id"]: c["closed_at"] async for c in db.coordination_cases.aggregate([{"$group": {"_id": "$person_id", "closed_at": {"$max": "$closed_at"}}}, {"$project": {"_id": 0, "person_id": "$_id", "closed_at": 1}}])}
    history: dict[str, list] = {}
    async for a in db.coordination_actions.find({"kind_area": {"$in": ["behind", "escalated"]}}, {"_id": 0}).sort("at", 1):
        since = closed.get(a["person_id"])
        at = a.get("at")
        if since and at and (at.replace(tzinfo=timezone.utc) if at.tzinfo is None else at) <= (since.replace(tzinfo=timezone.utc) if since.tzinfo is None else since):
            continue
        history.setdefault(a["person_id"], []).append(a)
    # Se puso al día: se cierra su caso solo (y queda anotado).
    for pid, acts in history.items():
        if pid not in behind_ids and acts:
            now = datetime.now(timezone.utc)
            await db.coordination_cases.insert_one({"person_id": pid, "closed_at": now, "how": "se puso al día"})
            await db.coordination_actions.insert_one({"day": today(), "at": now, "person_id": pid, "person_name": acts[-1].get("person_name"), "kind": "✔ Se puso al día",
                                                      "note": "Ya entregó lo que le faltaba; el caso se cerró solo.", "by_name": "La plataforma", "kind_area": "closed"})
    day = today()
    for b in behind:
        acts = history.get(b["person_id"], [])
        b["history"] = [{"day": a.get("day"), "at": a.get("at").isoformat() if a.get("at") else None, "kind": a.get("kind"), "note": a.get("note"), "by_name": a.get("by_name")} for a in acts]
        kinds = [a.get("kind") for a in acts]
        if any(a.get("kind_area") == "escalated" for a in acts):
            b["step"] = {"level": 4, "text": "Ya se le pasó a la pastora. Sigue pendiente de que lo resuelva."}
            continue
        level = 1
        if any(k in (DONE_KINDS["reminded"], DONE_KINDS["wrote"]) for k in kinds):
            level = 2
        if DONE_KINDS["called"] in kinds:
            level = 3
        acted_today = bool(acts) and acts[-1].get("day") == day
        b["step"] = {"level": level, "text": STEP_TEXT[level], "acted_today": acted_today,
                     "wait": "Ya hiciste algo hoy. Si mañana sigue pendiente, te digo el siguiente paso." if acted_today and level > 1 else None}


class Escalate(BaseModel):
    person_id: str = Field(..., max_length=40)
    note: str = Field(default="", max_length=600)


@router.post("/escalate")
async def escalate(payload: Escalate, current_user: dict = Depends(get_current_user)):
    """Último paso: la pastora recibe el caso con todo lo que se hizo."""
    guard(current_user)
    from cap_forms_schedule import pastoral_person_ids
    from portal_notifications import notify_persons
    name = await _person_name(payload.person_id)
    acts = [a async for a in db.coordination_actions.find({"person_id": payload.person_id, "kind_area": "behind"}, {"_id": 0}).sort("at", -1).limit(6)]
    resumen = "; ".join(f"{a.get('day')}: {a.get('kind')}{' (' + a['note'] + ')' if a.get('note') else ''}" for a in reversed(acts))
    by = (current_user.get("nombre") or current_user.get("name") or "Coordinación").split(" ")[0]
    await notify_persons(await pastoral_person_ids(), "coordination_escalated", f"{by} te pasa el caso de {name}",
                         f"Sigue sin ponerse al día. Lo que se hizo: {resumen or 'sin registro'}. {payload.note}".strip(), link="/resolver-hoy", urgent=True)
    now = datetime.now(timezone.utc)
    await db.coordination_actions.insert_one({"day": today(), "at": now, "person_id": payload.person_id, "person_name": name, "kind": "Se lo pasé a la pastora",
                                              "note": payload.note.strip(), "by_user_id": current_user.get("user_id"), "by_name": current_user.get("nombre") or current_user.get("name"), "kind_area": "escalated"})
    return {"ok": True}


async def coordination_health(behind: list[dict], incomplete_total: int, profiles_on: bool = True) -> dict:
    """¿Cómo va la coordinación? (para que la pastora valore el trabajo de Pamela).
    Mira: a cuántos atrasados no se ha atendido en 2 días o más, cuánto hizo en los últimos 7 días
    y si las fichas incompletas van bajando."""
    day = today()
    await db.resolve_snapshots.update_one({"_id": day}, {"$set": {"incomplete": incomplete_total, "behind": len(behind)}}, upsert=True)
    from datetime import date as _date, timedelta as _td
    d = _date.fromisoformat(day)
    week_ago = (d - _td(days=7)).isoformat()
    old = await db.resolve_snapshots.find_one({"_id": {"$lte": week_ago}}, sort=[("_id", -1)]) or await db.resolve_snapshots.find_one({}, sort=[("_id", 1)])
    unattended = 0
    for b in behind:
        last = b.get("history")[-1]["day"] if b.get("history") else None
        if not last or (d - _date.fromisoformat(last)).days >= 2:
            unattended += 1
    acts_7 = await db.coordination_actions.count_documents({"day": {"$gt": week_ago}, "kind_area": {"$in": ["behind", "escalated", "profile"]}})
    days_active = len(await db.coordination_actions.distinct("day", {"day": {"$gt": week_ago}, "kind_area": {"$in": ["behind", "escalated", "profile"]}}))
    trend = (old or {}).get("incomplete")
    fichas_bajan = (not profiles_on) or trend is None or incomplete_total <= trend  # si no tiene las fichas, no le cuentan
    if (unattended == 0 or not behind) and days_active >= 3 and fichas_bajan:
        color, text = "green", "Al día: atiende a los atrasados y las fichas van bajando"
    elif unattended > 3 or days_active == 0:
        color, text = "red", "Atrasada: hay personas sin atender desde hace días"
    else:
        color, text = "yellow", "En camino: le falta atender a algunas personas"
    return {"color": color, "text": text, "unattended": unattended, "behind": len(behind), "actions_7d": acts_7, "days_active_7d": days_active,
            "incomplete": incomplete_total, "incomplete_week_ago": trend}


async def incomplete_profiles() -> list[dict]:
    persons = await db.persons.find({"is_archived": {"$ne": True}, "merged_into_person_id": {"$exists": False}, "is_test": {"$ne": True}},
                                    {"nombre": 1, "apellido": 1, "fecha_nacimiento": 1, "cumpleanos_dia": 1, "genero": 1, "estado_civil": 1, "age_category": 1, "created_source": 1}).to_list(20000)
    ids = [str(p["_id"]) for p in persons]
    photos = set(await db.person_photos.distinct("person_id", {"person_id": {"$in": ids}}))
    phones = set(await db.person_contacts.distinct("person_id", {"person_id": {"$in": ids}, "tipo": "telefono"}))
    addrs = set(await db.person_addresses.distinct("person_id", {"person_id": {"$in": ids}}))
    members = {m["person_id"]: m async for m in db.person_memberships.find({"person_id": {"$in": ids}}, {"_id": 0, "person_id": 1, "status": 1, "card_issue_date": 1})}
    rels = set()
    async for r in db.person_relationships.find({"relation_type": {"$regex": "conyuge|esposo|esposa|spouse|pareja", "$options": "i"}}, {"_id": 0, "person_a_id": 1, "person_b_id": 1}):
        rels.add(r.get("person_a_id")); rels.add(r.get("person_b_id"))
    assigned = set(await db.cell_memberships.distinct("person_id", {"active": True})) | set(await db.front_group_assignments.distinct("person_id", {"active": True})) \
        | set(await db.cell_role_assignments.distinct("person_id", {"active": True}))
    # Personas nuevas: vinieron por la tableta de visitas o están en Consolidación, y aún no son miembros activos.
    new_ids = set(await db.visitor_registrations.distinct("person_id", {"person_id": {"$in": ids}, "status": {"$nin": ["draft", "discarded"]}}))
    new_ids |= {str(p["_id"]) for p in persons if str(p.get("created_source") or "").startswith("visitor")}  # creadas por la tableta
    in_consolidation = set(await db.process_enrollments.distinct("person_id", {"process_key": "consolidation", "person_id": {"$in": ids}}))
    new_ids |= in_consolidation
    new_ids = {i for i in new_ids if str((members.get(i) or {}).get("status") or "").lower() not in ("active", "activo", "activa")}
    # ¿Ya se la entregaron a alguien? Consolidación, la Puerta 2 / el grupo de turno, o Pamela lo anotó.
    handed: dict[str, str] = {i: "Consolidación" for i in in_consolidation}
    async for v in db.visitor_registrations.find({"person_id": {"$in": list(new_ids)}, "status": {"$nin": ["draft", "discarded"]}}, {"_id": 0, "person_id": 1, "followup": 1, "front_duty": 1}):
        f, d = v.get("followup") or {}, v.get("front_duty") or {}
        if f.get("enrollment_id"): handed.setdefault(v["person_id"], "Consolidación")
        elif f.get("assigned_person_id") or d.get("assigned_person_id") or d.get("group_id"): handed.setdefault(v["person_id"], "Puerta 2 / grupo de turno")
    async for h in db.person_handoffs.find({"person_id": {"$in": list(new_ids)}}, {"_id": 0}).sort("at", 1):
        handed[h["person_id"]] = f"{HANDOFF_TO.get(h.get('to'), h.get('to'))} (lo anotó {h.get('by_name') or 'coordinación'})"
    called = {c["person_id"]: c async for c in db.welcome_calls.find({"person_id": {"$in": list(new_ids)}}, {"_id": 0}).sort("at", 1)}
    exempt: dict[str, dict] = {}
    async for x in db.person_data_exemptions.find({}, {"_id": 0}):
        exempt.setdefault(x["person_id"], {})[x["field"]] = x
    out = []
    for p in persons:
        pid = str(p["_id"])
        miss = []
        if pid not in photos: miss.append("foto")
        if pid not in phones: miss.append("telefono")
        if pid not in addrs: miss.append("direccion")
        if not p.get("fecha_nacimiento") and not p.get("cumpleanos_dia"): miss.append("fecha_nacimiento")
        if not p.get("genero"): miss.append("genero")
        if not p.get("estado_civil"): miss.append("estado_civil")
        m = members.get(pid)
        if not m: miss.append("membresia")
        if str(p.get("estado_civil") or "").lower().startswith("casad") and pid not in rels: miss.append("conyuge")
        if pid not in assigned: miss.append("asignacion")
        if m and str(m.get("status") or "").lower() in ("active", "activo", "activa") and not m.get("card_issue_date"): miss.append("carne")
        is_new = pid in new_ids
        if is_new:
            miss = [f for f in miss if f not in NEW_PERSON_SKIP]
            if pid not in called: miss.append("llamada")
            if pid not in handed: miss.append("traspaso")
        justified = [{"field": f, "label": FIELDS[f], "reason": exempt[pid][f].get("reason"), "by_name": exempt[pid][f].get("by_name")} for f in miss if f in exempt.get(pid, {})]
        miss = [f for f in miss if f not in exempt.get(pid, {})]
        if miss:
            out.append({"person_id": pid, "name": " ".join(x for x in [p.get("nombre"), p.get("apellido")] if x) or "Persona",
                        "missing": [{"field": f, "label": FIELDS[f]} for f in miss], "justified": justified,
                        "is_new": is_new, "handed_to": handed.get(pid), "welcome_call": called.get(pid)})
    out.sort(key=lambda x: (-len(x["missing"]), x["name"].lower()))
    # Teléfono para llamar y el historial de intentos (llamadas, mensajes) para completar la ficha.
    ids_out = [x["person_id"] for x in out[:400]]
    phones = await phones_of(ids_out)
    hist: dict[str, list] = {}
    async for a in db.coordination_actions.find({"person_id": {"$in": ids_out}, "kind_area": {"$in": ["profile", "profile_contact"]}}, {"_id": 0}).sort("at", 1):
        hist.setdefault(a["person_id"], []).append({"day": a.get("day"), "kind": a.get("kind"), "note": a.get("note"), "by_name": a.get("by_name")})
    for x in out[:400]:
        x["phone"] = phones.get(x["person_id"])
        x["history"] = hist.get(x["person_id"], [])
    return out


async def _person_name(pid: str) -> str:
    p = await db.persons.find_one({"_id": ObjectId(pid)}, {"nombre": 1, "apellido": 1}) if ObjectId.is_valid(pid) else None
    return " ".join(x for x in [(p or {}).get("nombre"), (p or {}).get("apellido")] if x) or "Persona"


class Remind(BaseModel):
    person_id: str = Field(..., max_length=40)
    message: Optional[str] = Field(default=None, max_length=300)


@router.post("/remind")
async def remind(payload: Remind, current_user: dict = Depends(get_current_user)):
    guard(current_user)
    from portal_notifications import notify_persons
    me = (current_user.get("nombre") or current_user.get("name") or "Coordinación").split(" ")[0]
    n = await notify_persons([payload.person_id], "coordination_reminder", f"🙏 {me} te recuerda con cariño: tienes cosas pendientes",
                             (payload.message or "Entra a «Mi inicio» y déjalo en verde hoy. ¡Contamos contigo!") , link="/mi-inicio", urgent=True)
    if not n:
        raise HTTPException(status_code=409, detail="Esta persona no tiene cuenta en la plataforma: llámala por teléfono")
    await _log(current_user, payload.person_id, "reminded", "Le envié un recordatorio por la plataforma", "behind", notify_pastor=False)
    return {"ok": True}


class Done(BaseModel):
    person_id: str = Field(..., max_length=40)
    kind: str = Field(..., pattern="^(called|wrote|reminded|resolved|justified|other)$")
    note: str = Field(default="", max_length=600)
    notify_pastor: bool = True


async def _log(user: dict, person_id: str, kind: str, note: str, area: str, notify_pastor: bool, field: Optional[str] = None) -> None:
    now = datetime.now(timezone.utc)
    name = await _person_name(person_id)
    by = user.get("nombre") or user.get("name") or "Coordinación"
    await db.coordination_actions.insert_one({"day": today(), "at": now, "person_id": person_id, "person_name": name, "kind": DONE_KINDS.get(kind, kind),
                                              "note": note, "by_user_id": user.get("user_id"), "by_name": by, "kind_area": area, "field": field})
    if notify_pastor:
        from cap_forms_schedule import pastoral_person_ids
        from portal_notifications import notify_persons
        pastoral = [p for p in await pastoral_person_ids() if p != user.get("person_id")]
        if pastoral:
            await notify_persons(pastoral, "coordination_done", f"{by.split(' ')[0]} atendió a {name}", f"{DONE_KINDS.get(kind, kind)}{': ' + note if note else ''}", link="/resolver-hoy")


@router.post("/done")
async def mark_done(payload: Done, current_user: dict = Depends(get_current_user)):
    guard(current_user)
    await _log(current_user, payload.person_id, payload.kind, payload.note.strip(), "behind", payload.notify_pastor)
    return {"ok": True}


async def profiles_enabled() -> bool:
    doc = await db.app_settings.find_one({"_id": "resolve_today"}, {"_id": 0, "profiles_for_coordination": 1})
    return bool((doc or {}).get("profiles_for_coordination"))


class ProfilesSwitch(BaseModel):
    enabled: bool


@router.put("/profiles-switch")
async def profiles_switch(payload: ProfilesSwitch, current_user: dict = Depends(get_current_user)):
    """Activar o apagar las fichas para la coordinación (Pamela)."""
    from access_control import is_global_pastoral_authority
    if not is_global_pastoral_authority(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora o administración")
    await db.app_settings.update_one({"_id": "resolve_today"}, {"$set": {"profiles_for_coordination": payload.enabled, "updated_at": datetime.now(timezone.utc)}}, upsert=True)
    return {"profiles_for_coordination": payload.enabled}


class ProfileContact(BaseModel):
    person_id: str = Field(..., max_length=40)
    kind: str = Field(..., pattern="^(called|wrote|reminded|other)$")
    note: str = Field(default="", max_length=600)


@router.post("/profile-contact")
async def profile_contact(payload: ProfileContact, current_user: dict = Depends(get_current_user)):
    """Intento para completar la ficha (llamé, escribí…): queda en su historial con la fecha."""
    guard(current_user)
    await _log(current_user, payload.person_id, payload.kind, payload.note.strip(), "profile_contact", False)
    return {"ok": True}


class Exempt(BaseModel):
    person_id: str = Field(..., max_length=40)
    field: str = Field(..., max_length=30)
    reason: str = Field(..., min_length=5, max_length=600)


@router.post("/exempt")
async def exempt(payload: Exempt, current_user: dict = Depends(get_current_user)):
    """«Investigué y no se puede conseguir»: el dato deja de pedirse, con su justificación."""
    guard(current_user)
    if payload.field not in FIELDS:
        raise HTTPException(status_code=422, detail="Dato desconocido")
    await db.person_data_exemptions.update_one({"person_id": payload.person_id, "field": payload.field}, {"$set": {
        "person_id": payload.person_id, "field": payload.field, "reason": payload.reason.strip(), "by_user_id": current_user.get("user_id"),
        "by_name": current_user.get("nombre") or current_user.get("name"), "at": datetime.now(timezone.utc)}}, upsert=True)
    await _log(current_user, payload.person_id, "justified", f"{FIELDS[payload.field]}: {payload.reason.strip()}", "profile", False, payload.field)
    return {"ok": True}


class WelcomeCall(BaseModel):
    """Lo que Pamela pregunta en la llamada a la persona nueva."""
    person_id: str = Field(..., max_length=40)
    reached: bool = True
    casado: Optional[str] = Field(None, max_length=40)
    hijos: Optional[str] = Field(None, max_length=200)
    cristiano: Optional[str] = Field(None, max_length=40)
    iglesia: Optional[str] = Field(None, max_length=200)
    de_donde: Optional[str] = Field(None, max_length=200)
    volver: Optional[str] = Field(None, max_length=40)
    seguimiento: Optional[str] = Field(None, max_length=40)
    corroborated: bool = False
    note: str = Field("", max_length=1000)


WELCOME_Q = [("casado", "¿Es casado/a?"), ("hijos", "¿Tiene hijos?"), ("cristiano", "¿Es cristiano/a?"), ("iglesia", "¿A qué iglesia va?"),
             ("de_donde", "¿De dónde nos visita?"), ("volver", "¿Quiere volver a visitarnos?"), ("seguimiento", "¿Quiere seguimiento?")]


@router.post("/welcome-call")
async def welcome_call(payload: WelcomeCall, current_user: dict = Depends(get_current_user)):
    """Llamada de bienvenida: si contestó, guarda sus respuestas; si no, queda como intento."""
    guard(current_user)
    if not payload.reached:
        await _log(current_user, payload.person_id, "called", "Llamada de bienvenida: no contestó" + (f". {payload.note.strip()}" if payload.note.strip() else ""), "profile_contact", False, "llamada")
        return {"ok": True, "saved": False}
    if not payload.corroborated:
        raise HTTPException(status_code=422, detail="Primero corrobora con la persona los datos de su ficha")
    answers = {k: (getattr(payload, k) or "").strip() for k, _ in WELCOME_Q}
    by = current_user.get("nombre") or current_user.get("name")
    await db.welcome_calls.update_one({"person_id": payload.person_id}, {"$set": {"person_id": payload.person_id, "answers": answers, "note": payload.note.strip(), "corroborated": True,
                                       "by_user_id": current_user.get("user_id"), "by_name": by, "at": datetime.now(timezone.utc)}}, upsert=True)
    # Si dijo su estado civil y la ficha no lo tiene, se guarda en Persona 360.
    civil = answers.get("casado", "").lower()
    if civil in ("sí", "si", "casado", "casada"):
        try:
            await db.persons.update_one({"_id": ObjectId(payload.person_id), "$or": [{"estado_civil": None}, {"estado_civil": ""}, {"estado_civil": {"$exists": False}}]}, {"$set": {"estado_civil": "casado"}})
        except Exception:  # noqa: BLE001
            pass
    summary = "; ".join(f"{label} {answers[k]}" for k, label in WELCOME_Q if answers.get(k))
    await _log(current_user, payload.person_id, "called", f"Contactada y corroborada: {summary}" + (f". {payload.note.strip()}" if payload.note.strip() else ""), "profile", False, "llamada")
    return {"ok": True, "saved": True}


class Handoff(BaseModel):
    person_id: str = Field(..., max_length=40)
    to: str = Field(..., max_length=30)
    note: str = Field("", max_length=600)


@router.post("/handoff")
async def handoff(payload: Handoff, current_user: dict = Depends(get_current_user)):
    """Persona nueva: Pamela anota a quién se la entregó (Consolidación, Puerta 2…)."""
    guard(current_user)
    if payload.to not in HANDOFF_TO:
        raise HTTPException(status_code=422, detail="Elija a quién se la entregó")
    by = current_user.get("nombre") or current_user.get("name")
    await db.person_handoffs.insert_one({"person_id": payload.person_id, "to": payload.to, "note": payload.note.strip(),
                                         "by_user_id": current_user.get("user_id"), "by_name": by, "at": datetime.now(timezone.utc)})
    await _log(current_user, payload.person_id, "handoff", f"Se la entregó a {HANDOFF_TO[payload.to]}" + (f": {payload.note.strip()}" if payload.note.strip() else ""), "profile", False, "traspaso")
    return {"ok": True}


async def coordinator_pending_count() -> int:
    """Para el recordatorio de la mañana de Pamela."""
    try:
        from accountability import build
        data = await build(None, {"rol": "pastora", "user_id": "system"})
        return sum(1 for r in data["people"] if r["color"] == "red")
    except Exception:  # noqa: BLE001
        return 0
