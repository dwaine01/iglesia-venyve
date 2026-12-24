"""Dictar una actividad del Calendario 360.

La persona dice, por ejemplo: «El jueves 4 de febrero vamos a tener una actividad para los niños
en la iglesia de 6 a 8 de la noche». Esto devuelve el formulario ya lleno para que lo revise y lo
guarde; nunca guarda nada por su cuenta.

Funciona siempre con reglas propias (fechas, horas, a quién le toca, lugar). Si hay un proveedor de
IA configurado (el mismo del asistente), además le pide que entienda la frase completa; lo que
devuelve se revisa antes de usarlo.
"""
from __future__ import annotations

import logging
import re
import unicodedata
from datetime import date, datetime, timedelta
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from calendar_import import guess_category
from church_calendar import CATEGORIES, ROLE_GROUPS, WEEKDAYS, audience_text, clean_remind_days, options, recurrence_text, require_manager, time_text
from server import get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/calendar", tags=["calendar-voice"])
NY = ZoneInfo("America/New_York")
CHURCH_ADDRESS = "640 Demorest Rd"
MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
DAYS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"]
NUMBER_WORDS = {"una": 1, "uno": 1, "dos": 2, "tres": 3, "cuatro": 4, "cinco": 5, "seis": 6, "siete": 7, "ocho": 8, "nueve": 9,
                "diez": 10, "once": 11, "doce": 12, "primero": 1}
ROLE_WORDS = [("junta", "junta"), ("grupo frontal", "grupos_frontales"), ("grupos frontales", "grupos_frontales"), ("equipo frontal", "grupos_frontales"),
              ("servidores", "servidores"), ("lideres", "lideres"), ("supervisores", "supervisores"), ("mentores", "mentores"),
              ("equipo pastoral", "pastoral")]
STOP = {"para", "todos", "cada", "desde", "hasta", "manana", "tarde", "noche", "sera", "vamos", "este", "esta", "proximo", "proxima", "con"} | set(DAYS)
KINDS = ["ayuno", "vigilia", "culto", "retiro", "campamento", "reunion", "cena", "taller", "conferencia", "congreso", "celebracion",
         "fiesta", "clase", "ensayo", "servicio", "convivio", "paseo", "evangelismo", "invasion", "bautismo", "encuentro", "actividad"]


def fold(text: str) -> str:
    text = unicodedata.normalize("NFD", text.lower())
    return "".join(c for c in text if unicodedata.category(c) != "Mn")


def _num(token: str) -> Optional[int]:
    if token.isdigit():
        return int(token)
    return NUMBER_WORDS.get(token)


# ------------------------------------------------------------------ fecha
def find_dates(t: str, today: date) -> tuple[Optional[date], Optional[date], Optional[int]]:
    """Devuelve (desde, hasta, día de la semana que se dijo)."""
    said_wd = next((i for i, d in enumerate(DAYS) if re.search(rf"\b{d}s?\b", t)), None)
    month_re = "|".join(MONTHS)
    m = re.search(rf"\b(?:del?\s+)?(\d{{1,2}}|primero)\s+(?:al|y el|y)\s+(\d{{1,2}})\s+de\s+({month_re})(?:\s+(?:de|del)\s+(\d{{4}}))?", t)
    if m:
        month = MONTHS.index(m.group(3)) + 1
        year = int(m.group(4)) if m.group(4) else None
        start, end = _build(_num(m.group(1)), month, year, today), _build(int(m.group(2)), month, year, today)
        return start, end, said_wd
    m = re.search(rf"\b(\d{{1,2}}|primero)\s+de\s+({month_re})(?:\s+(?:de|del)\s+(\d{{4}}))?", t)
    if m:
        day = _build(_num(m.group(1)), MONTHS.index(m.group(2)) + 1, int(m.group(3)) if m.group(3) else None, today)
        return day, day, said_wd
    if re.search(r"\bpasado manana\b", t):
        d = today + timedelta(days=2)
        return d, d, said_wd
    if re.search(r"(?<!la )\bmanana\b", t):
        d = today + timedelta(days=1)
        return d, d, said_wd
    if re.search(r"\bhoy\b", t):
        return today, today, said_wd
    m = re.search(rf"\b({'|'.join(DAYS)})\s+(\d{{1,2}})\b", t)
    if m:  # «el viernes 12»: este mes o el siguiente
        wd, num = DAYS.index(m.group(1)), int(m.group(2))
        for add in range(0, 3):
            month0 = today.month - 1 + add
            y, mo = today.year + month0 // 12, month0 % 12 + 1
            try:
                cand = date(y, mo, num)
            except ValueError:
                continue
            if cand >= today and cand.weekday() == wd:
                return cand, cand, said_wd
        return None, None, said_wd
    if said_wd is not None and not re.search(r"\b(todos los|cada)\b", t):
        ahead = (said_wd - today.weekday()) % 7 or 7
        d = today + timedelta(days=ahead)
        return d, d, said_wd
    return None, None, said_wd


