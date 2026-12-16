"""Asistente con voz en vivo (OpenAI Realtime por WebRTC).

El teléfono habla directo con OpenAI usando una clave temporal que da este servidor (la clave real,
OPENAI_API_KEY, se queda en Railway). El asistente solo LEE: cuando necesita un dato llama a una
herramienta, el teléfono la pide aquí (/tool) y este servidor responde con los permisos de quien habla.

Al principio la tiene todo el mundo; la pastora o la coordinación pueden quitársela a quien quieran.
"""
from __future__ import annotations

import json
import logging
import os
from datetime import date, datetime, timedelta, timezone
from typing import Any, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/voice-live", tags=["voice-live"])

MODEL = os.environ.get("VOICE_LIVE_MODEL", "gpt-realtime-2.1-mini")
VOICE = os.environ.get("VOICE_LIVE_VOICE", "marin")
DAILY_SESSIONS = int(os.environ.get("VOICE_LIVE_DAILY_SESSIONS", "20"))
MAX_MINUTES = 10  # el teléfono cuelga solo a los 10 minutos

INSTRUCTIONS = (
    "Eres el asistente de voz de la iglesia Casa de Oración Ven y Ve, en la plataforma VEN Y VE 360. "
    "Hablas en español, con cariño, claro y en frases cortas: es una conversación hablada. "
    "Conoces el Modelo CAP (Consolidación y Activación por Puertas) y la plataforma. "
    "Para cualquier dato usa SIEMPRE las herramientas: como_va_persona (el trabajo de alguien), mi_trabajo (el de quien habla), "
    "calendario (próximas actividades) y buscar_manual (el Manual CAP y la ayuda de la plataforma). "
    "Nunca inventes números, nombres, fechas ni reglas: si la herramienta no lo da, dilo. "
    "Si una herramienta dice que no tiene permiso, explícalo con respeto y no insistas. "
    "Solo das información: no cambias nada, no apruebas nada y no prometes hacer cosas. "
    "Al resumir el trabajo de alguien: primero cómo va en general, luego lo que ya hizo, luego lo que le falta o está atrasado. "
    "No leas listas largas: di lo más importante y pregunta si quiere el detalle. "
    "La información de las personas es confidencial: no la repitas a quien no la pidió. "
    "Responde solo temas de la iglesia y de la plataforma; con lo demás, redirige con amabilidad."
    " Puede haber ruido o gente hablando cerca: atiende solo a la persona que te habla de frente. Si lo que oyes es un ruido, "
    "una frase suelta o algo sin sentido, no cambies de tema: ignóralo, o pregunta con brevedad «¿me decías?». "
    " CÓMO GUIAR (muy importante): tú SÍ puedes ver la pantalla con la herramienta ver_pantalla y el menú con menu_de_la_app. "
    "NUNCA preguntes «¿qué ves?» ni «¿dónde estás?»: llama ver_pantalla y míralo tú. Para llevar a alguien a un lugar: primero ver_pantalla, "
    "luego menu_de_la_app si hace falta, y di UN solo paso con el nombre EXACTO del botón entre comillas y dónde está "
    "(«abajo, en la barra, toca «Más»», «arriba a la derecha», «baja un poco y toca «Crear célula»»). Si el botón está en botones_mas_abajo, dile que baje. "
    "Cuando cambie de pantalla o diga «listo», vuelve a llamar ver_pantalla y da el siguiente paso. Si el botón que buscas no existe en su menú, "
    "dile con honestidad que su cuenta no tiene esa opción y quién la tiene. "
    "Mapa general: en el celular hay una barra abajo (Inicio o Mi día, y otros botones según la persona, y «Más», que abre todo el menú); "
    "arriba están «Radio», el botón «?» de ayuda y la campana de avisos; abajo a la izquierda el botón redondo del asistente (tú). "
    "La pastora y la coordinación tienen «Centros» (Supervisión, Personas y estructura, Ruta del discípulo, Evangelismo, etc.) y cada centro tiene sus botones adentro. "
    " La persona tiene la aplicación abierta mientras habla contigo y puede ir tocando lo que le digas: guíala paso a paso, "
    "un paso a la vez (dónde tocar, qué botón, qué menú) y espera a que te diga que ya llegó. Recibirás avisos automáticos con la pantalla "
    "en la que está; úsalos para orientarla («ya estás en Mi Célula: baja hasta…»), sin mencionarlos. Si dudas de lo que tiene delante, "
    "usa ver_pantalla. Para saber dónde está cada cosa usa buscar_manual; si no lo encuentras, dilo en vez de adivinar."
)

