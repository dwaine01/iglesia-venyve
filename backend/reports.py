"""Reportes descargables (PDF desde la pantalla; Excel/CSV y JSON desde aquí).

Primero: visitas del mes (o de un rango). Lo ven la pastora, la coordinación y quien maneja el seguimiento de visitas.
La descarga en CSV abre en Excel o Google Sheets; el JSON sirve para conectar otro sistema (API)."""
from __future__ import annotations

import csv
import io
from datetime import date, datetime, timedelta, timezone
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse

from server import db, get_current_user

router = APIRouter(prefix="/api/reports", tags=["reports"])
TZ = ZoneInfo("America/New_York")
FOLLOWUP = {"pending": "Sin repartir", "assigned": "Asignada, sin llamar", "in_progress": "En contacto", "done": "Seguimiento completado", "not_requested": "No pidió seguimiento"}


def can_see(user: dict) -> bool:
    from access_control import VISITORS_FOLLOWUP_MANAGE, has_capability, is_general_coordinator, is_global_pastoral_authority
    return is_global_pastoral_authority(user) or is_general_coordinator(user) or has_capability(user, VISITORS_FOLLOWUP_MANAGE)


def _range(month: Optional[str], start: Optional[str], end: Optional[str]) -> tuple[date, date]:
    if start and end:
        return date.fromisoformat(start), date.fromisoformat(end)
    m = month or datetime.now(TZ).strftime("%Y-%m")
    y, mo = map(int, m.split("-"))
    first = date(y, mo, 1)
    last = (date(y + (mo == 12), (mo % 12) + 1, 1) - timedelta(days=1))
    return first, last


async def visits_data(first: date, last: date) -> dict:
    from front_group_visitor_duty import names_by_person
    lo = datetime(first.year, first.month, first.day, tzinfo=TZ).astimezone(timezone.utc)
    hi = datetime(last.year, last.month, last.day, tzinfo=TZ).astimezone(timezone.utc) + timedelta(days=1)
    docs = await db.visitor_registrations.find({"created_at": {"$gte": lo, "$lt": hi}, "test_data": {"$ne": True}, "status": {"$nin": ["discarded", "merged"]}}, {"_id": 0}).sort("created_at", 1).to_list(5000)
    groups = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({}, {"_id": 0, "front_group_id": 1, "name": 1})}
    names = await names_by_person({(d.get("followup") or {}).get("assigned_person_id") for d in docs} - {None})
    rows = []
    for d in docs:
        f = d.get("followup") or {}
        svc = d.get("service") or {}
        created = d.get("created_at")
        if isinstance(created, datetime) and created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        rows.append({
            "fecha": created.astimezone(TZ).date().isoformat() if isinstance(created, datetime) else "",
            "servicio": svc.get("label") or svc.get("kind") or "",
            "nombre": f"{d.get('first_name', '')} {d.get('last_name', '')}".strip(),
            "telefono": (d.get("contact") or {}).get("phone") or "",
            "ciudad": (d.get("contact") or {}).get("city") or "",
            "primera_vez": "Sí" if (d.get("visit") or {}).get("first_visit") else "No" if (d.get("visit") or {}).get("first_visit") is False else "",
            "invitado_por": (d.get("visit") or {}).get("invited_by") or "",
            "grupo_de_turno": groups.get((d.get("front_duty") or {}).get("group_id")) or "",
            "a_cargo_de": names.get(f.get("assigned_person_id")) or "",
            "seguimiento": FOLLOWUP.get(f.get("status") or "pending", f.get("status") or ""),
        })
    by = lambda key: sorted(((k or "Sin dato"), sum(1 for r in rows if (r[key] or "Sin dato") == (k or "Sin dato"))) for k in {r[key] for r in rows})  # noqa: E731
    return {"desde": first.isoformat(), "hasta": last.isoformat(), "total": len(rows),
            "por_servicio": [{"nombre": k, "total": n} for k, n in by("servicio")],
            "por_seguimiento": [{"nombre": k, "total": n} for k, n in by("seguimiento")],
            "por_grupo": [{"nombre": k, "total": n} for k, n in by("grupo_de_turno")],
            "primera_vez": sum(1 for r in rows if r["primera_vez"] == "Sí"),
            "filas": rows}


