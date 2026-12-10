"""Formularios vivos del Modelo CAP: se piden, se llenan en línea, se envían y se revisan.

Flujo:
1. La coordinadora general (o la pastora) PIDE un formulario a una o varias personas con fecha
   límite → les llega un aviso y aparece en «Mi inicio» y en «Formularios».
2. La persona lo llena en el celular (se guarda solo mientras escribe) y lo ENVÍA.
   Quien ya recibió un pedido de un formulario puede volver a llenarlo cuando le toque
   (p. ej. el B-02 cada semana) sin esperar otro pedido.
3. Al enviarlo se congelan los datos RECUPERADOS del sistema (célula, persona, puertas,
   consolidación, semáforo…) y los cálculos (matriz C-001, totales de asistencia, hallazgos).
   Le llega aviso a la coordinadora general y a la pastora.
4. Ellas lo ven en «Recibidos», lo marcan revisado o lo DEVUELVEN con un comentario para
   corregir. La persona ve su copia y el estado.

Quién ve qué: la pastora y la coordinación general ven todo; cada persona ve lo suyo."""
import json
import logging
import re
from datetime import date, datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any, Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from cap_forms_catalog import C001_MATRIX, FORM_CODES, FORMS, FORMS_BY_CODE, matrix_score
from cap_forms_derive import cell_roster, derive, names
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/cap-forms", tags=["cap-forms"])

STATUS_LABELS = {"draft": "Borrador", "submitted": "Enviado", "returned": "Devuelto para corregir", "reviewed": "Revisado"}
SENT = ["submitted", "reviewed"]
MAX_TEXT = 6000


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(value):
    if isinstance(value, datetime):
        value = value if value.tzinfo else value.replace(tzinfo=timezone.utc)
        return value.isoformat()
    return value


def is_manager(user: dict) -> bool:
    return is_global_pastoral_authority(user) or is_general_coordinator(user)


def require_manager(user: dict) -> None:
    if not is_manager(user):
        raise HTTPException(status_code=403, detail="Solo la coordinación general o la pastora")


@lru_cache(maxsize=1)
def notebook_meta() -> dict:
    """Responsable, frecuencia, recibe, alimenta, cómo se maneja y regla de uso (del cuaderno)."""
    path = Path(__file__).parent / "manual_cap" / "manual_cap.json"
    try:
        forms = json.loads(path.read_text(encoding="utf-8"))["forms_notebook"]["forms"]
    except (OSError, KeyError, ValueError):
        return {}
    return {form["code"]: {"meta": form.get("meta", {}), "how": form.get("how"), "rule": form.get("rule"), "page": form.get("page"),
                           "items": form.get("items", [])} for form in forms}


def with_paper_items(form: dict, items: list[str]) -> dict:
    """Ubica cada campo bajo su punto numerado del cuaderno, para que la pantalla se vea como el papel.

    - «3. Algo» abre el punto 3; los campos siguientes sin número pertenecen al mismo punto.
    - «2 y 4. …» o «2 a 8. …» cubre varios puntos con un solo campo (dato que calcula el sistema).
    - Campos antes del primer número (p. ej. la célula del B-02) van al punto 1.
    - La nota final va aparte.
    """
    current = None
    fields = []
    for field in form["fields"]:
        label = field.get("label", "")
        covers: list[int] = []
        match = re.match(r"^(\d{1,2})(?:\s*(y|a)\s*(\d{1,2}))?\.\s+", label)
        if match:
            first = int(match.group(1))
            if match.group(2) == "a":
                covers = list(range(first, int(match.group(3)) + 1))
            elif match.group(2) == "y":
                covers = [first, int(match.group(3))]
            else:
                covers = [first]
            current = first
            label = label[match.end():]
            label = label[:1].upper() + label[1:]
        item = None if field["k"] == "nota" else (current or 1)
        fields.append({**field, "item": item, "covers": covers or ([item] if item else []), "short_label": label})
    numbers = []
    for raw in items:
        m = re.match(r"^(\d{1,2})\.\s+(.*)$", raw)
        if m:
            numbers.append({"n": int(m.group(1)), "text": m.group(2)})
    covered = {n for f in fields for n in f["covers"]}
    for entry in numbers:
        entry["has_fields"] = any(f["item"] == entry["n"] for f in fields)
        entry["covered_by"] = None if entry["has_fields"] else next((f["item"] for f in fields if entry["n"] in f["covers"]), None)
        entry["auto"] = not entry["has_fields"] and entry["n"] not in covered
    return {**form, "fields": fields, "paper_items": numbers}


def form_or_404(code: str) -> dict:
    form = FORMS_BY_CODE.get(code)
    if not form:
        raise HTTPException(status_code=404, detail="Formulario no encontrado")
    return form


