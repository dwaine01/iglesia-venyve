"""Mentores de cada grupo frontal.

El líder y el colíder de un grupo frontal ven quiénes de su grupo son mentores y pueden
activar (o quitar) la insignia de Mentor a sus propios integrantes. La pastora y la
coordinación general lo pueden hacer en cualquier grupo. Al quitarla se aplica la misma
regla de siempre: si la persona tiene visitas o discípulos a su cargo, primero se entregan.
"""
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/front-group-mentors", tags=["front-group-mentors"])


async def can_manage(group_id: str, user: dict) -> bool:
    if is_global_pastoral_authority(user) or is_general_coordinator(user):
        return True
    me = user.get("person_id")
    return bool(me and await db.front_group_assignments.find_one(
        {"front_group_id": group_id, "person_id": me, "role": {"$in": ["leader", "co_leader"]}, "active": True}, {"_id": 1}))


@router.get("/{group_id}", response_model=dict)
async def group_mentors(group_id: str, current_user: dict = Depends(get_current_user)):
    if not await can_manage(group_id, current_user):
        raise HTTPException(status_code=403, detail="Solo el líder o el colíder del grupo")
    from front_group_visitor_duty import names_by_person
    people = await db.front_group_assignments.distinct("person_id", {"front_group_id": group_id, "active": True})
    people = [p for p in people if p]
    mentors = set(await db.mentor_badges.distinct("person_id", {"person_id": {"$in": people}, "active": True}))
    accounts = set(await db.users.distinct("person_id", {"person_id": {"$in": people}, "is_active": {"$ne": False}}))
    names = await names_by_person(people)
    load: dict[str, int] = {}
    async for x in db.visitor_registrations.aggregate([{"$match": {"followup.assigned_person_id": {"$in": people}, "followup.status": {"$in": ["assigned", "in_progress"]}}},
                                                       {"$group": {"_id": "$followup.assigned_person_id", "n": {"$sum": 1}}}]):
        load[x["_id"]] = x["n"]
    items = [{"person_id": p, "name": names.get(p) or "Persona", "is_mentor": p in mentors, "has_account": p in accounts, "open_visits": load.get(p, 0)} for p in people]
    items.sort(key=lambda i: (not i["is_mentor"], i["name"].lower()))
    return {"items": items, "mentors": sum(1 for i in items if i["is_mentor"])}


class MentorToggle(BaseModel):
    active: bool
    reassign_to_person_id: Optional[str] = Field(default=None, max_length=80)


@router.put("/{group_id}/{person_id}", response_model=dict)
async def toggle_mentor(group_id: str, person_id: str, payload: MentorToggle, current_user: dict = Depends(get_current_user)):
    if not await can_manage(group_id, current_user):
        raise HTTPException(status_code=403, detail="Solo el líder o el colíder del grupo")
    if not await db.front_group_assignments.find_one({"front_group_id": group_id, "person_id": person_id, "active": True}, {"_id": 1}):
        raise HTTPException(status_code=422, detail="Esa persona no está en este grupo frontal")
    from mentorship import MentorBadgeInput, set_mentor_badge
    group = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0, "name": 1})
    note = f"Activado por el grupo frontal {(group or {}).get('name') or ''}".strip() if payload.active else f"Quitado por el grupo frontal {(group or {}).get('name') or ''}".strip()
    return await set_mentor_badge(person_id, MentorBadgeInput(active=payload.active, note=note, reassign_to_person_id=payload.reassign_to_person_id), current_user)