@router.get("/visits")
async def visits_report(month: Optional[str] = None, start: Optional[str] = None, end: Optional[str] = None, format: str = "json",
                        current_user: dict = Depends(get_current_user)):
    if not can_see(current_user):
        raise HTTPException(status_code=403, detail="Sin permiso para este reporte")
    try:
        first, last = _range(month, start, end)
    except ValueError:
        raise HTTPException(status_code=422, detail="Fecha no válida")
    data = await visits_data(first, last)
    if format == "csv":
        buf = io.StringIO()
        buf.write("﻿")  # para que Excel lea bien los acentos
        cols = ["fecha", "servicio", "nombre", "telefono", "ciudad", "primera_vez", "invitado_por", "grupo_de_turno", "a_cargo_de", "seguimiento"]
        w = csv.DictWriter(buf, fieldnames=cols)
        w.writerow({c: c.replace("_", " ").capitalize() for c in cols})
        for r in data["filas"]:
            w.writerow(r)
        buf.seek(0)
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8",
                                 headers={"Content-Disposition": f'attachment; filename="visitas_{data["desde"]}_a_{data["hasta"]}.csv"'})
    return data


# ------------------------------------------------------------------ listas de personas (membresía, jóvenes, damas…)
LISTS = {
    "miembros": "Membresía de la iglesia", "jovenes": "Jóvenes (12 a 30 años)", "caballeros": "Caballeros (18 años o más)", "damas": "Damas (18 años o más)",
    "parejas": "Parejas (casados)", "ninos": "Niños (hasta 11 años)", "nuevos": "Nuevos convertidos (en consolidación)",
    "bautismo": "Bautismo (candidatos y bautizados)", "presentacion": "Presentación de niños", "todos": "Todas las personas",
}


def _age(dob: Optional[str]) -> Optional[int]:
    try:
        b = date.fromisoformat(str(dob)[:10])
    except (TypeError, ValueError):
        return None
    t = date.today()
    return t.year - b.year - ((t.month, t.day) < (b.month, b.day))


def _gender(g: Optional[str]) -> str:
    g = str(g or "").strip().lower()
    return "m" if g.startswith(("m", "h", "masc")) and not g.startswith("muj") else "f" if g.startswith(("f", "muj", "fem")) else ""


