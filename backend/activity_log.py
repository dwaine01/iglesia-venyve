"""Actividad en la plataforma: quién entra, cuánto tiempo y qué secciones usa.

La aplicación manda un «sigo aquí» cada minuto mientras la pantalla está abierta y visible
(/api/activity/ping). Se guarda un resumen por persona y por día (no el contenido de lo que ve):
primera y última entrada, minutos activos, cuántas veces entró y los minutos por sección.
Solo la pastora ve el informe.
"""
from __future__ import annotations

import re
from datetime import datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field

from server import db, get_current_user

router = APIRouter(prefix="/api/activity", tags=["activity"])
TZ = ZoneInfo("America/New_York")
PING_SECONDS = 60
NEW_VISIT_MINUTES = 15  # si pasa más de esto sin señal, cuenta como otra entrada


def is_viewer(user: dict) -> bool:
    """SOLO la pastora (cuentas con rol de pastor/pastora). Ni coordinación ni administración."""
    roles = {str(user.get("rol") or "").strip().lower(), str(user.get("role") or "").strip().lower()}
    return bool(roles & {"pastor", "pastora"}) or str(user.get("access_level") or "").strip().lower() == "pastor"


def uid(user: dict) -> str:
    return str(user.get("user_id") or user.get("id") or user.get("_id") or "")


def section_key(title: str) -> str:
    key = re.sub(r"[.$]", " ", (title or "").strip())[:60].strip()
    return key or "Otra pantalla"


class Ping(BaseModel):
    path: str = Field(default="", max_length=200)
    title: str = Field(default="", max_length=120)
    session_id: str = Field(default="", max_length=40)   # una por cada vez que se abre la aplicación
    event: str = Field(default="ping", pattern="^(open|ping|close|nav)$")
    active: bool = True            # tocó, escribió o se movió en este último minuto
    actions: list[dict] = Field(default_factory=list, max_length=30)  # [{label, at}] lo que guardó (sin contenido)


def _aware(dt):
    return dt.replace(tzinfo=timezone.utc) if dt is not None and dt.tzinfo is None else dt


def device_of(ua: str) -> str:
    """De dónde entró: celular (iPhone/Android), tableta o computadora."""
    u = (ua or "").lower()
    if "ipad" in u or ("tablet" in u) or ("android" in u and "mobile" not in u):
        return "Tableta"
    if "iphone" in u:
        return "Celular (iPhone)"
    if "android" in u:
        return "Celular (Android)"
    if "mobile" in u:
        return "Celular"
    return "Computadora"


def online_now(last_seen, closed: bool) -> bool:
    """En vivo: dio señal en los últimos 2½ minutos (la app avisa cada minuto mientras está en pantalla) y no cerró."""
    last = _aware(last_seen)
    return bool(last and not closed and (datetime.now(timezone.utc) - last).total_seconds() <= PING_SECONDS * 2.5)


