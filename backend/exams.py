"""Exámenes: en línea (selección múltiple, se califica solo) y en papel (corrección por foto).

Método de calificación (igual para todos):
- En línea: 1 punto por respuesta correcta. Nota = correctas / total × 100.
- En papel (respuesta escrita): cada pregunta se compara con su rúbrica del Manual CAP.
  2 = completa (tiene los puntos clave), 1 = parcial (tiene al menos uno), 0 = no responde
  o no corresponde. Nota = puntos / (2 × preguntas) × 100.
- Escala: 90+ Excelente · 80–89 Muy bien · 70–79 Aprobado · menos de 70 Necesita reforzar.
  Si necesita reforzar, se le muestran las secciones del manual de lo que falló.
- La foto la corrige la IA (si está configurada) y PROPONE los puntos; la pastora o la
  coordinadora revisa, ajusta si hace falta y guarda. Nada se guarda sin una persona.
- En línea cuenta el primer intento; coordinación puede abrir otro intento.
Los resultados quedan en el perfil de cada persona.
"""
import base64
import json
import logging
import os
import random
import re
import uuid
from datetime import datetime, timezone
from typing import Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from exams_catalog import EXAMS, EXAMS_BY_ID, PASSING_PCT, band
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/exams", tags=["exams"])

MAX_IMAGES = 4
MAX_IMAGE_CHARS = 3_000_000  # ~2.2 MB por foto (ya reducida en el celular)


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(value) -> Optional[str]:
    return value.isoformat() if isinstance(value, datetime) else value


def is_manager(user: dict) -> bool:
    from cap_forms import is_manager as cap_manager
    return cap_manager(user)


def require_manager(user: dict) -> None:
    if not is_manager(user):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")


def exam_or_404(exam_id: str) -> dict:
    exam = EXAMS_BY_ID.get(exam_id)
    if not exam:
        raise HTTPException(status_code=404, detail="Examen no encontrado")
    return exam


async def exam_settings(exam_id: str) -> dict:
    doc = await db.exam_settings.find_one({"exam_id": exam_id}, {"_id": 0}) or {}
    return {"open": doc.get("open", True), "due_date": doc.get("due_date")}


async def audience_people(exam: dict) -> list[str]:
    if exam.get("audience") == "front_group_members":
        from cap_forms_schedule import pastoral_person_ids
        pastoral = await pastoral_person_ids()
        return sorted(pid for pid in await db.front_group_assignments.distinct("person_id", {"active": True}) if pid and pid not in pastoral)
    return []


def result_summary(doc: Optional[dict]) -> Optional[dict]:
    if not doc:
        return None
    return {"result_id": doc["result_id"], "source": doc["source"], "pct": doc["pct"], "band": doc["band"], "points": doc["points"],
            "max_points": doc["max_points"], "created_at": iso(doc.get("created_at")), "graded_by_name": doc.get("graded_by_name"),
            "ai_used": doc.get("ai_used", False)}


async def results_for(person_id: str, exam_id: Optional[str] = None) -> list[dict]:
    query: dict = {"person_id": person_id, "superseded": {"$ne": True}}
    if exam_id:
        query["exam_id"] = exam_id
    return await db.exam_results.find(query, {"_id": 0, "images": 0}).sort("created_at", -1).to_list(200)


def shuffled_options(question: dict, seed: str) -> list[dict]:
    options = [{"k": o["k"], "text": o["text"]} for o in question["options"]]
    random.Random(f"{seed}:{question['n']}").shuffle(options)
    return options


def review(exam: dict, per_question: list[dict]) -> list[dict]:
    by_n = {q["n"]: q for q in exam["questions"]}
    out = []
    for item in per_question:
        q = by_n.get(item["n"]) or {}
        option = {o["k"]: o["text"] for o in q.get("options", [])}
        out.append({**item, "text": q.get("text"), "correct_text": option.get(q.get("correct")), "given_text": option.get(item.get("given")),
                    "explanation": q.get("explanation"), "manual": q.get("manual"), "rubric": q.get("rubric")})
    return out


def public_result(exam: dict, doc: dict) -> dict:
    data = {k: v for k, v in doc.items() if k not in ("images",)}
    data["created_at"] = iso(doc.get("created_at"))
    data["review"] = review(exam, doc.get("per_question", []))
    data["to_reinforce"] = sorted({r["manual"] for r in data["review"] if r.get("manual") and (r.get("ok") is False or (r.get("score") is not None and r["score"] < 2))})
    data["exam_title"] = exam["title"]
    return data


