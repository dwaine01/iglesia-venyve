"""Ministerio de Parejas: todas las parejas (relación «Cónyuge» en Persona 360) en un solo lugar.

- Una pareja existe cuando dos fichas están unidas como cónyuges (Familia en la ficha, o aquí con «Unir pareja»).
- «Por unir»: visitantes que dijeron estar casados y dieron el nombre del cónyuge, pero todavía no están unidos.
- Ven la lista: pastora, coordinación general y quien dirige un ministerio de Parejas/Matrimonios.
- Unen parejas: pastora y coordinación general (y el líder del ministerio de Parejas).
"""
import re
import unicodedata
from datetime import datetime, timezone
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/couples", tags=["couples"])
COUPLES_MINISTRY = re.compile(r"pareja|matrimon", re.I)
LEADERSHIP_NAMES = {"director/a", "líder", "coordinador/a"}


def plain(value: str) -> str:
    text = unicodedata.normalize("NFD", (value or "").lower())
    return " ".join("".join(ch for ch in text if unicodedata.category(ch) != "Mn").split())


def full_name(doc: dict) -> str:
    return " ".join(filter(None, [doc.get("nombre"), doc.get("apellido")])) or "Persona"


async def leads_couples_ministry(user: dict) -> bool:
    person_id = user.get("person_id")
    if not person_id:
        return False
    ministry_ids = [m["_id"] async for m in db.ministry_catalog.find({"activo": {"$ne": False}}, {"nombre": 1}) if COUPLES_MINISTRY.search(m.get("nombre") or "")]
    if not ministry_ids:
        return False
    role_ids = [r["_id"] async for r in db.ministry_roles.find({}, {"nombre": 1}) if (r.get("nombre") or "").strip().lower() in LEADERSHIP_NAMES]
    return bool(await db.ministry_assignments.find_one({"person_id": person_id, "ministry_id": {"$in": ministry_ids}, "role_id": {"$in": role_ids}, "activo": {"$ne": False}}, {"_id": 1}))


async def require_viewer(user: dict) -> None:
    if is_global_pastoral_authority(user) or is_general_coordinator(user) or await leads_couples_ministry(user):
        return
    raise HTTPException(status_code=403, detail="Solo la pastora, la coordinación general o quien dirige el ministerio de Parejas ve esta lista")


async def people_by_id(ids: set) -> dict:
    oids = [ObjectId(pid) for pid in ids if ObjectId.is_valid(pid)]
    out = {}
    async for doc in db.persons.find({"_id": {"$in": oids}, "is_archived": {"$ne": True}}, {"nombre": 1, "apellido": 1, "person_number": 1, "fecha_nacimiento": 1}):
        out[str(doc["_id"])] = doc
    phones = {}
    async for c in db.person_contacts.find({"person_id": {"$in": list(out)}, "tipo": "telefono"}, {"_id": 0, "person_id": 1, "valor": 1, "es_principal": 1}):
        if c["person_id"] not in phones or c.get("es_principal"):
            phones[c["person_id"]] = c.get("valor")
    cells = {}
    async for m in db.cell_memberships.find({"person_id": {"$in": list(out)}, "active": True}, {"_id": 0, "person_id": 1, "cell_id": 1}):
        cells[m["person_id"]] = m.get("cell_id")
    cell_names = {}
    if cells:
        async for c in db.cells.find({"cell_id": {"$in": list(set(cells.values()))}}, {"_id": 0, "cell_id": 1, "name": 1, "nombre": 1}):
            cell_names[c["cell_id"]] = c.get("name") or c.get("nombre")
    return {pid: {"person_id": pid, "name": full_name(doc), "person_number": doc.get("person_number"), "phone": phones.get(pid),
                  "cell": cell_names.get(cells.get(pid))} for pid, doc in out.items()}


@router.get("/access")
async def couples_access(current_user: dict = Depends(get_current_user)):
    """Para el menú: ¿esta cuenta dirige el ministerio de Parejas (o es pastora/coordinación)?"""
    leads = await leads_couples_ministry(current_user)
    return {"can_view": leads or is_global_pastoral_authority(current_user) or is_general_coordinator(current_user), "leads_ministry": leads}