@router.get("/people")
async def people_report(list: str = "miembros", format: str = "json", current_user: dict = Depends(get_current_user)):
    """Lista para imprimir: nombre, fecha de nacimiento, edad, teléfono, dirección, si es miembro, estado civil y
    célula/grupo. Lo que falta sale vacío (en la pantalla con una rayita) para que se complete."""
    from access_control import is_general_coordinator, is_global_pastoral_authority
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    key = list if list in LISTS else "miembros"
    persons = await db.persons.find({"is_archived": {"$ne": True}, "merged_into_person_id": {"$exists": False}},
                                    {"nombre": 1, "apellido": 1, "fecha_nacimiento": 1, "genero": 1, "estado_civil": 1, "person_number": 1}).to_list(20000)
    ids = [str(p["_id"]) for p in persons]
    members = {m["person_id"]: m async for m in db.person_memberships.find({"person_id": {"$in": ids}}, {"_id": 0, "person_id": 1, "status": 1, "member_number": 1})}
    active_member = {pid for pid, m in members.items() if str(m.get("status") or "").lower() in ("active", "activo", "activa", "member", "miembro")}
    phones: dict = {}
    async for c in db.person_contacts.find({"person_id": {"$in": ids}, "tipo": "telefono"}, {"_id": 0, "person_id": 1, "valor": 1, "es_principal": 1}).sort("es_principal", -1):
        phones.setdefault(c["person_id"], c.get("valor"))
    addrs: dict = {}
    async for a in db.person_addresses.find({"person_id": {"$in": ids}}, {"_id": 0}):
        if a["person_id"] not in addrs:
            addrs[a["person_id"]] = ", ".join(str(a.get(k)) for k in ("linea1", "linea2", "sector", "ciudad") if a.get(k)) or "registrada"
    cells: dict = {}
    names_cells = {c["cell_id"]: c.get("name") async for c in db.cells.find({}, {"_id": 0, "cell_id": 1, "name": 1})}
    async for m in db.cell_memberships.find({"active": True}, {"_id": 0, "person_id": 1, "cell_id": 1}):
        cells.setdefault(m["person_id"], names_cells.get(m["cell_id"]) or "Célula")
    groups = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({}, {"_id": 0, "front_group_id": 1, "name": 1})}
    async for a in db.front_group_assignments.find({"active": True}, {"_id": 0, "person_id": 1, "front_group_id": 1}):
        cells.setdefault(a["person_id"], groups.get(a["front_group_id"]) or "Grupo frontal")
    extra: dict = {}
    only: Optional[set] = None
    if key == "nuevos":
        only = set(await db.process_enrollments.distinct("person_id", {"process_key": "consolidation", "status": {"$nin": ["completed", "cancelled", "archived"]}}))
    elif key == "bautismo":
        async for b in db.person_baptisms.find({}, {"_id": 0, "person_id": 1, "status": 1}):
            extra[b["person_id"]] = "Bautizado/a" if b.get("status") == "completed" else "Candidato/a"
        only = set(extra)
    elif key == "presentacion":
        async for d in db.person_dedications.find({}, {"_id": 0}):
            pid = d.get("person_id") or d.get("child_person_id")
            if pid:
                extra[pid] = "Presentado/a" if d.get("status") == "completed" else "Inscrito/a"
        only = set(extra)
    rows = []
    for p in persons:
        pid = str(p["_id"])
        age = _age(p.get("fecha_nacimiento"))
        g = _gender(p.get("genero"))
        civil = str(p.get("estado_civil") or "")
        ok = {"miembros": pid in active_member, "jovenes": age is not None and 12 <= age <= 30, "caballeros": g == "m" and (age is None or age >= 18),
              "damas": g == "f" and (age is None or age >= 18), "parejas": civil.lower().startswith("casad"), "ninos": age is not None and age <= 11,
              "todos": True}.get(key, True)
        if only is not None:
            ok = pid in only
        if not ok:
            continue
        m = members.get(pid)
        rows.append({"numero": (m or {}).get("member_number") or p.get("person_number") or "", "nombre": " ".join(x for x in [p.get("nombre"), p.get("apellido")] if x),
                     "fecha_nacimiento": p.get("fecha_nacimiento") or "", "edad": "" if age is None else age, "telefono": phones.get(pid) or "",
                     "direccion": addrs.get(pid) or "", "miembro": "Sí" if pid in active_member else ("Registro" if m else "No"),
                     "estado_civil": civil, "celula_o_grupo": cells.get(pid) or "", "detalle": extra.get(pid, ""), "person_id": pid})
    rows.sort(key=lambda r: r["nombre"].lower())
    cols = ["numero", "nombre", "fecha_nacimiento", "edad", "telefono", "direccion", "miembro", "estado_civil", "celula_o_grupo"] + (["detalle"] if key in ("bautismo", "presentacion") else [])
    if format == "csv":
        buf = io.StringIO()
        buf.write("﻿")
        w = csv.writer(buf)
        w.writerow([c.replace("_", " ").capitalize() for c in cols])
        for r in rows:
            w.writerow([r[c] if r[c] != "" else "—" for c in cols])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{key}.csv"'})
    missing = sum(1 for r in rows for c in ("fecha_nacimiento", "telefono", "direccion", "estado_civil", "celula_o_grupo") if r[c] == "")
    return {"list": key, "title": LISTS[key], "lists": LISTS, "total": len(rows), "columns": cols, "rows": rows, "missing_cells": missing}


# ------------------------------------------------------------------ más reportes (tabla genérica): cumplimiento, células, ministerios
TABLES = {"visitas_tableta": "Visitas (llenaron la tableta)", "en_camino": "Asistiendo, todavía no son miembros", "miembros_lista": "Miembros",
          "cumplimiento": "Cumplimiento por persona (formularios, consolidación, exámenes, visitas)", "celulas": "Células", "ministerios": "Ministerios y sus integrantes"}
COLOR_TXT = {"green": "Cumplió", "yellow": "Algo tarde", "red": "Atrasado", "pending": "Por entregar", "none": "Sin tareas"}


