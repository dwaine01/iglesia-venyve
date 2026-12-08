"""Recuperación de contraseña sin correo ni SMS.

Flujo:
1. En la pantalla de entrada la persona toca "¿Olvidaste tu contraseña?" y escribe su correo.
   La respuesta es siempre la misma (no revela si la cuenta existe).
2. Si la cuenta existe y está activa, se guarda una solicitud y se avisa a quienes
   administran accesos (pastor/a, coordinación general, líderes con gestión de accesos).
3. Quien administra genera un enlace de un solo uso (72 h) desde Gestión de accesos y lo
   envía por WhatsApp. Al abrirlo, la persona escribe su nueva contraseña.
"""
import hashlib
import re
import uuid
from datetime import timedelta
from typing import Optional

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import CORE_ACCESS_MANAGE, has_capability, is_general_coordinator, is_global_pastoral_authority
from access_invitations import now_utc
from server import db, get_current_user

router = APIRouter(prefix="/api", tags=["password-recovery"])

UNIFORM_REPLY = {
    "received": True,
    "message": "Si el correo está registrado, coordinación recibió tu solicitud y te enviará un enlace para crear una nueva contraseña.",
}
REPEAT_WINDOW_MINUTES = 10


def _login_identifier(email: str) -> str:
    return hashlib.sha256(email.strip().lower().encode("utf-8")).hexdigest()


async def clear_login_lock(email: Optional[str]) -> None:
    if email:
        await db.login_attempts.delete_one({"identifier": _login_identifier(email)})


def is_access_admin(user: dict) -> bool:
    if is_global_pastoral_authority(user) or is_general_coordinator(user):
        return True
    return user.get("rol") == "lider" and has_capability(user, CORE_ACCESS_MANAGE)


def require_reset_manager(current_user: dict = Depends(get_current_user)) -> dict:
    if not is_access_admin(current_user):
        raise HTTPException(status_code=403, detail="Solo coordinación puede gestionar contraseñas")
    return current_user


def can_reset_target(actor: dict, target: dict) -> bool:
    if is_global_pastoral_authority(actor):
        return True
    if is_global_pastoral_authority(target) or is_general_coordinator(target):
        return False  # las cuentas pastorales y de coordinación solo las restablece el pastor/a
    if is_general_coordinator(actor):
        return True
    return target.get("parent_user_id") == actor.get("user_id")


async def access_admin_user_ids() -> list[str]:
    users = await db.users.find(
        {"is_active": {"$ne": False}},
        {"_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1, "email": 1},
    ).to_list(5000)
    return [str(item["_id"]) for item in users if is_access_admin({**item, "user_id": str(item["_id"])})]


class ForgotPassword(BaseModel):
    email: str = Field(min_length=3, max_length=200)
    note: Optional[str] = Field(default=None, max_length=300)


@router.post("/auth/forgot-password", response_model=dict)
async def forgot_password(payload: ForgotPassword):
    email = payload.email.strip().lower()
    if not re.fullmatch(r"[^@\s]+@[^@\s]+\.[^@\s]+", email):
        return UNIFORM_REPLY
    user = await db.users.find_one({"email": email})
    if not user or user.get("is_active") is False:
        return UNIFORM_REPLY
    user_id = str(user["_id"])
    now = now_utc()
    recent = await db.password_reset_requests.find_one({
        "user_id": user_id, "status": "open",
        "created_at": {"$gte": now - timedelta(minutes=REPEAT_WINDOW_MINUTES)},
    })
    if recent:
        return UNIFORM_REPLY
    name = user.get("nombre") or user.get("name") or email
    await db.password_reset_requests.update_many(
        {"user_id": user_id, "status": "open"}, {"$set": {"status": "superseded", "resolved_at": now}},
    )
    await db.password_reset_requests.insert_one({
        "request_id": str(uuid.uuid4()), "user_id": user_id, "person_id": user.get("person_id"),
        "email": email, "name": name, "note": (payload.note or "").strip() or None,
        "status": "open", "created_at": now, "resolved_at": None, "resolved_by_user_id": None,
    })
    try:
        from portal_notifications import notify_users
        await notify_users(
            await access_admin_user_ids(), "password_reset_request",
            "Solicitud de nueva contraseña",
            f"{name} olvidó su contraseña. Entra a Gestión de accesos para enviarle un enlace.",
            "/nucleo", {"user_id": user_id},
        )
    except Exception:  # noqa: BLE001 - la solicitud ya quedó guardada aunque falle el aviso
        pass
    return UNIFORM_REPLY


def _public_request(item: dict) -> dict:
    return {
        "request_id": item["request_id"], "user_id": item["user_id"], "email": item.get("email"),
        "name": item.get("name"), "note": item.get("note"), "status": item.get("status"),
        "created_at": item.get("created_at").isoformat() if item.get("created_at") else None,
    }


@router.get("/core/access/password-requests", response_model=dict)
async def list_password_requests(current_user: dict = Depends(require_reset_manager)):
    items = await db.password_reset_requests.find({"status": "open"}).sort("created_at", -1).to_list(200)
    result = []
    for item in items:
        target = await db.users.find_one({"_id": ObjectId(item["user_id"])}) if ObjectId.is_valid(item["user_id"]) else None
        if target and can_reset_target(current_user, target):
            result.append(_public_request(item))
    return {"items": result}


@router.post("/core/access/password-requests/{request_id}/dismiss", response_model=dict)
async def dismiss_password_request(request_id: str, current_user: dict = Depends(require_reset_manager)):
    item = await db.password_reset_requests.find_one({"request_id": request_id})
    if not item:
        raise HTTPException(status_code=404, detail="Solicitud no encontrada")
    await db.password_reset_requests.update_one({"_id": item["_id"]}, {"$set": {
        "status": "dismissed", "resolved_at": now_utc(), "resolved_by_user_id": current_user["user_id"],
    }})
    return {"dismissed": True}


@router.post("/core/access/password-reset/{user_id}", response_model=dict)
async def issue_password_reset_link(user_id: str, current_user: dict = Depends(require_reset_manager)):
    """Genera un enlace de un solo uso para que la persona cree una nueva contraseña."""
    if not ObjectId.is_valid(user_id):
        raise HTTPException(status_code=400, detail="user_id inválido")
    target = await db.users.find_one({"_id": ObjectId(user_id)})
    if not target:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    if not can_reset_target(current_user, {**target, "user_id": user_id}):
        raise HTTPException(status_code=403, detail="No puede restablecer la contraseña de esta cuenta")
    from access_invitations import issue_invitation
    now = now_utc()
    await db.access_invitations.update_many(
        {"user_id": user_id, "used_at": None, "revoked_at": None}, {"$set": {"revoked_at": now}},
    )
    token = await issue_invitation(db, user_id, target.get("person_id"), current_user["user_id"])
    await clear_login_lock(target.get("email"))
    await db.password_reset_requests.update_many({"user_id": user_id, "status": "open"}, {"$set": {
        "status": "link_sent", "resolved_at": now, "resolved_by_user_id": current_user["user_id"],
    }})
    return {
        "invitation_token": token, "email": target.get("email"),
        "name": target.get("nombre") or target.get("name"), "expires_hours": 72,
    }


async def ensure_indexes() -> None:
    await db.password_reset_requests.create_index("request_id", unique=True)
    await db.password_reset_requests.create_index([("status", 1), ("created_at", -1)])
    await db.password_reset_requests.create_index("user_id")
