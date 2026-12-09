"""Eliminar una célula.

- La pastora la elimina de una vez.
- La coordinación general solo la PIDE: queda «por eliminar» hasta que la pastora apruebe o rechace.
- Nadie más puede eliminar células.
Eliminar = de raíz: la célula y todo lo suyo (integrantes, funciones, reuniones, asistencias,
seguimientos, necesidades, historial) se borran de la base. Sus personas quedan libres para otra
célula. Solo queda un registro en «Historial de borrados» (quién, cuándo, por qué y qué se borró),
como en el resto de la plataforma, para que nunca sea un borrado sin rastro.
"""
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/cell-deletion", tags=["cell-deletion"])


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


class DeleteInput(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class DecisionInput(BaseModel):
    approve: bool
    note: Optional[str] = Field(default=None, max_length=500)


async def pastoral_user_ids() -> list[str]:
    users = await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "rol": 1, "role": 1, "access_level": 1}).to_list(5000)
    return [str(u["_id"]) for u in users if is_global_pastoral_authority(u)]


async def load_cell(cell_id: str) -> dict:
    cell = await db.cells.find_one({"cell_id": cell_id}, {"_id": 0})
    if not cell:
        raise HTTPException(status_code=404, detail="Célula no encontrada")
    return cell


# Colecciones con datos de la célula (por cell_id) que se borran con ella.
CELL_COLLECTIONS = ("cell_memberships", "cell_role_assignments", "cell_followups", "cell_needs", "cell_health_snapshots", "cell_timeline",
                    "cell_front_group_links", "cell_assignment_events", "cell_multiplication_reviews")


async def purge(cell: dict, actor: dict, reason: str, requested_by: Optional[dict] = None) -> dict:
    cell_id = cell["cell_id"]
    counts = {}
    meeting_ids = await db.cell_meetings.distinct("meeting_id", {"cell_id": cell_id})
    if meeting_ids:
        counts["cell_meeting_attendance"] = (await db.cell_meeting_attendance.delete_many({"meeting_id": {"$in": meeting_ids}})).deleted_count
    counts["cell_meetings"] = (await db.cell_meetings.delete_many({"cell_id": cell_id})).deleted_count
    for name in CELL_COLLECTIONS:
        counts[name] = (await getattr(db, name).delete_many({"cell_id": cell_id})).deleted_count
    await db.cells.delete_one({"cell_id": cell_id})
    try:
        from uuid import uuid4
        snapshot = {k: (v.isoformat() if hasattr(v, "isoformat") else v) for k, v in cell.items() if k not in ("deletion_request",)}
        await db.admin_deletions.insert_one({"_id": str(uuid4()), "collection": "cells", "target_id": cell_id, "reason": reason,
                                             "detail": {"cell": snapshot, "borrado": counts, "pedido_por": requested_by},
                                             "actor_user_id": actor.get("user_id"), "actor_person_id": actor.get("person_id"), "deleted_at": now_utc()})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo guardar el registro del borrado de la célula")
    return {"status": "deleted", "message": f"La célula «{cell.get('name')}» se eliminó por completo."}


async def do_delete(cell: dict, actor: dict, reason: str, requested_by: Optional[dict] = None) -> dict:
    return await purge(cell, actor, reason, requested_by)


async def purge_soft_deleted() -> int:
    """Las células que quedaron solo «marcadas» como eliminadas se borran de raíz (una vez, al arrancar)."""
    n = 0
    async for cell in db.cells.find({"deleted": True}, {"_id": 0}):
        await purge(cell, {"user_id": cell.get("deleted_by_user_id"), "nombre": cell.get("deleted_by_name")}, cell.get("deletion_reason") or "Eliminada", cell.get("deletion_requested_by"))
        n += 1
    return n


@router.post("/{cell_id}", response_model=dict)
async def delete_cell(cell_id: str, payload: DeleteInput, current_user: dict = Depends(get_current_user)):
    cell = await load_cell(cell_id)
    if is_global_pastoral_authority(current_user):
        return await do_delete(cell, current_user, payload.reason.strip())
    if not is_general_coordinator(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora puede eliminar una célula; la coordinación general puede pedirlo")
    request = {"by_user_id": current_user["user_id"], "by_name": current_user.get("nombre"), "at": now_utc(), "reason": payload.reason.strip()}
    await db.cells.update_one({"cell_id": cell_id}, {"$set": {"deletion_request": request, "updated_at": now_utc()}})
    try:
        from portal_notifications import notify_users
        await notify_users(await pastoral_user_ids(), "cell_deletion_request", "Piden eliminar una célula",
                           f"{current_user.get('nombre') or 'La coordinación'} pide eliminar «{cell.get('name')}»: {payload.reason.strip()[:120]}",
                           f"/celulas/{cell_id}", {"cell_id": cell_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar a la pastora")
    return {"status": "requested", "message": "Listo. La célula queda «por eliminar» hasta que la pastora lo apruebe."}


@router.post("/{cell_id}/decision", response_model=dict)
async def decide(cell_id: str, payload: DecisionInput, current_user: dict = Depends(get_current_user)):
    if not is_global_pastoral_authority(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora aprueba eliminar una célula")
    cell = await load_cell(cell_id)
    req = cell.get("deletion_request")
    if not req:
        raise HTTPException(status_code=409, detail="Esta célula no tiene una solicitud para eliminarla")
    try:
        from portal_notifications import notify_users
        await notify_users([req["by_user_id"]], "cell_deletion_decision", "Célula eliminada" if payload.approve else "No se eliminó la célula",
                           f"«{cell.get('name')}»" + (f": {payload.note}" if payload.note else ""), "/celulas/lista", {"cell_id": cell_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar la decisión")
    if payload.approve:
        return await do_delete(cell, current_user, req.get("reason") or "Aprobado por la pastora", requested_by={k: req.get(k) for k in ("by_user_id", "by_name")})
    await db.cells.update_one({"cell_id": cell_id}, {"$set": {"deletion_request": None, "deletion_rejected": {"by_user_id": current_user["user_id"], "at": now_utc(), "note": payload.note}, "updated_at": now_utc()}})
    return {"status": "kept", "message": "La célula se queda. Se avisó a quien lo pidió."}


@router.get("/{cell_id}", response_model=dict)
async def deletion_state(cell_id: str, current_user: dict = Depends(get_current_user)):
    """Qué botón ver: la pastora elimina o aprueba; la coordinación pide; los demás no ven nada."""
    cell = await db.cells.find_one({"cell_id": cell_id}, {"_id": 0, "cell_id": 1, "deletion_request": 1, "deleted": 1})
    if cell is None:
        raise HTTPException(status_code=404, detail="Célula no encontrada")
    req = cell.get("deletion_request")
    pastoral = is_global_pastoral_authority(current_user)
    return {"can_delete": pastoral, "can_request": (not pastoral) and is_general_coordinator(current_user), "can_decide": pastoral and bool(req),
            "deleted": bool(cell.get("deleted")),
            "request": {"by_name": req.get("by_name"), "reason": req.get("reason"), "at": req["at"].isoformat() if hasattr(req.get("at"), "isoformat") else req.get("at")} if req else None}
