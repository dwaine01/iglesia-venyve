"""Convierte los PDF del Manual CAP en `manual_cap.json` para el módulo de consulta.

Uso (cuando se actualice el manual):
    python3 backend/manual_cap/build_manual_cap.py
Necesita `pdftotext` (poppler-utils). Lee los PDF de `source/` y escribe
`manual_cap.json` junto a este archivo. El JSON es lo único que usa la app.

Estructura resultante:
  parts[] → chapters[] → sections[] → blocks[] ({type: p|li|h|label|field|check, text})
  forms_notebook: cuaderno integrado de 12 formularios (edición ampliada, en revisión)
Cada sección guarda la página del PDF donde empieza, para citarla.
"""
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).parent
MANUAL_PDF = HERE / "source" / "Manual_CAP_actualizado.pdf"
FORMS_PDF = HERE / "source" / "Cuaderno_formularios_CAP_corregido.pdf"
OUT = HERE / "manual_cap.json"

PARTS = [
    {"id": "parte-1", "title": "Parte I · Fundamentos del Modelo CAP", "chapters": ["carta", 1, 2, 3, 4, 5]},
    {"id": "parte-2", "title": "Parte II · Estructura y organización", "chapters": [6, 7, 8, 9, 10, 11, 12, 13, 14]},
    {"id": "parte-3", "title": "Parte III · Operación", "chapters": [15, 16, 17, 18, 19, 20]},
    {"id": "parte-4", "title": "Parte IV · Administración", "chapters": [21, 22, 23, 24, 25]},
]
# Títulos en mayúsculas en el PDF → forma normal; y ajustes menores de presentación.
TITLE_FIX = {
    8: "Grupo frontal dentro del modelo CAP", 21: "Formularios oficiales", 22: "Reportes", 23: "Evaluaciones",
    24: "Calendario anual", 25: "Plan estratégico", 5: "Misión, visión y valores", 13: "Propósito de la consolidación y el discipulado",
}
FORM_NAMES = {
    "A-01": "Registro de primera reunión de acercamiento", "B-01": "Registro de apertura formal de célula",
    "B-02": "Reporte semanal de célula", "B-03": "Registro individual de consolidación y seguimiento",
    "C-01": "Reporte del supervisor de células", "C-02": "Reporte de consolidación de puertas CAP",
    "D-01": "Evaluación mensual del modelo CAP", "D-02": "Plan de acción y seguimiento",
    "D-03": "Registro de evaluación y desarrollo de líderes", "D-04": "Informe general de resultados CAP",
}

CHAPTER_RE = re.compile(r"^(?:Cap[ií]tulo|CAP[ÍI]TULO)\s+(\d{1,2})\s*[.:]?\s*(.*)$")
SECTION_RE = re.compile(r"^(\d{1,2})\.(\d{1,2})\.?\s+(\S.*)$")
FORM_RE = re.compile(r"^FORMULARIO\s+([A-D]-0\d)\s*$", re.IGNORECASE)
PART_RE = re.compile(r"^PARTE\s+(I{1,3}|IV)\b", re.IGNORECASE)
JUNK = "​﻿­"


def pdf_pages(path: Path) -> list[str]:
    text = subprocess.run(["pdftotext", str(path), "-"], check=True, capture_output=True, text=True).stdout
    return text.split("\f")


def clean_line(line: str) -> str:
    for char in JUNK:
        line = line.replace(char, "")
    line = re.sub(r"_{4,}", "________", line)
    return re.sub(r"[ \t]+", " ", line).strip()


def is_blank_field(line: str) -> bool:
    """Líneas de formulario que solo son rayas, números o barras (espacios para escribir)."""
    return not re.sub(r"[_\d\s./|:-]", "", line)


def page_lines(raw: str, page_number: int) -> list[str]:
    lines = [clean_line(item) for item in raw.split("\n")]
    while lines and not lines[-1]:
        lines.pop()
    if lines and lines[-1] == str(page_number):
        lines.pop()
    return lines


class Builder:
    def __init__(self):
        self.chapters: dict = {}
        self.chapter = None
        self.section = None
        self.in_forms = False

    def start_chapter(self, key, title, page):
        self.chapter = {"id": f"cap-{key}", "number": key if isinstance(key, int) else None, "title": title, "page": page, "sections": []}
        self.chapters[key] = self.chapter
        self.section = None
        self.in_forms = False

    def start_section(self, sid, title, page, kind="section"):
        self.section = {"id": sid, "title": title, "page": page, "kind": kind, "lines": []}
        self.chapter["sections"].append(self.section)

    def add(self, line, page):
        if self.chapter is None:
            return
        if self.section is None:
            self.start_section(f"{self.chapter['id']}-intro", "Introducción" if self.chapter["number"] else self.chapter["title"], page, "intro")
        self.section["lines"].append(line)


