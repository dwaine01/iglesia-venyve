"""Importar al Calendario 360 lo que la iglesia escribió en su calendario de Google o del iPhone.

Se pega la «Dirección secreta en formato iCal» (.ics) o se sube el archivo .ics, se escoge el mes,
se revisa la lista y se pasan solo las actividades marcadas. Es una copia de una vez: lo que se cambie
después en el celular no se copia solo. Lo importado queda solo en la plataforma.
"""
from __future__ import annotations

import re
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from urllib.parse import urlparse
from uuid import uuid4
from zoneinfo import ZoneInfo

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from server import db, get_current_user
from church_calendar import CATEGORIES, ROLE_GROUPS, clean_remind_days, now_utc, require_manager

router = APIRouter(prefix="/api/calendar-import", tags=["calendar-import"])
NY = ZoneInfo("America/New_York")
ALLOWED_HOSTS = ("calendar.google.com", "www.google.com", "icloud.com", "outlook.office365.com", "outlook.live.com")

GUESS = [("retiro", "retiro"), ("encuentro", "encuentro"), ("congreso", "congreso"), ("aniversario", "aniversario"),
         ("escuela", "escuela"), ("capacit", "capacitacion"), ("taller", "taller"), ("invasi", "invasion"),
         ("celebra", "celebracion"), ("navidad", "celebracion"), ("cumple", "celebracion"), ("reuni", "reunion"),
         ("junta", "reunion"), ("cierre", "cierre")]


def guess_category(title: str) -> str:
    t = title.lower()
    for key, cat in GUESS:
        if key in t and cat in CATEGORIES:
            return cat
    return "otro"


# ------------------------------------------------------------------ lectura del .ics
def _unfold(text: str) -> list[str]:
    lines: list[str] = []
    for raw in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if raw[:1] in (" ", "\t") and lines:
            lines[-1] += raw[1:]
        else:
            lines.append(raw)
    return lines


def _unescape(v: str) -> str:
    return v.replace("\\n", "\n").replace("\\N", "\n").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\").strip()


def _parse_dt(value: str, params: dict) -> tuple[date, Optional[str], bool]:
    """Devuelve (día en Nueva York, hora «HH:MM» o None, es_todo_el_día)."""
    v = value.strip()
    if params.get("VALUE") == "DATE" or re.fullmatch(r"\d{8}", v):
        return date(int(v[:4]), int(v[4:6]), int(v[6:8])), None, True
    m = re.fullmatch(r"(\d{8})T(\d{2})(\d{2})(\d{2})?(Z?)", v)
    if not m:
        raise ValueError(v)
    d, hh, mm, _, z = m.groups()
    dt = datetime(int(d[:4]), int(d[4:6]), int(d[6:8]), int(hh), int(mm))
    if z:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        try:
            dt = dt.replace(tzinfo=ZoneInfo(params.get("TZID", "America/New_York")))
        except Exception:  # noqa: BLE001
            dt = dt.replace(tzinfo=NY)
    local = dt.astimezone(NY)
    return local.date(), local.strftime("%H:%M"), False


def parse_ics(text: str) -> list[dict]:
    events, cur = [], None
    for line in _unfold(text):
        if line == "BEGIN:VEVENT":
            cur = {"params": {}}
        elif line == "END:VEVENT" and cur is not None:
            events.append(cur)
            cur = None
        elif cur is not None and ":" in line:
            head, value = line.split(":", 1)
            name, *ps = head.split(";")
            params = dict(p.split("=", 1) for p in ps if "=" in p)
            name = name.upper()
            if name in ("DTSTART", "DTEND", "RRULE", "UID", "STATUS", "RECURRENCE-ID"):
                cur[name] = value
                cur["params"][name] = params
            elif name in ("SUMMARY", "LOCATION", "DESCRIPTION"):
                cur[name] = _unescape(value)
            elif name == "EXDATE":
                cur.setdefault("EXDATE", []).extend(value.split(","))
    return events


WD = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}