TOOLS = [
    {"type": "function", "name": "ver_pantalla", "description": "Lee lo que la persona tiene en pantalla AHORA: títulos, botones visibles, pestañas, campos, botones más abajo y la barra de abajo. Úsala SIEMPRE antes de dar una instrucción y después de cada paso, en vez de preguntar qué ve.",
     "parameters": {"type": "object", "properties": {}}},
    {"type": "function", "name": "menu_de_la_app", "description": "El menú completo de ESTA persona (los botones que ella tiene, en qué sección están y qué hay adentro de cada centro). Úsala para saber por dónde llegar a cualquier parte.",
     "parameters": {"type": "object", "properties": {}}},
    {"type": "function", "name": "como_va_persona", "description": "Resumen del trabajo de una persona (formularios, consolidación, visitas, precélula, exámenes). Úsala cuando pregunten cómo va alguien.",
     "parameters": {"type": "object", "properties": {"nombre": {"type": "string", "description": "Nombre y, si se sabe, apellido de la persona"}}, "required": ["nombre"]}},
    {"type": "function", "name": "mi_trabajo", "description": "Resumen del trabajo de quien está hablando (cómo voy, qué me falta).",
     "parameters": {"type": "object", "properties": {}}},
    {"type": "function", "name": "calendario", "description": "Próximas actividades aprobadas del Calendario 360 que le tocan a quien habla.",
     "parameters": {"type": "object", "properties": {"dias": {"type": "integer", "description": "Cuántos días hacia adelante (por defecto 30)"}}}},
    {"type": "function", "name": "buscar_manual", "description": "Busca en el Manual CAP y en la ayuda de la plataforma (cómo se hace algo, qué dice el modelo).",
     "parameters": {"type": "object", "properties": {"pregunta": {"type": "string"}}, "required": ["pregunta"]}},
]


ACTIVITY_TOOL = {"type": "function", "name": "actividad_en_la_plataforma",
    "description": "SOLO para la pastora: qué hizo una persona en la aplicación un día (si entró, cuántas veces, hora exacta de apertura y cierre, cuánto trabajó y cuánto la dejó abierta sin tocar, tiempo por sección, lo que guardó y el minuto a minuto). Úsala cuando pregunte qué hizo alguien en la plataforma.",
    "parameters": {"type": "object", "properties": {
        "nombre": {"type": "string", "description": "Nombre de la persona"},
        "fecha": {"type": "string", "description": "Día en formato AAAA-MM-DD. Si dice hoy, ayer o un día de la semana, conviértelo; si no dice, hoy. Si pide TODO (desde el principio, todo su historial) pon «todo»."},
        "hasta": {"type": "string", "description": "Opcional: último día (AAAA-MM-DD) si pregunta por varios días o una semana."}},
        "required": ["nombre"]}}


def _is_activity_viewer(user: dict) -> bool:
    from activity_log import is_viewer
    return is_viewer(user)


def is_admin(user: dict) -> bool:
    from access_control import is_general_coordinator, is_global_pastoral_authority
    return is_global_pastoral_authority(user) or is_general_coordinator(user)


async def access_doc() -> dict:
    return await db.voice_live_settings.find_one({"_id": "access"}) or {"_id": "access", "blocked_person_ids": []}


async def allowed(user: dict) -> bool:
    if is_admin(user):
        return True
    pid = user.get("person_id")
    return not pid or pid not in (await access_doc()).get("blocked_person_ids", [])