# ------------------------------------------------------------------ validación de respuestas
def clean_value(field: dict, value: Any) -> Any:
    kind = field["t"]
    if value in (None, "", [], {}):
        return None
    if kind in ("text", "textarea", "time", "select", "cell", "door", "person", "submission_ref", "finding_ref"):
        if not isinstance(value, str):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: valor inválido")
        if kind == "select" and value not in field.get("opts", []):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: opción inválida")
        return value.strip()[:MAX_TEXT]
    if kind == "date":
        if not isinstance(value, str) or not re.match(r"^\d{4}-\d{2}-\d{2}$", value):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: fecha inválida")
        return value
    if kind == "number":
        try:
            return float(value) if not float(value).is_integer() else int(float(value))
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: debe ser un número")
    if kind == "yesno":
        return bool(value)
    if kind in ("multiselect", "people", "door_multi", "findings"):
        if not isinstance(value, list) or len(value) > 300:
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: lista inválida")
        items = [str(item).strip()[:600] for item in value if str(item).strip()]
        if kind == "multiselect" and not set(items) <= set(field.get("opts", [])):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: opción inválida")
        return items or None
    if kind == "period":
        if not isinstance(value, dict):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: período inválido")
        start, end = value.get("start"), value.get("end")
        for item in (start, end):
            if item and not re.match(r"^\d{4}-\d{2}-\d{2}$", str(item)):
                raise HTTPException(status_code=422, detail=f"«{field['label']}»: fecha inválida")
        return {"start": start, "end": end} if (start or end) else None
    if kind == "attendance":
        entries = (value or {}).get("entries") if isinstance(value, dict) else None
        if not isinstance(entries, dict) or len(entries) > 500:
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: asistencia inválida")
        return {"entries": {str(k): v for k, v in entries.items() if v in ("present", "absent", "excused")}}
    if kind == "matrix":
        if not isinstance(value, dict):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: matriz inválida")
        keys = {q["k"] for area in C001_MATRIX for q in area["questions"]}
        return {k: (v if v == "NV" else int(v)) for k, v in value.items() if k in keys and v in (0, 1, 2, "0", "1", "2", "NV")}
    if kind == "scale":
        if not isinstance(value, dict):
            raise HTTPException(status_code=422, detail=f"«{field['label']}»: escala inválida")
        allowed = set(field.get("criteria", []))
        return {k: int(v) for k, v in value.items() if k in allowed and str(v) in ("1", "2", "3", "4")}
    return None


def clean_answers(form: dict, answers: dict) -> dict:
    if not isinstance(answers, dict):
        raise HTTPException(status_code=422, detail="Respuestas inválidas")
    fields = {field["k"]: field for field in form["fields"] if field["t"] != "derived"}
    cleaned = {}
    for key, value in answers.items():
        if key in fields:
            result = clean_value(fields[key], value)
            if result is not None:
                cleaned[key] = result
    return cleaned


def field_visible(field: dict, answers: dict) -> bool:
    """Campos que solo aplican según otra respuesta (p. ej. la salida en grupo del B-002)."""
    cond = field.get("show_if")
    return not cond or answers.get(cond["k"]) == cond["eq"]


def missing_required(form: dict, answers: dict) -> list[str]:
    missing = []
    for field in form["fields"]:
        if not field.get("req") or field["t"] == "derived" or not field_visible(field, answers):
            continue
        value = answers.get(field["k"])
        if field["t"] == "period":
            ok = bool(value and value.get("start") and value.get("end"))
        elif field["t"] == "matrix":
            ok = bool(value) and len(value) == sum(len(area["questions"]) for area in C001_MATRIX)
        else:
            ok = value not in (None, "", [], {})
        if not ok:
            missing.append(field["label"])
    return missing


def computed_values(form: dict, answers: dict, submission_id: str) -> dict:
    computed = {}
    for field in form["fields"]:
        value = answers.get(field["k"])
        if field["t"] == "matrix":
            computed[field["k"]] = matrix_score(value or {})
        elif field["t"] == "attendance":
            entries = (value or {}).get("entries", {})
            computed[field["k"]] = {"present": sum(1 for v in entries.values() if v == "present"), "absent": sum(1 for v in entries.values() if v == "absent"),
                                    "excused": sum(1 for v in entries.values() if v == "excused"),
                                    "new_visitors": len(answers.get("visitantes_nuevos") or []), "returning_visitors": len(answers.get("visitantes_recurrentes") or [])}
        elif field["t"] == "scale" and value:
            computed[field["k"]] = {"average": round(sum(value.values()) / len(value), 2), "rated": len(value), "of": len(field.get("criteria", []))}
    return computed


async def summary_label(form: dict, answers: dict) -> str:
    parts = []
    if answers.get("celula"):
        cell = await db.cells.find_one({"cell_id": answers["celula"]}, {"_id": 0, "name": 1})
        if cell:
            parts.append(cell["name"])
    if answers.get("puerta"):
        door = await db.door_catalog.find_one({"door_key": answers["puerta"]}, {"_id": 0, "number": 1, "name": 1})
        if door:
            parts.append(f"Puerta {door.get('number')} · {door.get('name')}")
    if answers.get("persona"):
        person = (await names([answers["persona"]])).get(answers["persona"])
        if person:
            parts.append(person)
    if answers.get("comunidad"):
        parts.append(answers["comunidad"])
    period = answers.get("periodo") or {}
    if period.get("start") and period.get("end"):
        parts.append(f"{period['start']} a {period['end']}")
    for key in ("fecha", "semana"):
        if answers.get(key):
            parts.append(answers[key])
            break
    return " · ".join(parts)[:240]


# ------------------------------------------------------------------ permisos por envío
async def in_front_group(user: dict) -> bool:
    """Integrantes de un grupo frontal: tienen la lista completa de formularios en su portal."""
    person_id = user.get("person_id")
    return bool(person_id and await db.front_group_assignments.find_one({"person_id": person_id, "active": True}, {"_id": 1}))


