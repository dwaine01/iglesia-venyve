"""«Mi iglesia»: el estado de toda la iglesia en una sola pantalla (reporte de la mañana).

Junta lo que ya calcula cada módulo, sin datos nuevos:
  - Salud general (avance de las personas) y cómo están los equipos frontales.
  - Alertas sensibles primero: necesidades urgentes de células, casos de Puertas y de cuidado
    pastoral, solicitudes vencidas, equipos y células en rojo, visitas sin mentor.
  - Un resumen por módulo: visitas, consolidación, grupos, células, Puertas, cuidado pastoral,
    reportes, exámenes, membresía y solicitudes; cada uno con su enlace para entrar al detalle.
Cada sección se calcula por separado: si una falla, las demás se muestran igual.
"""
import logging
from datetime import date, datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException

from access_control import is_general_coordinator, is_global_pastoral_authority
from server import db, get_current_user

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/my-church", tags=["my-church"])

NEED_LABELS = {"illness": "enfermedad", "urgent_prayer": "oración urgente", "crisis": "crisis", "new_believer": "nuevo creyente", "absent": "ausencia",
               "family_need": "necesidad familiar", "ready_for_discipleship": "listo para discipulado", "special_event": "evento especial", "first_visit": "primera visita", "other": "otra"}


def now_utc() -> datetime:
    return datetime.now(timezone.utc)


