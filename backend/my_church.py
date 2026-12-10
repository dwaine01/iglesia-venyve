"""«Mi iglesia»: el estado de toda la iglesia en una sola pantalla (reporte de la mañana).

Cómo se calcula (igual para todas las áreas, para que se entienda):
  - Cada área cuenta sus cosas en verde (va bien), amarillo (vigilar) y rojo (atrasado/urgente).
  - Puntaje del área = (verdes + la mitad de los amarillos) ÷ total × 100.
    80 o más: va bien · 60 a 79: vigilar · menos de 60: necesita atención.
  - Salud general de la iglesia = promedio de los puntajes de las áreas que se pueden medir.
  - Las áreas informativas (membresía, bautismos, finanzas…) muestran sus números pero no bajan la salud.
Además: «Asuntos delicados» (necesidades urgentes de células con su rama, casos urgentes de Puertas y
cuidado pastoral, solicitudes de líderes). Cada sección se calcula aparte: si una falla, las demás salen.
"""
import asyncio
import logging
import time as _time
from datetime import date, datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/my-church", tags=["my-church"])

NEED_LABELS = {"illness": "enfermedad", "urgent_prayer": "oración urgente", "crisis": "crisis", "new_believer": "nuevo creyente", "absent": "ausencia",
               "family_need": "necesidad familiar", "ready_for_discipleship": "listo para discipulado", "special_event": "evento especial", "first_visit": "primera visita", "other": "otra"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


def score_of(green: int, yellow: int, red: int) -> Optional[float]:
    total = green + yellow + red
    return round(100 * (green + 0.5 * yellow) / total, 1) if total else None


def level_of(score: Optional[float]) -> str:
    if score is None:
        return "none"
    return "green" if score >= 80 else "yellow" if score >= 60 else "red"


def measured(title: str, link: str, measure: str, seg: dict, labels: tuple, facts: list, unit: str) -> dict:
    """Área que se mide: verde/amarillo/rojo con sus nombres (p. ej. «a tiempo», «tarde», «vencidos»)."""
    g, y, r = seg.get("green", 0), seg.get("yellow", 0), seg.get("red", 0)
    score = score_of(g, y, r)
    return {"title": title, "link": link, "measure": measure, "score": score, "level": level_of(score), "total": g + y + r, "unit": unit,
            "segments": [{"color": "green", "count": g, "label": labels[0]}, {"color": "yellow", "count": y, "label": labels[1]}, {"color": "red", "count": r, "label": labels[2]}],
            "facts": facts}


def info(title: str, link: str, main, main_label: str, facts: list, measure: str) -> dict:
    return {"title": title, "link": link, "measure": measure, "score": None, "level": "info", "main": main, "main_label": main_label, "facts": facts}


# ------------------------------------------------------------------ rapidez: se calcula una vez y se reutiliza
# El panorama junta muchos módulos; se guarda en memoria y se refresca en segundo plano, así la pantalla
# abre al instante. Nunca se muestra algo de más de CACHE_MAX_AGE segundos sin refrescar.
CACHE_FRESH = 60       # segundos: se entrega tal cual
CACHE_MAX_AGE = 900    # pasado esto, se recalcula antes de responder
_cache: dict = {"at": 0.0, "data": None, "task": None}


async def _refresh() -> dict:
    data = await compute_raw()
    _cache.update(at=_time.monotonic(), data=data)
    return data


def _refresh_in_background() -> None:
    task = _cache.get("task")
    if task and not task.done():
        return
    _cache["task"] = asyncio.create_task(_refresh())


async def warm_loop() -> None:
    """Mantiene el panorama caliente (se llama al arrancar el servidor)."""
    while True:
        try:
            await _refresh()
        except Exception:  # noqa: BLE001
            logger.exception("Mi iglesia: no se pudo precalcular")
        await asyncio.sleep(CACHE_FRESH * 2)


@router.get("/overview", response_model=dict)
async def overview(current_user: dict = Depends(get_current_user), refresh: bool = False):
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="«Mi iglesia» lo ven la pastora y la coordinación general")
    age = _time.monotonic() - _cache["at"]
    if _cache["data"] is None or age > CACHE_MAX_AGE or refresh:
        raw = await _refresh()
    else:
        raw = _cache["data"]
        if age > CACHE_FRESH:
            _refresh_in_background()
    return view_for(raw, is_global_pastoral_authority(current_user))


