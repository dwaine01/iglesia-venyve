"""FASE 6B — Notificaciones push (PREPARADO, APAGADO hasta que el dueño apruebe).

Las notificaciones dentro del portal siempre funcionan. El push al celular se
suma encima y queda activo SOLO si se cumplen TODAS estas condiciones:
  1. Variable de entorno PUSH_NOTIFICATIONS_ENABLED=true (interruptor explícito).
  2. VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY y VAPID_SUBJECT (ej. "mailto:...")
     configuradas en Railway. Nunca se guardan claves en el repositorio.
  3. La dependencia `pywebpush` instalada (NO está en requirements.txt: se
     agrega solo cuando el dueño lo apruebe).
Si falta cualquiera, /config responde enabled=false y nada se envía."""
import asyncio
import json
import logging
import os
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from server import db, get_current_user, utc_now

router = APIRouter(prefix="/api/notifications/push", tags=["push-notifications"])
logger = logging.getLogger(__name__)


def _webpush():
    try:
        from pywebpush import WebPushException, webpush  # type: ignore
        return webpush, WebPushException
    except ImportError:
        return None, None


_generated: dict = {}  # llaves VAPID creadas por el propio servidor (guardadas en la base, nunca en el código)


def push_settings() -> dict:
    """Encendido por defecto. Las llaves salen de Railway si están; si no, el servidor crea las suyas una vez."""
    switch = (os.environ.get("PUSH_NOTIFICATIONS_ENABLED") or "true").strip().lower() != "false"
    return {
        "switch": switch,
        "public_key": os.environ.get("VAPID_PUBLIC_KEY") or _generated.get("public_key"),
        "private_key": os.environ.get("VAPID_PRIVATE_KEY") or _generated.get("private_key"),
        "subject": os.environ.get("VAPID_SUBJECT") or _generated.get("subject") or "mailto:admin@iglesiavenyve.org",
    }


async def ensure_vapid_keys() -> None:
    """Crea (una sola vez) el par de llaves para avisos push y lo guarda en la base."""
    if os.environ.get("VAPID_PUBLIC_KEY") and os.environ.get("VAPID_PRIVATE_KEY"):
        return
    doc = await db.app_settings.find_one({"_id": "vapid_keys"})
    if not doc:
        import base64
        from cryptography.hazmat.primitives import serialization
        from cryptography.hazmat.primitives.asymmetric import ec
        key = ec.generate_private_key(ec.SECP256R1())
        raw_private = key.private_numbers().private_value.to_bytes(32, "big")
        raw_public = key.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        b64 = lambda b: base64.urlsafe_b64encode(b).decode().rstrip("=")  # noqa: E731
        doc = {"_id": "vapid_keys", "public_key": b64(raw_public), "private_key": b64(raw_private), "subject": "mailto:admin@iglesiavenyve.org", "created_at": utc_now()}
        try:
            await db.app_settings.insert_one(doc)
        except Exception:  # noqa: BLE001 — otro proceso las creó primero
            doc = await db.app_settings.find_one({"_id": "vapid_keys"})
    _generated.update({k: doc.get(k) for k in ("public_key", "private_key", "subject")})


def push_enabled() -> bool:
    settings = push_settings()
    return bool(settings["switch"] and settings["public_key"] and settings["private_key"] and settings["subject"] and _webpush()[0])


class SubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=10, max_length=300)
    auth: str = Field(min_length=8, max_length=100)


class SubscriptionInput(BaseModel):
    endpoint: str = Field(min_length=10, max_length=1000)
    keys: SubscriptionKeys


@router.get("/config", response_model=dict)
async def push_config(current_user: dict = Depends(get_current_user)):
    enabled = push_enabled()
    return {"enabled": enabled, "public_key": push_settings()["public_key"] if enabled else None}


@router.post("/subscribe", response_model=dict)
async def subscribe(payload: SubscriptionInput, current_user: dict = Depends(get_current_user)):
    if not push_enabled():
        raise HTTPException(status_code=409, detail="Las notificaciones push todavía no están activadas")
    now = utc_now()
    await db.push_subscriptions.update_one(
        {"endpoint": payload.endpoint},
        {"$set": {"user_id": current_user["user_id"], "keys": payload.keys.model_dump(), "updated_at": now},
         "$setOnInsert": {"_id": str(uuid4()), "created_at": now}},
        upsert=True,
    )
    return {"subscribed": True}


@router.delete("/subscribe", response_model=dict)
async def unsubscribe(payload: SubscriptionInput, current_user: dict = Depends(get_current_user)):
    await db.push_subscriptions.delete_many({"endpoint": payload.endpoint, "user_id": current_user["user_id"]})
    return {"subscribed": False}


async def _send(user_ids: list[str], title: str, message: str, link: Optional[str], urgent: bool = False) -> None:
    webpush, web_push_exception = _webpush()
    settings = push_settings()
    badges: dict[str, int] = {}
    async for subscription in db.push_subscriptions.find({"user_id": {"$in": user_ids}}):
        info = {"endpoint": subscription["endpoint"], "keys": subscription["keys"]}
        uid = subscription.get("user_id")
        if uid not in badges:  # el número rojo sobre el ícono: avisos sin leer
            badges[uid] = await db.portal_notifications.count_documents({"recipient_user_id": uid, "read_at": None})
        body = json.dumps({"title": title, "body": message, "url": link or "/", "badge": badges[uid], "urgent": bool(urgent)})
        try:
            await asyncio.to_thread(webpush, subscription_info=info, data=body, vapid_private_key=settings["private_key"], vapid_claims={"sub": settings["subject"]})
        except web_push_exception as error:  # suscripción vencida: se borra
            status = getattr(getattr(error, "response", None), "status_code", None)
            if status in (404, 410):
                await db.push_subscriptions.delete_one({"_id": subscription["_id"]})
            else:
                logger.warning("push: envío fallido (%s)", status)
        except Exception as error:  # el push nunca rompe el aviso del portal
            logger.warning("push: %s", type(error).__name__)


_tasks: set = set()


def send_push_background(user_ids: list[str], title: str, message: str, link: Optional[str], urgent: bool = False) -> None:
    """Se llama al crear avisos del portal; no hace nada si el push está apagado."""
    if not user_ids or not push_enabled():
        return
    try:
        task = asyncio.get_running_loop().create_task(_send(user_ids, title, message, link, urgent))
    except RuntimeError:
        return
    _tasks.add(task)
    task.add_done_callback(_tasks.discard)


async def ensure_indexes() -> None:
    await ensure_vapid_keys()
    await db.push_subscriptions.create_index("endpoint", unique=True)
    await db.push_subscriptions.create_index("user_id")
