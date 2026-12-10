"""Catálogo de los 12 formularios vivos del Modelo CAP (cuaderno integrado, edición 28 nov 2026).

Cada formulario es una lista de campos; cada campo responde a un punto numerado del cuaderno.
Tipos de campo:
  text, textarea, date, time, number, select (opts), multiselect (opts), yesno,
  person / people (Persona 360), cell (células del sistema), door (puertas CAP),
  period ({start, end}), attendance (lista de la célula: presente/ausente/justificado),
  matrix (matriz C-001: 0/1/2/NV con pesos), scale (criterios 1 a 4),
  submission_ref (envío anterior de otro formulario: A-01 → B-01), finding_ref (hallazgo de un D-01),
  findings (lista de hallazgos que luego se pueden citar en D-02),
  derived (datos RECUPERADOS del sistema; nunca se escriben a mano).
`src` en un campo derived dice qué datos trae (ver cap_forms_derive.py) y `needs` qué campos
del mismo formulario usa (la célula, la persona, el período…).
Responsable, frecuencia, qué recibe, qué alimenta, cómo se maneja y la regla de uso salen del
cuaderno (manual_cap.json), para no escribirlos dos veces."""

DAYS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
AREAS = ["Células", "Evangelismo", "Consolidación", "Nueve puertas", "Liderazgo", "Comunicación", "Recursos", "Organización", "Otro"]

C001_MATRIX = [
    {"area": "Liderazgo", "points": 20, "questions": [
        {"k": "lid_1", "q": "¿Prepara la enseñanza y dirige adecuadamente?", "w": 10},
        {"k": "lid_2", "q": "¿Cuida al equipo y aplica las orientaciones?", "w": 10}]},
    {"area": "Evangelismo", "points": 20, "questions": [
        {"k": "eva_1", "q": "¿Los integrantes realizan y reportan su trabajo?", "w": 10},
        {"k": "eva_2", "q": "¿Se ejecuta seguimiento de contactos?", "w": 10}]},
    {"area": "Asistencia y permanencia", "points": 20, "questions": [
        {"k": "asi_1", "q": "¿Se mantiene la participación respecto a la base?", "w": 10},
        {"k": "asi_2", "q": "¿Se atienden ausencias y se verifica continuidad?", "w": 10}]},
    {"area": "Consolidación", "points": 15, "questions": [
        {"k": "con_1", "q": "¿Se asigna y atiende a las personas nuevas?", "w": 7.5},
        {"k": "con_2", "q": "¿Avanzan conforme a sus etapas y plazos?", "w": 7.5}]},
    {"area": "Lugar y entorno", "points": 15, "questions": [
        {"k": "lug_1", "q": "¿Es accesible y adecuado el lugar?", "w": 7.5},
        {"k": "lug_2", "q": "¿El horario y entorno favorecen la participación?", "w": 7.5}]},
    {"area": "Organización", "points": 10, "questions": [
        {"k": "org_1", "q": "¿Se realizan las reuniones programadas?", "w": 5},
        {"k": "org_2", "q": "¿Se cumplen reportes y acuerdos?", "w": 5}]},
]
# Umbrales del cuaderno (propuestos, pendientes de ratificación).
C001_BANDS = [(96, "verde"), (80, "azul"), (65, "amarillo"), (0, "rojo")]

LEADERSHIP = ["Preparación", "Puntualidad", "Dirección", "Cuidado", "Comunicación"]


def F(k, t, label, **extra):
    return {"k": k, "t": t, "label": label, **extra}