@router.get("")
async def list_couples(current_user: dict = Depends(get_current_user)):
    await require_viewer(current_user)
    rels = await db.person_relationships.find({"relation_type": "spouse_of"}, {"_id": 1, "person_a_id": 1, "person_b_id": 1, "created_at": 1}).to_list(5000)
    people = await people_by_id({r["person_a_id"] for r in rels} | {r["person_b_id"] for r in rels})
    couples = []
    for r in rels:
        a, b = people.get(r["person_a_id"]), people.get(r["person_b_id"])
        if a and b:
            couples.append({"relationship_id": r["_id"], "people": [a, b], "since": r.get("created_at").isoformat() if isinstance(r.get("created_at"), datetime) else r.get("created_at")})
    couples.sort(key=lambda c: plain(c["people"][0]["name"]))
    in_couple = {p["person_id"] for c in couples for p in c["people"]}

    # «Por unir»: dijo en su registro que está casado(a) y dio el nombre del cónyuge.
    pending, seen = [], set()
    async for reg in db.visitor_registrations.find({"household.marital_status": "married", "household.spouse_name": {"$nin": [None, ""]}, "person_id": {"$nin": [None, ""]}},
                                                   {"_id": 0, "person_id": 1, "household.spouse_name": 1}).sort("created_at", -1).limit(1000):
        pid = reg["person_id"]
        if pid in in_couple or pid in seen:
            continue
        seen.add(pid)
        spouse_name = reg["household"]["spouse_name"].strip()
        words = [w for w in plain(spouse_name).split() if len(w) > 1]
        suggestion = None
        if words:
            async for doc in db.persons.find({"is_archived": {"$ne": True}, "nombre": {"$regex": f"^{re.escape(spouse_name.split()[0])}", "$options": "i"}}, {"nombre": 1, "apellido": 1}).limit(30):
                if str(doc["_id"]) != pid and all(w in plain(full_name(doc)) for w in words):
                    suggestion = str(doc["_id"])
                    break
        pending.append({"person_id": pid, "spouse_name": spouse_name, "suggested_person_id": suggestion})
    pending_people = await people_by_id({p["person_id"] for p in pending} | {p["suggested_person_id"] for p in pending if p["suggested_person_id"]})
    pending = [{**p, "person": pending_people[p["person_id"]], "suggested": pending_people.get(p["suggested_person_id"])} for p in pending if p["person_id"] in pending_people]
    return {"couples": couples, "pending": pending[:200], "can_link": True}


class LinkInput(BaseModel):
    person_a_id: str = Field(min_length=6)
    person_b_id: str = Field(min_length=6)


@router.post("/link")
async def link_couple(payload: LinkInput, current_user: dict = Depends(get_current_user)):
    """Une a dos personas como pareja (cónyuges). Si ya tenían otra relación anotada, se corrige a «Cónyuge»."""
    await require_viewer(current_user)
    a, b = payload.person_a_id, payload.person_b_id
    if a == b:
        raise HTTPException(status_code=400, detail="Escoge dos personas distintas")
    people = await people_by_id({a, b})
    if len(people) < 2:
        raise HTTPException(status_code=404, detail="No se encontró una de las dos fichas")
    for pid in (a, b):
        other = await db.person_relationships.find_one({"relation_type": "spouse_of", "$or": [{"person_a_id": pid}, {"person_b_id": pid}],
                                                        "pair_key": {"$ne": ":".join(sorted([a, b]))}}, {"_id": 0, "person_a_id": 1, "person_b_id": 1})
        if other:
            partner = other["person_b_id"] if other["person_a_id"] == pid else other["person_a_id"]
            partner_doc = (await people_by_id({partner})).get(partner)
            raise HTTPException(status_code=409, detail=f"{people[pid]['name']} ya está unido(a) como pareja de {partner_doc['name'] if partner_doc else 'otra persona'}")
    now = datetime.now(timezone.utc)
    pair_key = ":".join(sorted([a, b]))
    existing = await db.person_relationships.find_one({"pair_key": pair_key})
    if existing:
        await db.person_relationships.update_one({"_id": existing["_id"]}, {"$set": {"relation_type": "spouse_of", "updated_at": now}})
    else:
        await db.person_relationships.insert_one({"_id": str(uuid4()), "pair_key": pair_key, "person_a_id": a, "person_b_id": b, "relation_type": "spouse_of",
                                                  "created_by": current_user["user_id"], "created_at": now, "source": "ministerio_parejas"})
    return {"ok": True, "names": [people[a]["name"], people[b]["name"]]}


@router.delete("/{relationship_id}")
async def unlink_couple(relationship_id: str, current_user: dict = Depends(get_current_user)):
    """Deshace una unión hecha por error (no borra ninguna ficha)."""
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación general puede separar una pareja de la lista")
    result = await db.person_relationships.delete_one({"_id": relationship_id, "relation_type": "spouse_of"})
    if not result.deleted_count:
        raise HTTPException(status_code=404, detail="Pareja no encontrada")
    return {"ok": True}


