"""Recordatorios insistentes de lo pendiente (notificación al celular + aviso en la campana).

Tres veces al día (8 de la mañana, 1 de la tarde y 7 de la noche, hora de la iglesia) cada persona con
pendientes recibe UN aviso con el resumen: formularios por entregar o vencidos, visitas que le
entregaron y nadie ha llamado, visitas de su turno sin repartir y formularios que le pidieron.
Si algo lleva 3 días o más vencido, en el aviso de la noche se le avisa también a su líder.
El aviso nuevo reemplaza al anterior sin leer, para no llenar la campana."""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from server import db

logger = logging.getLogger(__name__)
TZ = ZoneInfo("America/New_York")
SLOTS = (8, 13, 19)


async def pending_by_person() -> dict[str, dict]:
    out: dict[str, dict] = {}

    def add(pid, key, text, overdue_days=0):
        if not pid:
            return
        r = out.setdefault(pid, {"items": [], "max_overdue": 0})
        r["items"].append((key, text))
        r["max_overdue"] = max(r["max_overdue"], overdue_days)

    today = datetime.now(TZ).date()
    # 1) Formularios del calendario.
    try:
        from cap_forms_catalog import FORMS_BY_CODE
        from cap_forms_schedule import obligations
        for item in await obligations():
            if item["status"] not in ("pending", "overdue"):
                continue
            title = FORMS_BY_CODE.get(item["form_code"], {}).get("title", item["form_code"])
            due = datetime.fromisoformat(item["due"]).date() if item.get("due") else today
            days = (today - due).days
            for pid in item["people"]:
                if item["status"] == "overdue":
                    add(pid, "form", f"{item['form_code']} {title} ({item['period_label']}) ya pasó su fecha", days)
                elif (due - today).days <= 2:
                    add(pid, "form", f"{item['form_code']} {title}: vence {'hoy' if due == today else 'mañana' if (due - today).days == 1 else 'en 2 días'}")
    except Exception:  # noqa: BLE001
        logger.exception("recordatorios: formularios")
    # 2) Formularios pedidos por la coordinación.
    try:
        async for req in db.cap_form_requests.find({"status": "pending"}, {"_id": 0, "assignee_person_id": 1, "form_code": 1, "due_date": 1}):
            due = req.get("due_date")
            days = (today - datetime.fromisoformat(due).date()).days if due else 0
            add(req.get("assignee_person_id"), "request", f"Te pidieron el formulario {req.get('form_code')}" + (" (vencido)" if days > 0 else ""), max(days, 0))
    except Exception:  # noqa: BLE001
        logger.exception("recordatorios: pedidos")
    # 3) Visitas entregadas que nadie ha llamado.
    try:
        counts: dict[str, list] = {}
        async for v in db.visitor_registrations.find({"followup.status": "assigned", "followup.assigned_person_id": {"$nin": [None, ""]}, "test_data": {"$ne": True}},
                                                     {"_id": 0, "followup.assigned_person_id": 1, "followup.assigned_at": 1}):
            f = v.get("followup") or {}
            at = f.get("assigned_at")
            days = (datetime.now(timezone.utc) - (at if at.tzinfo else at.replace(tzinfo=timezone.utc))).days if isinstance(at, datetime) else 0
            counts.setdefault(f["assigned_person_id"], []).append(days)
        for pid, days in counts.items():
            add(pid, "visits", f"{len(days)} {'visita' if len(days) == 1 else 'visitas'} sin llamar todavía", max(days) - 2 if max(days) > 2 else 0)
    except Exception:  # noqa: BLE001
        logger.exception("recordatorios: visitas")
    # 4) Visitas de su turno sin repartir.
    try:
        from front_group_visitor_duty import current_week, team_for_week
        week = await current_week()
        if week:
            gid = week["selected_group_id"]
            unassigned = await db.visitor_registrations.count_documents({"front_duty.group_id": gid, "front_duty.week_key": week["week_key"],
                                                                        "followup.assigned_person_id": {"$in": [None, ""]}, "test_data": {"$ne": True},
                                                                        "followup.status": {"$nin": ["not_requested", "done"]}})
            if unassigned:
                for p in (await team_for_week(gid, week))["people"]:
                    add(p["person_id"], "duty", f"Te toca esta semana: {unassigned} {'visita' if unassigned == 1 else 'visitas'} sin repartir")
    except Exception:  # noqa: BLE001
        logger.exception("recordatorios: turno")
    # 5) Coordinación general: su lista «Resolver hoy».
    try:
        from access_control import is_general_coordinator
        from resolve_today import coordinator_pending_count, incomplete_profiles
        coords = [u["person_id"] async for u in db.users.find({"is_active": {"$ne": False}, "person_id": {"$nin": [None, ""]}}, {"_id": 0, "person_id": 1, "rol": 1, "role": 1, "access_level": 1, "capabilities": 1}) if is_general_coordinator(u)]
        if coords:
            from resolve_today import profiles_enabled
            behind = await coordinator_pending_count()
            incomplete = len(await incomplete_profiles()) if await profiles_enabled() else 0
            if behind or incomplete:
                for pid in coords:
                    add(pid, "resolve", f"Asuntos para resolver hoy: {behind} personas por acompañar" + (f" y {incomplete} fichas por completar" if incomplete else ""))
    except Exception:  # noqa: BLE001
        logger.exception("recordatorios: coordinación")
    return out