def paragraphs(lines: list[str], form: bool) -> list[dict]:
    """Une las líneas cortadas por el PDF en párrafos y separa viñetas, casillas y subtítulos."""
    blocks: list[dict] = []
    width = max([len(item) for item in lines if item] or [90])
    current: list[str] = []

    def flush():
        if current:
            blocks.append({"type": "p", "text": " ".join(current)})
            current.clear()

    pending_bullets = 0
    for line in lines:
        if not line:
            flush()
            continue
        if line == "●":
            flush()
            pending_bullets += 1
            continue
        if form and is_blank_field(line):
            continue
        if line.startswith("●") or line.startswith("•"):
            flush()
            blocks.append({"type": "li", "text": line.lstrip("●• ").strip()})
            continue
        if line.startswith("☐"):
            flush()
            text = line.lstrip("☐ ").strip()
            if text:
                blocks.append({"type": "check", "text": text})
            continue
        if pending_bullets or form:
            flush()
            kind = "field" if form and ("____" in line or line.endswith(":")) else ("li" if pending_bullets else "p")
            pending_bullets = max(0, pending_bullets - 1)
            if form and re.match(r"^\d+(\.\d+)*\.\s+[A-ZÁÉÍÓÚÑ¿]", line) and len(line) < 90:
                kind = "h"
            blocks.append({"type": kind, "text": line.replace("________", "____")})
            continue
        if re.match(r"^\d{1,2}\.\s+[A-ZÁÉÍÓÚÑ¿]", line):
            flush()  # lista numerada (1. Evangelización. 2. Bienvenida. …)
            blocks.append({"type": "num", "text": line})
            continue
        if blocks and blocks[-1]["type"] in ("li", "num") and not current and line[:1].islower():
            blocks[-1]["text"] += " " + line  # viñeta que siguió en la línea siguiente
            continue
        short_heading = (not current and len(line) < 60 and not re.search(r"[.,;:]$", line) and line[:1].isupper()
                         and len(line.split()) <= 7 and not re.match(r"^\d", line))
        if short_heading:
            blocks.append({"type": "h", "text": line})
            continue
        if not current and len(line) < 70 and line.endswith(":"):
            blocks.append({"type": "label", "text": line})
            continue
        current.append(line)
        if re.search(r"[.!?»”)]$", line) and len(line) < 0.82 * width:
            flush()
    flush()
    # Une encabezados "h" seguidos que en realidad eran una frase partida.
    merged: list[dict] = []
    for block in blocks:
        if merged and block["type"] == "p" and merged[-1]["type"] == "p" and not re.search(r"[.!?:»”)]$", merged[-1]["text"]):
            merged[-1]["text"] += " " + block["text"]
        else:
            merged.append(block)
    return merged


MEETINGS_TABLE = {
    "type": "table", "head": ["Reunión", "Frecuencia", "Enfoque principal"],
    "rows": [
        ["Junta Directiva", "Mensual", "Revisar la marcha general de la visión CAP y tomar las decisiones que le corresponden."],
        ["Cuerpo pastoral", "Mensual", "Atender el cuidado espiritual y pastoral de la congregación."],
        ["Supervisores de células", "Cada dos semanas", "Acompañar a los líderes celulares, revisar avances y detectar necesidades."],
        ["Líderes celulares", "Mensual", "Recibir dirección, formación y seguimiento para su labor."],
        ["Células", "Semanal", "Cultivar la comunión, compartir la Palabra y acompañar a las personas en su crecimiento."],
        ["Grupo frontal", "Semanal", "Presentar y revisar informes, comunicar necesidades y dar seguimiento a los acuerdos."],
    ],
}


def replace_between(blocks: list[dict], start_text: str, end_text: str, new_block: dict) -> list[dict]:
    """Cambia los bloques desde el que empieza con start_text hasta antes del que empieza con end_text."""
    start = next((i for i, item in enumerate(blocks) if item["text"].startswith(start_text)), None)
    end = next((i for i, item in enumerate(blocks) if start is not None and i > start and item["text"].startswith(end_text)), None)
    if start is None or end is None:
        raise SystemExit(f"No se encontró la tabla «{start_text}» → «{end_text}»: revise el PDF")
    return blocks[:start] + [new_block] + blocks[end:]