async def _table(kind: str, user: dict) -> tuple[list[tuple[str, str]], list[dict]]:
    if kind == "cumplimiento":
        from accountability import build
        data = await build(None, user)
        cols = [("persona", "Persona"), ("grupo", "Grupo"), ("estado", "Estado"), ("formularios", "Formularios entregados"), ("formularios_vencidos", "Formularios vencidos"),
                ("consolidacion_atrasada", "Consolidación atrasada"), ("visitas_rojo", "Visitas sin seguimiento"), ("trabajos_pendientes", "Trabajos sin hacer"),
                ("examenes_aprobados", "Exámenes aprobados"), ("examenes_vencidos", "Exámenes vencidos")]
        rows = [{"persona": r["name"], "grupo": ", ".join(r["groups"]), "estado": COLOR_TXT.get(r["color"], r["color"]),
                 "formularios": f"{r['forms']['delivered']} de {r['forms']['expected']}" if r["forms"]["expected"] else "—",
                 "formularios_vencidos": r["forms"]["overdue"], "consolidacion_atrasada": r["consolidation"]["overdue"] + r["consolidation"]["stalled"],
                 "visitas_rojo": r["visits"]["red"], "trabajos_pendientes": r["work"]["overdue"] + r["work"]["not_done"],
                 "examenes_aprobados": r["exams"]["passed"], "examenes_vencidos": r["exams"]["overdue"]} for r in data["people"]]
        return cols, rows
    if kind == "celulas":
        from front_group_visitor_duty import names_by_person
        cells = await db.cells.find({"deleted_at": {"$exists": False}}, {"_id": 0}).sort("name", 1).to_list(2000)
        roles: dict[str, dict] = {}
        async for r in db.cell_role_assignments.find({"active": True}, {"_id": 0, "cell_id": 1, "role": 1, "person_id": 1}):
            roles.setdefault(r["cell_id"], {})[r["role"]] = r["person_id"]
        counts: dict[str, int] = {}
        async for m in db.cell_memberships.find({"active": True}, {"_id": 0, "cell_id": 1}):
            counts[m["cell_id"]] = counts.get(m["cell_id"], 0) + 1
        names = await names_by_person({p for r in roles.values() for p in r.values()})
        groups = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({}, {"_id": 0, "front_group_id": 1, "name": 1})}
        status = {"planned": "En formación", "active": "Activa", "paused": "En pausa", "closed": "Cerrada"}
        cols = [("celula", "Célula"), ("estado", "Estado"), ("dia", "Día y hora"), ("lider", "Líder"), ("colider", "Colíder"), ("anfitrion", "Anfitrión"), ("integrantes", "Integrantes"), ("grupo", "Grupo frontal"), ("direccion", "Dirección")]
        rows = [{"celula": c.get("name") or c.get("code"), "estado": status.get(c.get("status"), c.get("status") or ""),
                 "dia": " ".join(x for x in [str(c.get("meeting_day") or ""), str(c.get("meeting_time") or "")] if x), "lider": names.get(roles.get(c["cell_id"], {}).get("cell_leader")) or "",
                 "colider": names.get(roles.get(c["cell_id"], {}).get("assistant")) or "", "anfitrion": names.get(roles.get(c["cell_id"], {}).get("host")) or "",
                 "integrantes": counts.get(c["cell_id"], 0), "grupo": groups.get(c.get("front_group_id")) or "",
                 "direccion": c.get("address") if isinstance(c.get("address"), str) else ", ".join(str(v) for v in (c.get("address") or {}).values() if v)} for c in cells]
        return cols, rows
    if kind == "ministerios":
        from front_group_visitor_duty import names_by_person
        mins = {d["_id"]: d.get("nombre") async for d in db.ministry_catalog.find({}, {"nombre": 1})}
        roles = {d["_id"]: d.get("nombre") async for d in db.ministry_roles.find({}, {"nombre": 1})}
        docs = await db.ministry_assignments.find({"activo": True}, {"_id": 0, "ministry_id": 1, "role_id": 1, "person_id": 1, "fecha_inicio": 1}).to_list(10000)
        names = await names_by_person({d["person_id"] for d in docs})
        cols = [("ministerio", "Ministerio"), ("persona", "Persona"), ("funcion", "Función"), ("desde", "Desde")]
        rows = sorted([{"ministerio": mins.get(d["ministry_id"]) or "Ministerio", "persona": names.get(d["person_id"]) or "Persona", "funcion": roles.get(d.get("role_id")) or "",
                        "desde": str(d.get("fecha_inicio") or "")[:10]} for d in docs], key=lambda r: (r["ministerio"].lower(), r["persona"].lower()))
        return cols, rows
    if kind in ("visitas_tableta", "en_camino", "miembros_lista"):
        return await _church_list(kind)
    raise HTTPException(status_code=404, detail="Reporte desconocido")


