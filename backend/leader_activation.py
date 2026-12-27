"""«Activar líderes»: todos los líderes de la iglesia y si ya tienen su cuenta.

Junta a los líderes de donde ya viven: grupos frontales (líder y colíder), células (líder y anfitrión),
9 Puertas (encargado, líder y asistente), ministerios (director/líder/coordinador), departamentos de
«Equipo y Responsables», líderes de Consolidación y mentores con insignia. La pastora no aparece.

Estado de cada uno:
  - «activo»: ya entró y puso su contraseña.
  - «invitado»: tiene cuenta pero todavía no entra (hay un enlace vigente).
  - «vencido»: tiene cuenta, no ha entrado y su enlace venció → enviar uno nuevo.
  - «inactivo»: su cuenta está desactivada → reactivarla.
  - «sin cuenta»: hay que crearle el acceso (con su correo).
Crear la cuenta usa el flujo normal (POST /api/core/governance/users con nivel «lider» o mentor) y el
enlace nuevo usa POST /api/core/access/password-reset/{user_id}; este módulo solo arma la lista.
Las cuentas nuevas solo ven lo suyo; los privilegios se dan uno por uno en Gestión de accesos.
"""
import logging
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends

from password_recovery import require_reset_manager
from server import db

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/core/access", tags=["leader-activation"])

STATUS_ORDER = {"none": 0, "expired": 1, "inactive": 2, "invited": 3, "active": 4}


def aware(v):
    if isinstance(v, datetime) and v.tzinfo is None:
        return v.replace(tzinfo=timezone.utc)
    return v


async def collect_leaders() -> dict[str, list[str]]:
    """person_id -> funciones (texto) de cada líder."""
    roles: dict[str, list[str]] = {}

    def add(pid, role):
        if pid and role not in roles.setdefault(pid, []):
            roles[pid].append(role)

    groups = {g["front_group_id"]: g async for g in db.front_groups.find({"status": {"$ne": "archived"}}, {"_id": 0, "front_group_id": 1, "name": 1, "primary_leader_person_id": 1, "co_leader_person_id": 1})}
    for g in groups.values():
        add(g.get("primary_leader_person_id"), f"Líder de grupo frontal · {g.get('name') or ''}".strip(" ·"))
        add(g.get("co_leader_person_id"), f"Colíder de grupo frontal · {g.get('name') or ''}".strip(" ·"))
    async for a in db.front_group_assignments.find({"active": True, "role": {"$in": ["leader", "co_leader"]}}, {"_id": 0, "person_id": 1, "role": 1, "front_group_id": 1}):
        name = (groups.get(a.get("front_group_id")) or {}).get("name") or ""
        add(a.get("person_id"), f"{'Líder' if a['role'] == 'leader' else 'Colíder'} de grupo frontal · {name}".strip(" ·"))
    cells = {c["cell_id"]: c.get("name") async for c in db.cells.find({"status": {"$in": ["planned", "active", "paused"]}}, {"_id": 0, "cell_id": 1, "name": 1})}
    async for a in db.cell_role_assignments.find({"active": True, "role": {"$in": ["cell_leader", "host", "assistant"]}, "cell_id": {"$in": list(cells)}}, {"_id": 0, "person_id": 1, "role": 1, "cell_id": 1}):
        label = {"cell_leader": "Líder de célula", "host": "Anfitrión de célula", "assistant": "Asistente de célula"}[a["role"]]
        add(a.get("person_id"), f"{label} · {cells.get(a.get('cell_id')) or ''}".strip(" ·"))
    doors = {d["door_key"]: d async for d in db.door_catalog.find({}, {"_id": 0, "door_key": 1, "number": 1, "name": 1})}
    async for a in db.door_assignments.find({"active": True, "role": {"$in": ["supervisor", "door_leader", "assistant"]}}, {"_id": 0, "person_id": 1, "role": 1, "door_key": 1}):
        d = doors.get(a.get("door_key")) or {}
        label = {"supervisor": "Coordinador/a", "door_leader": "Líder", "assistant": "Asistente"}[a["role"]]
        add(a.get("person_id"), f"{label} de Puerta {d.get('number', '')}".strip())
    try:
        from leaders_areas import LEADERSHIP_NAMES
        ministries = {m["_id"]: m.get("nombre") async for m in db.ministry_catalog.find({"activo": {"$ne": False}}, {"_id": 1, "nombre": 1})}
        mroles = {r["_id"]: r async for r in db.ministry_roles.find({}, {"_id": 1, "nombre": 1, "normalized_name": 1})}
        async for a in db.ministry_assignments.find({"activo": True, "ministry_id": {"$in": list(ministries)}}, {"ministry_id": 1, "role_id": 1, "person_id": 1}):
            r = mroles.get(a.get("role_id")) or {}
            if (r.get("normalized_name") or (r.get("nombre") or "").strip().lower()) in LEADERSHIP_NAMES:
                add(a.get("person_id"), f"{r.get('nombre') or 'Líder'} de {ministries.get(a['ministry_id']) or 'ministerio'}")
    except Exception:  # noqa: BLE001
        logger.exception("Activar líderes: ministerios")
    try:
        team_roles = {r["role_id"]: r.get("name") async for r in db.team_roles.find({}, {"_id": 0, "role_id": 1, "name": 1})}
        async for a in db.team_assignments.find({"active": True, "is_test": {"$ne": True}}, {"_id": 0, "person_id": 1, "role_id": 1}):
            add(a.get("person_id"), team_roles.get(a.get("role_id")) or "Responsable de departamento")
        async for d in db.consolidation_lead_designations.find({"active": True}, {"_id": 0, "person_id": 1}):
            add(d.get("person_id"), "Líder de Consolidación")
        async for b in db.mentor_badges.find({"active": True}, {"_id": 0, "person_id": 1}):
            add(b.get("person_id"), "Mentor")
    except Exception:  # noqa: BLE001
        logger.exception("Activar líderes: departamentos")
    return roles