# ------------------------------------------------------------------ lista y examen
@router.get("", response_model=dict)
async def list_exams(current_user: dict = Depends(get_current_user)):
    person_id = current_user.get("person_id")
    items = []
    for exam in EXAMS:
        mine = await results_for(person_id, exam["exam_id"]) if person_id else []
        online = next((r for r in mine if r["source"] == "online"), None)
        paper = next((r for r in mine if r["source"] == "paper"), None)
        items.append({"exam_id": exam["exam_id"], "code": exam["code"], "title": exam["title"], "group": exam.get("group"),
                      "questions": len(exam["questions"]), "settings": await exam_settings(exam["exam_id"]),
                      "online": result_summary(online), "paper": result_summary(paper)})
    return {"items": items, "is_manager": is_manager(current_user), "passing_pct": PASSING_PCT}


@router.get("/{exam_id}/take", response_model=dict)
async def take_exam(exam_id: str, current_user: dict = Depends(get_current_user)):
    exam = exam_or_404(exam_id)
    settings = await exam_settings(exam_id)
    person_id = current_user.get("person_id")
    if not person_id:
        raise HTTPException(status_code=403, detail="Tu cuenta no está vinculada a un Perfil 360")
    done = await db.exam_results.find_one({"exam_id": exam_id, "person_id": person_id, "source": "online", "superseded": {"$ne": True}}, {"_id": 0, "result_id": 1})
    if done:
        raise HTTPException(status_code=409, detail="Ya hiciste este examen. Mira tu calificación en «Mis exámenes».")
    if not settings["open"] and not is_manager(current_user):
        raise HTTPException(status_code=403, detail="Este examen todavía no está abierto en línea")
    seed = f"{person_id}:{exam_id}"
    return {"exam_id": exam_id, "code": exam["code"], "title": exam["title"], "group": exam.get("group"), "instructions": exam.get("instructions"),
            "questions": [{"n": q["n"], "text": q["text"], "options": shuffled_options(q, seed)} for q in exam["questions"]]}


class SubmitInput(BaseModel):
    answers: dict[str, str]