@router.post("/ping")
async def ping(payload: Ping, request: Request, current_user: dict = Depends(get_current_user)):
    """open: abrió (o volvió a) la aplicación · ping: sigue con ella en pantalla (cada minuto) ·
    close: la cerró o la mandó al fondo. Cada apertura es una «entrada» con su hora exacta de inicio y de cierre."""
    user_id = uid(current_user)
    if not user_id:
        return {"ok": False}
    now = datetime.now(timezone.utc)
    day = now.astimezone(TZ).date().isoformat()
    doc_id = f"{user_id}:{day}"
    doc = await db.activity_daily.find_one({"_id": doc_id}, {"last_tick": 1, "sessions.sid": 1, "sessions.end": 1}) or {}
    sessions = doc.get("sessions") or []
    sid = payload.session_id or "sin-id"
    idx = next((i for i, x in enumerate(sessions) if x.get("sid") == sid), None)
    if idx is None and sessions and payload.session_id:
        # Si volvió a abrir a los pocos segundos (se recargó la app, miró otra cosa un momento), es la MISMA entrada.
        last_end = _aware(sessions[-1].get("end"))
        if last_end and (now - last_end).total_seconds() < 120:
            idx = len(sessions) - 1
            update_sid = True
    if idx is None and payload.session_id == "" and sessions:
        # Versión vieja de la app (sin número de entrada): sigue la última si fue hace poco.
        last_end = _aware(sessions[-1].get("end"))
        if last_end and (now - last_end).total_seconds() < NEW_VISIT_MINUTES * 60:
            idx = len(sessions) - 1
    section = section_key(payload.title)
    update: dict = {
        "$setOnInsert": {"user_id": user_id, "day": day, "first_seen": now},
        "$set": {"last_seen": now, "person_id": current_user.get("person_id"), "last_path": payload.path[:200],
                 # En línea: tiene la aplicación abierta en pantalla (pings cada minuto); al cerrar se apaga.
                 "closed": payload.event == "close"},
        "$inc": {},
    }
    if idx is None:
        if payload.event == "close":
            return {"ok": True}
        update["$push"] = {"sessions": {"sid": sid, "start": now, "end": now, "minutes": 0, "sections": [section], "path": [{"t": now, "s": section}],
                                         "device": device_of(request.headers.get("user-agent", ""))}}
        update["$inc"]["visits"] = 1
        idx = len(sessions)
        counted_idx = None
    else:
        update["$set"][f"sessions.{idx}.end"] = now
        if locals().get("update_sid"):
            update["$set"][f"sessions.{idx}.sid"] = sid
        update["$addToSet"] = {f"sessions.{idx}.sections": section}
        counted_idx = idx
    # Minutos: uno por cada minuto con la app en pantalla (no se cuenta doble con dos pestañas).
    last_tick = _aware(doc.get("last_tick"))
    pushes: dict = {}
    if payload.event == "ping" and (last_tick is None or (now - last_tick).total_seconds() >= PING_SECONDS * 0.75):
        update["$inc"].update({"minutes": 1, f"sections.{section}": 1})
        if not payload.active:
            update["$inc"]["idle_minutes"] = 1
        update["$set"]["last_tick"] = now
        if counted_idx is not None:
            update["$inc"][f"sessions.{counted_idx}.minutes"] = 1
            if not payload.active:
                update["$inc"][f"sessions.{counted_idx}.idle"] = 1
            # Minuto a minuto: en qué sección estaba y si estaba haciendo algo o la tenía abierta sin tocar.
            pushes[f"sessions.{counted_idx}.ticks"] = {"t": now, "s": section, "a": bool(payload.active)}
    if payload.event == "nav" and counted_idx is not None:
        # Recorrido: cada vez que cambia de pantalla, con la hora exacta.
        pushes[f"sessions.{counted_idx}.path"] = {"t": now, "s": section}
    acts = [{"t": now, "label": str(a.get("label") or "")[:80]} for a in payload.actions[:30] if a.get("label")]
    if acts and isinstance(update.get("$push", {}).get("sessions"), dict):
        update["$push"]["sessions"]["actions"] = acts
        update["$inc"]["actions"] = len(acts)
        acts = []
    if acts and counted_idx is not None:
        pushes[f"sessions.{counted_idx}.actions"] = {"$each": acts}
        update["$inc"]["actions"] = len(acts)
    elif acts:
        update["$inc"]["actions"] = len(acts)
    if pushes:
        update["$push"] = {**update.get("$push", {}), **{k: (v if "$each" in v else {"$each": [v]}) for k, v in pushes.items()}}
    if not update["$inc"]:
        update.pop("$inc")
    await db.activity_daily.update_one({"_id": doc_id}, update, upsert=True)
    return {"ok": True}


def _name(user: dict) -> str:
    return " ".join(x for x in [user.get("nombre") or user.get("name"), user.get("apellido")] if x) or user.get("email") or "Sin nombre"


def _local(dt: Optional[datetime]) -> Optional[str]:
    if not dt:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(TZ).isoformat()


ROLE_LABEL = {"pastor": "Pastora", "pastora": "Pastora", "admin": "Administración", "superadmin": "Administración", "lider": "Líder", "miembro": "Persona", "persona": "Persona"}


async def _max_by(coll: str, key: str, at: str, match: Optional[dict] = None) -> dict:
    out = {}
    try:
        pipeline = ([{"$match": match}] if match else []) + [{"$match": {key: {"$ne": None}, at: {"$ne": None}}}, {"$group": {"_id": f"${key}", "at": {"$max": f"${at}"}}}]
        async for x in db[coll].aggregate(pipeline):
            out[str(x["_id"])] = x["at"]
    except Exception:  # noqa: BLE001
        pass
    return out


