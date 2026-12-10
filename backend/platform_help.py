"""Asistente «Cómo usar la plataforma».

La persona escribe su duda con sus palabras y recibe los pasos exactos para su rol.
Funciona siempre con un buscador propio (sin depender de servicios externos). Si hay un
proveedor de IA configurado (HELP_AI_* o el mismo de la Junta), redacta la respuesta en
lenguaje natural usando SOLO los artículos encontrados, para no inventar funciones.
"""
import logging
import os
import re
import unicodedata
import uuid
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from platform_help_kb import ARTICLES, CATEGORIES
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/help", tags=["platform-help"])

STOPWORDS = set("""
a al algo alguien como con cual cuales cuando de del donde el ella ellos en es esa ese eso esta este esto hay la las le les lo los me mi mis
muy no o para pero por porque puedo puede que se si sin su sus te tengo tiene tu tus un una uno unos y ya yo hago hacer quiero quisiera
necesito saber debo tiene como cómo dónde qué cuál ver veo sobre favor ayuda
""".split())

SYNONYMS = {
    "clave": ["contrasena", "password"], "contrasena": ["clave", "password"], "password": ["clave", "contrasena"],
    "olvide": ["olvido", "recuperar"], "olvido": ["olvide", "recuperar"], "perdi": ["olvide"], "recuperar": ["olvide", "restablecer"], "entrar": ["login", "iniciar", "acceso"],
    "visitante": ["visita"], "visita": ["visitante"], "visitas": ["visitante", "visita"], "asignaron": ["asignada", "asignado", "asignar"],
    "celular": ["telefono", "movil"], "telefono": ["celular"], "app": ["aplicacion", "instalar", "icono"],
    "formulario": ["reporte", "formularios"], "reporte": ["formulario", "reportes"], "reportes": ["formulario", "reporte"],
    "notificaciones": ["avisos", "alertas"], "avisos": ["notificaciones"], "permiso": ["privilegio", "acceso"], "privilegio": ["permiso"],
    "usuario": ["cuenta", "acceso"], "cuenta": ["usuario"], "grupo": ["grupos", "frontal"], "puerta": ["puertas"], "celula": ["celulas"],
    "semaforo": ["verde", "amarillo", "rojo"], "atrasado": ["vence", "atrasados", "tarde"], "llamar": ["llamada", "llame"],
    "mentor": ["mentores", "seguimiento"], "manual": ["manual cap"], "excusa": ["justificado", "nota"],
}


def fold(text: str) -> str:
    text = unicodedata.normalize("NFD", text or "")
    return "".join(ch for ch in text if unicodedata.category(ch) != "Mn").lower()


def stem(word: str) -> str:
    for suffix in ("es", "s"):
        if len(word) > 4 and word.endswith(suffix):
            return word[: -len(suffix)]
    return word


def tokens(text: str) -> list[str]:
    return [stem(w) for w in re.findall(r"[a-z0-9\-]+", fold(text)) if w not in STOPWORDS and len(w) > 1]


def article_index(article: dict) -> dict:
    return {
        "title": set(tokens(article["title"])),
        "keywords": set(tokens(" ".join(article.get("keywords", [])))),
        "phrases": [fold(k) for k in article.get("keywords", []) if " " in k],
        "body": set(tokens(" ".join([article.get("answer", ""), *article.get("steps", []), article.get("notes", "")]))),
    }


def guide_articles() -> list[dict]:
    """Los manuales contextuales de cada módulo también se pueden consultar (personal de liderazgo)."""
    try:
        from module_guides import load_guides
        modules = load_guides().get("modules", {})
    except Exception:  # noqa: BLE001
        return []
    items = []
    for key, guide in modules.items():
        steps = guide.get("steps") or guide.get("flow") or []
        items.append({
            "id": f"guia-{key}", "category": "general", "audience": ["staff", "coordinacion"],
            "title": f"Módulo: {guide.get('title', key)}",
            "keywords": [guide.get("title", key)] + guide.get("states", []),
            "answer": " ".join(filter(None, [guide.get("purpose"), guide.get("result")])),
            "steps": steps[:8],
            "notes": "; ".join(guide.get("roles", [])[:4]),
        })
    return items


