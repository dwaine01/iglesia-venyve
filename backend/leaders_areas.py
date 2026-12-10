"""«¿Cómo van mis líderes?» más allá de los grupos frontales: ministerios y departamentos.

Lee a los responsables de donde ya viven (no crea otra fuente):
  - Departamentos de «Equipo y Responsables» (team_areas / team_assignments): Dirección (copastor),
    Finanzas, Librería, Educación, Operación y las áreas nuevas que se creen.
  - Consolidación: líderes designados (consolidation_lead_designations) + supervisores del equipo.
  - Ministerios (ministry_catalog / ministry_assignments): el director/líder/coordinador de cada uno.
La salud de cada área sale del avance de sus líderes (el mismo de «¿Cómo voy?»). La pastora no se evalúa.
"""
import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/leaders", tags=["leaders"])

LEADERSHIP_NAMES = {"director/a", "líder", "lider", "coordinador/a", "director", "directora", "coordinador", "coordinadora"}
SKIP_AREAS = {"grupos_frontales", "ministerios"}  # grupos: ya están en el árbol; ministerios: uno por uno abajo
AREA_LINKS = {"direccion": "/liderazgo", "finanzas": "/finanzas", "consolidacion": "/procesos/consolidacion", "libreria": "/libreria",
              "educacion": "/formacion", "operacion": "/operaciones"}


def area_health(leaders: list[dict]) -> tuple[str, Optional[float]]:
    if not leaders:
        return "red", None  # sin responsable asignado (falta la estructura, como una Puerta sin encargado)
    values = [x["overall"] for x in leaders if x.get("overall") is not None and x.get("color") not in ("none", "pending")]
    if not values:
        return "none", None
    avg = round(sum(values) / len(values), 1)
    reds = sum(1 for x in leaders if x.get("color") == "red")
    if avg < 70 or reds * 3 >= len(leaders):
        return "red", avg
    if avg < 80 or reds:
        return "yellow", avg
    return "green", avg


@router.get("/areas", response_model=dict)
async def leader_areas(current_user: dict = Depends(get_current_user)):
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Esto lo ven la pastora y la coordinación general")
    from accountability import church_progress, person_state
    from cap_forms_schedule import pastoral_person_ids, person_names
    progress = (await church_progress())["people"]
    pastoral = await pastoral_person_ids()
    raw: list[dict] = []  # {key, kind, name, link, holders: [(person_id, role)], members, order}

    try:
        areas = await db.team_areas.find({"active": {"$ne": False}}, {"_id": 0}).sort("order", 1).to_list(100)
        roles = {r["role_id"]: r for r in await db.team_roles.find({"active": {"$ne": False}}, {"_id": 0, "role_id": 1, "name": 1, "area_id": 1, "kind": 1}).to_list(1000)}
        assignments = await db.team_assignments.find({"active": True, "is_test": {"$ne": True}}, {"_id": 0, "role_id": 1, "person_id": 1}).to_list(5000)
        for area in areas:
            if area["area_id"] in SKIP_AREAS:
                continue
            holders = [(a["person_id"], roles[a["role_id"]]["name"]) for a in assignments
                       if a.get("person_id") and a.get("role_id") in roles and roles[a["role_id"]]["area_id"] == area["area_id"]]
            extra = None
            if area["area_id"] == "consolidacion":
                async for d in db.consolidation_lead_designations.find({"active": True}, {"_id": 0, "person_id": 1}):
                    holders.append((d.get("person_id"), "Líder de Consolidación"))
                extra = f"{await db.mentor_badges.count_documents({'active': True})} mentores activos"
            if area["area_id"] == "direccion":
                async for u in db.users.find({"is_active": {"$ne": False}, "person_id": {"$ne": None}}, {"_id": 0, "person_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1, "is_general_coordinator": 1}):
                    if is_general_coordinator(u) and not is_global_pastoral_authority(u):
                        holders.append((u["person_id"], "Coordinación general"))
            raw.append({"key": f"team:{area['area_id']}", "kind": "department", "name": area["name"], "link": AREA_LINKS.get(area["area_id"], "/liderazgo"),
                        "holders": holders, "extra": extra})
    except Exception:  # noqa: BLE001
        logger.exception("Líderes: departamentos")

    try:
        ministries = await db.ministry_catalog.find({"activo": {"$ne": False}}).sort("nombre", 1).to_list(500)
        ids = [m["_id"] for m in ministries]
        mroles = {r["_id"]: r for r in await db.ministry_roles.find({}, {"_id": 1, "nombre": 1, "normalized_name": 1}).to_list(2000)}
        members: dict = {}
        holders_by: dict = {}
        async for a in db.ministry_assignments.find({"ministry_id": {"$in": ids}, "activo": True}, {"ministry_id": 1, "role_id": 1, "person_id": 1}):
            members[a["ministry_id"]] = members.get(a["ministry_id"], 0) + 1
            role = mroles.get(a.get("role_id")) or {}
            if (role.get("normalized_name") or (role.get("nombre") or "").strip().lower()) in LEADERSHIP_NAMES:
                holders_by.setdefault(a["ministry_id"], []).append((a.get("person_id"), role.get("nombre") or "Líder"))
        for m in ministries:
            raw.append({"key": f"ministry:{m['_id']}", "kind": "ministry", "name": m.get("nombre") or "Ministerio", "link": f"/ministerios/{m['_id']}",
                        "holders": holders_by.get(m["_id"], []), "extra": f"{members.get(m['_id'], 0)} integrantes"})
    except Exception:  # noqa: BLE001
        logger.exception("Líderes: ministerios")

    names = await person_names({pid for r in raw for pid, _ in r["holders"] if pid})
    out = []
    for r in raw:
        seen: set = set()
        leaders = []
        for pid, role in r["holders"]:
            if not pid or pid in seen or pid in pastoral:
                continue
            seen.add(pid)
            p = progress.get(pid) or {}
            state = person_state(progress.get(pid))
            leaders.append({"person_id": pid, "name": names.get(pid) or "Persona", "role": role,
                            "overall": p.get("overall"), "band": p.get("band"), "color": state})
        leaders.sort(key=lambda x: ({"red": 0, "yellow": 1, "pending": 2, "green": 3}.get(x["color"], 4), x["name"]))
        health, avg = area_health(leaders)
        out.append({"key": r["key"], "kind": r["kind"], "name": r["name"], "link": r["link"], "leaders": leaders, "overall": avg, "health": health,
                    "note": "Sin responsable asignado" if not leaders else None, "extra": r["extra"]})
    order = {"red": 0, "yellow": 1, "none": 2, "green": 3}
    departments = [a for a in out if a["kind"] == "department"]
    ministries_out = sorted([a for a in out if a["kind"] == "ministry"], key=lambda a: (order[a["health"]], a["name"]))
    return {"departments": departments, "ministries": ministries_out}
