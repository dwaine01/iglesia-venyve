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


# ------------------------------------------------------------------ repartir los mentores de la iglesia entre los grupos
async def can_distribute(user: dict) -> bool:
    """La pastora, la coordinación general o la coordinadora de la Puerta 2 reparten los mentores."""
    from door2_cap import is_coordinator
    return await is_coordinator(user)


async def mentor_loads(people: list) -> dict:
    load: dict[str, int] = {}
    async for x in db.visitor_registrations.aggregate([{"$match": {"followup.assigned_person_id": {"$in": people}, "followup.status": {"$in": ["assigned", "in_progress"]}}},
                                                       {"$group": {"_id": "$followup.assigned_person_id", "n": {"$sum": 1}}}]):
        load[x["_id"]] = x["n"]
    return load


async def distribution_view() -> dict:
    """Cada grupo frontal con sus mentores: los que ya son de ese grupo (integrantes) y los que se le asignaron.
    Los mentores que no son de ningún grupo y no se han asignado quedan «por repartir»."""
    from front_group_visitor_duty import branch_groups, names_by_person
    groups = await branch_groups()
    gids = [g["id"] for g in groups]
    mentors = [p for p in await db.mentor_badges.distinct("person_id", {"active": True}) if p]
    assigned = {a["person_id"]: a["front_group_id"] async for a in db.mentor_group_assignments.find({"active": True, "person_id": {"$in": mentors}}, {"_id": 0})}
    member_of: dict[str, str] = {}
    async for a in db.front_group_assignments.find({"person_id": {"$in": mentors}, "front_group_id": {"$in": gids}, "active": True,
                                                    "role": {"$in": ["member", "leader", "co_leader"]}}, {"_id": 0, "person_id": 1, "front_group_id": 1}):
        member_of.setdefault(a["person_id"], a["front_group_id"])
    names = await names_by_person(mentors)
    load = await mentor_loads(mentors)
    by_group = {g: [] for g in gids}
    pending = []
    for pid in mentors:
        row = {"person_id": pid, "name": names.get(pid) or "Mentor", "open_visits": load.get(pid, 0)}
        if pid in assigned and assigned[pid] in by_group:
            by_group[assigned[pid]].append({**row, "source": "assigned"})
        elif pid in member_of:
            by_group[member_of[pid]].append({**row, "source": "member"})
        else:
            pending.append(row)
    return {"groups": [{"id": g["id"], "name": g["name"], "count": len(by_group[g["id"]]),
                        "mentors": sorted(by_group[g["id"]], key=lambda r: r["name"].lower())} for g in groups],
            "pending": sorted(pending, key=lambda r: r["name"].lower()), "total_mentors": len(mentors)}


@router.get("/distribution", response_model=dict)
async def distribution(current_user: dict = Depends(get_current_user)):
    if not await can_distribute(current_user):
        raise HTTPException(status_code=403, detail="Los mentores los reparte la pastora, la coordinación general o la Puerta 2")
    return await distribution_view()


class MentorPlace(BaseModel):
    group_id: Optional[str] = Field(default=None, max_length=80)   # None: queda por repartir


@router.put("/distribution/{person_id}", response_model=dict)
async def place_mentor(person_id: str, payload: MentorPlace, current_user: dict = Depends(get_current_user)):
    if not await can_distribute(current_user):
        raise HTTPException(status_code=403, detail="Los mentores los reparte la pastora, la coordinación general o la Puerta 2")
    if not await db.mentor_badges.find_one({"person_id": person_id, "active": True}, {"_id": 1}):
        raise HTTPException(status_code=422, detail="Esa persona no es mentor")
    from front_group_visitor_duty import now_utc
    await db.mentor_group_assignments.update_many({"person_id": person_id, "active": True}, {"$set": {"active": False, "ended_at": now_utc()}})
    if payload.group_id:
        if not await db.front_groups.find_one({"front_group_id": payload.group_id, "status": "active"}, {"_id": 1}):
            raise HTTPException(status_code=404, detail="Grupo frontal no encontrado")
        await db.mentor_group_assignments.insert_one({"person_id": person_id, "front_group_id": payload.group_id, "active": True,
                                                      "by_user_id": current_user.get("user_id"), "by_name": current_user.get("nombre"), "at": now_utc()})
    return await distribution_view()


@router.post("/distribution/even", response_model=dict)
async def distribute_evenly(current_user: dict = Depends(get_current_user)):
    """Reparte parejo los mentores que faltan: cada uno va al grupo que tiene menos mentores."""
    if not await can_distribute(current_user):
        raise HTTPException(status_code=403, detail="Los mentores los reparte la pastora, la coordinación general o la Puerta 2")
    from front_group_visitor_duty import now_utc
    view = await distribution_view()
    counts = {g["id"]: g["count"] for g in view["groups"]}
    if not counts:
        return view
    for m in sorted(view["pending"], key=lambda r: r["open_visits"]):
        gid = min(counts, key=lambda g: (counts[g], g))
        await db.mentor_group_assignments.insert_one({"person_id": m["person_id"], "front_group_id": gid, "active": True, "even": True,
                                                      "by_user_id": current_user.get("user_id"), "by_name": current_user.get("nombre"), "at": now_utc()})
        counts[gid] += 1
    return await distribution_view()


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
    given = [a["person_id"] async for a in db.mentor_group_assignments.find({"front_group_id": group_id, "active": True}, {"_id": 0, "person_id": 1})]
    given = [p for p in given if p not in people]
    gnames = await names_by_person(given)
    gload = await mentor_loads(given)
    assigned = sorted([{"person_id": p, "name": gnames.get(p) or "Mentor", "open_visits": gload.get(p, 0)} for p in given], key=lambda r: r["name"].lower())
    return {"items": items, "assigned": assigned, "mentors": sum(1 for i in items if i["is_mentor"]) + len(assigned)}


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