def expand(ev: dict, first: date, last: date) -> list[date]:
    """Días en que cae el evento dentro del mes (repeticiones sencillas: diaria, semanal, mensual, anual)."""
    start, _, _ = _parse_dt(ev["DTSTART"], ev["params"].get("DTSTART", {}))
    rule = ev.get("RRULE")
    if not rule:
        return [start] if first <= start <= last else []
    r = dict(p.split("=", 1) for p in rule.split(";") if "=" in p)
    freq, interval = r.get("FREQ"), int(r.get("INTERVAL", "1") or 1)
    until = None
    if r.get("UNTIL"):
        until = date(int(r["UNTIL"][:4]), int(r["UNTIL"][4:6]), int(r["UNTIL"][6:8]))
    count = int(r["COUNT"]) if r.get("COUNT") else None
    byday = [WD[x[-2:]] for x in r.get("BYDAY", "").split(",") if x[-2:] in WD] or [start.weekday()]
    ex = set()
    for x in ev.get("EXDATE", []):
        try:
            ex.add(_parse_dt(x, {})[0])
        except ValueError:
            pass
    out, n, d = [], 0, start
    stop = min(last, until) if until else last
    while d <= stop and n < 2000:
        hit = False
        if freq == "DAILY":
            hit = (d - start).days % interval == 0
        elif freq == "WEEKLY":
            hit = d.weekday() in byday and ((d - start).days // 7) % interval == 0
        elif freq == "MONTHLY":
            hit = d.day == start.day and ((d.year - start.year) * 12 + d.month - start.month) % interval == 0
        elif freq == "YEARLY":
            hit = (d.month, d.day) == (start.month, start.day)
        if hit and d >= start:
            n += 1
            if count and n > count:
                break
            if d >= first and d not in ex:
                out.append(d)
        d += timedelta(days=1)
    return out


async def fetch_ics(url: str) -> str:
    u = url.strip().replace("webcal://", "https://")
    p = urlparse(u)
    if p.scheme != "https" or not any(p.hostname == h or (p.hostname or "").endswith("." + h) for h in ALLOWED_HOSTS):
        raise HTTPException(status_code=422, detail="Pegue la dirección iCal de Google Calendar o de iCloud (termina en .ics)")
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=True) as c:
            res = await c.get(u)
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="No se pudo abrir ese calendario; revise el enlace")
    if res.status_code != 200 or "BEGIN:VCALENDAR" not in res.text[:2000]:
        raise HTTPException(status_code=422, detail="Ese enlace no es un calendario iCal (.ics). En Google Calendar copie la «Dirección secreta en formato iCal».")
    return res.text


class PreviewIn(BaseModel):
    url: Optional[str] = Field(None, max_length=1000)
    ics_text: Optional[str] = Field(None, max_length=3_000_000)
    month: str = Field(..., pattern=r"^\d{4}-\d{2}$")