def _build(day: Optional[int], month: int, year: Optional[int], today: date) -> Optional[date]:
    if not day:
        return None
    for y in ([year] if year else [today.year, today.year + 1]):
        try:
            cand = date(y, month, day)
        except ValueError:
            return None
        if year or cand >= today - timedelta(days=31):
            return cand
    return None


# ------------------------------------------------------------------ hora
def _clock(h: int, mins: int, part: Optional[str]) -> int:
    if part in ("manana", "am", "a. m.", "a.m."):
        return (h % 12) * 60 + mins
    if part in ("tarde", "noche", "pm", "p. m.", "p.m."):
        return (h % 12 + 12) * 60 + mins
    if part == "mediodia":
        return 12 * 60 + mins
    return h * 60 + mins if h >= 8 or h == 0 else (h + 12) * 60 + mins  # en la iglesia, «a las 7» es de la noche


TIME = r"(\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)(?:[:.](\d{2})|\s+y\s+(media|cuarto))?"
PART = r"(?:\s*(?:de la|en la|por la)?\s*(manana|tarde|noche|mediodia)|\s*(a\.?\s?m\.?|p\.?\s?m\.?))?"


def _part(g1: Optional[str], g2: Optional[str]) -> Optional[str]:
    if g1:
        return g1
    if g2:
        return "am" if g2.replace(".", "").replace(" ", "").startswith("a") else "pm"
    return None


def _mins(minute: Optional[str], extra: Optional[str]) -> int:
    if minute:
        return int(minute)
    return 30 if extra == "media" else 15 if extra == "cuarto" else 0


def find_times(t: str) -> tuple[Optional[str], Optional[str]]:
    t = t.replace("mediodia", "12 mediodia")
    m = re.search(rf"\b(?:de|desde)(?:\s+las?)?\s+{TIME}{PART}\s+(?:a|hasta)(?:\s+las?)?\s+{TIME}{PART}", t)
    if m:
        h1, h2 = _num(m.group(1)), _num(m.group(6))
        p1, p2 = _part(m.group(4), m.group(5)), _part(m.group(9), m.group(10))
        start = _clock(h1, _mins(m.group(2), m.group(3)), p1 or (p2 if p2 in ("manana", "am") or (h1 <= h2 and p2) else None))
        end = _clock(h2, _mins(m.group(7), m.group(8)), p2)
        if end <= start and end + 12 * 60 < 24 * 60 and end % (24 * 60) < 12 * 60:
            end += 12 * 60
        return _fmt(start), _fmt(end) if end > start else None
    m = re.search(rf"\ba las?\s+{TIME}{PART}", t)
    if m:
        return _fmt(_clock(_num(m.group(1)), _mins(m.group(2), m.group(3)), _part(m.group(4), m.group(5)))), None
    return None, None


def _fmt(minutes: int) -> str:
    minutes %= 24 * 60
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


# ------------------------------------------------------------------ a quién le toca, lugar, nombre
def find_audience(t: str, opts: dict) -> dict:
    aud = {"all_church": False, "ministry_ids": [], "door_keys": [], "roles": [], "cell_ids": [], "front_group_ids": []}
    for word, role in ROLE_WORDS:
        if re.search(rf"\b{word}\b", t) and role not in aud["roles"]:
            aud["roles"].append(role)
    for m in opts.get("ministries") or []:
        names = {fold(m["name"])} | {fold(x) for x in re.split(r"[/,]", m["name"]) if x.strip()}
        if fold(m["name"]) == "frontal":
            continue  # «frontal» ya es el grupo
        if any(n and re.search(rf"\b{re.escape(n.strip())}\b", t) for n in names):
            aud["ministry_ids"].append(m["id"])
    if re.search(r"\b(toda la iglesia|toda la congregacion|todos los miembros|para todos|congregacional)\b", t) \
            or not (aud["roles"] or aud["ministry_ids"]):
        aud["all_church"] = True
    return aud


def find_location(t: str) -> Optional[str]:
    if re.search(r"\b(zoom|en linea|online)\b", t):
        return "Zoom"
    if re.search(r"\ben las casas\b", t):
        return "En las casas"
    if re.search(r"\b(en la iglesia|en el templo|demorest)\b", t):
        return CHURCH_ADDRESS
    return None