@router.get("/overview", response_model=dict)
async def overview(current_user: dict = Depends(get_current_user)):
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="«Mi iglesia» lo ven la pastora y la coordinación general")
    now = now_utc()
    alerts: list[dict] = []
    sections: dict[str, dict] = {}
    health = None

    def alert(level: str, area: str, text: str, link: str, sensitive: bool = False):
        # «sensitive»: lo delicado que la pastora debe saber hoy (necesidades urgentes, casos, solicitudes vencidas).
        # Lo operativo (equipos en rojo, células sin reporte, visitas sin mentor) se ve dentro de cada área.
        alerts.append({"level": level, "area": area, "text": text, "link": link, "sensitive": sensitive})

    # --- salud general y equipos frontales
    try:
        from accountability import church_progress, group_summary, summarize
        progress = (await church_progress())["people"]
        health = summarize(list(progress), progress)
        from accountability import is_pastoral_group
        from cap_forms_schedule import pastoral_person_ids
        pastoral = await pastoral_person_ids()
        groups = [g for g in await db.front_groups.find({"status": {"$ne": "archived"}}, {"_id": 0}).to_list(500) if not is_pastoral_group(g, pastoral)]
        summaries = [await group_summary(g, progress) for g in groups]
        red = [g for g in summaries if g["health"] == "red" and g["total"]]
        sections["groups"] = {"title": "Grupos frontales", "link": "/como-van-mis-lideres", "main": len(groups), "main_label": "equipos",
                              "facts": [f"{sum(1 for g in summaries if g['health'] == 'green')} van bien", f"{sum(1 for g in summaries if g['health'] == 'yellow')} en atención", f"{len(red)} necesitan ayuda"],
                              "level": "red" if red else "green"}
        for g in red[:3]:
            label = g.get("leaders") or g.get("name") or "Equipo sin nombre"
            alert("red", "Grupos frontales", f"Equipo de {label}: {g['overall'] if g['overall'] is not None else '—'}% de avance, {g['counts']['red']} personas necesitan ayuda",
                  f"/como-van-mis-lideres?grupo={g['front_group_id']}")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: grupos")

    # --- necesidades de células (lo más sensible)
    try:
        open_needs = await db.cell_needs.find({"status": {"$nin": ["resolved", "closed"]}, "priority": {"$in": ["urgent", "high"]}}, {"_id": 0}).sort("reported_at", -1).to_list(50)
        cells_info = {c["cell_id"]: c async for c in db.cells.find({"cell_id": {"$in": list({n.get("cell_id") for n in open_needs})}}, {"_id": 0, "cell_id": 1, "name": 1, "front_group_id": 1})}
        group_names = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({"front_group_id": {"$in": [c.get("front_group_id") for c in cells_info.values() if c.get("front_group_id")]}}, {"_id": 0, "front_group_id": 1, "name": 1})}
        for n in open_needs[:5]:
            cell = cells_info.get(n.get("cell_id")) or {}
            branch = group_names.get(cell.get("front_group_id"))
            detail = (n.get("description") or "").strip()[:90]
            alert("red" if n.get("priority") == "urgent" else "yellow", "Células",
                  f"Célula {cell.get('name') or '—'}{(' (rama ' + branch + ')') if branch else ''}: {NEED_LABELS.get(n.get('need_type'), 'necesidad')} {'urgente' if n.get('priority') == 'urgent' else 'importante'}{(' — ' + detail) if detail else ''}",
                  f"/celulas/{n.get('cell_id')}", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: necesidades")

    # --- células
    try:
        active = await db.cells.count_documents({"status": "active"})
        planned = await db.cells.count_documents({"status": "planned"})
        members = await db.cell_memberships.count_documents({"active": True})
        cells = await db.cells.find({"status": "active"}, {"_id": 0, "cell_id": 1, "name": 1}).to_list(1000)
        since = (date.today() - timedelta(days=14)).isoformat()
        reported = set(await db.cap_form_submissions.distinct("answers.celula", {"form_code": "B-02", "status": {"$in": ["submitted", "reviewed"]}, "answers.fecha": {"$gte": since}}))
        silent = [c for c in cells if c["cell_id"] not in reported]
        sections["cells"] = {"title": "Células", "link": "/celulas/dashboard", "main": active, "main_label": "activas",
                             "facts": [f"{members} integrantes", f"{planned} en formación (por aprobar)", f"{len(silent)} sin reporte en 14 días"],
                             "level": "red" if len(silent) > max(1, active // 3) else "yellow" if silent or planned else "green"}
        if silent:
            alert("yellow", "Células", f"{len(silent)} células activas sin reporte de reunión (B-02) en 14 días: " + ", ".join(c.get("name") or "—" for c in silent[:4]) + ("…" if len(silent) > 4 else ""), "/celulas/dashboard")
        if planned:
            alert("yellow", "Células", f"{planned} células nuevas esperan aprobación", "/mis-celulas")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: células")

    # --- Puertas
    try:
        open_cases = await db.door_cases.count_documents({"status": {"$nin": ["resolved", "closed"]}})
        urgent_cases = await db.door_cases.find({"status": {"$nin": ["resolved", "closed"]}, "priority": "urgent", "source_type": {"$ne": "cell_need"}}, {"_id": 0, "door_key": 1, "description": 1, "need_type": 1}).to_list(20)
        sections["doors"] = {"title": "9 Puertas", "link": "/puertas/dashboard", "main": open_cases, "main_label": "casos abiertos",
                             "facts": [f"{await db.door_cases.count_documents({'status': {'$nin': ['resolved', 'closed']}, 'priority': 'urgent'})} urgentes"], "level": "red" if urgent_cases else "yellow" if open_cases else "green"}
        for c in urgent_cases[:3]:
            d = await db.door_catalog.find_one({"door_key": c["door_key"]}, {"_id": 0, "number": 1, "name": 1})
            alert("red", "Puertas", f"Puerta {(d or {}).get('number', '')} · caso urgente: {(c.get('description') or NEED_LABELS.get(c.get('need_type'), ''))[:90]}", f"/puertas/{c['door_key']}", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: puertas")

    # --- cuidado pastoral
    try:
        care_open = await db.pastoral_cases.count_documents({"status": {"$nin": ["resolved", "closed"]}})
        escalated = await db.pastoral_cases.count_documents({"status": "escalated"})
        urgent_care = await db.pastoral_cases.count_documents({"status": {"$nin": ["resolved", "closed"]}, "priority": "urgent"})
        sections["care"] = {"title": "Cuidado pastoral", "link": "/cuidado-pastoral", "main": care_open, "main_label": "casos abiertos",
                            "facts": [f"{escalated} escalados a la pastora", f"{urgent_care} urgentes"], "level": "red" if escalated or urgent_care else "yellow" if care_open else "green"}
        if escalated:
            alert("red", "Cuidado pastoral", f"{escalated} casos escalados esperan a la pastora", "/cuidado-pastoral/casos", sensitive=True)
        if urgent_care:
            alert("red", "Cuidado pastoral", f"{urgent_care} casos de cuidado urgentes abiertos", "/cuidado-pastoral/casos", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: cuidado")

    # --- visitas
    try:
        from front_group_visitor_duty import HIDDEN_STATUSES
        base = {"status": {"$nin": HIDDEN_STATUSES}, "test_data": {"$ne": True}}
        week = await db.visitor_registrations.count_documents({**base, "created_at": {"$gte": now - timedelta(days=7)}})
        month = await db.visitor_registrations.count_documents({**base, "created_at": {"$gte": now - timedelta(days=30)}})
        no_mentor_q = {**base, "created_at": {"$gte": now - timedelta(days=60)}, "followup.assigned_person_id": None, "followup.status": {"$nin": ["not_requested", "done", "closed"]}}
        no_mentor = await db.visitor_registrations.count_documents(no_mentor_q)
        late = await db.visitor_registrations.count_documents({**no_mentor_q, "created_at": {"$gte": now - timedelta(days=60), "$lt": now - timedelta(days=2)}})
        green_pct = None
        try:
            from front_group_health import followup_health
            h = await followup_health(group_id=None, days=60, current_user=current_user)
            green_pct = h["totals"]["health_pct"] if h["totals"]["total"] else None
        except Exception:  # noqa: BLE001
            pass
        sections["visits"] = {"title": "Visitas", "link": "/visitantes-por-dia", "main": week, "main_label": "nuevas esta semana",
                              "facts": [f"{month} en 30 días", f"{no_mentor} sin mentor", f"{green_pct}% con seguimiento al día" if green_pct is not None else "Seguimiento sin datos aún"],
                              "level": "red" if late else "yellow" if no_mentor else "green"}
        if late:
            alert("red", "Visitas", f"{late} visitas llevan más de 2 días sin mentor", "/visitantes-por-dia?sin_mentor=1")
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: visitas")

    # --- consolidación, reportes y exámenes (del cumplimiento por persona)
    try:
        from accountability import build, SYSTEM_VIEWER
        acc = (await build(None, SYSTEM_VIEWER))["totals"]
        sections["consolidation"] = {"title": "Consolidación", "link": "/cumplimiento", "main": acc["consolidation_behind"], "main_label": "atrasos",
                                     "facts": ["Próxima acción vencida o persona parada 7 días"], "level": "red" if acc["consolidation_behind"] else "green"}
        sections["people_behind"] = {"title": "Responsables atrasados", "link": "/cumplimiento", "main": acc["red"], "main_label": "personas",
                                     "facts": [f"{acc['forms_overdue']} formularios vencidos", f"{acc['work_overdue']} trabajos sin hacer", f"{acc['exams_overdue']} exámenes sin presentar"],
                                     "level": "red" if acc["red"] else "green"}
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: cumplimiento")
    try:
        from cap_forms_schedule import performance
        perf = (await performance(current_user=current_user))["total"]
        sections["reports"] = {"title": "Reportes", "link": "/formularios", "main": f"{perf['pct']}%" if perf.get("pct") is not None else "—", "main_label": "entregados",
                               "facts": [f"{perf['delivered']} de {perf['expected']}", f"{perf['overdue']} vencidos"],
                               "level": "green" if (perf.get("pct") or 0) >= 90 else "yellow" if (perf.get("pct") or 0) >= 70 else "red" if perf.get("expected") else "green"}
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: reportes")
    try:
        results = await db.exam_results.find({"superseded": {"$ne": True}}, {"_id": 0, "person_id": 1, "exam_id": 1, "pct": 1}).to_list(20000)
        best: dict = {}
        for r in results:
            best[(r["person_id"], r["exam_id"])] = max(best.get((r["person_id"], r["exam_id"]), 0), r["pct"])
        avg = round(sum(best.values()) / len(best), 1) if best else None
        sections["exams"] = {"title": "Exámenes", "link": "/examenes?tab=resultados", "main": f"{avg}%" if avg is not None else "—", "main_label": "promedio",
                             "facts": [f"{len(best)} presentados", f"{sum(1 for v in best.values() if v < 70)} necesitan reforzar"], "level": "yellow" if avg is not None and avg < 80 else "green"}
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: exámenes")

    # --- membresía y solicitudes
    try:
        total = await db.persons.count_documents({"merged_into_person_id": {"$exists": False}, "is_archived": {"$ne": True}})
        new = await db.persons.count_documents({"created_at": {"$gte": now - timedelta(days=30)}})
        sections["members"] = {"title": "Membresía", "link": "/personas", "main": total, "main_label": "personas en Perfil 360", "facts": [f"{new} nuevas en 30 días"], "level": "green"}
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: membresía")
    try:
        today = date.today().isoformat()
        pending = await db.leadership_requests.count_documents({"status": {"$in": ["open", "in_progress"]}})
        overdue = await db.leadership_requests.count_documents({"status": {"$in": ["open", "in_progress"]}, "due_date": {"$lt": today}})
        sections["requests"] = {"title": "Solicitudes de líderes", "link": "/mi-dia#solicitudes", "main": pending, "main_label": "pendientes",
                                "facts": [f"{overdue} vencidas"], "level": "red" if overdue else "yellow" if pending else "green"}
        if overdue:
            alert("red", "Solicitudes", f"{overdue} solicitudes de líderes vencidas", "/mi-dia#solicitudes", sensitive=True)
    except Exception:  # noqa: BLE001
        logger.exception("Mi iglesia: solicitudes")

    order = ["visits", "consolidation", "groups", "cells", "doors", "care", "reports", "people_behind", "exams", "requests", "members"]
    pastoral_view = is_global_pastoral_authority(current_user)
    if pastoral_view:
        alerts = [a for a in alerts if a["sensitive"]]
    alerts.sort(key=lambda a: (0 if a["sensitive"] else 1, 0 if a["level"] == "red" else 1))
    return {"generated_at": now.isoformat(), "health": health, "pastoral_view": pastoral_view, "alerts": alerts[:12],
            "sections": [{"key": k, **sections[k]} for k in order if k in sections]}