ALL_ARTICLES = ARTICLES + guide_articles()
INDEX = {a["id"]: article_index(a) for a in ALL_ARTICLES}
BY_ID = {a["id"]: a for a in ALL_ARTICLES}


async def audience_tags(user: dict) -> set[str]:
    from password_recovery import is_access_admin
    tags = {"todos"}
    if is_access_admin(user):
        return tags | {"coordinacion", "staff", "grupo_frontal", "lider_grupo", "mentor", "puerta", "lider_celula"}
    if user.get("rol") != "persona":
        tags.add("staff")
    person_id = user.get("person_id")
    if not person_id:
        return tags
    try:
        roles = await db.front_group_assignments.distinct("role", {"person_id": person_id, "active": True})
        if roles:
            tags.add("grupo_frontal")
        if set(roles) & {"leader", "co_leader"}:
            tags.add("lider_grupo")
        if await db.mentor_badges.find_one({"person_id": person_id, "active": True}, {"_id": 1}) or \
                await db.visitor_registrations.find_one({"followup.assigned_person_id": person_id}, {"_id": 1}):
            tags.add("mentor")
        if await db.door_assignments.find_one({"person_id": person_id, "active": True}, {"_id": 1}):
            tags.add("puerta")
        if await db.cell_role_assignments.find_one({"person_id": person_id, "active": True}, {"_id": 1}) or \
                await db.cell_network_assignments.find_one({"person_id": person_id, "role": "supervisor", "active": True}, {"_id": 1}):
            tags.add("lider_celula")
    except Exception:  # noqa: BLE001 - la ayuda nunca debe fallar por un dato
        logger.exception("No se pudo calcular la audiencia de ayuda")
    return tags


def visible(article: dict, tags: set[str]) -> bool:
    return bool(set(article.get("audience", ["todos"])) & tags)


def score(query: str, article_id: str, context_path: Optional[str] = None) -> float:
    words = tokens(query)
    if not words:
        return 0.0
    idx = INDEX[article_id]
    folded = fold(query)
    total = 0.0
    for word in words:
        variants = {word, *[stem(s) for s in SYNONYMS.get(word, [])]}
        best = 0.0
        for v in variants:
            weight = 1.0 if v == word else 0.6
            if v in idx["title"]:
                best = max(best, 3 * weight)
            if v in idx["keywords"]:
                best = max(best, 3 * weight)
            if v in idx["body"]:
                best = max(best, 1 * weight)
            if best == 0 and len(v) >= 4 and any(t.startswith(v) or v.startswith(t) for t in idx["keywords"] | idx["title"] if len(t) >= 4):
                best = max(best, 1.5 * weight)
        total += best
    total += sum(4 for phrase in idx["phrases"] if phrase in folded)
    coverage = total / (3 * len(words))
    link = (BY_ID[article_id].get("link") or {}).get("to", "")
    if context_path and link and link.split("?")[0] == context_path:
        total += 1.5
    return total * (0.6 + 0.4 * min(coverage, 1.0))


def public(article: dict) -> dict:
    return {key: article.get(key) for key in ("id", "category", "title", "answer", "steps", "notes", "link")}


def search(query: str, tags: set[str], context_path: Optional[str] = None, limit: int = 5) -> list[tuple[float, dict]]:
    ranked = [(score(query, a["id"], context_path), a) for a in ALL_ARTICLES if visible(a, tags)]
    ranked = [item for item in ranked if item[0] > 0]
    ranked.sort(key=lambda item: -item[0])
    return ranked[:limit]


