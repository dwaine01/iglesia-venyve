"""Eliminar una célula.

- La pastora la elimina de una vez.
- La coordinación general solo la PIDE: queda «por eliminar» hasta que la pastora apruebe o rechace.
- Nadie más puede eliminar células.
Eliminar = la célula se cierra y se marca eliminada (no se borra de la base: queda el historial y se
puede revisar). Sus integrantes y funciones terminan con el motivo «Célula eliminada», y así esas
personas quedan libres para entrar a otra célula. Desaparece de las listas, del árbol y de Mi iglesia.
"""
import logging
from datetime import date, datetime, timezone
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
    cell = await db.cells.find_one({"cell_id": cell_id, "deleted": {"$ne": True}}, {"_id": 0})
    if not cell:
        raise HTTPException(status_code=404, detail="Célula no encontrada")
    return cell


async def do_delete(cell: dict, actor: dict, reason: str, requested_by: Optional[dict] = None) -> dict:
    now, today = now_utc(), date.today().isoformat()
    await db.cells.update_one({"cell_id": cell["cell_id"]}, {"$set": {
        "status": "closed", "deleted": True, "deleted_at": now, "deleted_by_user_id": actor["user_id"], "deleted_by_name": actor.get("nombre"),
        "deletion_reason": reason, "deletion_requested_by": requested_by, "deletion_request": None, "updated_at": now}})
    await db.cell_memberships.update_many({"cell_id": cell["cell_id"], "active": True},
                                          {"$set": {"active": False, "left_at": today, "exit_reason": "Célula eliminada", "updated_at": now}})
    await db.cell_role_assignments.update_many({"cell_id": cell["cell_id"], "active": True}, {"$set": {"active": False, "ended_at": now, "end_reason": "Célula eliminada"}})
    try:
        from cellular_engine import record_cell_event
        await record_cell_event(db, cell["cell_id"], actor["user_id"], "cell_deleted", "Célula eliminada", reason)
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo registrar el evento de la célula eliminada")
    return {"status": "deleted", "message": f"La célula «{cell.get('name')}» fue eliminada."}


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
