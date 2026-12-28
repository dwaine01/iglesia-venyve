"""Puerta 2 · CAP: guardias de bienvenida y Fiesta de Bienvenida al Reino.

Instrumentos (protocolo oficial, implementación enero 2027):
- Calendario de guardias: cada semana (miércoles, sábado, domingo) un grupo frontal de guardia y otro
  de ayuno. Ningún grupo tiene guardia y ayuno el mismo fin de semana. Todo cambio queda anotado. El
  grupo de guardia de la semana es el que recibe las visitas en la plataforma (rotación de visitas).
- CAP-P2-001 · Hoja semanal de control de guardia: la llena el grupo de guardia.
- CAP-P2-002 · Fiesta de Bienvenida al Reino: cada red planifica, prepara, desarrolla y controla su
  fiesta. Las tres primeras van supervisadas por la Puerta 2; la coordinadora firma.
- CAP-P2-003 · Formulario de evaluación y supervisión: la coordinadora de la Puerta 2 califica cada fiesta
  de 1 a 3 (o N/A), con resultado, plan de mejora, recomendación y revisión de la dirección general.

Todo se guarda en el 360 y se califica (porcentaje de lo cumplido); imprimir es solo una copia.
Pueden administrar: la pastora, la coordinación general (Pamela, directora de CAP) y la coordinadora
de la Puerta 2 (Sofy). Cada grupo frontal llena lo suyo (líder, colíder e integrantes).
"""
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

router = APIRouter(prefix="/api/door2", tags=["door2-cap"])
DOOR = "door_2"

GUARD_ITEMS = [
    ("iglesia", "Nombre de la iglesia y Puerta 2"),
    ("fecha_grupo", "Fecha y grupo frontal responsable"),
    ("recepcion", "Recepción y atención de los visitantes"),
    ("tableta", "Registro digital en la tableta"),
    ("verificacion", "Verificación de los datos registrados"),
    ("invito", "Indicar quién invitó a cada visitante o si llegó sin invitación"),
    ("libros", "Control y revisión de los libros correspondientes"),
    ("incidencias", "Informe de incidencias"),
    ("firma", "Firma del responsable de la guardia"),
]
PREP_ITEMS = [
    ("identificar", "Identificar a las personas que se invitarán"),
    ("convocar", "Convocar a los invitados y confirmar su asistencia"),
    ("direccion", "Verificar que se comunicaron la dirección, la fecha y la hora correctas"),
    ("necesidades", "Identificar las necesidades particulares de los invitados"),
    ("tareas", "Distribuir las tareas entre los integrantes de la red"),
    ("lugar", "Preparar el lugar de la reunión"),
    ("materiales", "Coordinar con Wanda la entrega de los materiales"),
    ("cuestionarios", "Preparar los cuestionarios oficiales"),
    ("refrigerio", "Organizar el refrigerio"),
    ("informar", "Informar a Sofy sobre la programación de la fiesta"),
    ("supervision", "Confirmar la supervisión correspondiente"),
]
PROGRAM_ITEMS = [
    ("recepcion", "6.1 Recepción y saludo personal", 10),
    ("oracion_inicial", "6.2 Oración inicial", 5),
    ("presentacion", "6.3 Presentación de responsables y participantes", 10),
    ("iglesia", "6.4 Conociendo nuestra iglesia", 10),
    ("consolidacion", "6.5 Consolidación y discipulado", 10),
    ("cuestionario", "6.6 Cuestionario «Ven y conócenos»", 10),
    ("intereses", "6.7 Intereses y áreas de servicio", 10),
    ("preguntas", "6.8 Preguntas e inquietudes", 5),
    ("oracion_final", "6.9 Oración final y confraternidad", 15),
]
CONTROL_ITEMS = [
    ("asistencia", "Se verificó la asistencia"),
    ("programa", "Se completó el programa establecido"),
    ("cuestionarios", "Se usaron los cuestionarios oficiales"),
    ("necesidades", "Se identificaron las necesidades de atención"),
    ("mentores", "Se verificó la asignación de mentores"),
    ("pastoral", "Se remitieron los casos que requieren atención pastoral"),
    ("software", "Se registró la actividad en el software CAP"),
    ("recursos", "Se verificó el control de los recursos utilizados"),
    ("coordinadora", "Se informó a la coordinadora de la Puerta 2"),
]
STAGES = ["Primera ocasión", "Segunda ocasión", "Tercera ocasión", "Supervisión adicional", "Régimen regular autorizado"]


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