def fix_tables(section: dict) -> None:
    """Tablas del PDF que el texto plano desarma: se rearman a mano con el contenido exacto del manual."""
    if section["id"] == "19.2":
        section["blocks"] = replace_between(section["blocks"], "Reunión", "Cada reunión debe conservar", MEETINGS_TABLE)
    if section["id"] == "21.2":
        catalog = {"type": "table", "head": ["Código", "Nombre del formulario"], "rows": [[code, name] for code, name in FORM_NAMES.items()]}
        section["blocks"] = replace_between(section["blocks"], "Código", "Funciones administrativas", catalog)


def build_manual() -> dict:
    pages = pdf_pages(MANUAL_PDF)
    builder = Builder()
    for index, raw in enumerate(pages, start=1):
        if index <= 4:  # índice, portada y separador de la Parte I
            if index == 3:
                builder.start_chapter("presentacion", "Nuestra meta", 3)
                for line in page_lines(raw, index)[3:]:
                    builder.add(line, index)
            continue
        for line in page_lines(raw, index):
            if PART_RE.match(line) and len(line) < 60:
                continue
            if index == 5 and line == "Carta Pastoral":
                builder.start_chapter("carta", "Carta pastoral: el corazón detrás del Modelo CAP", 5)
                builder.start_section("cap-carta-texto", "Carta de la Pastora", 5)
                continue
            if index == 5 and line == "El corazón detrás del Modelo CAP":
                continue
            match = CHAPTER_RE.match(line)
            if match:
                number = int(match.group(1))
                title = TITLE_FIX.get(number) or match.group(2).strip(" .:") or f"Capítulo {number}"
                builder.start_chapter(number, title[:1].upper() + title[1:], index)
                if number == 5:
                    builder.start_section("cap-5-texto", "Misión, visión y valores", index)
                continue
            if builder.chapter and builder.chapter["number"] == 21:
                form = FORM_RE.match(line)
                if form:
                    code = form.group(1).upper()
                    builder.in_forms = True
                    builder.start_section(f"form-{code}", f"Formulario {code} · {FORM_NAMES.get(code, '')}".strip(" ·"), index, "form")
                    continue
                if line.startswith("Formularios especiales del Modelo CAP"):
                    builder.add("", index)
            match = SECTION_RE.match(line)
            if match and builder.chapter and int(match.group(1)) == builder.chapter["number"] and not builder.in_forms:
                sid = f"{match.group(1)}.{match.group(2)}"
                builder.start_section(sid, f"{sid} {match.group(3).strip()}", index)
                continue
            builder.add(line, index)
        if builder.section:
            builder.add("", index)

    chapters = []
    for chapter in builder.chapters.values():
        for section in chapter["sections"]:
            section["blocks"] = paragraphs(section.pop("lines"), section["kind"] == "form")
            fix_tables(section)
        chapter["sections"] = [item for item in chapter["sections"] if item["blocks"]]
        chapters.append(chapter)
    by_key = {item["number"] if item["number"] is not None else item["id"].removeprefix("cap-"): item for item in chapters}
    parts = []
    for part in PARTS:
        items = [by_key[key] for key in part["chapters"] if key in by_key]
        if part["id"] == "parte-1" and "presentacion" in by_key:
            items.insert(0, by_key["presentacion"])
        parts.append({"id": part["id"], "title": part["title"], "chapters": items})
    return {"title": "Manual del Modelo CAP", "subtitle": "Consolidación y Activación por Puertas", "pages": len(pages) - 1, "parts": parts}