# ------------------------------------------------------------------ pareja líder del ministerio
async def couples_ministry(create: bool, user: dict | None = None) -> dict | None:
    async for m in db.ministry_catalog.find({"activo": {"$ne": False}}):
        if COUPLES_MINISTRY.search(m.get("nombre") or ""):
            return m
    if not create:
        return None
    now = datetime.now(timezone.utc)
    doc = {"_id": str(uuid4()), "nombre": "Ministerio de Parejas", "normalized_name": "ministerio de parejas", "descripcion": "Acompaña a los matrimonios y parejas de la iglesia",
           "suggested_age_groups": [], "activo": True, "created_by": (user or {}).get("user_id"), "created_at": now, "updated_at": now}
    await db.ministry_catalog.insert_one(doc)
    return doc


async def leader_role() -> dict:
    async for r in db.ministry_roles.find({"activo": {"$ne": False}, "ministry_id": None}):
        if (r.get("nombre") or "").strip().lower() == "líder":
            return r
    doc = {"_id": str(uuid4()), "nombre": "Líder", "normalized_name": "líder", "ministry_id": None, "activo": True, "created_at": datetime.now(timezone.utc)}
    await db.ministry_roles.insert_one(doc)
    return doc


async def current_leaders(ministry: dict | None) -> list[dict]:
    if not ministry:
        return []
    role_ids = [r["_id"] async for r in db.ministry_roles.find({}, {"nombre": 1}) if (r.get("nombre") or "").strip().lower() in LEADERSHIP_NAMES]
    ids = {a["person_id"] async for a in db.ministry_assignments.find({"ministry_id": ministry["_id"], "role_id": {"$in": role_ids}, "activo": {"$ne": False}}, {"_id": 0, "person_id": 1})}
    return list((await people_by_id(ids)).values())


@router.get("/leaders")
async def get_leaders(current_user: dict = Depends(get_current_user)):
    await require_viewer(current_user)
    ministry = await couples_ministry(False)
    return {"ministry": {"ministry_id": ministry["_id"], "nombre": ministry["nombre"]} if ministry else None, "leaders": await current_leaders(ministry)}


class LeadersInput(BaseModel):
    person_ids: list[str] = Field(min_length=1, max_length=2)


@router.put("/leaders")
async def set_leaders(payload: LeadersInput, current_user: dict = Depends(get_current_user)):
    """La pastora (o coordinación) elige la pareja líder. Si el ministerio no existe, se crea. A los
    elegidos les llega un aviso y el botón «Ministerio de Parejas» en su menú."""
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación general elige la pareja líder")
    people = await people_by_id(set(payload.person_ids))
    if len(people) != len(set(payload.person_ids)):
        raise HTTPException(status_code=404, detail="No se encontró una de las fichas")
    ministry = await couples_ministry(True, current_user)
    role = await leader_role()
    role_ids = [r["_id"] async for r in db.ministry_roles.find({}, {"nombre": 1}) if (r.get("nombre") or "").strip().lower() in LEADERSHIP_NAMES]
    now = datetime.now(timezone.utc)
    # Los líderes anteriores que no siguen dejan de serlo (la asignación queda inactiva, no se borra).
    await db.ministry_assignments.update_many({"ministry_id": ministry["_id"], "role_id": {"$in": role_ids}, "activo": {"$ne": False}, "person_id": {"$nin": payload.person_ids}},
                                              {"$set": {"activo": False, "fecha_fin": now.date().isoformat(), "updated_at": now}})
    new_ids = []
    for pid in payload.person_ids:
        if not await db.ministry_assignments.find_one({"ministry_id": ministry["_id"], "person_id": pid, "role_id": {"$in": role_ids}, "activo": {"$ne": False}}, {"_id": 1}):
            await db.ministry_assignments.insert_one({"_id": str(uuid4()), "person_id": pid, "ministry_id": ministry["_id"], "role_id": role["_id"], "activo": True,
                                                      "fecha_inicio": now.date().isoformat(), "fecha_fin": None, "registered_by": current_user["user_id"], "version": 1,
                                                      "created_at": now, "updated_at": now})
            new_ids.append(pid)
    if new_ids:
        try:
            from portal_notifications import notify_persons
            names = " y ".join(people[pid]["name"] for pid in payload.person_ids)
            await notify_persons(new_ids, "ministry_leader_assigned", "Te eligieron para dirigir el Ministerio de Parejas",
                                 f"La pastora eligió a {names} como pareja líder del Ministerio de Parejas. Ya tienes el botón «Ministerio de Parejas» en tu menú.",
                                 link="/parejas", ref={"ministry_id": ministry["_id"]})
        except Exception:  # noqa: BLE001
            pass
    return {"ok": True, "leaders": await current_leaders(ministry), "notified": len(new_ids)}