async def is_coordinator(user: dict) -> bool:
    """Pastora, coordinación general, o coordinador/a (o líder) de la Puerta 2."""
    if is_global_pastoral_authority(user) or is_general_coordinator(user):
        return True
    me = user.get("person_id")
    return bool(me and await db.door_assignments.find_one({"person_id": me, "door_key": DOOR, "active": True, "role": {"$in": ["supervisor", "door_leader"]}}, {"_id": 1}))


async def my_groups(user: dict) -> set[str]:
    me = user.get("person_id")
    return set(await db.front_group_assignments.distinct("front_group_id", {"person_id": me, "active": True})) if me else set()


async def group_names() -> dict:
    """Las redes que hacen guardia y fiesta: las ramas (sin el grupo principal de la pastora), con sus líderes."""
    from front_group_visitor_duty import branch_groups
    return {g["id"]: g["name"] for g in await branch_groups()}


def score(checks: dict, items) -> int:
    keys = [i[0] for i in items]
    return round(100 * sum(1 for k in keys if checks.get(k)) / len(keys)) if keys else 0


def clean_checks(checks: dict, items) -> dict:
    keys = {i[0] for i in items}
    return {k: bool(v) for k, v in (checks or {}).items() if k in keys}


def as_date(value: str) -> date:
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Fecha inválida") from exc


# ------------------------------------------------------------------ calendario de guardias
class GuardWeekInput(BaseModel):
    wednesday: str = Field(..., max_length=10)          # miércoles de esa semana (YYYY-MM-DD)
    guard_group_id: Optional[str] = Field(default=None, max_length=80)
    fast_group_id: Optional[str] = Field(default=None, max_length=80)
    note: Optional[str] = Field(default=None, max_length=300)


def week_days(wed: date) -> dict:
    return {"wednesday": wed.isoformat(), "saturday": (wed + timedelta(days=3)).isoformat(), "sunday": (wed + timedelta(days=4)).isoformat()}


async def guard_week_for(day: date) -> Optional[dict]:
    """La semana de guardia que cubre ese día (de lunes a domingo alrededor del miércoles)."""
    monday = day - timedelta(days=day.weekday())
    return await db.door2_guard_weeks.find_one({"wednesday": (monday + timedelta(days=2)).isoformat()}, {"_id": 0})


@router.get("/calendar", response_model=dict)
async def calendar(current_user: dict = Depends(get_current_user)):
    names = await group_names()
    today = date.today()
    weeks = await db.door2_guard_weeks.find({"wednesday": {"$gte": (today - timedelta(days=35)).isoformat()}}, {"_id": 0}).sort("wednesday", 1).to_list(60)
    sheets = {s["wednesday"]: s async for s in db.door2_guard_sheets.find({"wednesday": {"$in": [w["wednesday"] for w in weeks]}}, {"_id": 0, "wednesday": 1, "score": 1, "submitted": 1})}
    items = [{**w, **week_days(date.fromisoformat(w["wednesday"])), "guard_name": names.get(w.get("guard_group_id")), "fast_name": names.get(w.get("fast_group_id")),
              "sheet": sheets.get(w["wednesday"])} for w in weeks]
    return {"items": items, "groups": [{"id": k, "name": v} for k, v in sorted(names.items(), key=lambda x: x[1].lower())],
            "can_manage": await is_coordinator(current_user), "guard_items": [{"key": k, "label": l} for k, l in GUARD_ITEMS]}


@router.put("/calendar", response_model=dict)
async def save_week(payload: GuardWeekInput, current_user: dict = Depends(get_current_user)):
    if not await is_coordinator(current_user):
        raise HTTPException(status_code=403, detail="Solo la coordinadora de la Puerta 2, la coordinación o la pastora")
    wed = as_date(payload.wednesday)
    if wed.weekday() != 2:
        raise HTTPException(status_code=422, detail="La semana se marca por su miércoles")
    if payload.guard_group_id and payload.guard_group_id == payload.fast_group_id:
        raise HTTPException(status_code=422, detail="Ningún grupo tiene ayuno y guardia de bienvenida el mismo fin de semana")
    names = await group_names()
    for gid in (payload.guard_group_id, payload.fast_group_id):
        if gid and gid not in names:
            raise HTTPException(status_code=422, detail="Ese grupo frontal no está activo")
    previous = await db.door2_guard_weeks.find_one({"wednesday": wed.isoformat()}, {"_id": 0})
    change = {"at": now_utc(), "by": current_user.get("nombre"), "guard_group_id": payload.guard_group_id, "fast_group_id": payload.fast_group_id, "note": payload.note}
    await db.door2_guard_weeks.update_one({"wednesday": wed.isoformat()}, {
        "$set": {"wednesday": wed.isoformat(), "guard_group_id": payload.guard_group_id, "fast_group_id": payload.fast_group_id, "updated_at": now_utc()},
        "$push": {"changes": change}}, upsert=True)
    if payload.guard_group_id and (previous or {}).get("guard_group_id") != payload.guard_group_id:
        try:
            from portal_notifications import notify_persons
            people = await db.front_group_assignments.distinct("person_id", {"front_group_id": payload.guard_group_id, "active": True})
            await notify_persons(people, "door2_guard", "A tu grupo le toca la guardia de bienvenida",
                                 f"Semana del miércoles {wed.day}/{wed.month}: reciban, registren y atiendan a los visitantes. Al final, llenen la hoja de guardia en la Puerta 2.", link="/puerta-2")
        except Exception:  # noqa: BLE001
            pass
    return await calendar(current_user)