def _later(a, b):
    if a is None: return b
    if b is None: return a
    try:
        aa = a if a.tzinfo else a.replace(tzinfo=timezone.utc)
        bb = b if b.tzinfo else b.replace(tzinfo=timezone.utc)
        return a if aa >= bb else b
    except Exception:  # noqa: BLE001
        return a


async def history_map(users: list[dict]) -> dict:
    """Lo que se sabe de ANTES de este módulo: si activó su cuenta, cuándo entró por primera vez
    y la última acción que dejó registrada (formularios, grupos, operaciones, etc.)."""
    consents = {str(k): v for k, v in (await _max_by("access_consents", "user_id", "accepted_at")).items()}
    first_consent = {}
    try:
        async for x in db.access_consents.aggregate([{"$group": {"_id": "$user_id", "at": {"$min": "$accepted_at"}}}]):
            first_consent[str(x["_id"])] = x["at"]
    except Exception:  # noqa: BLE001
        pass
    invites = await _max_by("access_invitations", "user_id", "used_at")
    by_user = {}
    for coll, key, at in (("front_group_audit_events", "actor_user_id", "occurred_at"), ("operation_audit_events", "actor_user_id", "occurred_at"),
                          ("formation_audit_events", "actor_user_id", "occurred_at"), ("cap_form_audit", "user_id", "at")):
        for k, v in (await _max_by(coll, key, at)).items():
            by_user[k] = _later(by_user.get(k), v)
    by_person = await _max_by("cap_form_submissions", "author_person_id", "submitted_at")
    out = {}
    for u in users:
        u_id = str(u["_id"])
        first = first_consent.get(u_id) or invites.get(u_id) or u.get("onboarding_completed_at")
        last = _later(by_user.get(u_id), by_person.get(str(u.get("person_id")))) if u.get("person_id") else by_user.get(u_id)
        last = _later(last, consents.get(u_id))
        last = _later(last, u.get("last_login_at"))
        activated = not u.get("must_change_password") or bool(first)
        out[u_id] = {"activated": activated, "first_entry": _local(first), "last_action": _local(last), "logins": u.get("login_count") or 0}
    return out


@router.get("/summary")
async def summary(days: int = 7, current_user: dict = Depends(get_current_user)):
    if not is_viewer(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora ve la actividad de la plataforma")
    days = max(1, min(days, 90))
    today = datetime.now(TZ).date()
    start = (today - timedelta(days=days - 1)).isoformat()
    rows: dict[str, dict] = {}
    async for d in db.activity_daily.find({"day": {"$gte": start}}):
        r = rows.setdefault(d["user_id"], {"minutes": 0, "visits": 0, "days": 0, "sections": {}, "last_seen": None, "today": False, "idle": 0, "acts": 0, "closed": False})
        r["minutes"] += d.get("minutes", 0)
        r["idle"] += d.get("idle_minutes", 0)
        r["acts"] += d.get("actions", 0)
        r["visits"] += d.get("visits", 0)
        r["days"] += 1
        r["today"] = r["today"] or d["day"] == today.isoformat()
        for k, v in (d.get("sections") or {}).items():
            r["sections"][k] = r["sections"].get(k, 0) + v
        ls = d.get("last_seen")
        if ls and (r["last_seen"] is None or ls > r["last_seen"]):
            r["last_seen"] = ls
            r["closed"] = bool(d.get("closed"))
    from bson import ObjectId
    users = await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "nombre": 1, "name": 1, "apellido": 1, "email": 1, "rol": 1, "person_id": 1,
                                                                 "must_change_password": 1, "onboarding_completed_at": 1, "last_login_at": 1, "login_count": 1}).to_list(5000)
    hist = await history_map(users)
    # Última vez que entró alguna vez (para quienes no entraron en el periodo).
    ever = {x["_id"]: x["last"] async for x in db.activity_daily.aggregate([{"$group": {"_id": "$user_id", "last": {"$max": "$last_seen"}}}])}
    active, inactive = [], []
    for u in users:
        u_id = str(u["_id"])
        base = {"user_id": u_id, "person_id": u.get("person_id"), "name": _name(u), "role": ROLE_LABEL.get(str(u.get("rol") or "").lower(), (u.get("rol") or "").capitalize()),
                "history": hist.get(u_id, {})}
        r = rows.get(u_id)
        if r:
            top = sorted(r["sections"].items(), key=lambda kv: -kv[1])[:4]
            active.append({**base, "minutes": r["minutes"], "idle_minutes": r["idle"], "actions": r["acts"], "visits": r["visits"], "days": r["days"], "today": r["today"],
                           "online": online_now(r["last_seen"], r["closed"]),
                           "last_seen": _local(r["last_seen"]), "top_sections": [{"name": k, "minutes": v} for k, v in top]})
        else:
            inactive.append({**base, "last_seen": _local(ever.get(u_id))})
    active.sort(key=lambda x: -x["minutes"])
    inactive.sort(key=lambda x: (x["last_seen"] is not None, x["last_seen"] or ""), reverse=True)
    by_day: dict[str, dict] = {}
    async for d in db.activity_daily.find({"day": {"$gte": start}}, {"day": 1, "minutes": 1}):
        b = by_day.setdefault(d["day"], {"people": 0, "minutes": 0})
        b["people"] += 1
        b["minutes"] += d.get("minutes", 0)
    series = []
    for i in range(days):
        day = (today - timedelta(days=days - 1 - i)).isoformat()
        series.append({"day": day, **by_day.get(day, {"people": 0, "minutes": 0})})
    sections: dict[str, int] = {}
    for r in rows.values():
        for k, v in r["sections"].items():
            sections[k] = sections.get(k, 0) + v
    return {
        "days": days, "since": start, "today": today.isoformat(),
        "totals": {"with_access": len(users), "entered": len(active), "entered_today": sum(1 for a in active if a["today"]),
                   "minutes": sum(a["minutes"] for a in active), "never_in_period": len(inactive)},
        "series": series,
        "top_sections": [{"name": k, "minutes": v} for k, v in sorted(sections.items(), key=lambda kv: -kv[1])[:8]],
        "active": active, "inactive": inactive,
        "never_activated": sum(1 for x in inactive if not x["history"].get("activated")),
    }