ACTIVE_MEMBER = ("active", "activo", "activa", "member", "miembro")
PROCESS_TXT = {"consolidation": "Consolidación", "discipleship": "Discipulado", "seven_weeks": "7 semanas", "cap": "CAP", "mentorship": "Mentoría"}


async def _church_list(kind: str) -> tuple[list[tuple[str, str]], list[dict]]:
    """Tres listas de la iglesia: visitas de la tableta, los que asisten sin ser miembros todavía, y los miembros."""
    persons = {str(p["_id"]): p for p in await db.persons.find({"is_archived": {"$ne": True}, "merged_into_person_id": {"$exists": False}, "is_test": {"$ne": True}},
                                                               {"nombre": 1, "apellido": 1, "person_number": 1}).to_list(20000)}
    members = {m["person_id"]: m async for m in db.person_memberships.find({}, {"_id": 0, "person_id": 1, "status": 1, "member_number": 1, "historical_membership_date": 1, "regularized_at": 1})}
    active = {pid for pid, m in members.items() if str(m.get("status") or "").lower() in ACTIVE_MEMBER}
    phones: dict = {}
    async for c in db.person_contacts.find({"tipo": "telefono"}, {"_id": 0, "person_id": 1, "valor": 1, "es_principal": 1}).sort("es_principal", -1):
        phones.setdefault(c["person_id"], c.get("valor"))
    where: dict[str, list] = {}
    names_cells = {c["cell_id"]: c.get("name") async for c in db.cells.find({}, {"_id": 0, "cell_id": 1, "name": 1})}
    async for m in db.cell_memberships.find({"active": True}, {"_id": 0, "person_id": 1, "cell_id": 1}):
        where.setdefault(m["person_id"], []).append(f"Célula {names_cells.get(m['cell_id']) or ''}".strip())
    groups = {g["front_group_id"]: g.get("name") async for g in db.front_groups.find({}, {"_id": 0, "front_group_id": 1, "name": 1})}
    async for a in db.front_group_assignments.find({"active": True}, {"_id": 0, "person_id": 1, "front_group_id": 1}):
        where.setdefault(a["person_id"], []).append(groups.get(a["front_group_id"]) or "Grupo frontal")
    name = lambda pid, fallback="": " ".join(x for x in [persons.get(pid, {}).get("nombre"), persons.get(pid, {}).get("apellido")] if x) or fallback  # noqa: E731

    if kind == "miembros_lista":
        cols = [("numero", "N.º"), ("nombre", "Nombre"), ("telefono", "Teléfono"), ("donde", "Célula o grupo"), ("desde", "Miembro desde")]
        rows = [{"numero": members[pid].get("member_number") or persons[pid].get("person_number") or "", "nombre": name(pid), "telefono": phones.get(pid) or "",
                 "donde": ", ".join(where.get(pid, [])), "desde": str(members[pid].get("historical_membership_date") or members[pid].get("regularized_at") or "")[:10], "person_id": pid}
                for pid in active if pid in persons]
        return cols, sorted(rows, key=lambda r: r["nombre"].lower())

    regs: dict[str, dict] = {}
    async for v in db.visitor_registrations.find({"status": "complete", "test_data": {"$ne": True}}, {"_id": 0}).sort("created_at", 1):
        key = v.get("person_id") or v["registration_id"]
        r = regs.setdefault(key, {"first": v, "count": 0})
        r["last"], r["count"] = v, r["count"] + 1

    if kind == "visitas_tableta":
        called = {c["person_id"]: c async for c in db.welcome_calls.find({}, {"_id": 0, "person_id": 1, "by_name": 1})}
        handed = {h["person_id"]: h.get("to") async for h in db.person_handoffs.find({}, {"_id": 0, "person_id": 1, "to": 1})}
        in_cons = set(await db.process_enrollments.distinct("person_id", {"process_key": "consolidation"}))
        cols = [("nombre", "Nombre"), ("telefono", "Teléfono"), ("primera", "Primera visita"), ("ultima", "Última visita"), ("veces", "Veces"),
                ("invito", "Lo invitó"), ("seguimiento", "Pidió seguimiento"), ("llamada", "Llamada de bienvenida"), ("entregada", "Entregada a")]
        rows = []
        for key, r in regs.items():
            pid = r["first"].get("person_id")
            if pid and pid in active:
                continue  # ya es miembro
            f, l = r["first"], r["last"]
            rows.append({"nombre": name(pid, " ".join(x for x in [f.get("first_name"), f.get("last_name")] if x)) if pid else " ".join(x for x in [f.get("first_name"), f.get("last_name")] if x),
                         "telefono": (phones.get(pid) if pid else None) or (f.get("contact") or {}).get("phone") or "",
                         "primera": str((f.get("service") or {}).get("date") or f.get("created_at") or "")[:10], "ultima": str((l.get("service") or {}).get("date") or l.get("created_at") or "")[:10],
                         "veces": r["count"], "invito": (f.get("visit") or {}).get("invited_by") or "",
                         "seguimiento": "No" if (l.get("followup") or {}).get("status") == "not_requested" else "Sí",
                         "llamada": "Contactada y corroborada" if pid in called else "Pendiente",
                         "entregada": "Consolidación" if pid in in_cons else {"consolidacion": "Consolidación", "puerta2": "Puerta 2", "grupo_frontal": "Grupo frontal", "otro": "Otro"}.get(handed.get(pid), ""),
                         "person_id": pid})
        return cols, sorted(rows, key=lambda r: r["ultima"], reverse=True)

    # en_camino: no son miembros, pero ya están caminando con la iglesia (proceso, célula o grupo).
    doing: dict[str, list] = {}
    async for e in db.process_enrollments.find({"status": {"$nin": ["cancelled", "archived"]}}, {"_id": 0, "person_id": 1, "process_key": 1, "status": 1}):
        label = PROCESS_TXT.get(e.get("process_key"), e.get("process_key") or "Proceso") + (" (terminó)" if e.get("status") == "completed" else "")
        doing.setdefault(e["person_id"], []).append(label)
    ids = (set(doing) | set(where)) - active
    cols = [("nombre", "Nombre"), ("telefono", "Teléfono"), ("procesos", "Está en"), ("donde", "Célula o grupo"), ("visita", "Vino por la tableta"), ("membresia", "Membresía")]
    rows = [{"nombre": name(pid), "telefono": phones.get(pid) or "", "procesos": ", ".join(doing.get(pid, [])), "donde": ", ".join(where.get(pid, [])),
             "visita": str((regs[pid]["first"].get("service") or {}).get("date") or "")[:10] if pid in regs else "",
             "membresia": "En trámite" if pid in members else "No", "person_id": pid} for pid in ids if pid in persons]
    return cols, sorted(rows, key=lambda r: r["nombre"].lower())


@router.get("/table")
async def table_report(kind: str = "cumplimiento", format: str = "json", current_user: dict = Depends(get_current_user)):
    from access_control import is_general_coordinator, is_global_pastoral_authority
    if not (is_global_pastoral_authority(current_user) or is_general_coordinator(current_user)):
        raise HTTPException(status_code=403, detail="Solo la pastora y la coordinación general")
    cols, rows = await _table(kind, current_user)
    if format == "csv":
        buf = io.StringIO()
        buf.write("﻿")
        w = csv.writer(buf)
        w.writerow([c[1] for c in cols])
        for r in rows:
            w.writerow([r.get(c[0], "") if r.get(c[0], "") != "" else "—" for c in cols])
        return StreamingResponse(iter([buf.getvalue()]), media_type="text/csv; charset=utf-8", headers={"Content-Disposition": f'attachment; filename="{kind}.csv"'})
    return {"kind": kind, "title": TABLES.get(kind, kind), "kinds": TABLES, "columns": [{"key": k, "label": l} for k, l in cols], "rows": rows}