# ------------------------------------------------------------------ CAP-P2-001 hoja semanal de guardia
class GuardSheetInput(BaseModel):
    wednesday: str = Field(..., max_length=10)
    checks: dict = Field(default_factory=dict)
    visitors: Optional[int] = Field(default=None, ge=0, le=500)
    incidents: Optional[str] = Field(default=None, max_length=3000)
    signed_by: Optional[str] = Field(default=None, max_length=120)
    submit: bool = False


async def can_fill_sheet(user: dict, week: Optional[dict]) -> bool:
    if await is_coordinator(user):
        return True
    return bool(week and week.get("guard_group_id") in await my_groups(user))


@router.get("/guard-sheet/{wednesday}", response_model=dict)
async def get_sheet(wednesday: str, current_user: dict = Depends(get_current_user)):
    wed = as_date(wednesday)
    week = await db.door2_guard_weeks.find_one({"wednesday": wed.isoformat()}, {"_id": 0})
    names = await group_names()
    sheet = await db.door2_guard_sheets.find_one({"wednesday": wed.isoformat()}, {"_id": 0}) or {}
    return {"wednesday": wed.isoformat(), **week_days(wed), "guard_group": names.get((week or {}).get("guard_group_id")),
            "items": [{"key": k, "label": l} for k, l in GUARD_ITEMS], "sheet": sheet, "can_fill": await can_fill_sheet(current_user, week)}


@router.put("/guard-sheet", response_model=dict)
async def save_sheet(payload: GuardSheetInput, current_user: dict = Depends(get_current_user)):
    wed = as_date(payload.wednesday)
    week = await db.door2_guard_weeks.find_one({"wednesday": wed.isoformat()}, {"_id": 0})
    if not await can_fill_sheet(current_user, week):
        raise HTTPException(status_code=403, detail="La llena el grupo de guardia de esa semana o la Puerta 2")
    checks = clean_checks(payload.checks, GUARD_ITEMS)
    if payload.submit and not (payload.signed_by or "").strip():
        raise HTTPException(status_code=422, detail="Falta el nombre del responsable que firma la guardia")
    fields = {"wednesday": wed.isoformat(), "group_id": (week or {}).get("guard_group_id"), "checks": checks, "visitors": payload.visitors,
              "incidents": (payload.incidents or "").strip() or None, "signed_by": (payload.signed_by or "").strip() or None,
              "score": score(checks, GUARD_ITEMS), "updated_at": now_utc(), "updated_by": current_user.get("nombre")}
    if payload.submit:
        fields.update({"submitted": True, "submitted_at": now_utc()})
    await db.door2_guard_sheets.update_one({"wednesday": wed.isoformat()}, {"$set": fields}, upsert=True)
    return await get_sheet(wed.isoformat(), current_user)


# ------------------------------------------------------------------ CAP-P2-002 Fiesta de Bienvenida
class PartyInput(BaseModel):
    party_id: Optional[str] = Field(default=None, max_length=80)
    group_id: str = Field(..., max_length=80)
    date: str = Field(..., max_length=10)
    time: Optional[str] = Field(default=None, max_length=5)
    place: Optional[str] = Field(default=None, max_length=200)
    responsibles: Optional[str] = Field(default=None, max_length=300)
    invited: Optional[int] = Field(default=None, ge=0, le=500)
    attended: Optional[int] = Field(default=None, ge=0, le=500)
    prep: dict = Field(default_factory=dict)
    program: dict = Field(default_factory=dict)
    control: dict = Field(default_factory=dict)
    notes: Optional[str] = Field(default=None, max_length=4000)
    signed_by_red: Optional[str] = Field(default=None, max_length=120)
    submit: bool = False


async def can_fill_party(user: dict, group_id: str) -> bool:
    return await is_coordinator(user) or group_id in await my_groups(user)


async def party_view(doc: dict, names: dict) -> dict:
    return {**{k: v for k, v in doc.items() if k != "_id"}, "group_name": names.get(doc.get("group_id")) or "Grupo frontal"}