# ------------------------------------------------------------------ manual CAP (para responder «como alguien que sabe todo»)
def _manual_sections() -> list[dict]:
    try:
        import json
        data = json.load(open(os.path.join(os.path.dirname(__file__), "manual_cap", "manual_cap.json"), encoding="utf-8"))
    except Exception:  # noqa: BLE001
        return []
    out = []
    for part in data.get("parts", []):
        for chapter in part.get("chapters", []):
            for section in chapter.get("sections", []):
                text = " ".join(b.get("text", "") for b in section.get("blocks", []) if isinstance(b, dict) and b.get("text"))
                if text.strip():
                    title = f"{chapter.get('title')} · {section.get('title')}" if section.get("title") != chapter.get("title") else chapter.get("title")
                    out.append({"id": section["id"], "chapter_id": chapter["id"], "title": title, "page": section.get("page"), "text": text,
                                "t_title": set(tokens(title)), "t_body": set(tokens(text))})
    return out


MANUAL = _manual_sections()


def search_manual(query: str, limit: int = 3) -> list[dict]:
    q = set(tokens(query))
    if not q:
        return []
    ranked = []
    for sec in MANUAL:
        hit_title, hit_body = len(q & sec["t_title"]), len(q & sec["t_body"])
        if hit_title or hit_body:
            ranked.append((hit_title * 3 + hit_body + (hit_body / len(q)), sec))
    ranked.sort(key=lambda item: -item[0])
    return [sec for score_, sec in ranked[:limit] if score_ >= 2]


def manual_public(sec: dict) -> dict:
    return {"id": sec["id"], "title": sec["title"], "page": sec.get("page"), "excerpt": sec["text"][:600],
            "link": {"to": f"/manual-cap?cap={sec['chapter_id']}&sec={sec['id']}", "label": f"Abrir el manual (pág. {sec.get('page')})" if sec.get("page") else "Abrir el manual"}}


def ai_provider():
    try:
        from board_ai_provider import BoardAIProvider, get_board_ai_provider
        if os.environ.get("HELP_AI_ENDPOINT_URL"):
            return BoardAIProvider(
                endpoint_url=os.environ.get("HELP_AI_ENDPOINT_URL"), api_key=os.environ.get("HELP_AI_API_KEY"),
                model=os.environ.get("HELP_AI_MODEL"), timeout_seconds=20.0,
            )
        return get_board_ai_provider()
    except Exception:  # noqa: BLE001
        return None


SYSTEM_PROMPT = (
    "Eres el asistente de la iglesia Casa de Oración Ven y Ve: conoces la plataforma y el Manual del Modelo CAP "
    "(Consolidación y Activación por Puertas). Respondes en español sencillo, con cariño y en pocas líneas (se leerá en voz alta), "
    "a servidores de la iglesia que usan el celular. Solo explicas: no cambias nada ni prometes hacer cosas. Usa SOLO la información "
    "de los artículos y de las secciones del manual que se te dan; si no alcanza, dilo y sugiere preguntar a coordinación general. "
    "Nunca inventes botones, pantallas ni reglas. Devuelve JSON: {\"answer\": \"texto\", \"steps\": [\"paso\", ...], \"article_ids\": [\"id\", ...]}."
)


async def ai_answer(question: str, found: list[dict], manual: Optional[list[dict]] = None) -> Optional[dict]:
    provider = ai_provider()
    if not provider or not provider.is_configured() or not (found or manual):
        return None
    context = "\n\n".join(
        f"[{a['id']}] {a['title']}\n{a.get('answer', '')}\nPasos: " + " | ".join(a.get("steps", [])) + (f"\nNota: {a['notes']}" if a.get("notes") else "")
        for a in found
    )
    if manual:
        context += "\n\nManual CAP:\n" + "\n\n".join(f"[manual {m['id']}, pág. {m.get('page')}] {m['title']}\n{m['text'][:2500]}" for m in manual)
    try:
        result = await provider.generate_json(SYSTEM_PROMPT, f"Artículos:\n{context}\n\nPregunta: {question}")
    except Exception:  # noqa: BLE001 - si la IA falla, queda la respuesta del buscador
        logger.warning("Asistente IA no disponible; se usa el buscador")
        return None
    answer = str(result.get("answer") or "").strip()
    if not answer:
        return None
    steps = [str(s) for s in (result.get("steps") or []) if str(s).strip()][:8]
    ids = [i for i in (result.get("article_ids") or []) if i in BY_ID]
    return {"answer": answer[:1500], "steps": steps, "article_ids": ids}