def view_for(raw: dict, pastoral_view: bool) -> dict:
    """La pastora: solo asuntos delicados (y solicitudes dirigidas a ella). La coordinación: todas las alertas, sin Finanzas."""
    alerts = raw["alerts"]
    sections = raw["sections"]
    if pastoral_view:
        alerts = [a for a in alerts if a["sensitive"] and a.get("target") in (None, "pastora")]
    else:
        sections = [s_ for s_ in sections if s_["key"] != "finance"]
    return {"generated_at": raw["generated_at"], "pastoral_view": pastoral_view, "health": raw["health"], "alerts": alerts[:12], "sections": sections}


async def compute_raw() -> dict:
    from accountability import SYSTEM_VIEWER
    current_user = SYSTEM_VIEWER
    now = now_utc()
    today_s = date.today().isoformat()
    pastoral_view = True  # se calcula todo (incluida Finanzas); cada quien ve lo suyo en view_for
    alerts: list[dict] = []
    S: dict[str, dict] = {}

    def alert(level: str, area: str, text: str, link: str, sensitive: bool = False, target: Optional[str] = None):
        alerts.append({"level": level, "area": area, "text": text, "link": link, "sensitive": sensitive, "target": target})

    # ---------------------------------------------------------------- grupos frontales
    try:
        from accountability import church_progress, group_summary, is_pastoral_group
        from cap_forms_schedule import pastoral_person_ids
        progress = (await church_progress())["people"]
        pastoral = await pastoral_person_ids()
        groups = [g for g in await db.front_groups.find({"status": {"$ne": "archived"}}, {"_id": 0}).to_list(500) if not is_pastoral_group(g, pastoral)]
        summaries = [s for s in [await group_summary(g, progress) for g in groups] if s["total"]]
        seg = {c: sum(1 for g in summaries if g["health"] == c) for c in ("green", "yellow", "red")}
        worst = sorted([g for g in summaries if g["health"] == "red"], key=lambda g: g["overall"] if g["overall"] is not None else 0)
        S["groups"] = measured("Grupos frontales", "/como-van-mis-lideres", "Cuántos equipos frontales van bien según el avance de su gente.", seg,
                               ("van bien", "vigilar", "necesitan ayuda"),
                               ["Más atrasado: equipo de " + (worst[0].get("leaders") or worst[0].get("name") or "—")] if worst else [], "equipos")
        for g in worst[:3]:
            alert("red", "Grupos frontales", f"Equipo de {g.get('leaders') or g.get('name') or '—'}: {g['overall'] if g['overall'] is not None else '—'}% de su gente al día, {g['counts']['red']} con tareas vencidas",
                  f"/como-van-mis-lideres?grupo={g['front_group_id']}")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: grupos")

    # ---------------------------------------------------------------- ministerios y departamentos
    try:
        from leaders_areas import leader_areas
        la = await leader_areas(current_user=current_user)
        for key, items, title, link, unit in (("ministries", la["ministries"], "Ministerios", "/como-van-mis-lideres#ministerios", "ministerios"),
                                              ("departments", la["departments"], "Departamentos", "/como-van-mis-lideres#departamentos", "áreas")):
            # Con líder pero sin tareas medibles: no cuenta ni a favor ni en contra (como en ¿Cómo van mis líderes?).
            # Meta: cada uno con su líder. Verde: tiene líder y no está atrasado. A medias: su líder tiene tareas
            # tarde o vencidas. Rojo: no tiene líder (lo mismo que una Puerta sin encargado o un equipo sin célula).
            seg = {"green": sum(1 for a in items if a["leaders"] and a["health"] in ("green", "none")),
                   "yellow": sum(1 for a in items if a["leaders"] and a["health"] in ("yellow", "red")),
                   "red": sum(1 for a in items if not a["leaders"])}
            no_leader = [a["name"] for a in items if not a["leaders"]]
            no_tasks = 0
            S[key] = measured(title, link, "Meta: cada uno con su líder. Verde: tiene líder al día (o aún sin tareas). A medias: su líder tiene tareas atrasadas. Rojo: no tiene líder asignado.",
                              seg, ("con líder al día", "líder con tareas atrasadas", "sin líder"),
                              [f"{len(items)} {unit} en total"] + ([f"Sin líder: {', '.join(no_leader[:3])}{'…' if len(no_leader) > 3 else ''}"] if no_leader else []) , unit)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: ministerios")

    # ---------------------------------------------------------------- visitas
    try:
        from front_group_visitor_duty import HIDDEN_STATUSES
        base = {"status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True}}
        week = await db.visitor_registrations.count_documents({**base, "created_at": {"$gte": now - timedelta(days=7)}})
        no_mentor_q = {**base, "created_at": {"$gte": now - timedelta(days=60)}, "followup.assigned_person_id": None, "followup.status": {"$nin": ["not_requested", "done", "closed"]}}
        no_mentor = await db.visitor_registrations.count_documents(no_mentor_q)
        late = await db.visitor_registrations.count_documents({**no_mentor_q, "created_at": {"$gte": now - timedelta(days=60), "$lt": now - timedelta(days=2)}})
        from front_group_health import followup_health
        t = (await followup_health(group_id=None, days=60, current_user=current_user))["totals"]
        S["visits"] = measured("Visitas", "/visitantes-por-dia", "Visitas de los últimos 60 días con su seguimiento al día (llamada, visita, entrega).",
                               {"green": t.get("green", 0), "yellow": t.get("yellow", 0), "red": t.get("red", 0)}, ("seguimiento al día", "tarde", "atrasadas"),
                               [f"{week} nuevas esta semana", f"{no_mentor} sin mentor"], "visitas")
        if late:
            alert("red", "Visitas", f"{late} visitas llevan más de 2 días sin mentor", "/visitantes-por-dia?sin_mentor=1")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: visitas")

    # ---------------------------------------------------------------- consolidación y líderes al día
    try:
        from accountability import SYSTEM_VIEWER, build
        acc = await build(None, SYSTEM_VIEWER)
        rows, tot = acc["people"], acc["totals"]
        # Mismas personas y reglas que el Panorama de Consolidación (para que los números coincidan).
        from consolidation_panorama import is_unattended, load_population
        from count_rules import CONSOLIDATION_OPEN, is_stalled
        _, c_items, c_activity = await load_population(current_user, None, None, None, None)
        c_open = [i for i in c_items if i.get("status") in CONSOLIDATION_OPEN]
        c_red = c_yellow = 0
        for i in c_open:
            if is_unattended(i, c_activity, now) or is_stalled(i, (c_activity.get(i["enrollment_id"]) or {}).get("last"), now):
                c_red += 1
            elif i.get("status") == "active" and not i.get("next_action_at"):
                c_yellow += 1
        c_no_mentor = sum(1 for i in c_open if not i.get("mentor_person_id"))
        S["consolidation"] = measured("Consolidación", "/procesos/consolidacion",
                                      "Personas en Consolidación: con actividad al día, sin próximo paso, o paradas (sin atender o 7 días sin actividad).",
                                      {"green": max(0, len(c_open) - c_red - c_yellow), "yellow": c_yellow, "red": c_red}, ("al día", "sin próximo paso", "paradas o sin atender"),
                                      [f"{c_no_mentor} sin mentor"], "personas")
        from accountability import church_progress as _cp, person_state
        states = [person_state(p) for p in (await _cp())["people"].values()]
        no_tasks = states.count("none")
        S["leaders_on_time"] = measured("Líderes al día", "/cumplimiento",
                                        "Responsables con tareas (líderes, mentores, encargados) que las tienen al día: reportes, seguimiento, consolidación, trabajos y exámenes.",
                                        {"green": states.count("green"), "yellow": states.count("yellow") + states.count("pending"), "red": states.count("red")},
                                        ("cumplieron", "por entregar o algo tarde", "con tareas vencidas"),
                                        [f"{states.count('pending')} por entregar (a tiempo, sin hacer nada todavía)", f"{tot['forms_overdue']} reportes vencidos", f"{tot['work_overdue']} trabajos sin hacer", f"{tot['exams_overdue']} exámenes sin presentar", f"{no_tasks} sin tareas aún"], "responsables")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: cumplimiento")

    # ---------------------------------------------------------------- células (y sus necesidades delicadas)
    # Meta oficial: cada equipo frontal (pareja) debe tener su célula funcionando y reportando.
    try:
        from accountability import is_pastoral_group
        from cap_forms_schedule import pastoral_person_ids, person_names
        pastoral_p = await pastoral_person_ids()
        fgroups = [g for g in await db.front_groups.find({"status": {"$ne": "archived"}}, {"_id": 0, "front_group_id": 1, "name": 1, "primary_leader_person_id": 1, "co_leader_person_id": 1}).to_list(500)
                   if not is_pastoral_group(g, pastoral_p) and (g.get("primary_leader_person_id") or g.get("co_leader_person_id"))]
        all_cells = await db.cells.find({"status": {"$in": ["planned", "active"]}}, {"_id": 0, "cell_id": 1, "name": 1, "status": 1, "front_group_id": 1}).to_list(2000)
        members = await db.cell_memberships.count_documents({"active": True})
        since14, since7 = (date.today() - timedelta(days=14)).isoformat(), (date.today() - timedelta(days=7)).isoformat()
        q = {"form_code": "B-02", "status": {"$in": ["submitted", "reviewed"]}}
        r14 = set(await db.cap_form_submissions.distinct("answers.celula", {**q, "answers.fecha": {"$gte": since14}}))
        r7 = set(await db.cap_form_submissions.distinct("answers.celula", {**q, "answers.fecha": {"$gte": since7}}))
        by_group: dict = {}
        for c in all_cells:
            by_group.setdefault(c.get("front_group_id"), []).append(c)
        gseg = {"green": 0, "yellow": 0, "red": 0}
        without_cell = []
        for g in fgroups:
            cs = by_group.get(g["front_group_id"], [])
            active = [c for c in cs if c["status"] == "active"]
            if any(c["cell_id"] in r14 for c in active):
                gseg["green"] += 1          # tiene su célula funcionando y reportando
            elif cs:
                gseg["yellow"] += 1         # tiene célula (activa sin reporte reciente, o por aprobar): cuenta a medias
            else:
                gseg["red"] += 1            # todavía no tiene célula
                without_cell.append(g)
        lnames = await person_names({pid for g in without_cell for pid in (g.get("primary_leader_person_id"), g.get("co_leader_person_id")) if pid})
        label = lambda g: " y ".join(filter(None, [lnames.get(g.get("primary_leader_person_id")), lnames.get(g.get("co_leader_person_id"))])) or g.get("name") or "—"  # noqa: E731
        active_cells = [c for c in all_cells if c["status"] == "active"]
        planned = sum(1 for c in all_cells if c["status"] == "planned")
        silent = [c for c in active_cells if c["cell_id"] not in r14]
        with_cell = len(fgroups) - len(without_cell)
        S["cells"] = measured("Células", "/celulas/dashboard",
                              "Meta: una célula por cada equipo frontal. Verde: tiene su célula activa y reportó la reunión (B-02) en los últimos 14 días. A medias: ya tiene célula pero falta el reporte o la aprobación. Rojo: todavía no tiene célula.",
                              gseg, ("célula funcionando y reportando", "con célula, falta reporte o aprobación", "sin célula"),
                              [f"{with_cell} de {len(fgroups)} equipos tienen célula", f"{len(active_cells)} activas · {planned} por aprobar · {members} integrantes"]
                              + ([f"Sin célula: {', '.join(label(g) for g in without_cell[:3])}{'…' if len(without_cell) > 3 else ''}"] if without_cell else []), "equipos")
        if silent:
            alert("yellow", "Células", f"{len(silent)} células sin reporte de reunión en 14 días: " + ", ".join(c.get("name") or "—" for c in silent[:4]) + ("…" if len(silent) > 4 else ""), "/celulas/dashboard")
        if planned:
            alert("yellow", "Células", f"{planned} células nuevas esperan aprobación", "/mis-celulas")
        open_needs = await db.cell_needs.find({"status": {"$nin": ["resolved", "closed"]}, "priority": {"$in": ["urgent", "high"]}}, {"_id": 0}).sort("reported_at", -1).to_list(50)
        info_c = {c["cell_id"]: c async for c in db.cells.find({"cell_id": {"$in": list({n.get("cell_id") for n in open_needs})}}, {"_id": 0, "cell_id": 1, "name": 1, "front_group_id": 1})}
        gnames = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({"front_group_id": {"$in": [c.get("front_group_id") for c in info_c.values() if c.get("front_group_id")]}}, {"_id": 0, "front_group_id": 1, "name": 1})}
        for n in open_needs[:5]:
            cell = info_c.get(n.get("cell_id")) or {}
            branch = gnames.get(cell.get("front_group_id"))
            detail = (n.get("description") or "").strip()[:90]
            alert("red" if n.get("priority") == "urgent" else "yellow", "Células",
                  f"Célula {cell.get('name') or '—'}{(' (rama ' + branch + ')') if branch else ''}: {NEED_LABELS.get(n.get('need_type'), 'necesidad')} {'urgente' if n.get('priority') == 'urgent' else 'importante'}{(' — ' + detail) if detail else ''}",
                  f"/celulas/{n.get('cell_id')}", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: células")

    # ---------------------------------------------------------------- Puertas
    # Meta oficial: las 9 Puertas funcionando, cada una con su encargado/líder, y sus casos atendidos.
    try:
        open_q = {"status": {"$nin": ["resolved", "closed"]}}
        doors = await db.door_catalog.find({"active": {"$ne": False}}, {"_id": 0, "door_key": 1, "number": 1, "name": 1}).sort("number", 1).to_list(20)
        leaders_by = set(await db.door_assignments.distinct("door_key", {"active": True, "role": {"$in": ["supervisor", "door_leader"]}}))
        urgent_by = set(await db.door_cases.distinct("door_key", {**open_q, "priority": {"$in": ["urgent", "high"]}}))
        total_cases = await db.door_cases.count_documents(open_q)
        urgent = await db.door_cases.count_documents({**open_q, "priority": "urgent"})
        dseg = {"green": 0, "yellow": 0, "red": 0}
        no_leader = []
        for d in doors:
            if d["door_key"] not in leaders_by:
                dseg["red"] += 1
                no_leader.append(d)
            elif d["door_key"] in urgent_by:
                dseg["yellow"] += 1
            else:
                dseg["green"] += 1
        S["doors"] = measured("9 Puertas", "/puertas/dashboard",
                              "Cada Puerta debe tener su encargado o líder y sus casos atendidos: verde si tiene encargado y ningún caso urgente o importante abierto; a medias si tiene casos urgentes o importantes por atender; rojo si no tiene encargado.",
                              dseg, ("funcionando al día", "con casos urgentes o importantes", "sin encargado"),
                              [f"{len(doors) - len(no_leader)} de {len(doors)} Puertas con encargado", f"{total_cases} casos abiertos · {urgent} urgentes"]
                              + ([f"Sin encargado: " + ", ".join(f"Puerta {d.get('number')}" for d in no_leader[:5]) + ("…" if len(no_leader) > 5 else "")] if no_leader else []), "Puertas")
        for c in await db.door_cases.find({**open_q, "priority": "urgent", "source_type": {"$ne": "cell_need"}}, {"_id": 0, "door_key": 1, "description": 1, "need_type": 1}).to_list(3):
            d = next((x for x in doors if x["door_key"] == c.get("door_key")), None)
            alert("red", "Puertas", f"Puerta {(d or {}).get('number', '')} · caso urgente: {(c.get('description') or NEED_LABELS.get(c.get('need_type'), ''))[:90]}", f"/puertas/{c.get('door_key')}", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: puertas")

    # ---------------------------------------------------------------- cuidado pastoral
    try:
        open_q = {"status": {"$nin": ["resolved", "closed"]}}
        total = await db.pastoral_cases.count_documents(open_q)
        red = await db.pastoral_cases.count_documents({**open_q, "$or": [{"status": "escalated"}, {"priority": "urgent"}]})
        yellow = await db.pastoral_cases.count_documents({**open_q, "status": {"$nin": ["resolved", "closed", "escalated"]}, "priority": "high"})
        S["care"] = measured("Cuidado pastoral", "/cuidado-pastoral", "Casos de cuidado abiertos: escalados o urgentes en rojo.",
                             {"green": max(0, total - red - yellow), "yellow": yellow, "red": red}, ("en atención normal", "prioridad alta", "escalados o urgentes"), [], "casos")
        if red:
            alert("red", "Cuidado pastoral", f"{red} casos de cuidado escalados o urgentes", "/cuidado-pastoral/casos", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: cuidado")

    # ---------------------------------------------------------------- reportes (calendario CAP)
    # Todo lo que toca entregar: entregado a tiempo (verde), por entregar todavía a tiempo, tarde o justificado
    # (a medias) y vencido sin entregar (rojo). Igual que Exámenes: lo pendiente también cuenta.
    try:
        from cap_forms_schedule import obligations
        items = await obligations()
        rs = {"green": 0, "yellow": 0, "red": 0}
        pending_n = overdue_n = 0
        for it in items:
            st = it["status"]
            if st == "on_time":
                rs["green"] += 1
            elif st == "overdue":
                rs["red"] += 1
                overdue_n += 1
            else:
                rs["yellow"] += 1
                pending_n += st == "pending"
        S["reports"] = measured("Reportes", "/formularios",
                                "Formularios del calendario CAP (B-002, B-02, C-001, C-01, C-02…): entregados a tiempo, por entregar o entregados tarde, y vencidos sin entregar.",
                                rs, ("entregados a tiempo", "por entregar, tarde o justificados", "vencidos"),
                                [f"{pending_n} por entregar esta vez", f"{overdue_n} vencidos"], "reportes")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: reportes")

    # ---------------------------------------------------------------- exámenes (toda la gente que lo debe hacer)
    try:
        from exams import EXAMS, audience_people, exam_settings
        g = y = r = 0
        done_n = pending_n = late_n = 0
        grades = []
        for exam in EXAMS:
            settings = await exam_settings(exam["exam_id"])
            due = settings.get("due_date")
            best: dict = {}
            async for res in db.exam_results.find({"exam_id": exam["exam_id"], "superseded": {"$ne": True}}, {"_id": 0, "person_id": 1, "pct": 1}):
                best[res["person_id"]] = max(best.get(res["person_id"], 0), res["pct"])
            audience = set(await audience_people(exam)) | set(best)
            for pid in audience:
                if pid in best:
                    done_n += 1
                    grades.append(best[pid])
                    if best[pid] >= 80:
                        g += 1
                    elif best[pid] >= 70:
                        y += 1
                    else:
                        r += 1
                elif due and due < today_s:
                    late_n += 1
                    r += 1  # venció y no lo presentó
                else:
                    pending_n += 1
                    y += 1  # todavía está a tiempo
        avg = round(sum(grades) / len(grades), 1) if grades else None
        S["exams"] = measured("Exámenes", "/examenes?tab=resultados",
                              "Toda la gente que debe hacer cada examen: los que sacaron 80 o más, los que van a medias (70 a 79 o aún por presentar a tiempo) y los que necesitan reforzar o no lo presentaron y venció.",
                              {"green": g, "yellow": y, "red": r}, ("80 o más", "70 a 79 o por presentar", "reforzar o vencido"),
                              [f"{done_n} lo presentaron", f"{pending_n} por presentar", f"{late_n} vencidos sin presentar"] + ([f"Promedio de los que lo hicieron: {avg}%"] if avg is not None else []), "personas")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: exámenes")

    # ---------------------------------------------------------------- solicitudes de líderes
    try:
        pend = await db.leadership_requests.find({"status": {"$in": ["open", "in_progress"]}}, {"_id": 0}).sort("created_at", 1).to_list(200)
        answered = await db.leadership_requests.count_documents({"status": {"$in": ["done", "declined"]}, "answered_at": {"$gte": now - timedelta(days=30)}})
        is_over = lambda x: bool(x.get("due_date") and x["due_date"] < today_s)  # noqa: E731
        overdue = [x for x in pend if is_over(x)]
        S["requests"] = measured("Solicitudes de líderes", "/mi-dia#solicitudes", "Pedidos de los líderes: respondidos en 30 días, pendientes, y vencidos sin responder.",
                                 {"green": answered, "yellow": len(pend) - len(overdue), "red": len(overdue)}, ("respondidas", "pendientes", "vencidas"), [], "solicitudes")
        ordered = sorted(pend, key=lambda x: (0 if is_over(x) else 1 if x.get("priority") == "alta" else 2))[:8]
        try:
            from leadership_requests import enrich, view
            shown = await enrich([view(x) for x in ordered], ordered)
        except Exception:  # noqa: BLE001
            shown = ordered
        for x in shown:
            state = "vencida" if is_over(x) else "urgente" if x.get("priority") == "alta" else "pendiente"
            alert("red" if state != "pendiente" else "yellow", "Solicitudes", f"Solicitud {state} de {x.get('from_name') or 'un líder'}: {(x.get('title') or '')[:80]}", "/mi-dia#solicitudes", sensitive=True, target=x.get("target") or "pastora")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: solicitudes")

    # ---------------------------------------------------------------- operaciones (cobertura de voluntarios)
    try:
        occ = await db.operation_event_occurrences.find({"starts_at": {"$gte": now, "$lte": now + timedelta(days=7)}}, {"_id": 0, "occurrence_id": 1}).to_list(200)
        shifts = await db.operation_shifts.find({"occurrence_id": {"$in": [o["occurrence_id"] for o in occ]}, "status": "open"}, {"_id": 0, "shift_id": 1, "required_volunteers": 1}).to_list(2000)
        need = sum(x.get("required_volunteers") or 0 for x in shifts)
        if need:
            have = min(need, await db.operation_volunteer_assignments.count_documents({"shift_id": {"$in": [x["shift_id"] for x in shifts]}, "status": {"$in": ["confirmed", "checked_in"]}}))
            S["operations"] = measured("Operaciones y eventos", "/operaciones", "Puestos de voluntarios en los eventos de esta semana: cubiertos o sin cubrir.",
                                       {"green": have, "yellow": 0, "red": need - have}, ("cubiertos", "—", "sin cubrir"), [f"{len(occ)} eventos esta semana"], "puestos")
        else:
            S["operations"] = info("Operaciones y eventos", "/operaciones", len(occ), "eventos esta semana", ["Sin turnos de voluntarios programados"], "Eventos de los próximos 7 días.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: operaciones")

    # ---------------------------------------------------------------- áreas informativas (no bajan la salud)
    try:
        mentors = await db.mentor_badges.count_documents({"active": True})
        mentees = await db.mentor_assignments.count_documents({"active": True})
        S["mentorship"] = info("Mentoría", "/procesos/mentoria", mentors, "mentores activos", [f"{mentees} personas acompañadas"], "Mentores y personas que acompañan.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: mentoría")
    try:
        enr = await db.formation_enrollments.count_documents({"status": {"$in": ["enrolled", "in_progress"]}})
        done = await db.formation_achievements.count_documents({"active": True, "status": "completed", "created_at": {"$gte": now - timedelta(days=90)}})
        S["formation"] = info("Formación y discipulado", "/formacion", enr, "estudiando ahora", [f"{done} módulos terminados en 90 días"], "Personas en clases y módulos.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: formación")
    try:
        camp = await db.outreach_campaigns.count_documents({"status": {"$nin": ["closed", "cancelled", "archived"]}})
        wants = await db.outreach_visits.count_documents({"status": "wants_followup"})
        S["outreach"] = info("Evangelismo e invasiones", "/invasiones/reporte-pastora", camp, "invasiones abiertas", [f"{wants} casas quieren seguimiento"], "Invasiones y casas visitadas.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: evangelismo")
    try:
        nb = await db.baptism_events.find({"status": "scheduled", "event_date": {"$gte": today_s}}, {"_id": 0, "event_id": 1, "event_date": 1}).sort("event_date", 1).to_list(1)
        year = await db.baptism_events.count_documents({"status": "completed", "event_date": {"$gte": f"{date.today().year}-01-01"}})
        S["baptisms"] = info("Bautismos", "/bautismos", await db.person_baptisms.count_documents({"event_id": nb[0]["event_id"]}) if nb else "—",
                             f"para el {nb[0]['event_date']}" if nb else "sin fecha programada", [f"{year} bautismos realizados este año"], "Próximo bautismo y candidatos.")
        nd = await db.dedication_events.find({"status": "scheduled", "event_date": {"$gte": today_s}}, {"_id": 0, "event_id": 1, "event_date": 1}).sort("event_date", 1).to_list(1)
        S["dedications"] = info("Presentación de niños", "/presentaciones", await db.person_dedications.count_documents({"event_id": nd[0]["event_id"]}) if nd else "—",
                                f"niños para el {nd[0]['event_date']}" if nd else "sin fecha programada", [], "Próxima presentación de niños.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: bautismos")
    if pastoral_view:  # la coordinación no ve Finanzas
        try:
            month_start = date.today().replace(day=1).isoformat()
            cols = await db.finance_collections.find({"service_date": {"$gte": month_start}, "is_test": {"$ne": True}}, {"_id": 0, "collection_id": 1, "status": 1}).to_list(500)
            total = 0
            async for it in db.finance_collection_items.find({"collection_id": {"$in": [c["collection_id"] for c in cols]}, "status": "active"}, {"_id": 0, "amount_cents": 1}):
                total += it.get("amount_cents") or 0
            open_cols = sum(1 for c in cols if c.get("status") in ("registering", "registered"))
            S["finance"] = info("Finanzas", "/finanzas", f"${total / 100:,.0f}", "recibido este mes", [f"{len(cols)} colectas", f"{open_cols} sin cerrar"], "Colectas del mes.")
        except Exception:  # noqa: BLE001
            logger.exception("Mi iglesia: finanzas")
    try:
        S["library"] = info("Librería", "/libreria", await db.library_requests.count_documents({"status": "pending"}), "solicitudes pendientes", [], "Pedidos de libros por atender.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: librería")
    try:
        S["leadership"] = info("Liderazgo", "/liderazgo", await db.person_leadership_status.count_documents({"status": "leader", "archived": {"$ne": True}}), "líderes reconocidos", [], "Personas reconocidas como líderes.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: liderazgo")
    try:
        total = await db.persons.count_documents({"merged_into_person_id": {"$exists": False}, "is_archived": {"$ne": True}})
        new = await db.persons.count_documents({"created_at": {"$gte": now - timedelta(days=30)}, "is_archived": {"$ne": True}})
        S["members"] = info("Membresía", "/personas", total, "personas en Perfil 360", [f"{new} nuevas en 30 días"], "Todas las personas registradas.")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: membresía")

    # ---------------------------------------------------------------- salud general = promedio de las áreas medidas
    sections = [{"key": k, **v} for k, v in S.items()]
    # Grupos frontales y «Líderes al día» salen del avance de las personas, que ya viene de Consolidación,
    # Visitas, Reportes y Exámenes: se muestran, pero no se suman otra vez al promedio (no contar dos veces).
    for s_ in sections:
        if s_["key"] in ("groups", "leaders_on_time"):
            s_["in_index"] = False
            s_["index_note"] = "Se muestra para ver a las personas, pero no se suma al promedio: repite lo que ya cuentan Consolidación, Visitas, Reportes y Exámenes."
    scored = [s for s in sections if s.get("score") is not None and s.get("in_index", True)]
    index = round(sum(s["score"] for s in scored) / len(scored), 1) if scored else None
    rank = {"red": 0, "yellow": 1, "green": 2, "none": 3, "info": 4}
    sections.sort(key=lambda s: (rank[s["level"]], s["score"] if s.get("score") is not None else 101))
    health = {"score": index, "level": level_of(index), "areas": len(scored),
              "counts": {c: sum(1 for s in scored if s["level"] == c) for c in ("green", "yellow", "red")},
              "ranking": [{"key": s["key"], "title": s["title"], "score": s["score"], "level": s["level"], "link": s["link"],
                           "total": s.get("total"), "segments": s.get("segments")} for s in sorted(scored, key=lambda s: s["score"])]}
    alerts.sort(key=lambda a: (0 if a["level"] == "red" else 1, 0 if a["sensitive"] else 1))
    return {"generated_at": now.isoformat(), "health": health, "alerts": alerts[:40], "sections": sections}