@router.get("/parties", response_model=dict)
async def parties(current_user: dict = Depends(get_current_user)):
    names = await group_names()
    coord = await is_coordinator(current_user)
    query = {} if coord else {"group_id": {"$in": list(await my_groups(current_user))}}
    docs = await db.door2_parties.find(query, {"_id": 0}).sort("date", -1).to_list(300)
    mine = sorted(await my_groups(current_user))
    return {"items": [await party_view(d, names) for d in docs], "can_manage": coord,
            "groups": [{"id": k, "name": v} for k, v in sorted(names.items(), key=lambda x: x[1].lower()) if coord or k in mine],
            "prep_items": [{"key": k, "label": l} for k, l in PREP_ITEMS], "program_items": [{"key": k, "label": l, "minutes": m} for k, l, m in PROGRAM_ITEMS],
            "control_items": [{"key": k, "label": l} for k, l in CONTROL_ITEMS], "stages": STAGES}


@router.put("/parties", response_model=dict)
async def save_party(payload: PartyInput, current_user: dict = Depends(get_current_user)):
    if not await can_fill_party(current_user, payload.group_id):
        raise HTTPException(status_code=403, detail="La llena la red de ese grupo frontal o la Puerta 2")
    day = as_date(payload.date)
    party_id = payload.party_id or str(uuid4())
    existing = await db.door2_parties.find_one({"party_id": party_id}, {"_id": 0}) if payload.party_id else None
    if payload.party_id and not existing:
        raise HTTPException(status_code=404, detail="Fiesta no encontrada")
    if existing and existing.get("approved"):
        raise HTTPException(status_code=409, detail="Esta fiesta ya la firmó la coordinadora")
    # Etapa de supervisión: cuenta las fiestas anteriores de la red (las tres primeras van supervisadas).
    before = await db.door2_parties.count_documents({"group_id": payload.group_id, "party_id": {"$ne": party_id}, "date": {"$lt": day.isoformat()}})
    authorized = await db.door2_regular.find_one({"_id": payload.group_id})
    stage = STAGES[4] if authorized else (STAGES[before] if before < 3 else STAGES[3])
    prep, program, control = clean_checks(payload.prep, PREP_ITEMS), clean_checks(payload.program, PROGRAM_ITEMS), clean_checks(payload.control, CONTROL_ITEMS)
    total = len(PREP_ITEMS) + len(PROGRAM_ITEMS) + len(CONTROL_ITEMS)
    done = sum(prep.values()) + sum(program.values()) + sum(control.values())
    if payload.submit and not (payload.signed_by_red or "").strip():
        raise HTTPException(status_code=422, detail="Falta la firma del responsable de la red")
    fields = {"party_id": party_id, "group_id": payload.group_id, "date": day.isoformat(), "time": payload.time, "place": payload.place,
              "responsibles": payload.responsibles, "invited": payload.invited, "attended": payload.attended, "prep": prep, "program": program,
              "control": control, "notes": (payload.notes or "").strip() or None, "signed_by_red": (payload.signed_by_red or "").strip() or None,
              "stage": stage, "score": round(100 * done / total), "updated_at": now_utc(), "updated_by": current_user.get("nombre")}
    if payload.submit:
        fields.update({"submitted": True, "submitted_at": now_utc()})
    await db.door2_parties.update_one({"party_id": party_id}, {"$set": fields, "$setOnInsert": {"created_at": now_utc(), "created_by": current_user.get("nombre")}}, upsert=True)
    if payload.submit and not (existing or {}).get("submitted"):
        try:
            from portal_notifications import notify_persons
            coords = await db.door_assignments.distinct("person_id", {"door_key": DOOR, "active": True, "role": {"$in": ["supervisor", "door_leader"]}})
            names = await group_names()
            await notify_persons(coords, "door2_party", "Fiesta de Bienvenida para firmar",
                                 f"{names.get(payload.group_id, 'Una red')} entregó el control de su fiesta del {day.day}/{day.month}. Revísala y fírmala.", link="/puerta-2?tab=fiestas")
        except Exception:  # noqa: BLE001
            pass
    return await parties(current_user)


class ApproveInput(BaseModel):
    party_id: str
    approve: bool = True
    note: Optional[str] = Field(default=None, max_length=1000)
    authorize_regular: bool = False   # la red ya puede seguir sin supervisión presencial permanente


