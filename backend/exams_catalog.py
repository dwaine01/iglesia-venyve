"""Exámenes oficiales del Grupo Frontal.

Cada pregunta conserva el texto del examen en papel (`text`) para que se vean iguales, y
agrega opciones de selección múltiple (una correcta) para el examen en línea. La respuesta
correcta y la rúbrica salen del Manual CAP (`manual`). La rúbrica (`rubric`) son los puntos
clave que debe tener una respuesta escrita a mano; se usa para corregir el examen en papel
(por foto con IA o a mano): 2 = completa, 1 = parcial, 0 = no responde o no corresponde.
"""

GRADE_BANDS = [
    (90, "excelente", "Excelente"),
    (80, "muy_bien", "Muy bien"),
    (70, "aprobado", "Aprobado"),
    (0, "reforzar", "Necesita reforzar"),
]
PASSING_PCT = 70


def band(pct: float) -> dict:
    for floor, key, label in GRADE_BANDS:
        if pct >= floor:
            return {"key": key, "label": label, "passed": pct >= PASSING_PCT}
    return {"key": "reforzar", "label": "Necesita reforzar", "passed": False}


EXAMS = [
    {
        "exam_id": "gf-perfil-lider-celula",
        "code": "EX-GF-01",
        "title": "Examen: El perfil y requisitos del líder de célula",
        "group": "Grupo Frontal",
        "instructions": "Lea cuidadosamente cada pregunta y responda de manera clara y completa, aplicando los principios estudiados.",
        "audience": "front_group_members",
        "questions": [
            {
                "n": 1,
                "text": "Un hermano ofrece su casa y habla bien en público. ¿Para qué sirve el perfil del líder y qué observarían en su vida antes de reconocerlo?",
                "options": [
                    {"k": "a", "text": "Si tiene casa y habla bien en público, ya cumple el perfil y se le puede reconocer."},
                    {"k": "b", "text": "El perfil sirve para reconocer líderes por su carácter y su servicio, no solo por sus habilidades o su disponibilidad: se observa que sea discípulo, fiel, que sirva y cuide a otros."},
                    {"k": "c", "text": "Se observa sobre todo que tenga más tiempo libre que los demás."},
                    {"k": "d", "text": "Hay que reconocerlo de inmediato para no perder la casa disponible."},
                ],
                "correct": "b",
                "explanation": "Los líderes no se escogen solo por necesidad o disponibilidad: deben ser identificados, discipulados, capacitados, acompañados, evaluados y activados progresivamente.",
                "manual": "4.8 El liderazgo se desarrolla intencionalmente",
                "rubric": ["El perfil ayuda a reconocer a un líder por su vida y carácter, no solo por habilidades o por tener casa", "Observar su vida espiritual, fidelidad y testimonio", "Observar si sirve y cuida a otras personas / si es discípulo"],
            },
            {
                "n": 2,
                "text": "¿Por qué desean dirigir una célula? Den un ejemplo de cómo pueden vivir ese llamado durante esta semana, aun antes de dirigirla.",
                "options": [
                    {"k": "a", "text": "Para tener un grupo propio con personas que me sigan."},
                    {"k": "b", "text": "Para servir: cuidar y formar personas para Cristo. Esta semana puedo vivirlo llamando, orando o acompañando a alguien que me asignaron."},
                    {"k": "c", "text": "Para tener una posición de autoridad dentro de la iglesia."},
                    {"k": "d", "text": "Porque me lo pidieron y no supe decir que no."},
                ],
                "correct": "b",
                "explanation": "El liderazgo en CAP no es una posición de superioridad sino una responsabilidad de servicio; el líder no reúne seguidores alrededor de sí mismo, forma discípulos de Cristo.",
                "manual": "4.8 y 6.8 Responsabilidad del líder",
                "rubric": ["Motivación de servicio y amor por las personas (no posición ni seguidores)", "Un ejemplo concreto para esta semana (llamar, orar, visitar, acompañar a alguien)"],
            },
            {
                "n": 3,
                "text": "¿Qué práctica les ayuda a cultivar su relación con Dios? ¿Cómo influye esta práctica en el cuidado que ofrecen a otras personas?",
                "options": [
                    {"k": "a", "text": "Solo asistir al culto del domingo; con eso basta."},
                    {"k": "b", "text": "La oración y la lectura de la Palabra de forma constante; esa vida con Dios se refleja en amor, paciencia y sensibilidad al cuidar a otros."},
                    {"k": "c", "text": "Preparar bien las dinámicas de la reunión."},
                    {"k": "d", "text": "No influye: la vida espiritual es privada y no afecta el cuidado de otros."},
                ],
                "correct": "b",
                "explanation": "En la célula las personas practican la oración y aplican la Palabra; la formación del líder busca carácter y madurez espiritual para cuidar a otros.",
                "manual": "6.6 La célula como ambiente de formación · 15.4",
                "rubric": ["Nombra una práctica espiritual concreta (oración, lectura de la Biblia, ayuno, adoración)", "Explica cómo esa práctica mejora su cuidado de otros (amor, paciencia, sensibilidad, ejemplo)"],
            },
            {
                "n": 4,
                "text": "Una hermana les confía una necesidad familiar. Al terminar la reunión, alguien les pide detalles sobre su situación. ¿Qué le dirían y qué cualidad demostrarían al responder de esa manera?",
                "options": [
                    {"k": "a", "text": "Le cuento todo para que también ore por ella."},
                    {"k": "b", "text": "Le digo con amabilidad que no puedo compartir esa situación y que podemos orar por ella en general; demuestro confidencialidad y fidelidad."},
                    {"k": "c", "text": "Lo comparto en el grupo de WhatsApp para que todos oren."},
                    {"k": "d", "text": "Le cuento solo lo más importante, sin todos los detalles."},
                ],
                "correct": "b",
                "explanation": "La información personal y familiar se maneja con respeto y confidencialidad; no se comenta en conversaciones informales ni en grupos de mensajería.",
                "manual": "18.4 Confidencialidad y manejo de información sensible",
                "rubric": ["No compartir los detalles (responder con amabilidad, sin divulgar)", "Nombra la cualidad: confidencialidad / discreción / fidelidad / confianza"],
            },
            {
                "n": 5,
                "text": "Un participante les cuenta algo doloroso y les pide que decidan por él. ¿Qué le dirían para que se sienta escuchado y conserve la libertad de tomar su propia decisión?",
                "options": [
                    {"k": "a", "text": "Decido por él para quitarle esa carga."},
                    {"k": "b", "text": "Lo escucho con atención, le muestro que entiendo lo que siente, le ofrezco principios de la Palabra y opciones, y lo animo a decidir, acompañándolo o buscando ayuda pastoral si hace falta."},
                    {"k": "c", "text": "Le digo que ese tema no corresponde a la célula."},
                    {"k": "d", "text": "Lo cuento a otros para que todos le aconsejen."},
                ],
                "correct": "b",
                "explanation": "Cada persona debe ser escuchada; quien acompaña identifica qué apoyo necesita y acuerda con ella los próximos pasos, sin decidir por ella.",
                "manual": "4.3 El cuidado debe ser relacional · 12.7",
                "rubric": ["Escuchar con empatía y validar lo que siente", "No decidir por él: orientar con la Palabra u opciones y respetar su libertad", "Ofrecer acompañamiento o referir a la pastora/cuerpo pastoral si es necesario"],
            },
            {
                "n": 6,
                "text": "Durante la enseñanza surge una pregunta doctrinal que todavía no saben responder. ¿Qué le dirían en ese momento y cómo darían seguimiento a su inquietud?",
                "options": [
                    {"k": "a", "text": "Invento una respuesta para no quedar mal."},
                    {"k": "b", "text": "Reconozco con honestidad que no lo sé, me comprometo a consultarlo con mi supervisor o la pastora y regreso con la respuesta."},
                    {"k": "c", "text": "Le digo que esa pregunta no es importante."},
                    {"k": "d", "text": "Doy mi opinión personal como si fuera la doctrina de la iglesia."},
                ],
                "correct": "b",
                "explanation": "La célula no establece una doctrina independiente; permanece bajo la cobertura doctrinal de la iglesia y la pastora cuida la doctrina.",
                "manual": "6.3 La célula no es una iglesia independiente · 15.2",
                "rubric": ["Honestidad: reconocer que no sabe y no inventar", "Consultar con el supervisor, la pastora o el cuerpo pastoral", "Regresar a la persona con la respuesta (seguimiento)"],
            },
            {
                "n": 7,
                "text": "¿Qué significa el propósito de la célula? ¿Cómo se lo explicarían a una persona que llega por primera vez?",
                "options": [
                    {"k": "a", "text": "Es una reunión social para pasar un buen rato."},
                    {"k": "b", "text": "Es una iglesia independiente con su propio líder."},
                    {"k": "c", "text": "Es un grupo pequeño y abierto, parte de la iglesia, para alcanzar personas, compartir la Palabra, cuidarnos, formar discípulos y multiplicarnos. A alguien nuevo: «aquí te conocen, te cuidan y creces con Dios»."},
                    {"k": "d", "text": "Es una clase solamente para aprender doctrina."},
                ],
                "correct": "c",
                "explanation": "Una célula es un grupo pequeño y abierto que se reúne para alcanzar personas, compartir la Palabra, desarrollar relaciones, cuidar, consolidar, formar discípulos, desarrollar líderes y multiplicarse, bajo la cobertura de la iglesia.",
                "manual": "6.2 ¿Qué es una célula?",
                "rubric": ["Menciona el propósito: alcanzar, compartir la Palabra, cuidar, formar discípulos y/o multiplicar", "Lo explica con palabras sencillas para alguien nuevo"],
            },
            {
                "n": 8,
                "text": "¿Qué formación ofrece la iglesia a quien desea dirigir una célula? Den un ejemplo de cómo pondrían en práctica lo aprendido.",
                "options": [
                    {"k": "a", "text": "Ninguna: se aprende sobre la marcha."},
                    {"k": "b", "text": "Una formación intencional: discipulado, capacitación, acompañamiento y servicio con supervisión. Ejemplo: preparar la reunión con mi supervisor y aplicar lo aprendido."},
                    {"k": "c", "text": "Solo leer el manual una vez."},
                    {"k": "d", "text": "Un curso externo en internet."},
                ],
                "correct": "b",
                "explanation": "Los líderes son identificados, discipulados, capacitados, acompañados, evaluados y activados progresivamente; la formación incluye enseñanza y servir con supervisión.",
                "manual": "4.8 · 15.4 Formación y acompañamiento de líderes",
                "rubric": ["Nombra la formación: discipulado, capacitación, acompañamiento/supervisión, reunión de líderes", "Da un ejemplo práctico de aplicación"],
            },
            {
                "n": 9,
                "text": "Durante la reunión, dos personas hablan casi todo el tiempo y la conversación se aparta del pasaje bíblico. ¿Cómo retomarían el tema y darían participación a los demás?",
                "options": [
                    {"k": "a", "text": "Dejo que sigan para no incomodarlas."},
                    {"k": "b", "text": "Las mando a callar delante de todos."},
                    {"k": "c", "text": "Agradezco su aporte con amabilidad, vuelvo al pasaje con una pregunta y se la dirijo a otros para que todos participen; si sigue pasando, converso con ellas en privado."},
                    {"k": "d", "text": "Termino la reunión antes de tiempo."},
                ],
                "correct": "c",
                "explanation": "El líder prepara la reunión y procura que todos puedan participar.",
                "manual": "19.7 Reunión semanal de célula",
                "rubric": ["Retomar el pasaje con respeto (agradecer, redirigir con una pregunta)", "Dar participación a los demás (preguntar a otros por nombre, turnos)", "Hablar en privado si persiste / sin avergonzar"],
            },
            {
                "n": 10,
                "text": "Después de la reunión queda una necesidad pendiente. ¿Qué comunicarían al supervisor y cómo se organizarían para cumplir con el seguimiento acordado?",
                "options": [
                    {"k": "a", "text": "Espero a la reunión mensual para comentarlo."},
                    {"k": "b", "text": "Le comunico al supervisor lo concreto y necesario (qué pasó y qué apoyo se necesita), defino responsable, próximo paso y fecha, cuido la confidencialidad y verifico que se cumpla."},
                    {"k": "c", "text": "Lo cuento en el chat general de la célula."},
                    {"k": "d", "text": "Lo resuelvo solo, sin informar a nadie."},
                ],
                "correct": "b",
                "explanation": "Después de la reunión el líder da seguimiento y comunica al supervisor lo que requiere apoyo; cada situación tiene un responsable y un próximo paso, compartiendo solo lo necesario.",
                "manual": "19.7 · 18.3 Información que debe comunicarse · 12.7",
                "rubric": ["Comunicar al supervisor lo concreto: qué pasó y qué apoyo se necesita (sin detalles innecesarios)", "Organizar el seguimiento: responsable, próximo paso y fecha", "Verificar que se cumpla / dar seguimiento"],
            },
            {
                "n": 11,
                "text": "Una persona en formación desea dirigir una nueva célula. ¿Qué observarían en su servicio y con quién hablarían antes de recomendar su aprobación?",
                "options": [
                    {"k": "a", "text": "La apruebo si tiene entusiasmo."},
                    {"k": "b", "text": "Observo su fidelidad, carácter, constancia y cómo cuida a las personas; hablo con su supervisor y con quienes la acompañan antes de recomendarla. La aprobación la da la autoridad competente."},
                    {"k": "c", "text": "La célula vota y decide."},
                    {"k": "d", "text": "Que abra la célula y después vemos cómo le va."},
                ],
                "correct": "b",
                "explanation": "Una célula nueva requiere recomendación del supervisor, revisión de Dirección General CAP y decisión de la autoridad competente (B-01); el líder se evalúa por su desarrollo, no solo por su entusiasmo.",
                "manual": "Formulario B-01 · 4.8",
                "rubric": ["Observar fidelidad, carácter, constancia y cuidado de personas en su servicio", "Hablar con su supervisor / líder / pastora antes de recomendar", "Reconocer que la aprobación la da la autoridad competente"],
            },
            {
                "n": 12,
                "text": "Un líder que acaba de comenzar reconoce que se siente sobrecargado. ¿Cómo lo acompañarían en este momento y qué revisarían con él en el próximo encuentro?",
                "options": [
                    {"k": "a", "text": "Le digo que todos estamos ocupados y que siga igual."},
                    {"k": "b", "text": "Le quito la célula de inmediato."},
                    {"k": "c", "text": "Lo escucho y busco entender la causa, le ofrezco apoyo (otra persona que ayude, repartir tareas, orientación o un descanso acordado) y en el próximo encuentro reviso cómo está y si el apoyo funcionó."},
                    {"k": "d", "text": "Lo reporto como un líder que falló."},
                ],
                "correct": "c",
                "explanation": "Ante una dificultad primero se comprende la causa; puede recibir explicación, ayuda de otro integrante, redistribución de tareas o un descanso acordado. El supervisor comprueba después si la acción acordada se realizó.",
                "manual": "23.9 Cuidado de los líderes durante la evaluación · 23.7",
                "rubric": ["Escucharlo y entender la causa, con cuidado y sin presión", "Ofrecer apoyo concreto (ayuda, repartir tareas, orientación, descanso)", "En el próximo encuentro revisar cómo está, si el apoyo funcionó y los acuerdos"],
            },
        ],
    },
]

EXAMS_BY_ID = {exam["exam_id"]: exam for exam in EXAMS}