FORMS = [
    {"code": "A-01", "title": "Primera reunión de acercamiento", "context": "grupo_frontal", "fields": [
        F("fecha", "date", "1. Fecha del encuentro", req=True),
        F("hora", "time", "Hora"),
        F("modalidad", "select", "Modalidad", opts=["Presencial", "Virtual", "Mixta"]),
        F("lugar", "text", "Lugar o enlace"),
        F("participantes", "people", "2. Participantes (de Persona 360; si alguien no está, se registra primero en Persona 360)", req=True),
        F("asuntos", "textarea", "3. Comunión, propósito y asuntos tratados", req=True),
        F("dias", "multiselect", "4. Días disponibles", opts=DAYS),
        F("horario", "text", "Horario que les funciona"),
        F("necesidades", "textarea", "5. Necesidades logísticas, preguntas y propuestas"),
        F("disposicion", "select", "6. Disposición del grupo", opts=["Alta", "Media", "Baja"]),
        F("observaciones", "textarea", "Observaciones"),
        F("proximo_fecha", "date", "7. Próximo encuentro"),
        F("proximo_estado", "select", "Estado de confirmación", opts=["Confirmado", "Por confirmar", "No habrá otro encuentro"]),
        F("orientacion", "textarea", "8. Orientación requerida"),
        F("orientacion_responsable", "person", "Responsable de la orientación"),
        F("orientacion_entrega", "date", "Fecha de entrega"),
    ]},
    {"code": "B-01", "title": "Apertura formal de célula", "context": "celula", "fields": [
        F("ref_a01", "submission_ref", "1. Referencia A-01 (encuentro de acercamiento)", codes=["A-01"]),
        F("comunidad", "text", "Comunidad", req=True),
        F("celula", "cell", "Célula en el sistema (si ya fue creada en Sistema Celular)"),
        F("perfil_celula", "derived", "Datos de la célula en el sistema", src="cell_profile", needs=["celula"]),
        F("lugar", "text", "2. Lugar", req=True),
        F("modalidad", "select", "Modalidad", opts=["Presencial", "Virtual", "Mixta"]),
        F("dia", "select", "Día", opts=DAYS, req=True),
        F("hora", "time", "Hora", req=True),
        F("frecuencia", "select", "Frecuencia", opts=["Semanal", "Quincenal", "Mensual"]),
        F("lider", "person", "3. Líder", req=True),
        F("colider", "person", "Colíder"),
        F("anfitrion", "person", "Anfitrión"),
        F("supervisor", "person", "Supervisor"),
        F("participantes", "people", "4. Participantes confirmados"),
        F("familias", "number", "Número de familias"),
        F("verificacion", "multiselect", "5. Verificación de preparación, orientación y condiciones",
          opts=["Líder preparado", "Orientación recibida", "Lugar adecuado", "Horario confirmado", "Materiales listos", "Anfitrión confirmado"]),
        F("rec_supervisor", "select", "6. Recomendación del supervisor", opts=["Recomienda abrir", "Recomienda con condiciones", "No recomienda todavía"]),
        F("rec_supervisor_nota", "textarea", "Comentario del supervisor"),
        F("revision_dg", "textarea", "7. Revisión de Dirección General CAP"),
        F("decision", "select", "8. Decisión de la autoridad competente", opts=["Autorizada", "Pospuesta", "No autorizada"]),
        F("fecha_inicio", "date", "Fecha de inicio"),
        F("firma", "text", "Nombre de quien autoriza"),
        F("codigo", "text", "9. Código permanente de la célula"),
        F("celula_madre", "cell", "Célula madre, si aplica"),
    ]},
    {"code": "B-002", "title": "Evangelismo táctico y trabajo ministerial individual", "context": "persona", "fields": [
        F("semana", "date", "1. Semana (día en que empieza)", req=True),
        F("mi_semana", "derived", "Lo que ya registraste en la plataforma esa semana", src="my_week", needs=["semana"]),
        F("estado", "select", "2. Estado de la semana", opts=["Con actividad", "Sin actividad", "Justificado"], req=True),
        F("contexto", "multiselect", "3. Contexto de la actividad", opts=["Comunidad", "Trabajo", "Iglesia", "Célula", "Ministerio"]),
        F("tipo_salida", "select", "¿Cómo fue el trabajo?", opts=["Personal", "Salida en grupo (evangelismo precélula / célula)"]),
        # Evangelismo en grupo casa por casa alrededor de la casa de la célula o precélula (solo si fue en grupo).
        F("celula", "cell", "Célula o precélula", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("lugar_celula", "text", "Casa donde será (o es) la reunión: dirección y anfitrión", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("companeros", "people", "Quiénes salieron conmigo", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("dias_salida", "multiselect", "Días que salimos esta semana", opts=DAYS, show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("calles", "textarea", "Calles y sectores recorridos", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("casas", "number", "Casas tocadas", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("invitados", "people", "Personas invitadas a la reunión (con su permiso)", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("reunion_fecha", "date", "Día de la reunión a la que los invitamos", show_if={"k": "tipo_salida", "eq": "Salida en grupo (evangelismo precélula / célula)"}),
        F("actividades", "textarea", "Actividades y fechas"),
        F("contactos", "people", "4. Contactos identificados (con su permiso)"),
        F("medio", "multiselect", "Medio y origen del contacto", opts=["Llamada", "Visita", "Mensaje", "Invitación", "Redes sociales", "En persona"]),
        F("resultados", "textarea", "5. Resultado de llamadas, visitas, mensajes e invitaciones"),
        F("proximo", "textarea", "6. Próximo paso"),
        F("proximo_fecha", "date", "Fecha del próximo paso"),
        F("observaciones", "textarea", "7. Observaciones"),
    ]},
    {"code": "B-02", "title": "Reporte semanal de célula", "context": "celula", "fields": [
        F("celula", "cell", "Célula", req=True),
        F("perfil_celula", "derived", "Datos de la célula", src="cell_profile", needs=["celula"]),
        F("fecha", "date", "1. Fecha de la reunión", req=True),
        F("realizada", "select", "Estado de la reunión", opts=["Realizada", "No realizada"], req=True),
        F("motivo", "text", "Motivo (si no se realizó)"),
        F("asistencia", "attendance", "2. Asistencia individual (integrantes de la célula)", needs=["celula", "fecha"]),
        F("visitantes_nuevos", "people", "Visitantes nuevos"),
        F("visitantes_recurrentes", "people", "Visitantes que repiten"),
        F("requieren_seguimiento", "people", "3. Personas que requieren consolidación o seguimiento"),
        F("tema", "text", "4. Tema"),
        F("ensenanza", "textarea", "Oración, enseñanza y actividades"),
        F("puertas", "door_multi", "5. Puertas a las que se pide apoyo"),
        F("necesidades", "textarea", "Necesidades y solicitudes de apoyo"),
        F("ausentes", "textarea", "6. Seguimiento de ausentes"),
        F("avances", "textarea", "7. Avances, dificultades y observación del líder"),
        F("proxima_fecha", "date", "8. Próxima reunión"),
        F("enfoque", "text", "Enfoque de la próxima reunión"),
        F("orientacion", "textarea", "Orientación requerida"),
    ]},
    {"code": "B-03", "title": "Registro individual de consolidación y seguimiento", "context": "persona_seguida", "fields": [
        F("persona", "person", "1. Persona", req=True),
        F("recorrido", "derived", "Origen, mentor y etapa (recuperados)", src="person_journey", needs=["persona"]),
        F("etapa", "select", "2. Etapa", opts=["Contacto", "Bienvenida", "Integración", "Materiales", "Mentoría", "Finalización"], req=True),
        F("atencion", "textarea", "3. Atención brindada", req=True),
        F("atencion_fecha", "date", "Fecha de la atención"),
        F("atencion_responsable", "person", "Responsable"),
        F("evidencia", "textarea", "4. Estado y evidencia de avance"),
        F("apoyo", "textarea", "5. Necesidad de apoyo y asignación vinculada"),
        F("proximo", "textarea", "6. Próximo paso"),
        F("proximo_responsable", "person", "Responsable del próximo paso"),
        F("proximo_plazo", "date", "Plazo"),
        F("resultado", "select", "7. Resultado", opts=["No iniciado", "En proceso", "Completado", "Interrumpido", "Especial"], req=True),
        F("finalizacion_validada", "yesno", "8. ¿Finalización validada?"),
        F("transicion_discipulado", "yesno", "¿Pasa a discipulado?"),
    ]},
    {"code": "C-001", "title": "Evaluación continua y diagnóstico celular", "context": "celula", "fields": [
        F("celula", "cell", "1. Célula", req=True),
        F("semana", "date", "Semana de la revisión", req=True),
        F("modalidad", "select", "Modalidad de revisión", opts=["Visita presencial", "Revisión remota", "Revisión de reportes"]),
        F("perfil_celula", "derived", "3. Antigüedad, célula madre y participantes (recuperados)", src="cell_profile", needs=["celula"]),
        F("tendencia", "derived", "4. Asistencia, tendencia y cumplimiento de reportes (recuperados)", src="cell_trend", needs=["celula", "semana"]),
        F("visita_fecha", "date", "2. Fecha de la visita"),
        F("visitas_mes", "number", "Visitas presenciales este mes"),
        F("matriz", "matrix", "5. Diagnóstico por área (matriz del Anexo C-001)", req=True),
        F("causas", "textarea", "Evidencia de causas posibles (lugar, entorno, líder, integrantes, evangelismo, consolidación, supervisión)"),
        F("orientacion", "textarea", "6. Orientación brindada"),
        F("respuesta_lider", "textarea", "Respuesta del líder"),
        F("accion", "textarea", "7. Acción de apoyo"),
        F("accion_responsable", "person", "Responsable"),
        F("meta", "number", "Meta numérica"),
        F("plazo", "date", "Plazo"),
        F("proxima_revision", "date", "8. Próxima revisión"),
        F("recomendacion", "textarea", "Recomendación a la autoridad"),
    ]},
    {"code": "C-01", "title": "Reporte del supervisor de células", "context": "supervisor", "fields": [
        F("periodo", "period", "1. Período", req=True),
        F("mis_celulas", "derived", "2 y 4. Células asignadas: funcionamiento, reportes y diagnóstico (recuperados)", src="supervisor_cells", needs=["periodo"]),
        F("liderazgo", "scale", "3. Evaluación del liderazgo de las células (1 a 4)", criteria=LEADERSHIP),
        F("visitas", "textarea", "5. Visitas y orientaciones del supervisor (fecha y resultado)"),
        F("candidatos", "people", "6. Candidatos a líder"),
        F("anfitriones", "people", "Posibles anfitriones"),
        F("multiplicacion", "textarea", "Oportunidades de multiplicación"),
        F("necesidades", "textarea", "7. Necesidades y solicitudes de apoyo"),
        F("intervenciones", "textarea", "8. Intervenciones, responsables, plazos y evidencia"),
        F("recomendaciones", "textarea", "9. Recomendaciones"),
    ]},
    {"code": "C-02", "title": "Reporte de consolidación de puertas CAP", "context": "puerta", "fields": [
        F("puerta", "door", "1. Puerta", req=True),
        F("periodo", "period", "Período", req=True),
        F("actividad_puerta", "derived", "3 y 4. Solicitudes recibidas, atendidas y pendientes; personas únicas (recuperados)", src="door_activity", needs=["puerta", "periodo"]),
        F("actividades", "textarea", "2. Actividades y servicios (fecha, responsable y resultado)", req=True),
        F("evaluacion", "scale", "5. Cumplimiento, participación, comunicación y recursos (1 a 4)", criteria=["Cumplimiento", "Participación", "Comunicación", "Recursos"]),
        F("fortalezas", "textarea", "6. Fortalezas"),
        F("capacitacion", "textarea", "Necesidades de capacitación"),
        F("dificultades", "textarea", "7. Dificultades, apoyo requerido y próximos pasos"),
        F("recomendaciones", "textarea", "8. Recomendaciones"),
        F("firma", "text", "Nombre de quien firma"),
    ]},
    {"code": "D-01", "title": "Evaluación general del Modelo CAP", "context": "direccion", "fields": [
        F("periodo", "period", "1. Período", req=True),
        F("panorama", "derived", "2 a 8. Cifras del período (recuperadas del sistema)", src="cap_overview", needs=["periodo"]),
        F("faltantes", "derived", "Reportes faltantes y pedidos vencidos", src="form_compliance", needs=["periodo"]),
        F("analisis", "textarea", "Análisis de las cifras (celular, evangelismo, consolidación, puertas, liderazgo, comunicación y recursos)"),
        F("hallazgos", "findings", "9. Hallazgos (uno por renglón; se pueden citar en un D-02)", req=True),
        F("prioridades", "textarea", "Prioridades"),
        F("recomendaciones", "textarea", "Recomendaciones"),
        F("decisiones", "textarea", "10. Decisiones"),
        F("validacion", "select", "Validación institucional", opts=["Pendiente", "Revisión pastoral", "Junta Directiva"]),
    ]},
    {"code": "D-02", "title": "Plan de acción y seguimiento", "context": "direccion", "fields": [
        F("hallazgo", "finding_ref", "1. Hallazgo del D-01"),
        F("area", "select", "Área afectada", opts=AREAS, req=True),
        F("situacion", "textarea", "2. Situación inicial", req=True),
        F("esperado", "textarea", "Resultado esperado", req=True),
        F("accion", "textarea", "3. Acción", req=True),
        F("responsable", "person", "Responsable", req=True),
        F("supervisor", "person", "Supervisor"),
        F("fecha_limite", "date", "Fecha límite", req=True),
        F("ejecucion", "select", "4. Estado de ejecución", opts=["No iniciada", "En curso", "Ejecutada"]),
        F("evidencia", "textarea", "Evidencia"),
        F("observado", "textarea", "5. Resultado observado frente al objetivo"),
        F("verificacion", "select", "6. Verificación", opts=["Resuelto", "No resuelto", "Requiere ajuste"]),
        F("nuevo_paso", "textarea", "7. Nuevo paso (si no se resolvió)"),
        F("fecha_revision", "date", "Fecha de revisión"),
        F("cierre_validado", "yesno", "8. ¿Cierre validado por la autoridad competente?"),
        F("autoridad", "text", "Autoridad que valida"),
    ]},
    {"code": "D-03", "title": "Evaluación y desarrollo del liderazgo", "context": "persona", "fields": [
        F("persona", "person", "1. Persona evaluada", req=True),
        F("perfil", "derived", "Funciones y reportes de la persona (recuperados)", src="leader_profile", needs=["persona"]),
        F("periodo", "period", "Período", req=True),
        F("evaluacion", "scale", "2 y 3. Evaluación (escala de desarrollo 1 a 4)",
          criteria=["Cumplimiento", "Puntualidad", "Comunicación", "Capacidad de liderazgo", "Metas", "Aprendizaje", "Procedimientos"]),
        F("evidencia", "textarea", "Evidencia"),
        F("valoracion_pastoral", "textarea", "4. Valoración pastoral autorizada (cuando corresponda)"),
        F("fortalezas", "textarea", "5. Fortalezas"),
        F("capacitacion", "textarea", "Necesidades de capacitación"),
        F("objetivo", "textarea", "6. Objetivo de desarrollo"),
        F("accion", "text", "Acción vinculada"),
        F("responsable", "person", "Responsable"),
        F("plazo", "date", "Plazo"),
        F("avances", "textarea", "7. Avances, revisión y recomendación"),
        F("validacion_supervisor", "yesno", "8. ¿Validado por el supervisor?"),
    ]},
    {"code": "D-04", "title": "Informe general de resultados del Modelo CAP", "context": "direccion", "fields": [
        F("periodo", "period", "1. Período", req=True),
        F("tipo", "select", "Tipo de informe", opts=["Trimestral", "Anual", "Consulta adicional"], req=True),
        F("destinatarios", "text", "Destinatarios"),
        F("panorama", "derived", "2. Resultados del período (recuperados)", src="cap_overview", needs=["periodo"]),
        F("ciclo", "derived", "3. Hallazgos y acciones del ciclo (D-01, D-02, D-03)", src="cycle_summary", needs=["periodo"]),
        F("resultados", "textarea", "Lectura de los resultados (evangelismo, consolidación, células y nueve puertas)"),
        F("resueltos", "textarea", "4. Problemas resueltos con evidencia y pendientes"),
        F("liderazgo", "textarea", "5. Resultados de desarrollo de liderazgo"),
        F("comparacion", "textarea", "6. Comparación, logros y oportunidades"),
        F("conclusion", "textarea", "7. Conclusión y decisiones institucionales", req=True),
        F("firma", "text", "8. Firma de Dirección General"),
        F("revision_pastoral", "select", "Revisión pastoral", opts=["Pendiente", "Revisado"]),
    ]},
]

# Nota final en todos los formularios: algo más que la persona quiera decir (excusas, aclaraciones).
for _form in FORMS:
    _form["fields"].append(F("nota", "textarea", "Nota (opcional): algo más que quieras decir, aclarar o justificar"))

FORMS_BY_CODE = {form["code"]: form for form in FORMS}
FORM_CODES = [form["code"] for form in FORMS]


def matrix_score(answers: dict) -> dict:
    """Matriz C-001: por pregunta peso × respuesta / 2 (0, 1, 2; NV = no verificado)."""
    total, missing, answered = 0.0, [], 0
    for area in C001_MATRIX:
        for question in area["questions"]:
            value = (answers or {}).get(question["k"])
            if value in (0, 1, 2, "0", "1", "2"):
                total += question["w"] * int(value) / 2
                answered += 1
            else:
                missing.append(question["k"])
    score = round(total)
    band = next(label for limit, label in C001_BANDS if score >= limit)
    return {"score": score, "band": band, "answered": answered, "not_verified": len(missing),
            "final": not missing, "note": None if not missing else "Hay preguntas sin verificar: la nota no es definitiva."}