@router.post("/parties/approve", response_model=dict)
async def approve_party(payload: ApproveInput, current_user: dict = Depends(get_current_user)):
    if not await is_coordinator(current_user):
        raise HTTPException(status_code=403, detail="Solo la coordinadora de la Puerta 2")
    doc = await db.door2_parties.find_one({"party_id": payload.party_id}, {"_id": 0})
    if not doc:
        raise HTTPException(status_code=404, detail="Fiesta no encontrada")
    await db.door2_parties.update_one({"party_id": payload.party_id}, {"$set": {
        "approved": payload.approve, "approved_by": current_user.get("nombre") if payload.approve else None,
        "approved_at": now_utc() if payload.approve else None, "coordinator_note": payload.note}})
    if payload.authorize_regular:
        await db.door2_regular.update_one({"_id": doc["group_id"]}, {"$set": {"by": current_user.get("nombre"), "at": now_utc()}}, upsert=True)
    return await parties(current_user)


# ------------------------------------------------------------------ CAP-P2-003 · evaluación y supervisión
EVAL_STAGES = ["Primera fiesta de bienvenida", "Segunda fiesta de bienvenida", "Tercera fiesta de bienvenida", "Evaluación adicional"]
EVAL_SECTIONS = [
    ("prep", "Preparación y organización", [
        ("plan", "Planificación anticipada"), ("invites", "Convocatoria y confirmación de invitados"),
        ("comms", "Comunicación correcta de fecha, hora y lugar"), ("roles", "Distribución de responsabilidades"),
        ("place", "Preparación del lugar"), ("materials", "Disponibilidad de materiales y cuestionarios"),
        ("punctual", "Puntualidad y organización")]),
    ("protocol", "Ejecución del protocolo", [
        ("welcome", "Recepción cálida y personalizada"), ("ambience", "Ambiente espiritual y familiar"),
        ("program", "Desarrollo del programa oficial"), ("church", "Claridad en la presentación de la iglesia"),
        ("vision", "Presentación correcta de la visión y misión"), ("process", "Explicación del proceso de consolidación y discipulado"),
        ("forms", "Manejo de los cuestionarios oficiales"), ("questions", "Atención a preguntas e inquietudes"),
        ("time", "Manejo adecuado del tiempo"), ("prayer", "Oración y confraternidad")]),
    ("team", "Equipo responsable", [
        ("teamwork", "Trabajo en equipo"), ("team_comms", "Comunicación entre los integrantes"),
        ("duties", "Cumplimiento de las responsabilidades asignadas"), ("attitude", "Actitud de servicio y sensibilidad espiritual"),
        ("solve", "Capacidad para resolver situaciones operativas"), ("teachable", "Disposición para recibir orientación y corrección")]),
    ("followup", "Seguimiento posterior", [
        ("software", "Registro de la actividad en el software (CAP)"), ("needs", "Identificación de las necesidades particulares"),
        ("mentors", "Verificación de la asignación de mentores"), ("provisional", "Continuidad del acompañamiento provisional cuando corresponde"),
        ("pastoral", "Canalización de necesidades de atención pastoral"), ("books", "Control de libros y materiales"),
        ("report", "Comunicación de resultados a la coordinadora")]),
]
RECOMMENDATIONS = {"next": "Continuar con la siguiente etapa de supervisión", "train": "Reforzar la capacitación del equipo",
                   "extra": "Realizar una evaluación adicional", "regular": "Recomendar autorización para el funcionamiento regular"}


def eval_result(scores: dict) -> dict:
    """3 satisfactorio · 2 en desarrollo · 1 insatisfactorio · N/A no cuenta. Porcentaje = puntos / (3 × criterios que aplican)."""
    vals = [v for v in scores.values() if v in (1, 2, 3)]
    if not vals:
        return {"points": 0, "possible": 0, "percent": None, "classification": None}
    pct = round(100 * sum(vals) / (3 * len(vals)))
    label = "Satisfactorio" if pct >= 90 else "En desarrollo" if pct >= 75 else "Requiere acompañamiento"
    return {"points": sum(vals), "possible": 3 * len(vals), "percent": pct, "classification": label}


def clean_scores(scores: dict) -> dict:
    keys = {k for _, _, items in EVAL_SECTIONS for k, _ in items}
    out = {}
    for k, v in (scores or {}).items():
        if k in keys and (v in (1, 2, 3) or v == "na"):
            out[k] = v
    return out