@router.get("/topics", response_model=dict)
async def help_topics(current_user: dict = Depends(get_current_user)):
    tags = await audience_tags(current_user)
    groups = []
    for key, label in CATEGORIES:
        items = [{"id": a["id"], "title": a["title"]} for a in ARTICLES if a["category"] == key and visible(a, tags)]
        if items:
            groups.append({"key": key, "label": label, "items": items})
    suggestions = [a["title"] for a in ARTICLES if visible(a, tags) and "todos" not in a["audience"]][:4]
    suggestions += ["Olvidé mi contraseña, ¿cómo la recupero?", "¿Qué es «Mi inicio» y qué encuentro ahí?"]
    return {"groups": groups, "suggestions": suggestions[:6], "is_coordinator": "coordinacion" in tags}


@router.get("/articles/{article_id}", response_model=dict)
async def help_article(article_id: str, current_user: dict = Depends(get_current_user)):
    article = BY_ID.get(article_id)
    if not article or not visible(article, await audience_tags(current_user)):
        raise HTTPException(status_code=404, detail="No encontré esa ayuda")
    return public(article)


class AskInput(BaseModel):
    question: str = Field(min_length=2, max_length=500)
    context_path: Optional[str] = Field(default=None, max_length=200)


@router.post("/ask", response_model=dict)
async def ask(payload: AskInput, current_user: dict = Depends(get_current_user)):
    tags = await audience_tags(current_user)
    ranked = search(payload.question, tags, payload.context_path)
    confident = bool(ranked) and ranked[0][0] >= 2.5
    best = ranked[0][1] if confident else None
    related = [public(a) for _, a in ranked[1:4]] if confident else [public(a) for _, a in ranked[:3]]
    manual = search_manual(payload.question)
    generated = await ai_answer(payload.question, [a for _, a in ranked[:4]], manual) if (ranked or manual) else None
    question_id = str(uuid.uuid4())
    try:
        from access_invitations import now_utc
        await db.help_questions.insert_one({
            "question_id": question_id, "question": payload.question.strip(), "user_id": current_user.get("user_id"),
            "user_name": current_user.get("nombre"), "context_path": payload.context_path, "matched": confident,
            "article_id": best["id"] if best else None, "ai": bool(generated), "helpful": None, "created_at": now_utc(),
        })
    except Exception:  # noqa: BLE001
        logger.exception("No se pudo guardar la pregunta de ayuda")
    return {
        "question_id": question_id,
        "found": confident or bool(generated) or bool(manual),
        "manual": [manual_public(m) for m in manual],
        "article": public(best) if best else None,
        "generated": generated,
        "related": related,
        "fallback": None if (confident or generated or manual) else
        "No encontré una respuesta exacta. Prueba con otras palabras (por ejemplo «formulario», «visita», «clave») o pregúntale a tu líder o a coordinación general.",
    }


class FeedbackInput(BaseModel):
    helpful: bool


@router.post("/questions/{question_id}/feedback", response_model=dict)
async def feedback(question_id: str, payload: FeedbackInput, current_user: dict = Depends(get_current_user)):
    await db.help_questions.update_one(
        {"question_id": question_id, "user_id": current_user.get("user_id")}, {"$set": {"helpful": payload.helpful}},
    )
    return {"ok": True}


@router.get("/unanswered", response_model=dict)
async def unanswered(current_user: dict = Depends(get_current_user)):
    from password_recovery import is_access_admin
    if not is_access_admin(current_user):
        raise HTTPException(status_code=403, detail="Solo coordinación")
    items = await db.help_questions.find(
        {"$or": [{"matched": False, "ai": False}, {"helpful": False}]}, {"_id": 0},
    ).sort("created_at", -1).to_list(50)
    return {"items": [{"question": i["question"], "user_name": i.get("user_name"), "helpful": i.get("helpful"),
                       "created_at": i["created_at"].isoformat() if i.get("created_at") else None} for i in items]}


async def ensure_indexes() -> None:
    await db.help_questions.create_index("question_id", unique=True)
    await db.help_questions.create_index([("matched", 1), ("created_at", -1)])