FILLER = re.compile(r"^(?:\s*(?:bueno|ok|oye|mira|anota|apunta|pon|agrega|crea|vamos a (?:tener|hacer|celebrar)|tenemos|tendremos|habra|hay|va a haber|sera|que|un|una|el|la|los|las)\b)+\s*")
TITLE_END = re.compile(
    r"\s+(?:el|este|esta|proximo|proxima|para|en|por|desde|a las?|de las?|del?\s+\d+|de\s+(?:\d+|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)\b|"
    r"todos|cada|hoy|manana|pasado|que|con\s+(?:toda|todos)|" + "|".join(DAYS) + r"|\d+)\b")


def fold_chars(text: str) -> str:
    """Como fold(), pero letra por letra: deja el texto del mismo largo para poder volver al original."""
    return "".join((fold(c) or c)[:1] if len(fold(c)) else c for c in text)


def spoken_title(text: str) -> Optional[str]:
    """El nombre tal como se dijo: «Culto especial de amor y amistad el domingo 14…» → «Culto especial de amor y amistad»."""
    t = fold_chars(text).lower()
    lead = FILLER.match(t)
    start = lead.end() if lead else 0
    kind = next((m for m in (re.search(rf"\b{k}\b", t) for k in KINDS) if m), None)
    if kind and kind.start() >= start:
        start = kind.start()
    elif re.match(r"(?:el|este|esta|proximo)?\s*(?:" + "|".join(DAYS) + r"|\d)", t[start:]):
        return None  # empezó por la fecha y no dijo qué es
    rest = t[start:]
    cut = TITLE_END.search(rest)
    piece = text[start:start + (cut.start() if cut else len(rest))].strip(" ,.;:")
    piece = re.sub(r"\s+", " ", piece)
    if len(piece) < 3 or len(piece) > 90:
        return None
    return piece[0].upper() + piece[1:]


def find_title(text: str, t: str, aud: dict, opts: dict) -> str:
    said = spoken_title(text)
    kind = next((k for k in KINDS if re.search(rf"\b{k}\b", t)), None)
    if kind == "ayuno" and aud.get("all_church") and (not said or fold(said) in ("ayuno", "un ayuno")):
        return "Ayuno congregacional"
    if said and fold(said) not in ("actividad", "una actividad", "reunion", "culto"):
        return said
    who = [m["name"] for m in opts.get("ministries") or [] if m["id"] in aud["ministry_ids"]]
    who += [ROLE_GROUPS[r].split(" (")[0] for r in aud["roles"]]
    word = {"reunion": "Reunión", "celebracion": "Celebración", "invasion": "Invasión"}.get(kind or "", (kind or "actividad").capitalize())
    return f"{word} de {' y '.join(who)}" if who else word


def parse(text: str, opts: dict, today: date) -> dict:
    t = fold(text)
    start, end, said_wd = find_dates(t, today)
    st, et = find_times(t)
    aud = find_audience(t, opts)
    title = find_title(text, t, aud, opts)
    draft = {"title": title, "category": guess_category(title), "status": "approved", "start_date": start.isoformat() if start else "",
             "end_date": end.isoformat() if end else "", "month_hint": "", "start_time": st or "", "end_time": et or "",
             "location": find_location(t) or "", "responsible_name": "", "description": "", "pending": [], "audience": aud,
             "recurrence": None, "fixed": False, "remind_days": [3, 2, 1] if "ayuno" in t else [1]}
    if re.search(r"\b(todos los|cada)\s+(" + "|".join(DAYS) + r")", t) and said_wd is not None:
        draft["recurrence"] = {"freq": "weekly", "weekday": said_wd, "nth": None, "until": None}
        draft["start_date"] = draft["end_date"] = ""
    return draft


# ------------------------------------------------------------------ IA (opcional)
AI_PROMPT = (
    "Conviertes lo que alguien dijo en voz alta en UNA actividad del calendario de una iglesia. Hoy es {today} ({weekday}). "
    "Responde solo JSON con: title (corto, en español, con mayúsculas normales), start_date y end_date (YYYY-MM-DD o \"\"), "
    "start_time y end_time (HH:MM 24 h o \"\"; en la iglesia «a las 7» sin más es de la noche), location (\"\" si no se dijo; «la iglesia» = "
    "\"640 Demorest Rd\"), description (\"\" si no hay detalles), all_church (true/false), ministries (nombres EXACTOS de esta lista: {ministries}), "
    "roles (ids EXACTOS de esta lista: {roles}). No inventes nada que no se haya dicho."
)


async def ai_parse(text: str, opts: dict, today: date) -> Optional[dict]:
    from platform_help import ai_provider
    provider = ai_provider()
    if not provider or not provider.is_configured():
        return None
    prompt = AI_PROMPT.format(today=today.isoformat(), weekday=WEEKDAYS[today.weekday()],
                              ministries=", ".join(m["name"] for m in opts.get("ministries") or []), roles=", ".join(ROLE_GROUPS))
    try:
        return await provider.generate_json(prompt, f"Lo que dijo: {text}")
    except Exception:  # noqa: BLE001 - si falla, quedan las reglas
        logger.warning("Dictado de calendario: IA no disponible")
        return None