@router.post("/preview")
async def preview(payload: PreviewIn, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    text = payload.ics_text if payload.ics_text else (await fetch_ics(payload.url) if payload.url else None)
    if not text or "BEGIN:VCALENDAR" not in text:
        raise HTTPException(status_code=422, detail="Pegue el enlace o suba el archivo .ics del calendario")
    y, m = map(int, payload.month.split("-"))
    first = date(y, m, 1)
    last = (date(y + (m == 12), m % 12 + 1, 1) - timedelta(days=1))
    items = []
    for ev in parse_ics(text):
        if not ev.get("DTSTART") or (ev.get("STATUS") or "").upper() == "CANCELLED" or ev.get("RECURRENCE-ID"):
            continue
        try:
            days = expand(ev, first, last)
            s_day, s_time, all_day = _parse_dt(ev["DTSTART"], ev["params"].get("DTSTART", {}))
            e_day, e_time, _ = _parse_dt(ev["DTEND"], ev["params"].get("DTEND", {})) if ev.get("DTEND") else (s_day, None, all_day)
        except (ValueError, KeyError):
            continue
        span = (e_day - s_day).days - (1 if all_day and e_day > s_day else 0)
        title = (ev.get("SUMMARY") or "Actividad").strip()[:160]
        for d in days:
            key = f"{ev.get('UID') or title}|{d.isoformat()}"
            items.append({"key": key, "title": title, "start_date": d.isoformat(), "end_date": (d + timedelta(days=max(0, span))).isoformat(),
                          "start_time": s_time, "end_time": e_time if not all_day else None, "location": (ev.get("LOCATION") or "")[:200] or None,
                          "description": (ev.get("DESCRIPTION") or "")[:3000] or None, "category": guess_category(title)})
    items.sort(key=lambda x: (x["start_date"], x["start_time"] or ""))
    keys = [i["key"] for i in items]
    already = set(await db.calendar_events.distinct("import_key", {"import_key": {"$in": keys}, "deleted": {"$ne": True}}))
    same = set()
    async for e in db.calendar_events.find({"deleted": {"$ne": True}, "start_date": {"$gte": first.isoformat(), "$lte": last.isoformat()}}, {"_id": 0, "title": 1, "start_date": 1}):
        same.add((e.get("title", "").strip().lower(), e.get("start_date")))
    for i in items:
        i["exists"] = i["key"] in already or (i["title"].lower(), i["start_date"]) in same
    return {"month": payload.month, "items": items, "new": sum(1 for i in items if not i["exists"])}


class ImportItem(BaseModel):
    key: str = Field(..., max_length=600)
    title: str = Field(..., min_length=1, max_length=160)
    start_date: str
    end_date: Optional[str] = None
    start_time: Optional[str] = None
    end_time: Optional[str] = None
    location: Optional[str] = Field(None, max_length=200)
    description: Optional[str] = Field(None, max_length=3000)
    category: str = "otro"
    audience: Optional[dict] = None       # a quién le toca; vacío = toda la iglesia
    remind_days: list[int] = Field(default_factory=lambda: [1], max_length=7)


class CommitIn(BaseModel):
    items: list[ImportItem] = Field(..., max_length=500)
    status: str = "approved"


def import_audience(aud: Optional[dict]) -> dict:
    base = {"all_church": True, "ministry_ids": [], "door_keys": [], "roles": [], "cell_ids": [], "front_group_ids": []}
    if not aud:
        return base
    out = {**base, "all_church": bool(aud.get("all_church"))}
    for k in ("ministry_ids", "door_keys", "cell_ids", "front_group_ids"):
        out[k] = [str(x) for x in (aud.get(k) or [])][:60]
    out["roles"] = [r for r in (aud.get("roles") or []) if r in ROLE_GROUPS]
    if not any(out[k] for k in ("ministry_ids", "door_keys", "roles", "cell_ids", "front_group_ids")):
        out["all_church"] = True
    return out


@router.post("/commit")
async def commit(payload: CommitIn, current_user: dict = Depends(get_current_user)):
    """Pasa al Calendario 360 las actividades marcadas. No manda avisos a la gente (es una carga del mes)."""
    require_manager(current_user)
    status = payload.status if payload.status in ("approved", "proposed", "confirmed") else "approved"
    done = skipped = 0
    for it in payload.items:
        try:
            date.fromisoformat(it.start_date)
        except ValueError:
            continue
        if await db.calendar_events.find_one({"import_key": it.key, "deleted": {"$ne": True}}, {"_id": 1}):
            skipped += 1
            continue
        ev = {"event_id": str(uuid4()), "title": it.title, "category": it.category if it.category in CATEGORIES else "otro", "status": status,
              "start_date": it.start_date, "end_date": it.end_date or it.start_date, "month_hint": None, "start_time": it.start_time, "end_time": it.end_time,
              "location": it.location, "responsible_person_id": None, "responsible_name": None, "description": it.description, "pending": [],
              "audience": import_audience(it.audience), "recurrence": None, "remind_days": clean_remind_days(it.remind_days), "fixed": False, "import_key": it.key, "source": "ical",
              "created_by": current_user["user_id"], "created_at": now_utc(), "updated_at": now_utc(),
              "history": [{"at": now_utc(), "by": current_user.get("nombre"), "what": "Lo pasó desde el calendario del celular"}]}
        if status == "approved":
            ev["approved_at"] = now_utc()
        await db.calendar_events.insert_one(ev)
        done += 1
    return {"imported": done, "skipped": skipped}