@router.post("/{exam_id}/submit", response_model=dict)
async def submit_exam(exam_id: str, payload: SubmitInput, current_user: dict = Depends(get_current_user)):
    exam = exam_or_404(exam_id)
    person_id = current_user.get("person_id")
    if not person_id:
        raise HTTPException(status_code=403, detail="Tu cuenta no está vinculada a un Perfil 360")
    if await db.exam_results.find_one({"exam_id": exam_id, "person_id": person_id, "source": "online", "superseded": {"$ne": True}}, {"_id": 1}):
        raise HTTPException(status_code=409, detail="Ya hiciste este examen")
    missing = [q["n"] for q in exam["questions"] if not payload.answers.get(str(q["n"]))]
    if missing:
        raise HTTPException(status_code=422, detail=f"Faltan por contestar las preguntas {', '.join(map(str, missing))}")
    per_question = []
    for q in exam["questions"]:
        given = payload.answers.get(str(q["n"]))
        if given not in {o["k"] for o in q["options"]}:
            raise HTTPException(status_code=422, detail=f"Respuesta inválida en la pregunta {q['n']}")
        per_question.append({"n": q["n"], "given": given, "correct": q["correct"], "ok": given == q["correct"]})
    points = sum(1 for item in per_question if item["ok"])
    pct = round(100 * points / len(per_question), 1)
    doc = {"result_id": str(uuid.uuid4()), "exam_id": exam_id, "exam_code": exam["code"], "person_id": person_id, "user_id": current_user["user_id"],
           "person_name": current_user.get("nombre"), "source": "online", "per_question": per_question, "points": points, "max_points": len(per_question),
           "pct": pct, "band": band(pct), "created_at": now_utc(), "superseded": False}
    await db.exam_results.insert_one(dict(doc))
    try:
        from portal_notifications import notify_users
        from password_recovery import access_admin_user_ids
        await notify_users(await access_admin_user_ids(), "exam_submitted", f"Examen {exam['code']} entregado",
                           f"{current_user.get('nombre') or 'Alguien'} sacó {pct:g}% ({doc['band']['label']}).", "/examenes?tab=resultados", {"exam_id": exam_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar del examen")
    return public_result(exam, doc)


@router.get("/results/mine", response_model=dict)
async def my_results(current_user: dict = Depends(get_current_user)):
    person_id = current_user.get("person_id")
    docs = await results_for(person_id) if person_id else []
    return {"items": [public_result(EXAMS_BY_ID[d["exam_id"]], d) for d in docs if d["exam_id"] in EXAMS_BY_ID]}


@router.get("/results/{result_id}", response_model=dict)
async def get_result(result_id: str, current_user: dict = Depends(get_current_user)):
    doc = await db.exam_results.find_one({"result_id": result_id}, {"_id": 0})
    if not doc or (doc["person_id"] != current_user.get("person_id") and not is_manager(current_user)):
        raise HTTPException(status_code=404, detail="Resultado no encontrado")
    data = public_result(EXAMS_BY_ID[doc["exam_id"]], doc)
    data["images"] = doc.get("images", []) if is_manager(current_user) or doc["person_id"] == current_user.get("person_id") else []
    return data


@router.get("/person/{person_id}", response_model=dict)
async def person_results(person_id: str, current_user: dict = Depends(get_current_user)):
    if person_id != current_user.get("person_id") and not is_manager(current_user):
        raise HTTPException(status_code=403, detail="Sin acceso")
    docs = await results_for(person_id)
    return {"items": [{**result_summary(d), "exam_id": d["exam_id"], "exam_title": EXAMS_BY_ID.get(d["exam_id"], {}).get("title")} for d in docs]}


# ------------------------------------------------------------------ coordinación
@router.get("/{exam_id}/results", response_model=dict)
async def exam_results(exam_id: str, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    exam = exam_or_404(exam_id)
    audience = await audience_people(exam)
    docs = await db.exam_results.find({"exam_id": exam_id, "superseded": {"$ne": True}}, {"_id": 0, "images": 0}).to_list(5000)
    by_person: dict[str, dict] = {}
    for d in docs:
        row = by_person.setdefault(d["person_id"], {})
        row.setdefault(d["source"], d)
    from cap_forms_schedule import person_names
    ids = set(audience) | set(by_person)
    names = await person_names(ids)
    rows = []
    for pid in ids:
        r = by_person.get(pid, {})
        best = max([x["pct"] for x in r.values()], default=None)
        rows.append({"person_id": pid, "name": names.get(pid) or "Persona", "in_audience": pid in audience,
                     "online": result_summary(r.get("online")), "paper": result_summary(r.get("paper")),
                     "best_pct": best, "band": band(best) if best is not None else None})
    rows.sort(key=lambda x: (x["best_pct"] is not None, x["best_pct"] or 0, x["name"]))
    taken = [r for r in rows if r["best_pct"] is not None]
    # Preguntas que más se fallan (para reforzar en la próxima enseñanza).
    misses: dict[int, int] = {}
    for d in docs:
        for item in d.get("per_question", []):
            if item.get("ok") is False or (item.get("score") is not None and item["score"] < 2):
                misses[item["n"]] = misses.get(item["n"], 0) + 1
    by_n = {q["n"]: q for q in exam["questions"]}
    hardest = [{"n": n, "text": by_n[n]["text"], "manual": by_n[n].get("manual"), "misses": c} for n, c in sorted(misses.items(), key=lambda x: -x[1])[:5] if n in by_n]
    return {"exam": {"exam_id": exam_id, "code": exam["code"], "title": exam["title"], "questions": [{"n": q["n"], "text": q["text"], "rubric": q.get("rubric"), "manual": q.get("manual")} for q in exam["questions"]]},
            "settings": await exam_settings(exam_id), "people": rows,
            "summary": {"audience": len(audience), "taken": len(taken), "pending": sum(1 for r in rows if r["in_audience"] and r["best_pct"] is None),
                        "average": round(sum(r["best_pct"] for r in taken) / len(taken), 1) if taken else None,
                        "passed": sum(1 for r in taken if r["band"]["passed"]), "reinforce": sum(1 for r in taken if not r["band"]["passed"])},
            "hardest": hardest}


class SettingsInput(BaseModel):
    open: bool = True
    due_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


@router.put("/{exam_id}/settings", response_model=dict)
async def update_settings(exam_id: str, payload: SettingsInput, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    exam = exam_or_404(exam_id)
    before = await exam_settings(exam_id)
    await db.exam_settings.update_one({"exam_id": exam_id}, {"$set": {"exam_id": exam_id, "open": payload.open, "due_date": payload.due_date,
                                                                       "updated_by": current_user["user_id"], "updated_at": now_utc()}}, upsert=True)
    if payload.open and (not before["open"] or payload.due_date != before["due_date"]):
        try:
            from portal_notifications import notify_persons
            due = f" Fecha límite: {payload.due_date}." if payload.due_date else ""
            await notify_persons(await audience_people(exam), "exam_open", f"Tienes un examen: {exam['title']}",
                                 f"Hazlo en línea desde tu celular.{due}", "/examenes", {"exam_id": exam_id})
        except Exception:  # noqa: BLE001
            logger.exception("No se pudo avisar del examen")
    return await exam_settings(exam_id)


@router.post("/{exam_id}/reopen/{person_id}", response_model=dict)
async def reopen(exam_id: str, person_id: str, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    exam_or_404(exam_id)
    res = await db.exam_results.update_many({"exam_id": exam_id, "person_id": person_id, "source": "online", "superseded": {"$ne": True}},
                                            {"$set": {"superseded": True, "superseded_at": now_utc(), "superseded_by": current_user["user_id"]}})
    return {"reopened": res.modified_count}


# ------------------------------------------------------------------ examen en papel: foto
def vision_config() -> Optional[dict]:
    for prefix in ("EXAM_AI", "HELP_AI", "BOARD_AI"):
        url, key, model = os.environ.get(f"{prefix}_ENDPOINT_URL"), os.environ.get(f"{prefix}_API_KEY"), os.environ.get(f"{prefix}_MODEL")
        if url and key and model and url.startswith("https://"):
            return {"url": url, "key": key, "model": os.environ.get("EXAM_AI_VISION_MODEL") or model}
    return None


def check_image(data_url: str) -> str:
    if not isinstance(data_url, str) or not re.match(r"^data:image/(jpeg|jpg|png|webp);base64,", data_url):
        raise HTTPException(status_code=422, detail="La foto debe ser una imagen JPG o PNG")
    if len(data_url) > MAX_IMAGE_CHARS:
        raise HTTPException(status_code=413, detail="La foto es muy grande")
    try:
        base64.b64decode(data_url.split(",", 1)[1], validate=True)
    except Exception:  # noqa: BLE001
        raise HTTPException(status_code=422, detail="La foto está dañada")
    return data_url


class AnalyzeInput(BaseModel):
    images: list[str] = Field(min_length=1, max_length=MAX_IMAGES)


@router.post("/{exam_id}/paper/analyze", response_model=dict)
async def analyze_paper(exam_id: str, payload: AnalyzeInput, current_user: dict = Depends(get_current_user)):
    """La IA lee la letra de la foto y PROPONE la calificación de cada pregunta según la rúbrica."""
    require_manager(current_user)
    exam = exam_or_404(exam_id)
    images = [check_image(img) for img in payload.images]
    config = vision_config()
    if not config:
        return {"available": False, "message": "La corrección automática por foto todavía no está activada en el servidor. Puedes calificar a mano con la rúbrica mientras ves la foto."}
    rubric = "\n".join(f"{q['n']}. {q['text']}\n   Puntos clave: " + " | ".join(q["rubric"]) for q in exam["questions"])
    system = ("Eres un corrector cuidadoso de exámenes de una iglesia. Recibes fotos de un examen respondido A MANO, en español. "
              "1) Lee el nombre y la fecha escritos arriba. 2) Transcribe fielmente lo que la persona escribió en cada pregunta numerada "
              "(si no se entiende una palabra, escribe [ilegible]; si no respondió, deja vacío). 3) Califica cada pregunta contra sus puntos clave: "
              "2 = la respuesta contiene los puntos clave principales (aunque con otras palabras), 1 = contiene al menos uno o está incompleta, "
              "0 = vacía, ilegible o no corresponde. Sé justo: valora la idea, no la ortografía. Explica en una frase por qué. "
              "Responde SOLO JSON: {\"name\": str, \"date\": str, \"answers\": [{\"n\": int, \"transcription\": str, \"score\": 0|1|2, \"reason\": str}], \"legibility\": \"buena\"|\"regular\"|\"mala\"}")
    content = [{"type": "text", "text": f"Examen: {exam['title']}\nPreguntas y puntos clave:\n{rubric}"}]
    content += [{"type": "image_url", "image_url": {"url": img}} for img in images]
    body = {"model": config["model"], "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}],
            "response_format": {"type": "json_object"}, "temperature": 0}
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(90.0, connect=10.0)) as client:
            response = await client.post(config["url"], headers={"Authorization": f"Bearer {config['key']}", "Content-Type": "application/json"}, json=body)
            response.raise_for_status()
            result = json.loads(response.json()["choices"][0]["message"]["content"])
    except Exception as exc:  # noqa: BLE001
        logger.warning("Corrección por foto falló: %s", type(exc).__name__)
        return {"available": False, "message": "No se pudo leer la foto con la IA ahora. Intenta con una foto más clara o califica a mano con la rúbrica."}
    valid = {q["n"] for q in exam["questions"]}
    answers = []
    for item in result.get("answers") or []:
        try:
            n = int(item.get("n"))
            score = int(item.get("score"))
        except (TypeError, ValueError):
            continue
        if n in valid:
            answers.append({"n": n, "transcription": str(item.get("transcription") or "")[:2000], "score": max(0, min(2, score)), "reason": str(item.get("reason") or "")[:400]})
    found = {a["n"] for a in answers}
    answers += [{"n": n, "transcription": "", "score": 0, "reason": "No se encontró respuesta en la foto"} for n in sorted(valid - found)]
    answers.sort(key=lambda a: a["n"])
    return {"available": True, "name": str(result.get("name") or "")[:120], "date": str(result.get("date") or "")[:40],
            "legibility": result.get("legibility"), "answers": answers}


class PaperSave(BaseModel):
    person_id: str = Field(min_length=3, max_length=64)
    scores: dict[str, int]
    transcriptions: dict[str, str] = {}
    reasons: dict[str, str] = {}
    images: list[str] = Field(default=[], max_length=MAX_IMAGES)
    exam_date: Optional[str] = Field(default=None, max_length=20)
    note: Optional[str] = Field(default=None, max_length=1000)
    ai_used: bool = False


@router.post("/{exam_id}/paper/save", response_model=dict)
async def save_paper(exam_id: str, payload: PaperSave, current_user: dict = Depends(get_current_user)):
    require_manager(current_user)
    exam = exam_or_404(exam_id)
    from bson import ObjectId
    person = await db.persons.find_one({"_id": ObjectId(payload.person_id)}, {"nombre": 1, "apellido": 1}) if ObjectId.is_valid(payload.person_id) else None
    if not person:
        raise HTTPException(status_code=404, detail="Persona no encontrada en Persona 360")
    per_question = []
    for q in exam["questions"]:
        raw = payload.scores.get(str(q["n"]))
        if raw not in (0, 1, 2):
            raise HTTPException(status_code=422, detail=f"Falta la calificación de la pregunta {q['n']} (0, 1 o 2)")
        per_question.append({"n": q["n"], "score": raw, "max": 2, "transcription": (payload.transcriptions.get(str(q["n"])) or "")[:2000],
                             "reason": (payload.reasons.get(str(q["n"])) or "")[:400]})
    points = sum(item["score"] for item in per_question)
    max_points = 2 * len(per_question)
    pct = round(100 * points / max_points, 1)
    images = [check_image(img) for img in payload.images]
    await db.exam_results.update_many({"exam_id": exam_id, "person_id": payload.person_id, "source": "paper", "superseded": {"$ne": True}},
                                      {"$set": {"superseded": True, "superseded_at": now_utc(), "superseded_by": current_user["user_id"]}})
    doc = {"result_id": str(uuid.uuid4()), "exam_id": exam_id, "exam_code": exam["code"], "person_id": payload.person_id,
           "person_name": " ".join(filter(None, [person.get("nombre"), person.get("apellido")])), "source": "paper",
           "per_question": per_question, "points": points, "max_points": max_points, "pct": pct, "band": band(pct),
           "exam_date": payload.exam_date, "note": (payload.note or "").strip() or None, "images": images, "ai_used": payload.ai_used,
           "graded_by_user_id": current_user["user_id"], "graded_by_name": current_user.get("nombre"), "created_at": now_utc(), "superseded": False}
    await db.exam_results.insert_one(dict(doc))
    try:
        from portal_notifications import notify_persons
        await notify_persons([payload.person_id], "exam_graded", f"Tu examen ya está calificado: {pct:g}%",
                             f"{exam['title']} · {doc['band']['label']}. Míralo en «Mis exámenes».", "/examenes", {"exam_id": exam_id})
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo avisar la calificación")
    return public_result(exam, {k: v for k, v in doc.items() if k != "images"})


async def ensure_indexes() -> None:
    await db.exam_results.create_index("result_id", unique=True)
    await db.exam_results.create_index([("exam_id", 1), ("person_id", 1), ("source", 1), ("superseded", 1)])
    await db.exam_results.create_index([("person_id", 1), ("created_at", -1)])
    await db.exam_settings.create_index("exam_id", unique=True)