def _iso(value) -> Optional[str]:
    try:
        return date.fromisoformat(str(value)).isoformat() if value else None
    except ValueError:
        return None


def _hhmm(value) -> Optional[str]:
    return value if isinstance(value, str) and re.fullmatch(r"([01]\d|2[0-3]):[0-5]\d", value) else None


def merge_ai(draft: dict, ai: dict, opts: dict) -> dict:
    out = dict(draft)
    title = str(ai.get("title") or "").strip()
    if 2 <= len(title) <= 160:
        out["title"], out["category"] = title, guess_category(title)
    for key in ("start_date", "end_date"):
        if _iso(ai.get(key)) and not draft.get("recurrence"):
            out[key] = _iso(ai.get(key))
    for key in ("start_time", "end_time"):
        if _hhmm(ai.get(key)):
            out[key] = ai[key]
    for key, limit in (("location", 200), ("description", 3000)):
        if str(ai.get(key) or "").strip():
            out[key] = str(ai[key]).strip()[:limit]
    by_name = {fold(m["name"]): m["id"] for m in opts.get("ministries") or []}
    ministries = [by_name[fold(str(n))] for n in ai.get("ministries") or [] if fold(str(n)) in by_name]
    roles = [r for r in ai.get("roles") or [] if r in ROLE_GROUPS]
    if ministries or roles or ai.get("all_church") is True:
        out["audience"] = {**draft["audience"], "ministry_ids": ministries, "roles": roles,
                           "all_church": bool(ai.get("all_church")) or not (ministries or roles)}
    if out.get("end_date") and out.get("start_date") and out["end_date"] < out["start_date"]:
        out["end_date"] = out["start_date"]
    return out


def warnings(draft: dict, said_wd: Optional[int]) -> list[str]:
    out = []
    if draft.get("start_date"):
        d = date.fromisoformat(draft["start_date"])
        if said_wd is not None and d.weekday() != said_wd and not draft.get("recurrence"):
            out.append(f"Ojo: el {d.day} de {MONTHS[d.month - 1]} de {d.year} es {WEEKDAYS[d.weekday()]}, no {WEEKDAYS[said_wd]}. Revisa la fecha.")
    elif not draft.get("recurrence"):
        out.append("No entendí la fecha. Escógela abajo.")
    if not draft.get("start_time") and draft.get("end_date") == draft.get("start_date"):
        out.append("No entendí la hora. Escríbela abajo.")
    return out


async def summary(draft: dict) -> str:
    """Lo que el asistente repite en voz alta para que la persona confirme."""
    parts = []
    if draft.get("recurrence"):
        parts.append(recurrence_text(draft["recurrence"]) or "Cada semana")
    elif draft.get("start_date"):
        d = date.fromisoformat(draft["start_date"])
        when = f"{WEEKDAYS[d.weekday()].capitalize()} {d.day} de {MONTHS[d.month - 1]} de {d.year}"
        if draft.get("end_date") and draft["end_date"] != draft["start_date"]:
            e = date.fromisoformat(draft["end_date"])
            when += f" al {WEEKDAYS[e.weekday()]} {e.day} de {MONTHS[e.month - 1]}"
        parts.append(when)
    parts.append(draft.get("title") or "Actividad")
    st, et = time_text(draft.get("start_time")), time_text(draft.get("end_time"))
    if st and et:
        parts.append(f"de {st} a {et}")
    elif st:
        parts.append(f"a las {st}")
    if draft.get("location"):
        parts.append(f"en {draft['location']}")
    parts.append(f"para {(await audience_text(draft.get('audience') or {})).lower()}")
    return ", ".join(parts) + "."


class DictateInput(BaseModel):
    text: str = Field(min_length=3, max_length=1500)


@router.post("/from-text")
async def from_text(payload: DictateInput, current_user: dict = Depends(get_current_user)):
    """Lo que se dictó → formulario lleno (sin guardar)."""
    require_manager(current_user)
    today = datetime.now(NY).date()
    opts = await options()
    draft = parse(payload.text, opts, today)
    ai = await ai_parse(payload.text, opts, today)
    if isinstance(ai, dict):
        draft = merge_ai(draft, ai, opts)
    if draft["category"] not in CATEGORIES:
        draft["category"] = "otro"
    draft["remind_days"] = clean_remind_days(draft["remind_days"])
    _, _, said_wd = find_dates(fold(payload.text), today)
    return {"draft": draft, "warnings": warnings(draft, said_wd), "heard": payload.text, "used_ai": isinstance(ai, dict), "summary": await summary(draft)}