def build_forms_notebook() -> dict:
    pages = pdf_pages(FORMS_PDF)
    forms = []
    for index, raw in enumerate(pages, start=1):
        lines = [item for item in page_lines(raw, index) if item and not item.startswith("MODELO CAP | Revisión")]
        if index == 1:
            rules = [item.lstrip("• ") for item in lines if item.startswith("•")]
            intro = lines[:4]
            continue
        if not lines:
            continue
        head = re.match(r"^([A-D]-\d{2,3})\s*\|\s*(.+)$", lines[0])
        if not head:
            continue
        code, title = head.group(1), head.group(2)
        if index == 8:
            forms.append(matrix_annex(index))
            continue
        item = {"id": f"cuaderno-{code}", "code": code, "title": title, "page": index, "kind": "form", "meta": {}, "items": [], "how": "", "rule": ""}
        mode = "title"
        for line in lines[1:]:
            if mode == "title" and not line.startswith("Responsable y frecuencia:"):
                item["title"] += " " + line  # título partido en dos líneas
                continue
            if line.startswith("Responsable y frecuencia:"):
                item["meta"]["Responsable y frecuencia"] = line.split(":", 1)[1].strip(); mode = None
            elif line.startswith("Recibe:"):
                item["meta"]["Recibe"] = line.split(":", 1)[1].strip(); mode = None
            elif line.startswith("Alimenta:"):
                item["meta"]["Alimenta"] = line.split(":", 1)[1].strip(); mode = None
            elif line.startswith("Referencia / ID") or line.startswith("Responsable / firma"):
                mode = None
            elif re.match(r"^\d+\.\s", line):
                item["items"].append(line); mode = "item"
            elif line.startswith("Cómo se maneja:"):
                item["how"] = line.split(":", 1)[1].strip(); mode = "how"
            elif line.startswith("Regla de uso:"):
                item["rule"] = line.split(":", 1)[1].strip(); mode = "rule"
            elif mode == "how":
                item["how"] += " " + line
            elif mode == "rule":
                item["rule"] += " " + line
            elif mode == "item" and item["items"]:
                item["items"][-1] += " " + line
        forms.append(item)
    order = ["A-01", "B-01", "B-002", "B-02", "B-03", "C-001", "C-001-anexo", "C-01", "C-02", "D-01", "D-02", "D-03", "D-04"]
    forms.sort(key=lambda form: order.index(form["code"]) if form["code"] in order else 99)
    return {"id": "cuaderno-formularios", "title": "Cuaderno integrado de formularios CAP",
            "edition": "Edición ampliada · 28 de noviembre de 2026 · En revisión para aprobación",
            "note": " ".join(intro[3:]) if len(intro) > 3 else "", "rules": rules, "forms": forms}


def matrix_annex(page: int) -> dict:
    areas = [
        ("Liderazgo", 20, [("¿Prepara la enseñanza y dirige adecuadamente?", 10), ("¿Cuida al equipo y aplica las orientaciones?", 10)]),
        ("Evangelismo", 20, [("¿Los integrantes realizan y reportan su trabajo?", 10), ("¿Se ejecuta seguimiento de contactos?", 10)]),
        ("Asistencia y permanencia", 20, [("¿Se mantiene la participación respecto a la base?", 10), ("¿Se atienden ausencias y se verifica continuidad?", 10)]),
        ("Consolidación", 15, [("¿Se asigna y atiende a las personas nuevas?", 7.5), ("¿Avanzan conforme a sus etapas y plazos?", 7.5)]),
        ("Lugar y entorno", 15, [("¿Es accesible y adecuado el lugar?", 7.5), ("¿El horario y entorno favorecen la participación?", 7.5)]),
        ("Organización", 10, [("¿Se realizan las reuniones programadas?", 5), ("¿Se cumplen reportes y acuerdos?", 5)]),
    ]
    return {
        "id": "cuaderno-C-001-anexo", "code": "C-001-anexo", "title": "Anexo C-001 · Matriz y protocolo de intervención", "page": page, "kind": "matrix",
        "intro": "Pesos acordados como base de revisión. Escala por pregunta propuesta: 0 = no cumple; 1 = parcial; 2 = cumple; NV = no verificado. "
                 "No publicar una nota definitiva si faltan datos esenciales. La fórmula y los umbrales de tendencia y cierre requieren ratificación.",
        "areas": [{"area": name, "points": points, "questions": [{"q": q, "weight": w} for q, w in questions]} for name, points, questions in areas],
        "calc": "Cálculo propuesto: por pregunta, peso × respuesta / 2. Sumar los puntos y redondear al entero más cercano. "
                "Verde 96–100; azul 80–95; amarillo 65–79; rojo 0–64. Mostrar tendencia aparte.",
        "protocol": "Revisar semanalmente durante los primeros 90 días y visitar al menos dos veces al mes. Si hay deterioro, investigar lugar, entorno, "
                    "líder, integrantes, evangelismo, consolidación y supervisión. Activar D-02 y, si procede, D-03. Si el líder necesita regresar a "
                    "formación, la autoridad decide y garantiza continuidad con un reemplazo; no cerrar automáticamente la célula.",
    }


def main() -> None:
    data = build_manual()
    data["forms_notebook"] = build_forms_notebook()
    data["sources"] = {"manual_pdf": MANUAL_PDF.name, "forms_pdf": FORMS_PDF.name}
    OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
    chapters = sum(len(part["chapters"]) for part in data["parts"])
    sections = sum(len(chapter["sections"]) for part in data["parts"] for chapter in part["chapters"])
    print(f"{OUT.name}: {chapters} capítulos, {sections} secciones, {len(data['forms_notebook']['forms'])} formularios del cuaderno")


if __name__ == "__main__":
    main()
