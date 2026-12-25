"""Trabajo de precélula (B-002 ligado a una célula).

Entre una reunión de célula y la siguiente, cada integrante sale a su barrio, toca puertas e invita;
lo reporta en su B-002 personal marcando la célula. El líder y el colíder de esa célula y los líderes
de su grupo frontal (supervisión) lo esperan: les llega el aviso, lo pueden leer y ven en la célula
quién salió esta semana y quién no.
"""
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from server import db, get_current_user

router = APIRouter(prefix="/api/precell", tags=["precell"])
FORM = "B-002"


async def cell_overseers(cell_id: str) -> set:
    """Personas que esperan el trabajo de precélula de esa célula."""
    if not cell_id:
        return set()
    people = set(await db.cell_role_assignments.distinct("person_id", {"cell_id": cell_id, "active": True, "role": {"$in": ["cell_leader", "assistant"]}}))
    cell = await db.cells.find_one({"cell_id": cell_id}, {"_id": 0, "front_group_id": 1, "name": 1})
    group_id = (cell or {}).get("front_group_id")
    if group_id:
        group = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
        people |= {pid for pid in ((group or {}).get("primary_leader_person_id"), (group or {}).get("co_leader_person_id")) if pid}
        people |= set(await db.front_group_assignments.distinct("person_id", {"front_group_id": group_id, "active": True, "role": {"$in": ["leader", "co_leader"]}}))
    return people


async def can_read_precell(user: dict, doc: dict) -> bool:
    if doc.get("form_code") != FORM or doc.get("status") not in ("submitted", "reviewed", "returned"):
        return False
    cell_id = (doc.get("answers") or {}).get("celula")
    return bool(cell_id and user.get("person_id") and user["person_id"] in await cell_overseers(cell_id))


async def notify_overseers(doc: dict, author_name: str) -> None:
    cell_id = (doc.get("answers") or {}).get("celula")
    if not cell_id:
        return
    people = await cell_overseers(cell_id) - {doc.get("author_person_id")}
    if not people:
        return
    cell = await db.cells.find_one({"cell_id": cell_id}, {"_id": 0, "name": 1})
    answers = doc.get("answers") or {}
    bits = []
    if answers.get("dias_salida"):
        bits.append(f"salió {len(answers['dias_salida'])} día(s)")
    if answers.get("casas"):
        bits.append(f"tocó {answers['casas']} casas")
    if answers.get("contactos"):
        bits.append(f"{len(answers['contactos'])} contacto(s)")
    try:
        from portal_notifications import notify_persons
        await notify_persons(list(people), "precell_work", f"Trabajo de precélula · {(cell or {}).get('name') or 'tu célula'}",
                             f"{author_name or 'Alguien'} reportó su evangelismo de la semana" + (f": {', '.join(bits)}" if bits else ""),
                             link=f"/formularios/ver/{doc['submission_id']}", ref={"submission_id": doc["submission_id"], "cell_id": cell_id})
    except Exception:  # noqa: BLE001
        pass


def week_start(day: date) -> date:
    return day - timedelta(days=day.weekday())


@router.get("/cell/{cell_id}")
async def cell_week(cell_id: str, current_user: dict = Depends(get_current_user)):
    """Esta semana en la célula: quién salió a evangelizar (B-002 con esta célula) y quién todavía no."""
    from access_control import is_general_coordinator, is_global_pastoral_authority
    overseers = await cell_overseers(cell_id)
    if not (current_user.get("person_id") in overseers or is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo el líder, el colíder y la supervisión de la célula ven este resumen")
    start = week_start(date.today())
    since = datetime.combine(start - timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc)
    reports = await db.cap_form_submissions.find({"form_code": FORM, "status": {"$in": ["submitted", "reviewed"]}, "answers.celula": cell_id,
                                                  "submitted_at": {"$gte": since}}, {"_id": 0, "submission_id": 1, "author_person_id": 1, "author_name": 1, "answers": 1,
                                                                                    "submitted_at": 1}).to_list(300)
    members = set(await db.cell_memberships.distinct("person_id", {"cell_id": cell_id, "active": True}))
    # Solo se espera el trabajo de los que salen a trabajar: el líder, el colíder y los integrantes que el
    # líder marcó como «dispuestos a trabajar» (se van formando para líder). Los demás no salen como pendientes.
    workers = set(await db.cell_memberships.distinct("person_id", {"cell_id": cell_id, "active": True, "precell_worker": True}))
    staff = set(await db.cell_role_assignments.distinct("person_id", {"cell_id": cell_id, "active": True, "role": {"$in": ["cell_leader", "assistant"]}}))
    expected = (workers | staff) & (members | staff)
    reported = {}
    for r in reports:
        a = r.get("answers") or {}
        reported[r.get("author_person_id")] = {"submission_id": r["submission_id"], "name": r.get("author_name"), "days": a.get("dias_salida") or [],
                                               "houses": a.get("casas") or 0, "contacts": len(a.get("contactos") or []), "streets": a.get("calles") or ""}
    from bson import ObjectId
    everyone = members | staff | set(reported)
    oids = [ObjectId(p) for p in everyone if p and ObjectId.is_valid(p)]
    names = {str(d["_id"]): " ".join(filter(None, [d.get("nombre"), d.get("apellido")])) async for d in db.persons.find({"_id": {"$in": oids}}, {"nombre": 1, "apellido": 1})}
    rows = [{"person_id": pid, "name": names.get(pid) or (reported.get(pid) or {}).get("name") or "Persona", "reported": pid in reported,
             "staff": pid in staff, **(reported.get(pid) or {})}
            for pid in expected | set(reported) if pid]
    rows.sort(key=lambda r: (not r["reported"], r["name"]))
    others = sorted(({"person_id": pid, "name": names.get(pid) or "Persona"} for pid in members - expected - set(reported) if pid), key=lambda r: r["name"])
    workers_list = sorted(({"person_id": pid, "name": names.get(pid) or "Persona"} for pid in workers & members), key=lambda r: r["name"])
    return {"week_start": start.isoformat(), "rows": rows, "others": others, "workers": workers_list,
            "totals": {"reported": len(set(reported) & expected) + len(set(reported) - expected), "members": len(expected), "houses": sum(int(r.get("houses") or 0) for r in reported.values()),
                       "contacts": sum(r["contacts"] for r in reported.values())}}


class WorkerInput(BaseModel):
    person_id: str
    worker: bool
    agreed: bool = False  # el líder ya habló con la persona y ella aceptó ser obrero


@router.put("/cell/{cell_id}/worker")
async def set_worker(cell_id: str, payload: WorkerInput, current_user: dict = Depends(get_current_user)):
    """El líder, el colíder o la supervisión marcan a un integrante como «dispuesto a trabajar»:
    desde ahí se espera su trabajo de precélula (y se va formando para líder)."""
    from access_control import is_general_coordinator, is_global_pastoral_authority
    overseers = await cell_overseers(cell_id)
    if not (current_user.get("person_id") in overseers or is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo el líder, el colíder y la supervisión de la célula")
    if payload.worker and not payload.agreed:
        raise HTTPException(status_code=422, detail="Primero habla con la persona y confirma que aceptó ser obrero")
    result = await db.cell_memberships.update_many({"cell_id": cell_id, "person_id": payload.person_id, "active": True},
                                                   {"$set": {"precell_worker": payload.worker, "precell_worker_agreed": bool(payload.worker and payload.agreed), "precell_worker_by": current_user.get("nombre"),
                                                             "precell_worker_at": datetime.now(timezone.utc)}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Esa persona no está activa en esta célula")
    return {"ok": True}