async def build_list() -> dict:
    from cap_forms_schedule import pastoral_person_ids, person_names
    roles = await collect_leaders()
    pastoral = await pastoral_person_ids()
    pids = [p for p in roles if p not in pastoral]
    names = await person_names(set(pids))
    users = {u["person_id"]: u async for u in db.users.find({"person_id": {"$in": pids}}, {"person_id": 1, "email": 1, "is_active": 1, "must_change_password": 1, "rol": 1, "access_level": 1})}
    now = datetime.now(timezone.utc)
    live_invites = set()
    async for inv in db.access_invitations.find({"user_id": {"$in": [str(u["_id"]) for u in users.values()]}, "used_at": None, "revoked_at": None}, {"_id": 0, "user_id": 1, "expires_at": 1}):
        if aware(inv.get("expires_at")) and aware(inv["expires_at"]) > now:
            live_invites.add(inv["user_id"])
    contacts: dict = {}
    async for c in db.person_contacts.find({"person_id": {"$in": pids}, "tipo": {"$in": ["telefono", "email"]}}, {"_id": 0, "person_id": 1, "tipo": 1, "valor": 1, "es_principal": 1}):
        slot = contacts.setdefault(c["person_id"], {})
        if c.get("valor") and (c.get("es_principal") or c["tipo"] not in slot):
            slot[c["tipo"]] = c["valor"]
    oids = [ObjectId(p) for p in pids if ObjectId.is_valid(p)]
    async for p in db.persons.find({"_id": {"$in": oids}}, {"email": 1, "telefono": 1}):
        slot = contacts.setdefault(str(p["_id"]), {})
        if p.get("email"):
            slot.setdefault("email", p["email"])
        if p.get("telefono"):
            slot.setdefault("telefono", p["telefono"])
    rows = []
    for pid in pids:
        u = users.get(pid)
        if not u:
            status = "none"
        elif u.get("is_active") is False:
            status = "inactive"
        elif u.get("must_change_password"):
            status = "invited" if str(u["_id"]) in live_invites else "expired"
        else:
            status = "active"
        only_mentor = roles[pid] == ["Mentor"]
        rows.append({"person_id": pid, "name": names.get(pid) or "Persona", "roles": roles[pid], "status": status,
                     "user_id": str(u["_id"]) if u else None, "account_email": (u or {}).get("email"),
                     "email": (contacts.get(pid) or {}).get("email"), "phone": (contacts.get(pid) or {}).get("telefono"),
                     "suggested_level": "persona" if only_mentor else "lider", "mentor_access": only_mentor})
    # Pista: si un líder «sin cuenta» tiene una cuenta con su mismo nombre conectada a OTRA ficha de Persona 360,
    # es una ficha repetida (por eso no ve su grupo ni su célula). Se arregla uniendo las fichas en Duplicados.
    import unicodedata
    fold = lambda t: "".join(c for c in unicodedata.normalize("NFD", (t or "").lower()) if unicodedata.category(c) != "Mn").split()  # noqa: E731
    lonely = [r for r in rows if r["status"] == "none"]
    if lonely:
        accounts = await db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "nombre": 1, "email": 1, "person_id": 1}).to_list(5000)
        for r in lonely:
            words = fold(r["name"])[:2]
            if len(words) < 2:
                continue
            match = next((u for u in accounts if u.get("person_id") != r["person_id"] and all(w in fold(u.get("nombre")) for w in words)), None)
            if match:
                r["duplicate_hint"] = f"Hay una cuenta «{match.get('nombre')}» ({match.get('email')}) conectada a otra ficha de Persona 360. Es la misma persona: une las dos fichas en «Duplicados» para que vea su grupo y su célula."
    rows.sort(key=lambda r: (STATUS_ORDER[r["status"]], r["name"]))
    counts = {k: sum(1 for r in rows if r["status"] == k) for k in STATUS_ORDER}
    return {"total": len(rows), "counts": counts, "items": rows}


@router.get("/leaders-activation", response_model=dict)
async def leaders_activation(current_user: dict = Depends(require_reset_manager)):
    return await build_list()