@router.get("/status")
async def status(current_user: dict = Depends(get_current_user)):
    return {"configured": bool(os.environ.get("OPENAI_API_KEY")), "allowed": await allowed(current_user), "can_manage": is_admin(current_user), "max_minutes": MAX_MINUTES}


@router.post("/session")
async def session(current_user: dict = Depends(get_current_user)):
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise HTTPException(status_code=503, detail="La voz en vivo todavía no está conectada (falta la clave en el servidor)")
    if not await allowed(current_user):
        raise HTTPException(status_code=403, detail="La voz en vivo no está habilitada para tu cuenta. Habla con coordinación.")
    day = date.today().isoformat()
    uid = str(current_user.get("user_id") or current_user.get("id") or current_user.get("email"))
    used = await db.voice_live_usage.count_documents({"user_id": uid, "day": day})
    if used >= DAILY_SESSIONS and not is_admin(current_user):
        raise HTTPException(status_code=429, detail="Ya usaste la voz en vivo muchas veces hoy. Mañana se abre otra vez.")
    name = (current_user.get("nombre") or current_user.get("name") or "").split(" ")[0]
    body = {"session": {
        "type": "realtime", "model": MODEL,
        "instructions": INSTRUCTIONS + (f" Quien habla se llama {name}." if name else "")
            + (f" Hoy es {date.today().isoformat()}. Quien habla es la PASTORA: puede preguntarte qué hizo cualquier persona en la plataforma "
               "(usa actividad_en_la_plataforma). Primero da el resumen del día (si entró, cuántas veces, cuánto trabajó y cuánto la dejó "
               "abierta sin tocar, y qué guardó); si pide profundizar en una entrada u hora, cuéntale el minuto a minuto y lo que guardó. "
               "Si pide todo, usa fecha «todo». Al final da la calificación (calificacion_general y la de cada día) y menciona su trabajo asignado "
               "(su_trabajo_asignado: formularios, consolidación, visitas). "
               "Di las horas a la manera hispana (por ejemplo «a las 4:05 de la tarde», «a las 9 de la noche») y las duraciones en palabras "
               "(«duró 15 minutos», «una hora y 5 minutos»). Cuenta cada entrada así: «entró a las…, salió a las…, duró…; fue a…, luego a…; guardó… o no guardó nada». "
               "Sé objetiva: di lo que muestran los datos, sin juzgar a la persona." if _is_activity_viewer(current_user) else ""),
        "audio": {"output": {"voice": VOICE}, "input": {
            # Menos sensible al ruido: filtra el ruido del teléfono (micrófono cerca de la boca) y espera
            # a que la persona termine de verdad antes de contestar (no salta con una taza o una voz de fondo).
            "noise_reduction": {"type": os.environ.get("VOICE_LIVE_NOISE", "near_field")},
            "turn_detection": {"type": "semantic_vad", "eagerness": os.environ.get("VOICE_LIVE_EAGERNESS", "low")},
        }},
        "tools": TOOLS + ([ACTIVITY_TOOL] if _is_activity_viewer(current_user) else []), "tool_choice": "auto",
    }}
    try:
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post("https://api.openai.com/v1/realtime/client_secrets", json=body,
                                  headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        if r.status_code >= 400:
            logger.warning("voice_live: OpenAI %s %s", r.status_code, r.text[:500])
            raise HTTPException(status_code=502, detail="El servicio de voz no respondió. Intenta otra vez en un momento.")
        data = r.json()
    except httpx.HTTPError:
        raise HTTPException(status_code=502, detail="No se pudo conectar con el servicio de voz.")
    secret = data.get("value") or (data.get("client_secret") or {}).get("value")
    if not secret:
        raise HTTPException(status_code=502, detail="El servicio de voz no dio una clave temporal.")
    await db.voice_live_usage.insert_one({"user_id": uid, "person_id": current_user.get("person_id"), "day": day, "at": datetime.now(timezone.utc)})
    return {"client_secret": secret, "model": MODEL, "max_minutes": MAX_MINUTES}


# ------------------------------------------------------------------ herramientas (solo lectura, con los permisos de quien habla)
class ToolCall(BaseModel):
    name: str = Field(..., max_length=40)
    arguments: Optional[Any] = None


def _n(items: list, key: str = "title", limit: int = 5) -> list:
    return [str(i.get(key) or "") for i in items[:limit] if i.get(key)]


COLOR = {"green": "cumplió", "yellow": "con algo tarde o justificado", "red": "con cosas atrasadas", "pending": "le toca entregar y todavía no ha hecho nada (está a tiempo)", "none": "sin tareas asignadas todavía"}


async def work_summary(person_id: str, viewer: dict) -> dict:
    from accountability import person_progress
    data = await person_progress(person_id, viewer)
    row = data.get("row") or {}
    out: dict = {"estado": COLOR.get(data.get("color") or "none"), "avance_general_pct": data.get("overall")}
    if row:
        f, c, v, w, e = row["forms"], row["consolidation"], row["visits"], row["work"], row["exams"]
        out["formularios"] = {"entregados": f["delivered"], "esperados": f["expected"], "atrasados": f["overdue"], "tarde": f["late"],
                              "ya_entrego": [f"{i['title']} ({i['period_label']})" for i in f["done_items"][:5]],
                              "le_toca_entregar": [f"{i['title']} ({i['period_label']}, vence {i.get('due')})" for i in f["pending_items"][:5]],
                              "atrasados_detalle": [f"{i['title']} ({i['period_label']})" for i in f["items"] if i.get("status") == "overdue"][:5]}
        out["consolidacion"] = {"casos": c["total"], "atrasados": c["overdue"], "detenidos": c["stalled"], "sin_proximo_paso": c["no_next"], "detalle": _n(c["items"])}
        out["visitas"] = {"total": v["total"], "bien": v["green"], "tarde": v["yellow"], "atrasadas": v["red"]}
        out["trabajo_asignado"] = {"hecho": w["done"], "atrasado": w["overdue"], "no_hecho": w["not_done"], "detalle": _n(w["items"])}
        out["examenes"] = {"aprobados": e["passed"], "por_reforzar": e["reinforce"], "vencidos": e["overdue"]}
        out["formularios_pedidos_atrasados"] = row["requests"]["overdue"]
    try:
        since = datetime.now(timezone.utc) - timedelta(days=14)
        out["b002_ultimas_2_semanas"] = await db.cap_form_submissions.count_documents({"form_code": "B-002", "author_person_id": person_id, "status": {"$in": ["submitted", "reviewed"]}, "submitted_at": {"$gte": since}})
    except Exception:  # noqa: BLE001
        pass
    return out


async def find_people(name: str) -> list[dict]:
    from cap_forms import accent_pattern
    words = [accent_pattern(w) for w in name.strip().split()[:3] if w]
    if not words:
        return []
    fields = ("nombre", "apellido", "apellidos", "segundo_apellido")
    query = {"$and": [{"$or": [{f: {"$regex": w, "$options": "i"}} for f in fields]} for w in words],
             "merged_into_person_id": {"$exists": False}, "is_archived": {"$ne": True}}
    return [{"person_id": str(p["_id"]), "name": " ".join(x for x in [p.get("nombre"), p.get("apellido") or p.get("apellidos")] if x)}
            async for p in db.persons.find(query, {"nombre": 1, "apellido": 1, "apellidos": 1}).limit(6)]


@router.post("/tool")
async def run_tool(call: ToolCall, current_user: dict = Depends(get_current_user)):
    if not await allowed(current_user):
        raise HTTPException(status_code=403, detail="Sin acceso a la voz en vivo")
    args = call.arguments
    if isinstance(args, str):
        try:
            args = json.loads(args or "{}")
        except ValueError:
            args = {}
    args = args or {}
    try:
        return {"output": await _tool(call.name, args, current_user)}
    except HTTPException as exc:
        return {"output": {"error": exc.detail}}
    except Exception:  # noqa: BLE001
        logger.exception("voice_live tool %s", call.name)
        return {"output": {"error": "No pude consultar ese dato ahora."}}


async def _tool(name: str, args: dict, user: dict) -> dict:
    from accountability import can_see_person
    if name == "mi_trabajo":
        if not user.get("person_id"):
            return {"error": "Tu cuenta no está vinculada a una ficha de persona."}
        return {"persona": "quien habla", **await work_summary(user["person_id"], user)}
    if name == "como_va_persona":
        people = await find_people(str(args.get("nombre") or ""))
        visible = [p for p in people if await can_see_person(user, p["person_id"])]
        if not people:
            return {"error": "No encontré a nadie con ese nombre."}
        if not visible:
            return {"error": "No tienes permiso para ver el trabajo de esa persona. Solo lo ven ella misma, su líder inmediato, la pastora y la coordinación."}
        if len(visible) > 1:
            return {"varias_personas": [p["name"] for p in visible], "nota": "Pregunta a cuál se refiere (con apellido)."}
        out = {"persona": visible[0]["name"], **await work_summary(visible[0]["person_id"], user)}
        # Si es la coordinación general (Pamela): cómo va su trabajo de coordinación (solo para la pastora).
        try:
            from access_control import is_general_coordinator, is_global_pastoral_authority
            acct = await db.users.find_one({"person_id": visible[0]["person_id"], "is_active": {"$ne": False}}, {"_id": 0, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1})
            if acct and is_general_coordinator(acct) and is_global_pastoral_authority(user):
                from resolve_today import overview
                h = (await overview(current_user=user))["health"]
                out["su_trabajo_de_coordinacion"] = {"estado": h["text"], "color": h["color"], "personas_atrasadas_sin_atender_2_dias": h["unattended"],
                                                     "personas_atrasadas": h["behind"], "acciones_ultimos_7_dias": h["actions_7d"], "fichas_incompletas": h["incomplete"],
                                                     "fichas_incompletas_hace_una_semana": h["incomplete_week_ago"]}
        except Exception:  # noqa: BLE001
            logger.exception("voice_live: salud de coordinación")
        return out
    if name == "calendario":
        from church_calendar import list_calendar
        days = max(1, min(int(args.get("dias") or 30), 120))
        today = date.today()
        data = await list_calendar(today.isoformat(), (today + timedelta(days=days)).isoformat(), user)
        evs = [e for e in data.get("events", []) if e.get("status") == "approved"][:12]
        return {"actividades": [{"titulo": e.get("title"), "fecha": e.get("start_date"), "hasta": e.get("end_date"), "hora": e.get("start_time"), "lugar": e.get("location")} for e in evs]}
    if name == "buscar_manual":
        from platform_help import audience_tags, search, search_manual
        q = str(args.get("pregunta") or "")
        manual = [{"titulo": s["title"], "pagina": s.get("page"), "texto": s["text"][:1500]} for s in search_manual(q, limit=3)]
        help_ = [{"titulo": a["title"], "respuesta": a.get("answer"), "pasos": a.get("steps", [])} for _, a in search(q, await audience_tags(user), limit=3)]
        return {"manual_cap": manual, "ayuda_plataforma": help_}
    if name == "actividad_en_la_plataforma":
        if not _is_activity_viewer(user):
            return {"error": "Solo la pastora puede ver la actividad de las personas en la plataforma."}
        import re as _re
        from activity_log import user_detail
        people = await find_people(str(args.get("nombre") or ""))
        if not people:
            return {"error": "No encontré a nadie con ese nombre."}
        if len(people) > 1:
            return {"varias_personas": [p["name"] for p in people], "nota": "Pregunta a cuál se refiere (con apellido)."}
        acct = await db.users.find_one({"person_id": people[0]["person_id"], "is_active": {"$ne": False}}, {"_id": 1})
        if not acct:
            return {"persona": people[0]["name"], "nota": "Esta persona no tiene cuenta en la plataforma, así que no puede entrar."}
        start = str(args.get("fecha") or date.today().isoformat())
        end = str(args.get("hasta") or start)
        if start == "todo":
            end = date.today().isoformat() if end == "todo" else end
        elif not _re.fullmatch(r"\d{4}-\d{2}-\d{2}", start):
            start = end = date.today().isoformat()
        if not _re.fullmatch(r"\d{4}-\d{2}-\d{2}", end):
            end = date.today().isoformat()
        data = await user_detail(str(acct["_id"]), start=start, end=end, current_user=user)
        if not data["items"]:
            return {"persona": people[0]["name"], "desde": start, "hasta": end, "resultado": "No entró a la plataforma en esos días."}
        dias = []
        detallado = len(data["items"]) <= 3  # para muchos días, sin el minuto a minuto (se pide por día)
        for d in data["items"]:
            entradas = []
            for i, x in enumerate(d["sessions"], 1):
                entradas.append({"entrada": i, "abrio": x["start"], "cerro": x["end"], "duracion_segundos": x["seconds"],
                                 "minutos_trabajando": x["active_minutes"], "minutos_sin_tocar": x["idle_minutes"],
                                 "tiempo_por_seccion": x["by_section"], "lo_que_guardo": x["actions"] or "nada",
                                 "calificacion": (x.get("rating") or {}).get("texto"),
                                 "recorrido": [{"hora": r["at"], "fue_a": r["section"], "segundos_alli": r["seconds"]} for r in (x.get("route") or [])][:60],
                                 **({"minuto_a_minuto": [{"de": t["from"], "a": t["to"], "seccion": t["section"], "estado": "usándola" if t["active"] else "abierta sin tocar"} for t in x["timeline"]]} if detallado else {})})
            dias.append({"dia": d["day"], "veces_que_entro": len(d["sessions"]) or d["visits"], "minutos_en_pantalla": d["minutes"],
                         "minutos_sin_tocar": d.get("idle_minutes", 0), "cosas_guardadas": d.get("actions", 0),
                         "calificacion_del_dia": (d.get("rating") or {}).get("texto"), "entradas": entradas})
        from activity_log import rate
        tot_idle = sum(x["minutos_sin_tocar"] for x in dias)
        tot_min = sum(x["minutos_en_pantalla"] for x in dias)
        tot_act = sum(x["cosas_guardadas"] for x in dias)
        general = rate(max(0, tot_min - tot_idle), tot_idle, tot_act)
        out = {"persona": people[0]["name"], "desde": data["start"], "hasta": data["end"], "dias_que_entro": len(dias),
               "calificacion_general": general["texto"], "nota": "La calificación mide el uso de la plataforma (activo y lo guardado), no a la persona. Los datos empiezan desde que se activó la medición.",
               "dias": dias}
        try:
            out["su_trabajo_asignado"] = await work_summary(people[0]["person_id"], user)
        except Exception:  # noqa: BLE001
            pass
        return out
    return {"error": "Herramienta desconocida"}


# ------------------------------------------------------------------ quién la tiene (la pastora o la coordinación la quitan o la devuelven)
class AccessInput(BaseModel):
    person_id: str = Field(..., max_length=40)
    blocked: bool


@router.get("/access")
async def get_access(current_user: dict = Depends(get_current_user)):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación")
    from bson import ObjectId
    ids = (await access_doc()).get("blocked_person_ids", [])
    oids = [ObjectId(i) for i in ids if ObjectId.is_valid(i)]
    people = [{"person_id": str(p["_id"]), "name": " ".join(x for x in [p.get("nombre"), p.get("apellido")] if x)} async for p in db.persons.find({"_id": {"$in": oids}}, {"nombre": 1, "apellido": 1})]
    return {"blocked": people}


@router.put("/access")
async def set_access(payload: AccessInput, current_user: dict = Depends(get_current_user)):
    if not is_admin(current_user):
        raise HTTPException(status_code=403, detail="Solo la pastora o la coordinación")
    op = "$addToSet" if payload.blocked else "$pull"
    await db.voice_live_settings.update_one({"_id": "access"}, {op: {"blocked_person_ids": payload.person_id}}, upsert=True)
    return await get_access(current_user)