async def can_start(user: dict, code: str) -> bool:
    """Todos los integrantes, del mayor al menor, pueden elegir y llenar cualquier formulario.

    Al enviarlo le llega a la coordinación general (y a la pastora). Los pedidos y el calendario
    de entregas siguen diciendo quién DEBE entregar qué; esto solo abre la puerta a todos.
    """
    return bool(user.get("user_id")) and code in FORMS_BY_CODE


async def load_submission(submission_id: str, user: dict, write: bool = False) -> dict:
    doc = await db.cap_form_submissions.find_one({"submission_id": submission_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Formulario no encontrado")
    mine = doc["author_user_id"] == user["user_id"]
    if not mine and not is_manager(user):
        from precell_work import can_read_precell
        if write or not await can_read_precell(user, doc):  # el líder/supervisión de la célula lee el trabajo de precélula
            raise HTTPException(status_code=403, detail="Este formulario no es tuyo")
    if write and (not mine or doc["status"] not in ("draft", "returned")):
        raise HTTPException(status_code=409, detail="Este formulario ya fue enviado; solo se puede corregir si la coordinación lo devuelve")
    return doc


def submission_view(doc: dict, include_answers: bool = True) -> dict:
    form = FORMS_BY_CODE.get(doc["form_code"], {})
    view = {
        "submission_id": doc["submission_id"], "form_code": doc["form_code"], "form_title": form.get("title"), "status": doc["status"],
        "status_label": STATUS_LABELS.get(doc["status"], doc["status"]), "summary": doc.get("summary") or "", "author_name": doc.get("author_name"),
        "author_user_id": doc["author_user_id"], "request_id": doc.get("request_id"), "created_at": iso(doc.get("created_at")),
        "updated_at": iso(doc.get("updated_at")), "submitted_at": iso(doc.get("submitted_at")),
        "reviews": [{**item, "at": iso(item.get("at"))} for item in doc.get("reviews", [])],
        "highlight": highlight(doc),
    }
    if include_answers:
        view.update({"answers": doc.get("answers", {}), "derived": doc.get("derived", {}), "computed": doc.get("computed", {}), "findings": doc.get("findings", [])})
    return view


async def add_context(views: list[dict], docs: list[dict]) -> list[dict]:
    """Quién lo envió y de dónde es: su grupo frontal y la célula (la del formulario o la suya)."""
    persons = {d.get("author_person_id") for d in docs if d.get("author_person_id")}
    cell_ids = {(d.get("answers") or {}).get("celula") for d in docs} - {None, ""}
    groups_by_person: dict[str, list[str]] = {}
    cells_by_person: dict[str, str] = {}
    if persons:
        assignments = await db.front_group_assignments.find({"person_id": {"$in": list(persons)}, "active": True}, {"_id": 0, "person_id": 1, "front_group_id": 1}).to_list(5000)
        gids = {a["front_group_id"] for a in assignments}
        gnames = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({"front_group_id": {"$in": list(gids)}}, {"_id": 0, "front_group_id": 1, "name": 1})}
        for a in assignments:
            groups_by_person.setdefault(a["person_id"], []).append(gnames.get(a["front_group_id"]) or "Grupo frontal")
        async for m in db.cell_memberships.find({"person_id": {"$in": list(persons)}, "active": True, "membership_type": "primary"}, {"_id": 0, "person_id": 1, "cell_id": 1}):
            cells_by_person[m["person_id"]] = m["cell_id"]
            cell_ids.add(m["cell_id"])
    cnames = {c["cell_id"]: c.get("name") async for c in db.cells.find({"cell_id": {"$in": list(cell_ids)}}, {"_id": 0, "cell_id": 1, "name": 1})} if cell_ids else {}
    by_id = {d["submission_id"]: d for d in docs}
    missing = {d.get("author_person_id") for d in docs if not d.get("author_name") and d.get("author_person_id")}
    from front_groups import person_names as _names
    author_names = await _names(missing) if missing else {}
    for view in views:
        d = by_id.get(view["submission_id"]) or {}
        pid = d.get("author_person_id")
        if not view.get("author_name") and pid:
            view["author_name"] = author_names.get(pid)
        cell = (d.get("answers") or {}).get("celula") or cells_by_person.get(pid)
        view["context"] = {"groups": groups_by_person.get(pid, []), "cell_id": cell, "cell_name": cnames.get(cell) if cell else None}
    return views


def highlight(doc: dict) -> Optional[str]:
    computed = doc.get("computed") or {}
    if "matriz" in computed:
        score = computed["matriz"]
        return f"Matriz {score['score']} · {score['band']}" + ("" if score.get("final") else " (no definitiva)")
    if "asistencia" in computed:
        a = computed["asistencia"]
        return f"{a['present']} presentes · {a['new_visitors']} visitantes nuevos"
    if doc.get("findings"):
        return f"{len(doc['findings'])} hallazgos"
    answers = doc.get("answers") or {}
    for key in ("verificacion", "resultado", "estado", "decision", "realizada"):
        if answers.get(key):
            return str(answers[key])
    return None


async def manager_person_ids() -> list[str]:
    ids = []
    async for user in db.users.find({"is_active": {"$ne": False}, "person_id": {"$nin": [None, ""]}}, {"_id": 0, "person_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1}):
        try:
            if is_manager(user):
                ids.append(user["person_id"])
        except Exception:  # noqa: BLE001
            continue
    return sorted(set(ids))


async def manager_user_ids() -> list[str]:
    """Las CUENTAS de coordinación/pastora (no todas las cuentas de esa persona: si alguien tiene
    además una cuenta de líder, ahí no debe ver lo que envían otros; eso es confidencial)."""
    ids = []
    async for user in db.users.find({"is_active": {"$ne": False}}, {"_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1}):
        try:
            if is_manager(user):
                ids.append(str(user["_id"]))
        except Exception:  # noqa: BLE001
            continue
    return ids


async def hide_submitted_from_non_managers() -> int:
    """Arreglo único: quita los avisos «X envió un formulario» que llegaron a cuentas que no son de coordinación."""
    allowed = set(await manager_user_ids())
    result = await db.portal_notifications.delete_many({"type": "cap_form_submitted", "recipient_user_id": {"$nin": list(allowed)}})
    return result.deleted_count


async def notify(person_ids, kind: str, title: str, message: str, link: str, ref: dict) -> None:
    try:
        from portal_notifications import notify_persons
        await notify_persons([item for item in person_ids if item], kind, title, message, link=link, ref=ref)
    except Exception:  # noqa: BLE001 — el formulario ya quedó guardado
        logger.exception("No se pudo avisar %s", kind)


async def audit(action: str, user: dict, detail: dict) -> None:
    await db.cap_form_audit.insert_one({"_id": str(uuid4()), "action": action, "user_id": user["user_id"], "detail": detail, "at": now_utc()})


# ------------------------------------------------------------------ catálogo y opciones
@router.get("/catalog", response_model=dict)
async def catalog(current_user: dict = Depends(get_current_user)):
    meta = notebook_meta()
    allowed = set(FORM_CODES)
    return {
        "forms": [{**with_paper_items(form, meta.get(form["code"], {}).get("items", [])), **{k: v for k, v in meta.get(form["code"], {}).items() if k != "items"},
                   "can_start": form["code"] in allowed} for form in FORMS],
        "matrix": C001_MATRIX, "is_manager": is_manager(current_user),
        "edition": "Cuaderno integrado de formularios CAP · edición ampliada 28 nov 2026 (en revisión para aprobación)",
    }


@router.get("/options/cells", response_model=dict)
async def option_cells(current_user: dict = Depends(get_current_user)):
    from cellular_engine import cellular_scope
    scope = await cellular_scope(db, current_user)
    query: dict = {"status": {"$in": ["active", "planned", "paused"]}}
    if not scope["global"] and not is_manager(current_user):
        query["cell_id"] = {"$in": scope["cell_ids"]}
    cells = await db.cells.find(query, {"_id": 0, "cell_id": 1, "name": 1, "code": 1}).sort("name", 1).to_list(1000)
    return {"items": cells}


@router.get("/options/doors", response_model=dict)
async def option_doors(current_user: dict = Depends(get_current_user)):
    doors = await db.door_catalog.find({"active": True}, {"_id": 0, "door_key": 1, "number": 1, "name": 1}).sort("number", 1).to_list(20)
    return {"items": doors}


@router.get("/options/submissions", response_model=dict)
async def option_submissions(codes: str = Query(..., max_length=100), current_user: dict = Depends(get_current_user)):
    query: dict = {"form_code": {"$in": [code for code in codes.split(",") if code in FORMS_BY_CODE]}, "status": {"$in": SENT}}
    if not is_manager(current_user):
        query["author_user_id"] = current_user["user_id"]
    docs = await db.cap_form_submissions.find(query, {"_id": 0, "submission_id": 1, "form_code": 1, "summary": 1, "submitted_at": 1, "author_name": 1}).sort("submitted_at", -1).to_list(200)
    return {"items": [{"value": d["submission_id"], "label": f"{d['form_code']} · {d.get('summary') or 'sin detalle'} · {d.get('author_name') or ''}".strip(" ·")} for d in docs]}


@router.get("/options/findings", response_model=dict)
async def option_findings(current_user: dict = Depends(get_current_user)):
    docs = await db.cap_form_submissions.find({"form_code": "D-01", "status": {"$in": SENT}}, {"_id": 0, "summary": 1, "findings": 1}).sort("submitted_at", -1).to_list(50)
    return {"items": [{"value": item["finding_id"], "label": f"D-01 {doc.get('summary') or ''} · #{item['number']}: {item['text'][:120]}"} for doc in docs for item in doc.get("findings", [])]}


@router.get("/options/accounts", response_model=dict)
async def option_accounts(q: str = Query("", max_length=80), current_user: dict = Depends(get_current_user)):
    """Personas con cuenta activa (solo ellas pueden recibir un pedido)."""
    require_manager(current_user)
    query: dict = {"is_active": {"$ne": False}, "person_id": {"$nin": [None, ""]}}
    if q.strip():
        query["nombre"] = {"$regex": re.escape(q.strip()), "$options": "i"}
    users = await db.users.find(query, {"_id": 0, "user_id": 1, "person_id": 1, "nombre": 1, "rol": 1}).sort("nombre", 1).to_list(40)
    return {"items": [{"user_id": u["user_id"], "person_id": u["person_id"], "name": u.get("nombre") or "Cuenta", "role": u.get("rol")} for u in users]}


ACCENTS = {"a": "aáàäAÁÀÄ", "e": "eéèëEÉÈË", "i": "iíìïIÍÌÏ", "o": "oóòöOÓÒÖ", "u": "uúùüUÚÙÜ", "n": "nñNÑ"}


def accent_pattern(word: str) -> str:
    import unicodedata
    base = "".join(c for c in unicodedata.normalize("NFD", word.lower()) if unicodedata.category(c) != "Mn")
    return "".join(f"[{ACCENTS[c]}]" if c in ACCENTS else re.escape(c) for c in base)


@router.get("/options/persons", response_model=dict)
async def option_persons(q: str = Query(..., min_length=2, max_length=80), current_user: dict = Depends(get_current_user)):
    """Buscar en Persona 360 por nombre o apellido (solo nombre y número; nada sensible)."""
    if not current_user.get("person_id") and not is_manager(current_user):
        raise HTTPException(status_code=403, detail="Tu cuenta no está vinculada a un Perfil 360")
    # Sin importar tildes ni mayúsculas: «Josue» encuentra «Josué»; busca en nombre y apellido(s).
    words = [accent_pattern(word) for word in q.strip().split()[:3]]
    fields = ("nombre", "apellido", "apellidos", "segundo_apellido")
    query = {"$and": [{"$or": [{f: {"$regex": word, "$options": "i"}} for f in fields]} for word in words],
             "merged_into_person_id": {"$exists": False}, "is_archived": {"$ne": True}}
    items = []
    async for person in db.persons.find(query, {"nombre": 1, "apellido": 1, "apellidos": 1, "person_number": 1}).limit(20):
        items.append({"person_id": str(person["_id"]), "name": " ".join(part for part in [person.get("nombre"), person.get("apellido") or person.get("apellidos")] if part) or "Persona",
                      "person_number": person.get("person_number")})
    try:  # a qué célula pertenece cada uno (para no meterlo en dos células)
        from front_group_cells import current_cell_of
        cells = await current_cell_of([i["person_id"] for i in items])
        for i in items:
            i["cell"] = cells.get(i["person_id"])
    except Exception:  # noqa: BLE001
        pass
    return {"items": items}


async def value_labels(form: dict, answers: dict) -> dict:
    """Nombres legibles para célula, puerta, envío o hallazgo citados (en vez de códigos internos)."""
    labels: dict = {}
    for field in form["fields"]:
        value = answers.get(field["k"])
        if not value:
            continue
        if field["t"] == "cell":
            cell = await db.cells.find_one({"cell_id": value}, {"_id": 0, "name": 1, "code": 1})
            labels[value] = f"{cell['name']} ({cell.get('code')})" if cell else "Célula"
        elif field["t"] in ("door", "door_multi"):
            for key in (value if isinstance(value, list) else [value]):
                door = await db.door_catalog.find_one({"door_key": key}, {"_id": 0, "number": 1, "name": 1})
                labels[key] = f"Puerta {door.get('number')} · {door.get('name')}" if door else key
        elif field["t"] == "submission_ref":
            ref = await db.cap_form_submissions.find_one({"submission_id": value}, {"_id": 0, "form_code": 1, "summary": 1})
            labels[value] = f"{ref['form_code']} · {ref.get('summary') or ''}".strip(" ·") if ref else "Envío"
        elif field["t"] == "finding_ref":
            ref = await db.cap_form_submissions.find_one({"findings.finding_id": value}, {"_id": 0, "summary": 1, "findings": 1})
            item = next((f for f in (ref or {}).get("findings", []) if f["finding_id"] == value), None)
            labels[value] = f"D-01 {ref.get('summary') or ''} · #{item['number']}: {item['text']}" if item else "Hallazgo"
    return labels


async def people_names_for(form: dict, answers: dict) -> dict:
    ids = set()
    for field in form["fields"]:
        value = answers.get(field["k"])
        if field["t"] == "person" and value:
            ids.add(value)
        elif field["t"] == "people" and value:
            ids.update(value)
    return await names(ids) if ids else {}


@router.get("/roster", response_model=dict)
async def roster(cell_id: str, day: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    from cellular_engine import can_access_cell
    if not is_manager(current_user) and not await can_access_cell(db, current_user, cell_id):
        raise HTTPException(status_code=403, detail="Célula fuera de su alcance")
    return await cell_roster(cell_id, day)


class DeriveInput(BaseModel):
    form_code: str
    answers: dict = Field(default_factory=dict)


@router.post("/derive", response_model=dict)
async def derive_values(payload: DeriveInput, current_user: dict = Depends(get_current_user)):
    form = form_or_404(payload.form_code)
    answers = clean_answers(form, payload.answers)
    return {field["k"]: await derive(field["src"], answers, current_user) for field in form["fields"] if field["t"] == "derived"}


# ------------------------------------------------------------------ mis formularios
@router.get("/mine", response_model=dict)
async def mine(current_user: dict = Depends(get_current_user)):
    requests = await db.cap_form_requests.find({"assignee_user_id": current_user["user_id"], "status": "pending"}, {"_id": 0}).sort("due_date", 1).to_list(100)
    docs = await db.cap_form_submissions.find({"author_user_id": current_user["user_id"]}, {"_id": 0}).sort("updated_at", -1).to_list(200)
    today = date.today().isoformat()
    return {
        "requests": [{**r, "form_title": FORMS_BY_CODE.get(r["form_code"], {}).get("title"), "overdue": bool(r.get("due_date") and r["due_date"] < today),
                      "created_at": iso(r.get("created_at")), "last_report": {**r["last_report"], "at": iso(r["last_report"].get("at"))} if r.get("last_report") else None,
                      "reports": [{**x, "at": iso(x.get("at"))} for x in r.get("reports", [])]} for r in requests],
        "submissions": [submission_view(d, include_answers=False) for d in docs],
        "is_manager": is_manager(current_user),
    }


class StartInput(BaseModel):
    form_code: str
    request_id: Optional[str] = None
    prefill: dict = Field(default_factory=dict)  # p. ej. la semana y la célula de la entrega que toca


@router.post("/submissions", response_model=dict, status_code=201)
async def start_submission(payload: StartInput, current_user: dict = Depends(get_current_user)):
    form = form_or_404(payload.form_code)
    request = None
    if payload.request_id:
        request = await db.cap_form_requests.find_one({"request_id": payload.request_id, "assignee_user_id": current_user["user_id"]}, {"_id": 0})
        if not request or request["form_code"] != form["code"]:
            raise HTTPException(status_code=404, detail="Pedido no encontrado")
        if request.get("submission_id"):
            existing = await db.cap_form_submissions.find_one({"submission_id": request["submission_id"]}, {"_id": 0})
            if existing:
                return submission_view(existing)
    elif not await can_start(current_user, form["code"]):
        raise HTTPException(status_code=403, detail="Este formulario se llena cuando la coordinación general te lo pide")
    else:
        request = await db.cap_form_requests.find_one({"form_code": form["code"], "assignee_user_id": current_user["user_id"], "status": "pending", "submission_id": None}, {"_id": 0}, sort=[("due_date", 1)])
    now = now_utc()
    submission_id = str(uuid4())
    answers = {**dict((request or {}).get("prefill") or {}), **clean_answers(form, payload.prefill or {})}
    if form["code"] == "B-002" and not answers.get("celula") and current_user.get("person_id"):
        # Trabajo de precélula: se propone la célula a la que pertenece (la puede cambiar o dejar vacía).
        membership = await db.cell_memberships.find_one({"person_id": current_user["person_id"], "membership_type": "primary", "active": True}, {"_id": 0, "cell_id": 1})
        if membership:
            answers["celula"] = membership["cell_id"]
    doc = {"_id": submission_id, "submission_id": submission_id, "form_code": form["code"], "form_version": "cuaderno-2026-11-28", "request_id": (request or {}).get("request_id"),
           "author_user_id": current_user["user_id"], "author_person_id": current_user.get("person_id"), "author_name": current_user.get("nombre"),
           "status": "draft", "answers": answers, "derived": {}, "computed": {}, "findings": [], "reviews": [], "summary": await summary_label(form, answers),
           "created_at": now, "updated_at": now, "submitted_at": None}
    await db.cap_form_submissions.insert_one(doc)
    if request:
        await db.cap_form_requests.update_one({"request_id": request["request_id"]}, {"$set": {"submission_id": submission_id, "started_at": now}})
    return submission_view(doc)


@router.get("/submissions/{submission_id}", response_model=dict)
async def get_submission(submission_id: str, current_user: dict = Depends(get_current_user)):
    doc = await load_submission(submission_id, current_user)
    view = (await add_context([submission_view(doc)], [doc]))[0]
    form = FORMS_BY_CODE.get(doc["form_code"], {"fields": []})
    view["people_names"] = await people_names_for(form, doc.get("answers") or {})
    view["labels"] = await value_labels(form, doc.get("answers") or {})
    view["can_edit"] = doc["author_user_id"] == current_user["user_id"] and doc["status"] in ("draft", "returned")
    view["can_review"] = is_manager(current_user) and doc["status"] in ("submitted", "reviewed", "returned")
    return view


class SaveInput(BaseModel):
    answers: dict


@router.put("/submissions/{submission_id}", response_model=dict)
async def save_submission(submission_id: str, payload: SaveInput, current_user: dict = Depends(get_current_user)):
    doc = await load_submission(submission_id, current_user, write=True)
    form = form_or_404(doc["form_code"])
    answers = clean_answers(form, payload.answers)
    if len(json.dumps(answers, ensure_ascii=False)) > 200_000:
        raise HTTPException(status_code=413, detail="El formulario es demasiado largo")
    now = now_utc()
    await db.cap_form_submissions.update_one({"submission_id": submission_id}, {"$set": {"answers": answers, "summary": await summary_label(form, answers), "updated_at": now}})
    return {"saved_at": iso(now), "missing": missing_required(form, answers)}


@router.post("/submissions/{submission_id}/submit", response_model=dict)
async def submit(submission_id: str, current_user: dict = Depends(get_current_user)):
    doc = await load_submission(submission_id, current_user, write=True)
    form = form_or_404(doc["form_code"])
    answers = doc.get("answers") or {}
    missing = missing_required(form, answers)
    if missing:
        raise HTTPException(status_code=422, detail="Falta llenar: " + "; ".join(missing))
    derived = {field["k"]: await derive(field["src"], answers, current_user) for field in form["fields"] if field["t"] == "derived"}
    findings = [{"finding_id": f"{submission_id}:{index}", "number": index, "text": text} for index, text in enumerate(answers.get("hallazgos") or [], start=1)]
    now = now_utc()
    resent = doc["status"] == "returned"
    await db.cap_form_submissions.update_one({"submission_id": submission_id}, {"$set": {
        "status": "submitted", "submitted_at": now, "updated_at": now, "derived": derived, "computed": computed_values(form, answers, submission_id),
        "findings": findings, "summary": await summary_label(form, answers)},
        "$push": {"reviews": {"action": "resubmitted" if resent else "submitted", "by_name": current_user.get("nombre"), "at": now, "comment": None}}})
    if doc.get("request_id"):
        await db.cap_form_requests.update_one({"request_id": doc["request_id"]}, {"$set": {"status": "submitted", "submitted_at": now, "submission_id": submission_id}})
    await audit("submitted", current_user, {"submission_id": submission_id, "form_code": form["code"]})
    summary = await summary_label(form, answers)
    try:
        from portal_notifications import notify_users
        await notify_users(await manager_user_ids(), "cap_form_submitted", f"{'Corregido' if resent else 'Nuevo'} formulario {form['code']}",
                 f"{current_user.get('nombre') or 'Alguien'} envió «{form['title']}»" + (f" · {summary}" if summary else ""),
                           f"/formularios/ver/{submission_id}", {"submission_id": submission_id})
    except Exception:  # noqa: BLE001 — el formulario ya quedó guardado
        pass
    final = await db.cap_form_submissions.find_one({"submission_id": submission_id}, {"_id": 0})
    if form["code"] == "B-002":
        from precell_work import notify_overseers
        await notify_overseers(final, current_user.get("nombre"))
    return submission_view(final)


class ReviewInput(BaseModel):
    action: Literal["reviewed", "returned"]
    comment: Optional[str] = Field(default=None, max_length=2000)


@router.post("/submissions/{submission_id}/review", response_model=dict)
async def review(submission_id: str, payload: ReviewInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    doc = await load_submission(submission_id, current_user)
    if doc["status"] == "draft":
        raise HTTPException(status_code=409, detail="Todavía no fue enviado")
    if payload.action == "returned" and not (payload.comment or "").strip():
        raise HTTPException(status_code=422, detail="Escriba qué hay que corregir")
    now = now_utc()
    await db.cap_form_submissions.update_one({"submission_id": submission_id}, {"$set": {"status": payload.action, "updated_at": now},
                                                                                "$push": {"reviews": {"action": payload.action, "by_name": current_user.get("nombre"), "at": now, "comment": (payload.comment or "").strip() or None}}})
    if doc.get("request_id") and payload.action == "returned":
        await db.cap_form_requests.update_one({"request_id": doc["request_id"]}, {"$set": {"status": "pending"}})
    await audit(payload.action, current_user, {"submission_id": submission_id})
    form = FORMS_BY_CODE.get(doc["form_code"], {})
    if doc.get("author_person_id") and doc["author_user_id"] != current_user["user_id"]:
        if payload.action == "returned":
            await notify([doc["author_person_id"]], "cap_form_returned", f"Te devolvieron el formulario {doc['form_code']} para corregir",
                         (payload.comment or "").strip()[:180], f"/formularios/llenar/{submission_id}", {"submission_id": submission_id})
        else:
            await notify([doc["author_person_id"]], "cap_form_reviewed", f"Tu formulario {doc['form_code']} fue revisado",
                         f"«{form.get('title')}»" + (f": {payload.comment.strip()[:150]}" if (payload.comment or "").strip() else ""), f"/formularios/ver/{submission_id}", {"submission_id": submission_id})
    return submission_view(await db.cap_form_submissions.find_one({"submission_id": submission_id}, {"_id": 0}))


# ------------------------------------------------------------------ coordinación: recibidos y pedidos
@router.get("/inbox", response_model=dict)
async def inbox(form_code: Optional[str] = None, status: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    query: dict = {"status": {"$in": ["submitted", "reviewed", "returned"]}}
    if form_code in FORMS_BY_CODE:
        query["form_code"] = form_code
    if status in ("submitted", "reviewed", "returned"):
        query["status"] = status
    docs = await db.cap_form_submissions.find(query, {"_id": 0, "derived": 0}).sort("submitted_at", -1).to_list(500)
    counts = {}
    async for item in db.cap_form_submissions.aggregate([{"$match": {"status": {"$in": ["submitted", "reviewed", "returned"]}}}, {"$group": {"_id": {"c": "$form_code", "s": "$status"}, "n": {"$sum": 1}}}]):
        counts.setdefault(item["_id"]["c"], {})[item["_id"]["s"]] = item["n"]
    return {"items": await add_context([submission_view(d, include_answers=False) for d in docs], docs), "counts": counts}


AUDIENCES = {"front_group_members": "Todos los integrantes de grupos frontales", "front_group_leaders": "Líderes y colíderes de grupos frontales",
             "cell_leaders": "Líderes de célula", "supervisors": "Supervisores de células", "door_coordinators": "Coordinadores y líderes de puertas"}


async def audience_person_ids(audience: str) -> list[str]:
    if audience == "front_group_members":
        active = await db.front_groups.distinct("front_group_id", {"status": "active"})
        return await db.front_group_assignments.distinct("person_id", {"active": True, "front_group_id": {"$in": active}})
    if audience == "front_group_leaders":
        return await db.front_group_assignments.distinct("person_id", {"active": True, "role": {"$in": ["leader", "co_leader"]}})
    if audience == "cell_leaders":
        return await db.cell_role_assignments.distinct("person_id", {"role": "cell_leader", "active": True})
    if audience == "supervisors":
        return await db.cell_network_assignments.distinct("person_id", {"role": "supervisor", "active": True})
    if audience == "door_coordinators":
        return await db.door_assignments.distinct("person_id", {"role": {"$in": ["supervisor", "door_leader"]}, "active": True})
    return []


@router.get("/options/audiences", response_model=dict)
async def option_audiences(current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    items = []
    for key, label in AUDIENCES.items():
        people = await audience_person_ids(key)
        accounts = await db.users.count_documents({"person_id": {"$in": people}, "is_active": {"$ne": False}}) if people else 0
        items.append({"key": key, "label": label, "people": len(people), "accounts": accounts})
    return {"items": items}


class RequestInput(BaseModel):
    form_code: str
    user_ids: list[str] = Field(default_factory=list, max_length=500)
    audience: Optional[Literal["front_group_members", "front_group_leaders", "cell_leaders", "supervisors", "door_coordinators"]] = None
    due_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    note: Optional[str] = Field(default=None, max_length=1000)
    prefill: dict = Field(default_factory=dict)


@router.post("/requests", response_model=dict, status_code=201)
async def create_requests(payload: RequestInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    form = form_or_404(payload.form_code)
    prefill = clean_answers(form, payload.prefill)
    query: dict = {"user_id": {"$in": payload.user_ids}}
    if payload.audience:
        query = {"$or": [query, {"person_id": {"$in": await audience_person_ids(payload.audience)}}]}
    users = await db.users.find({**query, "is_active": {"$ne": False}}, {"_id": 0, "user_id": 1, "person_id": 1, "nombre": 1}).to_list(2000)
    if not users:
        raise HTTPException(status_code=422, detail="Ninguna de esas personas tiene una cuenta activa")
    now = now_utc()
    created = []
    for user in users:
        request_id = str(uuid4())
        doc = {"_id": request_id, "request_id": request_id, "form_code": form["code"], "assignee_user_id": user["user_id"], "assignee_person_id": user.get("person_id"),
               "assignee_name": user.get("nombre"), "due_date": payload.due_date, "note": (payload.note or "").strip() or None, "prefill": prefill,
               "status": "pending", "submission_id": None, "requested_by_user_id": current_user["user_id"], "requested_by_name": current_user.get("nombre"), "created_at": now}
        await db.cap_form_requests.insert_one(doc)
        created.append(request_id)
    due = f" antes del {payload.due_date}" if payload.due_date else ""
    await notify([u.get("person_id") for u in users], "cap_form_requested", f"Te pidieron llenar el formulario {form['code']}",
                 f"«{form['title']}»{due}." + (f" {payload.note.strip()[:140]}" if (payload.note or "").strip() else ""), "/formularios", {"form_code": form["code"]})
    await audit("requested", current_user, {"form_code": form["code"], "requests": created})
    return {"created": len(created), "skipped": max(0, len(payload.user_ids) - len(users))}


@router.get("/requests", response_model=dict)
async def list_requests(status: Optional[str] = None, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    query: dict = {}
    if status in ("pending", "submitted", "cancelled"):
        query["status"] = status
    docs = await db.cap_form_requests.find(query, {"_id": 0, "prefill": 0}).sort("created_at", -1).to_list(500)
    today = date.today().isoformat()
    return {"items": [{**d, "form_title": FORMS_BY_CODE.get(d["form_code"], {}).get("title"), "created_at": iso(d.get("created_at")), "submitted_at": iso(d.get("submitted_at")),
                       "last_report": {**d["last_report"], "at": iso(d["last_report"].get("at"))} if d.get("last_report") else None, "reports": [{**r, "at": iso(r.get("at"))} for r in d.get("reports", [])],
                       "overdue": d["status"] == "pending" and bool(d.get("due_date") and d["due_date"] < today)} for d in docs]}


@router.delete("/requests/{request_id}", response_model=dict)
async def cancel_request(request_id: str, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    result = await db.cap_form_requests.update_one({"request_id": request_id, "status": "pending"}, {"$set": {"status": "cancelled", "cancelled_at": now_utc()}})
    if not result.matched_count:
        raise HTTPException(status_code=404, detail="Pedido no encontrado o ya enviado")
    return {"ok": True}


async def ensure_cap_forms_indexes() -> None:
    await db.cap_form_submissions.create_index("submission_id", unique=True)
    await db.cap_form_submissions.create_index([("author_user_id", 1), ("updated_at", -1)])
    await db.cap_form_submissions.create_index([("form_code", 1), ("status", 1), ("submitted_at", -1)])
    await db.cap_form_requests.create_index("request_id", unique=True)
    await db.cap_form_requests.create_index([("assignee_user_id", 1), ("status", 1)])