async def leader_of(person_id: str) -> list[str]:
    """Líder y colíder del grupo frontal de la persona (para avisarles si lleva días vencido)."""
    a = await db.front_group_assignments.find_one({"person_id": person_id, "active": True, "role": "member"}, {"_id": 0, "front_group_id": 1})
    if not a:
        return []
    g = await db.front_groups.find_one({"front_group_id": a["front_group_id"]}, {"_id": 0, "primary_leader_person_id": 1, "co_leader_person_id": 1})
    return [x for x in [(g or {}).get("primary_leader_person_id"), (g or {}).get("co_leader_person_id")] if x and x != person_id]


async def send_round(slot: int) -> int:
    from portal_notifications import notify_persons
    from cap_forms_schedule import person_names
    pending = await pending_by_person()
    sent = 0
    escalate: dict[str, list[str]] = {}
    for pid, r in pending.items():
        items = r["items"]
        n = len(items)
        lines = [t for _, t in items[:4]] + ([f"y {n - 4} más"] if n > 4 else [])
        urgent = r["max_overdue"] > 0
        title = (f"🙌 ¡Vamos que se puede! Tienes {n} {'pendiente' if n == 1 else 'pendientes'} (uno ya pasó su fecha)" if urgent
                 else f"🔔 Hoy te toca: {n} {'pendiente' if n == 1 else 'pendientes'}")
        # El aviso nuevo reemplaza al recordatorio anterior sin leer.
        users = [str(u["_id"]) async for u in db.users.find({"person_id": pid, "is_active": {"$ne": False}}, {"_id": 1})]
        if not users:
            continue
        await db.portal_notifications.delete_many({"recipient_user_id": {"$in": users}, "type": "pending_reminder", "read_at": None})
        await notify_persons([pid], "pending_reminder", title, " · ".join(lines) + ". Entra y déjalo en verde. ¡Dios te bendiga!", link="/mi-inicio", urgent=urgent)
        sent += 1
        if slot == SLOTS[-1] and r["max_overdue"] >= 3:
            for leader in await leader_of(pid):
                escalate.setdefault(leader, []).append(pid)
    if escalate:
        names = await person_names([p for ps in escalate.values() for p in ps])
        for leader, people in escalate.items():
            who = ", ".join(names.get(p) or "alguien" for p in people[:5])
            await notify_persons([leader], "pending_escalation", "Alguien de tu grupo necesita tu apoyo",
                                 f"{who} tiene cosas pendientes desde hace 3 días o más. Llámalo con cariño y ayúdalo a ponerse al día.", link="/como-van-mis-lideres", urgent=True)
    return sent


async def reminder_loop() -> None:
    await asyncio.sleep(90)
    while True:
        try:
            now = datetime.now(TZ)
            for slot in SLOTS:
                if now.hour >= slot:
                    key = f"{now.date().isoformat()}:{slot}"
                    # Solo una vez por turno del día (aunque haya varios servidores o reinicios).
                    res = await db.reminder_runs.update_one({"_id": key}, {"$setOnInsert": {"at": datetime.now(timezone.utc)}}, upsert=True)
                    if res.upserted_id is not None and now.hour < slot + 3:
                        n = await send_round(slot)
                        logger.info("recordatorios %s: %s personas", key, n)
        except Exception:  # noqa: BLE001
            logger.exception("recordatorios: ronda")
        await asyncio.sleep(600)