def rate(active_minutes: int, idle_minutes: int, actions: int) -> dict:
    """Calificación objetiva del uso (no de la persona): cuánto trabajó en pantalla y si guardó algo."""
    total = active_minutes + idle_minutes
    ratio = (active_minutes / total) if total else 0
    if total == 0 and actions == 0:
        return {"nivel": "sin_datos", "texto": "Sin datos suficientes"}
    if actions > 0 and (ratio >= 0.6 or active_minutes >= 15):
        return {"nivel": "bueno", "texto": "Trabajó: estuvo activa y guardó trabajo"}
    if actions > 0 or ratio >= 0.4:
        return {"nivel": "parcial", "texto": "Trabajo parcial: algo de actividad" + ("" if actions else ", sin guardar nada")}
    return {"nivel": "bajo", "texto": "Casi no trabajó: la tuvo abierta sin tocar y no guardó nada"}


def _split_short(views: list[dict]) -> dict:
    """Las entradas de menos de 30 segundos sin nada guardado no se listan (solo se cuentan)."""
    keep = [v for v in views if v["seconds"] >= 30 or v["actions"]]
    return {"sessions": keep, "short_visits": len(views) - len(keep)}


def session_view(x: dict) -> dict:
    """Una entrada: cuánto duró, cuánto estuvo activo y cuánto la dejó abierta sin tocar, el tiempo por
    sección, lo que guardó y la línea de tiempo (tramos seguidos en la misma sección y estado)."""
    ticks = x.get("ticks") or []
    by_section: dict[str, dict] = {}
    for t in ticks:
        b = by_section.setdefault(t.get("s") or "Otra pantalla", {"name": t.get("s") or "Otra pantalla", "minutes": 0, "idle": 0})
        b["minutes"] += 1
        if not t.get("a", True):
            b["idle"] += 1
    timeline = []
    for t in ticks:
        sec, act, at = t.get("s") or "Otra pantalla", bool(t.get("a", True)), t.get("t")
        if timeline and timeline[-1]["section"] == sec and timeline[-1]["active"] == act:
            timeline[-1]["to"] = at
            timeline[-1]["minutes"] += 1
        else:
            # Cada aviso cierra un minuto: el tramo empieza un minuto antes del primer aviso.
            timeline.append({"from": (_aware(at) - timedelta(seconds=PING_SECONDS)) if at else at, "to": at, "section": sec, "active": act, "minutes": 1})
    for seg in timeline:
        seg["from"], seg["to"] = _local(seg["from"]), _local(seg["to"])
    minutes = x.get("minutes", 0)
    idle = x.get("idle", sum(1 for t in ticks if not t.get("a", True)))
    # Recorrido por pantallas con hora exacta y cuánto estuvo en cada una (hasta la siguiente o hasta que cerró).
    path = sorted([p for p in (x.get("path") or []) if p.get("t")], key=lambda p: _aware(p["t"]))
    route = []
    end_at = _aware(x.get("end"))
    for i, p in enumerate(path):
        nxt = _aware(path[i + 1]["t"]) if i + 1 < len(path) else end_at
        secs = max(0, int((nxt - _aware(p["t"])).total_seconds())) if nxt else 0
        if route and route[-1]["section"] == (p.get("s") or "Otra pantalla"):
            route[-1]["seconds"] += secs
            continue
        route.append({"at": _local(p["t"]), "section": p.get("s") or "Otra pantalla", "seconds": secs})
    if route:
        per: dict[str, int] = {}
        for r in route:
            per[r["section"]] = per.get(r["section"], 0) + r["seconds"]
        idle_by = {b["name"]: b["idle"] for b in by_section.values()}
        by_section = {k: {"name": k, "seconds": v, "minutes": round(v / 60), "idle": idle_by.get(k, 0)} for k, v in per.items()}
    return {
        "start": _local(x.get("start")), "end": _local(x.get("end")), "device": x.get("device"),
        "seconds": int((_aware(x.get("end")) - _aware(x.get("start"))).total_seconds()) if x.get("start") and x.get("end") else 0,
        "minutes": minutes, "idle_minutes": idle, "active_minutes": max(0, minutes - idle),
        "sections": (x.get("sections") or [])[:8],
        "by_section": sorted(by_section.values(), key=lambda b: -(b.get("seconds") or b["minutes"] * 60)),
        "actions": [{"at": _local(a.get("t")), "label": a.get("label")} for a in (x.get("actions") or [])][:60],
        "timeline": timeline[:80], "detailed": bool(ticks), "route": route[:120],
        "rating": rate(max(0, minutes - idle), idle, len(x.get("actions") or [])) if ticks else None,
    }


