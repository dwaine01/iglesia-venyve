"""Traducción en vivo al inglés (con un servicio contratado: Glossa, LiveSunday u otro).

El servicio traduce la voz que sale de la consola; la plataforma solo:
- guarda el enlace para escuchar que da el servicio;
- tiene un interruptor «en vivo ahora / apagada» que manejan la pastora y la coordinación general;
- muestra a cualquiera (sin cuenta) la página /ingles con el botón para escuchar, que se abre con el QR;
- cuenta las horas que estuvo encendida en el mes, para no pasarse del plan.
"""
from datetime import datetime, timezone
from typing import Optional
from urllib.parse import urlparse
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/live-translation", tags=["live-translation"])
NY = ZoneInfo("America/New_York")
KEY = "live_translation"


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def can_manage(user: dict) -> bool:
    return is_global_pastoral_authority(user) or is_general_coordinator(user)


def safe_url(value: Optional[str]) -> Optional[str]:
    value = (value or "").strip()
    if not value:
        return None
    parsed = urlparse(value)
    if parsed.scheme != "https" or not parsed.netloc:
        raise HTTPException(status_code=422, detail="El enlace tiene que empezar con https://")
    return value[:500]


async def settings() -> dict:
    return await db.app_settings.find_one({"_id": KEY}) or {"_id": KEY, "live": False, "listen_url": None, "provider": None}


def _aware(dt: Optional[datetime]) -> Optional[datetime]:
    if dt and dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt


async def month_minutes() -> int:
    """Minutos encendida en el mes (hora de Nueva York), contando la sesión abierta."""
    now = datetime.now(NY)
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc)
    total = 0.0
    async for s in db.live_translation_sessions.find({"started_at": {"$gte": start}}, {"_id": 0, "started_at": 1, "ended_at": 1}):
        began, ended = _aware(s["started_at"]), _aware(s.get("ended_at")) or now_utc()
        total += max(0.0, (ended - began).total_seconds())
    return round(total / 60)


def public_view(doc: dict) -> dict:
    return {"live": bool(doc.get("live")) and bool(doc.get("listen_url")), "listen_url": doc.get("listen_url") if doc.get("live") else None,
            "provider": doc.get("provider")}


@router.get("/public")
async def public_status():
    """Para la página /ingles: sin cuenta. Solo dice si está en vivo y a dónde ir a escuchar."""
    return public_view(await settings())


@router.get("")
async def manager_status(current_user: dict = Depends(get_current_user)):
    if not can_manage(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    doc = await settings()
    started = _aware(doc.get("started_at"))
    return {"live": bool(doc.get("live")), "listen_url": doc.get("listen_url"), "provider": doc.get("provider"),
            "plan_hours": doc.get("plan_hours"), "started_at": started.isoformat() if started and doc.get("live") else None,
            "month_minutes": await month_minutes(), "updated_by": doc.get("updated_by")}


class SettingsInput(BaseModel):
    provider: Optional[str] = Field(default=None, max_length=60)
    listen_url: Optional[str] = Field(default=None, max_length=500)
    plan_hours: Optional[int] = Field(default=None, ge=0, le=500)


@router.put("")
async def save_settings(payload: SettingsInput, current_user: dict = Depends(get_current_user)):
    if not can_manage(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    update = {"provider": (payload.provider or "").strip() or None, "listen_url": safe_url(payload.listen_url),
              "plan_hours": payload.plan_hours, "updated_at": now_utc(), "updated_by": current_user.get("nombre")}
    await db.app_settings.update_one({"_id": KEY}, {"$set": update}, upsert=True)
    return await manager_status(current_user)


class LiveInput(BaseModel):
    live: bool


@router.post("/live")
async def set_live(payload: LiveInput, current_user: dict = Depends(get_current_user)):
    if not can_manage(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    doc = await settings()
    if payload.live and not doc.get("listen_url"):
        raise HTTPException(status_code=422, detail="Primero pon el enlace para escuchar que da el servicio")
    now = now_utc()
    if payload.live and not doc.get("live"):
        await db.live_translation_sessions.insert_one({"started_at": now, "ended_at": None, "by": current_user.get("nombre")})
        await db.app_settings.update_one({"_id": KEY}, {"$set": {"live": True, "started_at": now}}, upsert=True)
    elif not payload.live and doc.get("live"):
        await db.live_translation_sessions.update_many({"ended_at": None}, {"$set": {"ended_at": now}})
        await db.app_settings.update_one({"_id": KEY}, {"$set": {"live": False, "started_at": None}}, upsert=True)
    return await manager_status(current_user)