class EvaluationInput(BaseModel):
    evaluation_id: Optional[str] = Field(default=None, max_length=80)
    group_id: str = Field(..., max_length=80)
    party_id: Optional[str] = Field(default=None, max_length=80)
    date: str = Field(..., max_length=10)
    stage: str = Field(..., max_length=60)
    invited: Optional[int] = Field(default=None, ge=0, le=500)
    attended: Optional[int] = Field(default=None, ge=0, le=500)
    scores: dict = Field(default_factory=dict)
    strengths: Optional[str] = Field(default=None, max_length=3000)
    improvements: Optional[str] = Field(default=None, max_length=3000)
    actions: Optional[str] = Field(default=None, max_length=3000)
    actions_owner: Optional[str] = Field(default=None, max_length=120)
    actions_due: Optional[str] = Field(default=None, max_length=10)
    recommendation: Optional[str] = Field(default=None, max_length=20)
    # Faltas de integridad doctrinal, confidencialidad, trato respetuoso o continuidad del cuidado: se corrigen siempre.
    serious_faults: bool = False
    serious_note: Optional[str] = Field(default=None, max_length=2000)
    signed_by_red: Optional[str] = Field(default=None, max_length=120)
    submit: bool = False   # la coordinadora firma y la entrega


async def red_leaders(group_id: str) -> str:
    from front_group_visitor_duty import names_by_person
    g = await db.front_groups.find_one({"front_group_id": group_id}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
    ids = [x for x in [(g or {}).get("primary_leader_person_id"), (g or {}).get("co_leader_person_id")] if x]
    names = await names_by_person(ids)
    return " y ".join(names[x] for x in ids if names.get(x))


def red_health(evals: list) -> dict:
    """Salud de la red según sus evaluaciones firmadas (la plataforma la saca sola; nadie tiene que leerlas).
    Mira las 3 últimas: promedio, si va subiendo o bajando, los puntos que fallan una y otra vez y las faltas graves."""
    done = sorted([e for e in evals if e.get("submitted") and (e.get("result") or {}).get("percent") is not None], key=lambda e: e.get("date") or "")
    if not done:
        return {"level": None, "label": "Sin evaluar", "average": None, "trend": None, "recurring": [], "serious": False, "count": 0}
    last = done[-3:]
    avg = round(sum(e["result"]["percent"] for e in last) / len(last))
    # Tendencia: pendiente de las últimas (hasta 4) evaluaciones, en puntos por fiesta. Alerta temprana:
    # dos bajadas seguidas, aunque todavía esté bien.
    pts = [e["result"]["percent"] for e in done[-4:]]
    slope = None
    if len(pts) >= 2:
        n = len(pts); mx = (n - 1) / 2; my = sum(pts) / n
        slope = round(sum((i - mx) * (p - my) for i, p in enumerate(pts)) / sum((i - mx) ** 2 for i in range(n)), 1)
    trend = None if slope is None else ("sube" if slope >= 2 else "baja" if slope <= -2 else "igual")
    falling = len(pts) >= 3 and pts[-1] < pts[-2] < pts[-3]
    labels = {k: l for _, _, items in EVAL_SECTIONS for k, l in items}
    weak: dict = {}
    for e in last:
        for k, v in (e.get("scores") or {}).items():
            if v in (1, 2):
                weak[k] = weak.get(k, 0) + 1
    recurring = [labels[k] for k, n in sorted(weak.items(), key=lambda x: -x[1]) if n >= 2 and k in labels]
    serious = bool(last[-1].get("serious_faults"))
    if serious or avg < 75 or len(recurring) >= 4:
        level, label = "risk", "En riesgo: la pastora debe intervenir"
    elif avg < 90 or recurring or trend == "baja" or falling:
        level, label = "watch", "Necesita atención"
    else:
        level, label = "good", "Sana"
    return {"level": level, "label": label, "average": avg, "trend": trend, "slope": slope, "early_warning": falling,
            "recurring": recurring[:5], "serious": serious, "count": len(done), "last_date": last[-1].get("date"),
            "series": [{"date": e.get("date"), "percent": e["result"]["percent"], "stage": e.get("stage")} for e in done[-8:]]}


async def evaluations_view(current_user: dict) -> dict:
    names = await group_names()
    coord = await is_coordinator(current_user)
    mine = await my_groups(current_user)
    query = {} if coord else {"group_id": {"$in": list(mine)}, "submitted": True}
    docs = await db.door2_evaluations.find(query, {"_id": 0}).sort("date", -1).to_list(300)
    history: dict = {}
    for d in sorted(docs, key=lambda x: x.get("date") or ""):
        if d.get("submitted"):
            history.setdefault(d["group_id"], []).append({"stage": d.get("stage"), "date": d.get("date"), "percent": (d.get("result") or {}).get("percent"),
                                                          "classification": (d.get("result") or {}).get("classification")})
    items = [{**d, "group_name": names.get(d.get("group_id")) or "Grupo frontal", "history": history.get(d.get("group_id"), [])} for d in docs]
    by_group: dict = {}
    for d in docs:
        by_group.setdefault(d["group_id"], []).append(d)
    health = sorted([{"group_id": gid, "name": names.get(gid) or "Grupo frontal", **red_health(evs)} for gid, evs in by_group.items()],
                    key=lambda h: ({"risk": 0, "watch": 1, "good": 2}.get(h["level"], 3), h["name"].lower()))
    return {"items": items, "health": health, "can_manage": coord,
            "groups": [{"id": k, "name": v} for k, v in sorted(names.items(), key=lambda x: x[1].lower())] if coord else [],
            "sections": [{"key": k, "title": t, "items": [{"key": a, "label": b} for a, b in items_]} for k, t, items_ in EVAL_SECTIONS],
            "stages": EVAL_STAGES, "recommendations": [{"key": k, "label": v} for k, v in RECOMMENDATIONS.items()]}


@router.get("/evaluations", response_model=dict)
async def evaluations(current_user: dict = Depends(get_current_user)):
    return await evaluations_view(current_user)


@router.put("/evaluations", response_model=dict)
async def save_evaluation(payload: EvaluationInput, current_user: dict = Depends(get_current_user)):
    if not await is_coordinator(current_user):
        raise HTTPException(status_code=403, detail="La evaluación la hace la coordinadora de la Puerta 2")
    if payload.stage not in EVAL_STAGES:
        raise HTTPException(status_code=422, detail="Etapa no válida")
    if payload.recommendation and payload.recommendation not in RECOMMENDATIONS:
        raise HTTPException(status_code=422, detail="Recomendación no válida")
    day = as_date(payload.date)
    eid = payload.evaluation_id or str(uuid4())
    existing = await db.door2_evaluations.find_one({"evaluation_id": eid}, {"_id": 0}) if payload.evaluation_id else None
    if payload.evaluation_id and not existing:
        raise HTTPException(status_code=404, detail="Evaluación no encontrada")
    if existing and existing.get("submitted"):
        raise HTTPException(status_code=409, detail="Esta evaluación ya está firmada")
    scores = clean_scores(payload.scores)
    result = eval_result(scores)
    if payload.recommendation == "regular":
        # Solo después de tres fiestas supervisadas, con resultado satisfactorio y sin faltas graves pendientes.
        done = await db.door2_evaluations.count_documents({"group_id": payload.group_id, "submitted": True, "evaluation_id": {"$ne": eid},
                                                           "stage": {"$in": EVAL_STAGES[:3]}})
        if done + (1 if payload.stage in EVAL_STAGES[:3] else 0) < 3 or result["classification"] != "Satisfactorio" or payload.serious_faults:
            raise HTTPException(status_code=422, detail="La autorización regular se recomienda después de tres fiestas supervisadas, con resultado satisfactorio y sin faltas graves pendientes")
    if payload.submit and not (payload.signed_by_red or "").strip():
        raise HTTPException(status_code=422, detail="Falta la firma del responsable de la red")
    fields = {"evaluation_id": eid, "group_id": payload.group_id, "party_id": payload.party_id, "date": day.isoformat(), "stage": payload.stage,
              "red_responsible": await red_leaders(payload.group_id), "evaluator": current_user.get("nombre"),
              "invited": payload.invited, "attended": payload.attended, "scores": scores, "result": result,
              "strengths": (payload.strengths or "").strip() or None, "improvements": (payload.improvements or "").strip() or None,
              "actions": (payload.actions or "").strip() or None, "actions_owner": (payload.actions_owner or "").strip() or None,
              "actions_due": payload.actions_due or None, "recommendation": payload.recommendation,
              "serious_faults": payload.serious_faults, "serious_note": (payload.serious_note or "").strip() or None,
              "signed_by_red": (payload.signed_by_red or "").strip() or None, "updated_at": now_utc()}
    if payload.submit:
        fields.update({"submitted": True, "signed_by_coordinator": current_user.get("nombre"), "submitted_at": now_utc()})
    await db.door2_evaluations.update_one({"evaluation_id": eid}, {"$set": fields, "$setOnInsert": {"created_at": now_utc()}}, upsert=True)
    if payload.submit:
        try:
            from portal_notifications import notify_persons
            g = await db.front_groups.find_one({"front_group_id": payload.group_id}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
            leaders = [x for x in [(g or {}).get("primary_leader_person_id"), (g or {}).get("co_leader_person_id")] if x]
            pct = result["percent"]
            await notify_persons(leaders, "door2_evaluation", "Evaluación de su fiesta de bienvenida",
                                 f"La Puerta 2 evaluó su {payload.stage.lower()}: {pct if pct is not None else '—'}% ({result['classification'] or 'sin calificar'}).", link="/puerta-2?tab=evaluacion")
            # La pastora no lee formularios: solo le llega un aviso cuando la salud de la red queda en riesgo.
            evs = await db.door2_evaluations.find({"group_id": payload.group_id}, {"_id": 0}).to_list(100)
            h = red_health(evs)
            if h["level"] == "risk":
                from cap_forms_schedule import pastoral_person_ids
                names = await group_names()
                why = "faltas graves" if h["serious"] else f"promedio {h['average']}%" + (f"; falla seguido en: {', '.join(h['recurring'][:3])}" if h["recurring"] else "")
                await notify_persons(list(await pastoral_person_ids()), "door2_red_risk", "Una red de bienvenida necesita intervención",
                                     f"{names.get(payload.group_id, 'Una red')}: {why}.", link="/puerta-2?tab=evaluacion")
        except Exception:  # noqa: BLE001
            pass
    return await evaluations_view(current_user)


class ReviewInput(BaseModel):
    evaluation_id: str
    note: Optional[str] = Field(default=None, max_length=1000)


@router.post("/evaluations/review", response_model=dict)
async def review_evaluation(payload: ReviewInput, current_user: dict = Depends(get_current_user)):
    """Constancia de revisión de la dirección general (pastora o coordinación general)."""
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="La revisa la dirección general")
    doc = await db.door2_evaluations.find_one({"evaluation_id": payload.evaluation_id}, {"_id": 0, "submitted": 1})
    if not doc or not doc.get("submitted"):
        raise HTTPException(status_code=409, detail="Primero la coordinadora firma la evaluación")
    await db.door2_evaluations.update_one({"evaluation_id": payload.evaluation_id}, {"$set": {
        "reviewed_by": current_user.get("nombre"), "reviewed_at": now_utc(), "review_note": (payload.note or "").strip() or None}})
    return await evaluations_view(current_user)


# ------------------------------------------------------------------ resumen y calificación por red
@router.get("/summary", response_model=dict)
async def summary(current_user: dict = Depends(get_current_user)):
    if not await is_coordinator(current_user):
        raise HTTPException(status_code=403, detail="Solo la coordinadora de la Puerta 2, la coordinación o la pastora")
    names = await group_names()
    today = date.today().isoformat()
    rows = {gid: {"group_id": gid, "name": name, "guards": 0, "guard_sheets": 0, "guard_score": [], "parties": 0, "party_score": [], "approved": 0,
                  "regular": False} for gid, name in names.items()}
    async for w in db.door2_guard_weeks.find({"guard_group_id": {"$ne": None}, "wednesday": {"$lte": today}}, {"_id": 0}):
        if w["guard_group_id"] in rows:
            rows[w["guard_group_id"]]["guards"] += 1
    async for s in db.door2_guard_sheets.find({"submitted": True}, {"_id": 0}):
        if s.get("group_id") in rows:
            rows[s["group_id"]]["guard_sheets"] += 1
            rows[s["group_id"]]["guard_score"].append(s.get("score") or 0)
    async for p in db.door2_parties.find({"submitted": True}, {"_id": 0}):
        if p.get("group_id") in rows:
            rows[p["group_id"]]["parties"] += 1
            rows[p["group_id"]]["party_score"].append(p.get("score") or 0)
            rows[p["group_id"]]["approved"] += 1 if p.get("approved") else 0
    async for r in db.door2_regular.find({}, {"_id": 1}):
        if r["_id"] in rows:
            rows[r["_id"]]["regular"] = True
    out = []
    for r in rows.values():
        gs, ps = r.pop("guard_score"), r.pop("party_score")
        missing = max(0, r["guards"] - r["guard_sheets"])
        r.update({"guard_avg": round(sum(gs) / len(gs)) if gs else None, "party_avg": round(sum(ps) / len(ps)) if ps else None, "missing_sheets": missing})
        parts = [x for x in (r["guard_avg"], r["party_avg"]) if x is not None]
        base = round(sum(parts) / len(parts)) if parts else None
        r["grade"] = None if base is None else max(0, base - 10 * missing)  # cada hoja de guardia sin entregar resta 10
        out.append(r)
    out.sort(key=lambda r: (r["grade"] is None, -(r["grade"] or 0), r["name"].lower()))
    return {"items": out}


async def ensure_door2_indexes() -> None:
    await db.door2_guard_weeks.create_index("wednesday", unique=True)
    await db.door2_guard_sheets.create_index("wednesday", unique=True)
    await db.door2_parties.create_index("party_id", unique=True)
    await db.door2_parties.create_index([("group_id", 1), ("date", 1)])
    await db.door2_evaluations.create_index("evaluation_id", unique=True)
    await db.door2_evaluations.create_index([("group_id", 1), ("date", 1)])