@router.get("/user/{user_id}")
async def user_detail(user_id: str, days: int = 30, start: Optional[str] = None, end: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    """Detalle de una persona. Con start/end (AAAA-MM-DD) muestra ese rango (una semana, un día)."""
    if not is_viewer(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora ve la actividad de la plataforma")
    days = max(1, min(days, 90))
    if start == "todo":
        first = await db.activity_daily.find_one({"user_id": user_id}, {"day": 1}, sort=[("day", 1)])
        start = (first or {}).get("day") or datetime.now(TZ).date().isoformat()
    if not (start and re.fullmatch(r"\d{4}-\d{2}-\d{2}", start)):
        start = (datetime.now(TZ).date() - timedelta(days=days - 1)).isoformat()
    if not (end and re.fullmatch(r"\d{4}-\d{2}-\d{2}", end)):
        end = datetime.now(TZ).date().isoformat()
    out = []
    async for d in db.activity_daily.find({"user_id": user_id, "day": {"$gte": start, "$lte": end}}).sort("day", -1):
        out.append({"day": d["day"], "first_seen": _local(d.get("first_seen")), "last_seen": _local(d.get("last_seen")),
                    "minutes": d.get("minutes", 0), "visits": d.get("visits", 0),
                    "sections": [{"name": k, "minutes": v} for k, v in sorted((d.get("sections") or {}).items(), key=lambda kv: -kv[1])],
                    "idle_minutes": d.get("idle_minutes", 0), "actions": d.get("actions", 0),
                    "rating": rate(max(0, d.get("minutes", 0) - d.get("idle_minutes", 0)), d.get("idle_minutes", 0), d.get("actions", 0)),
                    **_split_short(sorted([session_view(x) for x in (d.get("sessions") or [])], key=lambda x: x["start"] or ""))})
    return {"user_id": user_id, "start": start, "end": end, "items": out,
            "totals": {"days": len(out), "visits": sum(len(x["sessions"]) or x["visits"] for x in out), "minutes": sum(x["minutes"] for x in out)}}


async def ensure_indexes() -> None:
    await db.activity_daily.create_index([("day", 1)])
    await db.activity_daily.create_index([("user_id", 1), ("day", -1)])


@router.get("/report")
async def connection_report(start: Optional[str] = None, end: Optional[str] = None, format: str = "json", current_user: dict = Depends(get_current_user)):
    """Reporte de conexión (solo la pastora): quién se conectó, cuántas veces, cuánto duró y qué hizo."""
    if not is_viewer(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora ve la actividad de la plataforma")
    today_ = datetime.now(TZ).date()
    end = end if end and re.fullmatch(r"\d{4}-\d{2}-\d{2}", end) else today_.isoformat()
    start = start if start and re.fullmatch(r"\d{4}-\d{2}-\d{2}", start) else (today_ - timedelta(days=6)).isoformat()
    users = {str(u["_id"]): u for u in await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "nombre": 1, "name": 1, "apellido": 1, "email": 1, "rol": 1}).to_list(5000)}
    per: dict[str, dict] = {}
    entries = []
    async for d in db.activity_daily.find({"day": {"$gte": start, "$lte": end}}).sort([("day", 1)]):
        uid_ = d["user_id"]
        p = per.setdefault(uid_, {"days": 0, "visits": 0, "minutes": 0, "idle": 0, "actions": 0, "last": None})
        p["days"] += 1
        sessions = d.get("sessions") or []
        p["visits"] += len(sessions) or d.get("visits", 0)
        p["minutes"] += d.get("minutes", 0)
        p["idle"] += d.get("idle_minutes", 0)
        p["actions"] += d.get("actions", 0)
        p["last"] = d.get("last_seen") or p["last"]
        name = _name(users.get(uid_, {})) if uid_ in users else "Cuenta"
        for x in sessions:
            v = session_view(x)
            if v["seconds"] < 30 and not v["actions"]:
                continue  # entradas de unos segundos (recargas, un vistazo): no se listan
            entries.append({"persona": name, "dia": d["day"], "entro": v["start"], "salio": v["end"], "segundos": v["seconds"], "minutos_trabajando": v["active_minutes"],
                            "minutos_sin_tocar": v["idle_minutes"], "cosas_guardadas": len(v["actions"]), "secciones": " → ".join(r["section"] for r in v["route"]) or ", ".join(v["sections"]), "dispositivo": v.get("device") or "",
                            "calificacion": (v.get("rating") or {}).get("texto") or ""})
    rows = []
    for uid_, u in users.items():
        p = per.get(uid_)
        r = rate(max(0, p["minutes"] - p["idle"]), p["idle"], p["actions"]) if p else {"texto": "No entró"}
        rows.append({"persona": _name(u), "rol": ROLE_LABEL.get(str(u.get("rol") or "").lower(), u.get("rol") or ""), "dias": p["days"] if p else 0, "veces": p["visits"] if p else 0,
                     "minutos": p["minutes"] if p else 0, "minutos_sin_tocar": p["idle"] if p else 0, "cosas_guardadas": p["actions"] if p else 0,
                     "ultima_vez": _local(p["last"]) if p else None, "calificacion": r["texto"]})
    rows.sort(key=lambda r: (-r["minutos"], r["persona"].lower()))
    if format == "csv":
        import csv as _csv, io as _io
        from fastapi.responses import StreamingResponse
        buf = _io.StringIO()
        buf.write("﻿")
        w = _csv.writer(buf)
        w.writerow(["Persona", "Día", "Dispositivo", "Entró", "Salió", "Duración (min)", "Trabajando (min)", "Sin tocar (min)", "Cosas guardadas", "Recorrido", "Calificación"])
        for e in entries:
            w.writerow([e["persona"], e["dia"], e["dispositivo"], (e["entro"] or "")[11:19], (e["salio"] or "")[11:19], round(e["segundos"] / 60, 1), e["minutos_trabajando"], e["minutos_sin_tocar"], e["cosas_guardadas"], e["secciones"], e["calificacion"]])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="conexion_{start}_a_{end}.csv"'})
    return {"start": start, "end": end, "people": rows, "entries": entries[:3000],
            "totals": {"conectados": sum(1 for r in rows if r["veces"]), "sin_entrar": sum(1 for r in rows if not r["veces"]), "minutos": sum(r["minutos"] for r in rows)}}
