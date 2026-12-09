"""Manual de uso de la plataforma Ven y Ve: preguntas y respuestas por rol.

Cada artículo responde UNA tarea concreta ("¿cómo hago…?"). El buscador del asistente
"Cómo usar la plataforma" los lee, los filtra por el rol de quien pregunta y devuelve
los pasos con un botón para ir directo a la pantalla.

Audiencias:
  todos         cualquier cuenta
  grupo_frontal integrante de un grupo frontal
  lider_grupo   líder o colíder de grupo frontal
  mentor        mentor (insignia) o persona con visitas asignadas
  puerta        sirve en una de las 9 Puertas (encargado, líder, asistente, colaborador)
  lider_celula  líder o supervisor de célula
  coordinacion  pastor/a, coordinación general y quien administra accesos (ve todo)
"""

CATEGORIES = [
    ("entrar", "Entrar y mi cuenta"),
    ("inicio", "Mi inicio y el celular"),
    ("visitas", "Visitas y seguimiento"),
    ("grupos", "Grupos frontales"),
    ("formularios", "Formularios CAP y reportes"),
    ("manual", "Manual CAP"),
    ("examenes", "Exámenes"),
    ("puertas", "Las 9 Puertas"),
    ("celulas", "Células"),
    ("coordinacion", "Coordinación y accesos"),
    ("general", "Cómo está organizada la plataforma"),
]

ARTICLES = [
    # ------------------------------------------------------------------ entrar
    {
        "id": "entrar-primera-vez", "category": "entrar", "audience": ["todos"],
        "title": "¿Cómo entro por primera vez?",
        "keywords": ["entrar", "primera vez", "usuario", "clave temporal", "iniciar sesion", "login", "acceso", "cuenta nueva", "activar"],
        "answer": "Coordinación te crea la cuenta con tu correo y una clave temporal. La primera vez el sistema te pide cambiarla por una tuya.",
        "steps": [
            "Abre panel.iglesiavenyve.org en tu celular.",
            "Escribe tu correo y la clave temporal que te dio coordinación y toca «Iniciar sesión».",
            "El sistema te pide crear tu propia contraseña (mínimo 10 caracteres). Escríbela dos veces y guárdala.",
            "Si aparece el acuerdo de confidencialidad, léelo y acéptalo: es obligatorio para ver datos de personas.",
            "Llegas a «Mi inicio». Ahí está todo lo tuyo.",
        ],
        "link": {"to": "/mi-inicio", "label": "Ir a Mi inicio"},
    },
    {
        "id": "olvide-clave", "category": "entrar", "audience": ["todos"],
        "title": "Olvidé mi contraseña, ¿cómo la recupero?",
        "keywords": ["olvide", "olvidé", "olvido", "se me olvido", "olvide la clave", "perdi la clave", "perdí", "clave", "contraseña", "password", "recuperar", "restablecer", "resetear", "no puedo entrar", "bloqueada", "bloqueado", "nueva clave"],
        "answer": "En la pantalla de entrada toca «¿Olvidaste tu contraseña?», escribe tu correo y envía. Coordinación recibe el aviso y te manda por WhatsApp un enlace para crear una contraseña nueva.",
        "steps": [
            "En la pantalla de entrada toca «¿Olvidaste tu contraseña?» (debajo del botón Iniciar sesión).",
            "Escribe el correo con el que entras y toca «Pedir nueva contraseña».",
            "Coordinación recibe tu solicitud en Gestión de accesos y te envía un enlace por WhatsApp.",
            "Abre el enlace, escribe tu nueva contraseña dos veces (mínimo 10 caracteres) y toca «Establecer contraseña».",
            "Vuelve a la pantalla de entrada y entra con tu correo y la nueva contraseña.",
        ],
        "notes": "El enlace sirve una sola vez y dura 3 días. Si coordinación genera otro, el anterior deja de funcionar. Al crear la contraseña nueva tu cuenta se desbloquea aunque hayas fallado varias veces.",
    },
    {
        "id": "cuenta-bloqueada", "category": "entrar", "audience": ["todos"],
        "title": "Me dice que mi cuenta está bloqueada o que la clave es incorrecta",
        "keywords": ["bloqueada", "bloqueado", "intentos", "incorrecta", "no me deja entrar", "error al entrar", "credenciales"],
        "answer": "Después de varios intentos fallidos la cuenta se bloquea unos minutos por seguridad. Espera y vuelve a intentar, o pide una nueva contraseña con «¿Olvidaste tu contraseña?».",
        "steps": [
            "Revisa que el correo esté bien escrito (sin espacios al final).",
            "Usa el ojito para ver la contraseña mientras la escribes.",
            "Si sigue fallando, toca «¿Olvidaste tu contraseña?» y pide un enlace nuevo.",
        ],
    },
    {
        "id": "cambiar-clave", "category": "entrar", "audience": ["todos"],
        "title": "¿Cómo cambio mi contraseña?",
        "keywords": ["cambiar clave", "cambiar contraseña", "nueva contraseña", "seguridad"],
        "answer": "Si recuerdas la actual, cámbiala desde la pantalla de cambio de clave. Si no la recuerdas, usa «¿Olvidaste tu contraseña?» en la entrada.",
        "steps": ["Entra a la plataforma.", "Abre la pantalla «Cambiar clave».", "Escribe la actual y la nueva dos veces y guarda."],
        "link": {"to": "/cambiar-clave", "label": "Cambiar mi clave"},
    },
    {
        "id": "que-puedo-ver", "category": "entrar", "audience": ["todos"],
        "title": "¿Por qué no veo todo el menú? ¿Qué puedo ver?",
        "keywords": ["no veo", "menu", "menú", "permisos", "privilegios", "acceso", "no aparece", "ver mas", "modulos", "módulos", "restringido", "acceso denegado"],
        "answer": "Cada cuenta ve solo lo que le toca según su función: sus personas asignadas, sus formularios, su grupo, su Puerta. Lo demás aparece solo si el pastor o coordinación te da ese privilegio uno por uno.",
        "steps": [
            "Todo lo tuyo está en «Mi inicio».",
            "En el celular, toca «Más» abajo para ver el menú completo de lo que tienes permitido.",
            "Si necesitas un módulo que no ves, pídelo a coordinación general: lo activan en Gestión de accesos.",
        ],
    },
    {
        "id": "mi-perfil", "category": "entrar", "audience": ["todos"],
        "title": "¿Dónde veo o corrijo mis datos personales?",
        "keywords": ["perfil", "mis datos", "telefono", "teléfono", "direccion", "dirección", "foto", "correo", "actualizar datos"],
        "answer": "En «Mi perfil» ves tu ficha (Perfil 360). Si algo está mal, avisa a coordinación para corregirlo en tu ficha.",
        "link": {"to": "/mi-perfil", "label": "Abrir Mi perfil"},
    },
    {
        "id": "cerrar-sesion", "category": "entrar", "audience": ["todos"],
        "title": "¿Cómo salgo (cierro sesión)?",
        "keywords": ["salir", "cerrar sesion", "cerrar sesión", "logout", "desconectar"],
        "answer": "Abre el menú (en el celular «Más») y toca «Cerrar sesión» al final. Hazlo si usas un celular prestado.",
    },
    # ------------------------------------------------------------------ inicio
    {
        "id": "mi-inicio", "category": "inicio", "audience": ["todos"],
        "title": "¿Qué es «Mi inicio» y qué encuentro ahí?",
        "keywords": ["mi inicio", "inicio", "pantalla principal", "home", "que tengo que hacer", "pendientes", "tareas"],
        "answer": "Es tu página personal: muestra solo lo que te toca a ti. Las personas que te asignaron, tus tareas, los reportes que debes entregar, mensajes de tu líder, tu grupo y tu Puerta.",
        "steps": [
            "Arriba aparecen avisos en rojo o amarillo si tienes reportes atrasados o por entregar.",
            "«Te asignaron»: las personas a las que debes dar seguimiento.",
            "«Tus tareas»: trabajos que te asignó tu líder, con su casilla para decir si lo hiciste.",
            "«Mensajes de tu líder» y, si eres líder, tu grupo con sus visitas y su semáforo.",
        ],
        "link": {"to": "/mi-inicio", "label": "Ir a Mi inicio"},
    },
    {
        "id": "pantalla-inicio-celular", "category": "inicio", "audience": ["todos"],
        "title": "¿Cómo pongo Ven y Ve en la pantalla de mi celular?",
        "keywords": ["instalar", "pantalla de inicio", "icono", "app", "aplicacion", "aplicación", "acceso directo", "celular", "iphone", "android"],
        "answer": "En «Mi inicio» toca «Agregar a mi pantalla de inicio». Queda un ícono como una app.",
        "steps": [
            "Android (Chrome): toca «Agregar a mi pantalla de inicio» o el menú ⋮ → «Agregar a pantalla principal».",
            "iPhone (Safari): toca el botón Compartir (cuadro con flecha) → «Agregar a pantalla de inicio».",
            "Abre siempre la plataforma desde ese ícono.",
        ],
        "link": {"to": "/mi-inicio", "label": "Ir a Mi inicio"},
    },
    {
        "id": "avisos", "category": "inicio", "audience": ["todos"],
        "title": "¿Cómo activo los avisos (notificaciones)?",
        "keywords": ["avisos", "notificaciones", "alertas", "push", "campanita", "me llegan", "no me llega"],
        "answer": "En «Mi inicio» toca «Activar avisos en este celular» y acepta el permiso. Así te enteras cuando te asignan una visita, un formulario o un mensaje.",
        "steps": [
            "Toca «Activar avisos en este celular» y luego «Permitir».",
            "En iPhone primero agrega la plataforma a la pantalla de inicio y ábrela desde el ícono.",
            "Los avisos también aparecen en la campanita de arriba.",
        ],
    },
    # ------------------------------------------------------------------ visitas
    {
        "id": "visita-asignada", "category": "visitas", "audience": ["mentor", "grupo_frontal", "lider_grupo"],
        "title": "Me asignaron una visita, ¿qué tengo que hacer?",
        "keywords": ["me asignaron", "visita", "visitante", "seguimiento", "mentor", "que hago", "darle seguimiento", "persona asignada"],
        "answer": "En «Mi inicio» verás «Te asignaron darle seguimiento a…». Llámala, marca cada paso que completes y deja una nota de cómo te fue, hasta llevarla a la Fiesta de Bienvenida.",
        "steps": [
            "Abre «Mi inicio» y busca la tarjeta de la persona en «Te asignaron».",
            "Toca «Llamar hoy» o «WhatsApp» para contactarla.",
            "Marca los pasos según avances: «Lo llamé», «Le di Mi Conexión con Dios», «Le di Nací Para Triunfar», «Lo llevé a la Fiesta de Bienvenida».",
            "Registra la llamada y deja tu nota: lo hice, no lo hice o justificado (con la razón).",
        ],
        "notes": "Si no la contactas, el semáforo de tu líder se pone amarillo a los 3 días y rojo después. Contactada en los últimos 7 días = verde; entre 8 y 14 = amarillo; más de 14 = rojo.",
        "link": {"to": "/mi-inicio", "label": "Ver mis asignados"},
    },
    {
        "id": "pasos-seguimiento", "category": "visitas", "audience": ["mentor", "grupo_frontal", "lider_grupo", "coordinacion"],
        "title": "¿Qué significan los pasos MCD, NPT y Fiesta de Bienvenida?",
        "keywords": ["mcd", "npt", "mi conexion con dios", "naci para triunfar", "fiesta de bienvenida", "pasos", "casillas", "checklist"],
        "answer": "Son los pasos del seguimiento de un visitante: 1) Lo llamé, 2) Le di Mi Conexión con Dios (MCD), 3) Le di Nací Para Triunfar (NPT), 4) Lo llevé a la Fiesta de Bienvenida. Al llegar a la Fiesta se considera entregado.",
    },
    {
        "id": "registrar-llamada", "category": "visitas", "audience": ["mentor", "grupo_frontal", "lider_grupo"],
        "title": "¿Cómo registro que llamé o que no contestó?",
        "keywords": ["registrar llamada", "llame", "llamé", "no contesto", "no contestó", "nota", "contacto", "reportar"],
        "answer": "En la tarjeta de la persona toca «¿Lo llamaste hoy?» y elige el resultado; escribe una nota corta. Cuenta como contacto para el semáforo.",
    },
    {
        "id": "nota-hice-no-hice", "category": "visitas", "audience": ["todos"],
        "title": "¿Qué pongo en la casilla «Lo hice / No lo hice / Justificado»?",
        "keywords": ["nota", "lo hice", "no lo hice", "justificado", "excusa", "excusas", "reporte", "por que no", "casilla"],
        "answer": "Cada trabajo asignado tiene esa casilla. Marca «Lo hice» si se completó. Si no, marca «No lo hice» o «Justificado» y escribe la razón: es obligatoria y le llega a tu líder.",
        "steps": [
            "Abre la tarea o visita en «Mi inicio».",
            "Elige Lo hice / No lo hice / Justificado.",
            "Escribe qué pasó (por ejemplo: «estaba enfermo», «no contestó, vuelvo a llamar el jueves»).",
            "Toca enviar. Tu líder y coordinación lo ven en sus reportes.",
        ],
    },
    {
        "id": "registrar-visitante", "category": "visitas", "audience": ["coordinacion", "puerta", "lider_grupo"],
        "title": "¿Cómo registro un visitante nuevo?",
        "keywords": ["registrar visitante", "visitante nuevo", "nuevo", "registro", "domingo", "miercoles", "miércoles", "primera vez en la iglesia"],
        "answer": "En «Registro de visitantes» llenas sus datos. Al guardarlo, el sistema lo asigna al grupo frontal que está de turno esa semana para que le den seguimiento.",
        "steps": [
            "Abre «Registro de visitantes».",
            "Busca primero si ya existe (para no duplicar) y luego llena nombre, teléfono y cómo llegó.",
            "Guarda. El grupo frontal de turno recibe el aviso y su líder lo reparte a un mentor.",
        ],
        "link": {"to": "/visitantes", "label": "Abrir registro de visitantes"},
    },
    {
        "id": "semaforo", "category": "visitas", "audience": ["lider_grupo", "coordinacion"],
        "title": "¿Cómo veo el semáforo verde, amarillo y rojo del seguimiento?",
        "keywords": ["semaforo", "semáforo", "verde", "amarillo", "rojo", "como va", "estadistica", "estadística", "seguimiento de mis mentores", "metricas", "métricas"],
        "answer": "Abre «Seguimiento de visitas». Muestra cada visitante con su color y por qué, agrupado por mentor, por grupo y por toda la iglesia.",
        "steps": [
            "Verde: contactado en los últimos 7 días, completado o entregado en la Fiesta.",
            "Amarillo: contactado hace 8 a 14 días, asignado sin llamar hasta 3 días, o sin repartir hasta 2 días.",
            "Rojo: más de 14 días sin contacto, más de 3 días asignado sin llamar o más de 2 días sin repartir.",
            "Toca un mentor o grupo para ver el detalle y la última nota que dejó.",
        ],
        "notes": "El líder ve su grupo y sus ramas. Pastor, coordinación general y encargado de consolidación ven toda la iglesia.",
        "link": {"to": "/seguimiento-visitas", "label": "Abrir semáforo"},
    },
    # ------------------------------------------------------------------ grupos
    {
        "id": "que-es-grupo-frontal", "category": "grupos", "audience": ["todos"],
        "title": "¿Qué es un grupo frontal y cómo funciona el turno semanal?",
        "keywords": ["grupo frontal", "grupos frontales", "turno", "rotacion", "rotación", "semana", "arbol", "árbol", "ramas"],
        "answer": "Los grupos frontales forman un árbol que empieza en el grupo de la pastora. Cada semana un grupo queda de turno y recibe los visitantes de esa semana; su líder los reparte a sus mentores hasta la Fiesta de Bienvenida.",
        "steps": [
            "Cada integrante puede crear su propio grupo (una rama nueva).",
            "El turno rota entre todos los grupos del árbol.",
            "En «Mi inicio» verás qué grupo está de turno esta semana.",
        ],
        "link": {"to": "/grupo-frontal", "label": "Abrir Grupo Frontal"},
    },
    {
        "id": "crear-mi-grupo", "category": "grupos", "audience": ["grupo_frontal", "lider_grupo"],
        "title": "¿Cómo creo mi propio grupo frontal?",
        "keywords": ["crear grupo", "crear mi grupo", "mi grupo frontal", "nuevo grupo", "casillas", "cupos", "integrantes"],
        "answer": "En «Mi inicio» o en «Grupo Frontal» toca «Crear mi grupo frontal», elige cuántas casillas (integrantes) tendrá y luego llénalas escogiendo personas del Perfil 360.",
        "steps": [
            "Toca «Crear mi grupo frontal».",
            "Escoge el tamaño (por ejemplo 10 o 12 casillas).",
            "Abre «Mi grupo: integrantes y casillas» y en cada casilla busca a la persona por nombre.",
            "Guarda. Cada integrante recibe un aviso de bienvenida.",
        ],
        "link": {"to": "/grupo-frontal", "label": "Abrir Grupo Frontal"},
    },
    {
        "id": "repartir-visitas", "category": "grupos", "audience": ["lider_grupo"],
        "title": "Soy líder, ¿cómo reparto las visitas a mis mentores?",
        "keywords": ["repartir", "asignar visita", "asignar mentor", "distribuir", "sin asignar", "turno", "lider", "líder"],
        "answer": "Cuando tu grupo está de turno, en «Mi inicio» aparece «Repartir visitas a mis mentores». Toca cada visitante y elige a qué integrante se lo asignas.",
        "steps": [
            "Abre «Mi inicio» y busca la tarjeta de tu grupo.",
            "Toca «Repartir visitas a mis mentores».",
            "En cada visitante elige el integrante y confirma. A él le llega «Te asignaron darle seguimiento a…».",
            "Sigue el avance en «¿Cómo va el seguimiento de mis mentores?».",
        ],
        "notes": "Un visitante sin repartir más de 2 días se pone rojo en el semáforo.",
    },
    {
        "id": "mensaje-grupo", "category": "grupos", "audience": ["lider_grupo"],
        "title": "¿Cómo mando un mensaje a todo mi grupo?",
        "keywords": ["mensaje", "avisar", "comunicar", "grupo", "nota al grupo", "anuncio"],
        "answer": "En la tarjeta de tu grupo en «Mi inicio» toca «Mandar mensaje al grupo». Les llega como aviso y queda en «Mensajes de tu líder».",
    },
    {
        "id": "asignar-trabajo", "category": "grupos", "audience": ["lider_grupo"],
        "title": "¿Cómo asigno un trabajo a mi grupo o a una persona y veo quién lo hizo?",
        "keywords": ["asignar trabajo", "tarea", "trabajo", "quien lo hizo", "reportes del grupo", "cumplimiento"],
        "answer": "Desde «Grupo Frontal» asignas trabajos al grupo o a un integrante. Cada uno responde «lo hice / no lo hice / justificado» con nota, y tú lo ves en «¿Quién entregó sus reportes?» y en «Novedades de tu gente».",
        "link": {"to": "/grupo-frontal", "label": "Abrir Grupo Frontal"},
    },
    # ------------------------------------------------------------------ formularios
    {
        "id": "llenar-formulario", "category": "formularios", "audience": ["todos"],
        "title": "¿Cómo lleno y envío un formulario CAP?",
        "keywords": ["formulario", "formularios", "llenar", "enviar", "cap", "reporte", "b-002", "b002", "entregar"],
        "answer": "Abre «Formularios CAP» → pestaña «Míos». Toca el formulario que te toca o elige cualquiera en «Elegir un formulario para llenar». Se ve igual que el de papel: los mismos puntos numerados. Se guarda solo mientras escribes; al final toca «Enviar» y le llega a coordinación general y a la pastora.",
        "steps": [
            "Abre «Formularios CAP» y entra a «Míos». Arriba dice «Te toca entregar».",
            "Toca el formulario. Muchos datos ya vienen llenos desde el sistema.",
            "Contesta cada pregunta. Al final hay una nota para lo que quieras aclarar.",
            "Toca «Enviar» en la barra de abajo. Puedes ver después si fue revisado.",
        ],
        "link": {"to": "/formularios?tab=mios", "label": "Abrir mis formularios"},
    },
    {
        "id": "calendario-formularios", "category": "formularios", "audience": ["todos"],
        "title": "¿Cada cuánto tengo que entregar cada formulario? ¿Qué es «atrasado»?",
        "keywords": ["cada cuanto", "semanal", "mensual", "quincenal", "frecuencia", "atrasado", "atrasada", "vence", "fecha", "obligatorio", "calendario"],
        "answer": "No hay que esperar a que te lo pidan: cada formulario tiene su frecuencia. Si pasa la fecha más los días de gracia y no lo enviaste, queda «atrasado» y lo ven coordinación general, el líder general y el pastor.",
        "steps": [
            "B-002 Evangelismo táctico: cada semana, cada integrante de grupo frontal (2 días de gracia).",
            "B-02 Reporte semanal de célula: cada semana, el líder de cada célula (2 días).",
            "C-001 Evaluación celular: cada semana, el supervisor de cada célula (3 días).",
            "C-01 Reporte del supervisor: cada dos semanas, cada supervisor (3 días).",
            "C-02 Consolidación de puertas: cada mes, coordinador y líder de cada Puerta (5 días).",
            "D-01 mensual y D-04 trimestral: Dirección General CAP.",
        ],
        "notes": "Si no pudiste, entrega igual con la nota «justificado» explicando la razón; queda como excusa registrada.",
        "link": {"to": "/formularios?tab=mios", "label": "Ver qué me toca"},
    },
    {
        "id": "formulario-pedido", "category": "formularios", "audience": ["todos"],
        "title": "Coordinación me pidió un formulario, ¿dónde lo encuentro?",
        "keywords": ["me pidieron", "pedido", "solicitud", "request", "coordinacion me pidio", "por llenar"],
        "answer": "En «Mi inicio» aparece «Tienes X formularios por llenar». Tócalo, llena el formulario y envíalo.",
        "link": {"to": "/formularios", "label": "Abrir formularios"},
    },
    {
        "id": "pedir-formulario", "category": "formularios", "audience": ["coordinacion"],
        "title": "¿Cómo pido un formulario a una persona o a todos los integrantes?",
        "keywords": ["pedir formulario", "solicitar", "a todos", "masivo", "request", "enviar a todos"],
        "answer": "En «Formularios CAP» → «Pedir», elige el formulario y a quién: una persona o un grupo completo (integrantes de grupos frontales, líderes, líderes de célula, supervisores, coordinadores de puerta).",
        "link": {"to": "/formularios?tab=pedir", "label": "Pedir formulario"},
    },
    {
        "id": "revisar-formularios", "category": "formularios", "audience": ["coordinacion"],
        "title": "¿Cómo reviso los formularios recibidos y quién está atrasado?",
        "keywords": ["revisar", "recibidos", "cumplimiento", "atrasados", "quien no entrego", "recordatorio", "recordar"],
        "answer": "En «Formularios CAP»: «Recibidos» para revisar y aprobar o devolver; «Cumplimiento» para ver a tiempo, tarde, atrasado y justificado, y mandar un recordatorio a los atrasados.",
        "steps": [
            "«Recibidos»: abre cada envío, revísalo y márcalo revisado o pide corrección.",
            "«Cumplimiento»: tabla por formulario y persona; el botón de recordatorio avisa a todos los pendientes.",
            "El panel de procesos y el panel general también muestran los atrasados.",
        ],
        "link": {"to": "/formularios", "label": "Abrir formularios"},
    },
    # ------------------------------------------------------------------ manual
    {
        "id": "manual-cap", "category": "manual", "audience": ["todos"],
        "title": "¿Dónde consulto el Manual CAP?",
        "keywords": ["manual cap", "manual", "no veo el manual", "no aparece el manual", "buscar en el manual", "celula en casa", "capitulo", "capítulo", "cuaderno", "modelo cap", "pdf"],
        "answer": "Abre «Manual CAP» en el menú (en el celular, «Más»). Tiene buscador: escribe por ejemplo «célula en casa» y te lleva a la sección.",
        "link": {"to": "/manual-cap", "label": "Abrir Manual CAP"},
    },
    # ------------------------------------------------------------------ exámenes
    {
        "id": "hacer-examen", "category": "examenes", "audience": ["todos"],
        "title": "¿Cómo hago un examen y veo mi calificación?",
        "keywords": ["examen", "examenes", "exámenes", "prueba", "calificacion", "calificación", "nota", "seleccion multiple", "perfil del lider"],
        "answer": "Abre «Exámenes» (o la tarjeta «Tienes un examen por hacer» en Mi inicio), toca «Hacer el examen en línea», escoge una respuesta en cada pregunta y toca «Entregar examen». Se califica solo y ves tu nota al instante, con la respuesta correcta y la parte del Manual CAP para repasar.",
        "steps": [
            "Las preguntas son las mismas del examen en papel; cada una tiene opciones para escoger.",
            "Cuenta el primer intento. Si coordinación lo permite, puedes hacer otro.",
            "Escala: 90+ Excelente, 80–89 Muy bien, 70–79 Aprobado, menos de 70 Necesita reforzar.",
            "Tus calificaciones quedan en tu perfil (también las del examen en papel).",
        ],
        "link": {"to": "/examenes", "label": "Abrir Exámenes"},
    },
    {
        "id": "corregir-examen-papel", "category": "examenes", "audience": ["coordinacion"],
        "title": "¿Cómo califico un examen que se hizo en papel (con foto)?",
        "keywords": ["corregir", "calificar", "foto", "papel", "manual", "inteligencia artificial", "ia", "escanear", "examen escrito"],
        "answer": "En «Exámenes» → «Resultados», toca «Corregir papel» al lado de la persona (o «Corregir un examen en papel con foto»). Toma la foto de la hoja, toca «Corregir con inteligencia artificial», revisa la calificación propuesta de cada pregunta y toca «Guardar».",
        "steps": [
            "Escoge a la persona en Persona 360 (la IA también lee el nombre escrito para que confirmes).",
            "Toma la foto con buena luz, la hoja completa y derecha. Puedes agregar hasta 4 páginas.",
            "La IA transcribe la letra y propone 2 (completa), 1 (parcial) o 0 (sin responder) según los puntos clave del manual.",
            "Revisa y cambia lo que haga falta: nada se guarda sin que tú lo confirmes.",
            "Al guardar, la nota queda en el perfil de la persona y le llega un aviso.",
        ],
        "notes": "Si la IA no está activada o la foto no se entiende, igual puedes calificar a mano con la rúbrica viendo la foto.",
        "link": {"to": "/examenes?tab=resultados", "label": "Abrir resultados"},
    },
    # ------------------------------------------------------------------ puertas
    {
        "id": "mi-puerta", "category": "puertas", "audience": ["puerta", "coordinacion"],
        "title": "Sirvo en una Puerta, ¿dónde veo mi Puerta, mi equipo y mis casos?",
        "keywords": ["puerta", "puertas", "mi puerta", "encargado de puerta", "lider de puerta", "casos", "equipo", "9 puertas"],
        "answer": "En «Mi inicio» aparece la tarjeta «Mi Puerta». Tócala para ver el equipo, los casos abiertos y su historial. Solo ves las Puertas donde estás asignado.",
        "steps": [
            "Abre «Mi inicio» y toca tu Puerta.",
            "Dentro verás el equipo actual y los casos de esta Puerta.",
            "Encargado, líder operativo y asistente pueden actualizar casos y asignar equipo; colaboradores consultan.",
        ],
        "link": {"to": "/puertas/dashboard", "label": "Abrir mis Puertas"},
    },
    {
        "id": "puerta-2-visitas", "category": "puertas", "audience": ["puerta", "coordinacion"],
        "title": "Soy de la Puerta 2 (Bienvenida), ¿cómo entrego las visitas del domingo?",
        "keywords": ["puerta 2", "bienvenida", "fiesta de bienvenida", "visitas del domingo", "entregar visita", "asignar mentor", "repartir", "recibir visitantes"],
        "answer": "En «Mi inicio» tienes «Puerta 2 · Bienvenida: visitas para entregar». Ahí salen los visitantes del domingo y del miércoles. En cada uno escoge a quién se lo entregas: un integrante del grupo frontal de turno o cualquier mentor activo.",
        "steps": [
            "Cuando se registra una visita te llega un aviso «Nueva visita para recibir».",
            "Abre Mi inicio y busca la visita (agrupadas por día de servicio).",
            "En «Entregar a un integrante o mentor…» escoge la persona. A ella le llega «Te asignaron darle seguimiento».",
            "Si no la entregas, la reparte el líder del grupo frontal de turno.",
        ],
        "notes": "Solo aparecen personas con cuenta activa. El seguimiento (llamada, MCD, NPT, Fiesta de Bienvenida) lo ves avanzar en la misma lista.",
        "link": {"to": "/mi-inicio", "label": "Ir a Mi inicio"},
    },
    {
        "id": "casos-puerta", "category": "puertas", "audience": ["puerta", "coordinacion"],
        "title": "¿Cómo atiendo y cierro un caso de mi Puerta?",
        "keywords": ["caso", "casos", "atender", "cerrar caso", "responsable", "necesidad", "urgente"],
        "answer": "Abre «Casos», elige el caso, ponle responsable, cambia el estado según avance y escribe lo que se hizo. Las células detectan, las Puertas responden y el liderazgo supervisa.",
        "link": {"to": "/puertas/casos", "label": "Abrir casos"},
    },
    {
        "id": "reporte-puerta", "category": "puertas", "audience": ["puerta"],
        "title": "¿Qué reporte entrega la Puerta?",
        "keywords": ["reporte de puerta", "c-02", "c02", "consolidacion de puertas", "mensual puerta"],
        "answer": "Cada mes el coordinador y el líder de cada Puerta entregan el C-02 «Reporte de consolidación de puertas CAP» en Formularios CAP (5 días de gracia).",
        "link": {"to": "/formularios?tab=mios", "label": "Abrir mis formularios"},
    },
    {
        "id": "casa-en-casa", "category": "puertas", "audience": ["mentor", "grupo_frontal", "coordinacion"],
        "title": "¿Cómo registro las casas que visité (puerta a puerta)?",
        "keywords": ["casa en casa", "puerta a puerta", "calles", "mis calles", "vivienda", "invasion", "invasión", "casas por visitar", "mapa"],
        "answer": "En «Mis Visitas» → puerta a puerta: toca «Comenzar calle», y por cada vivienda registra si abrieron, qué se hizo y si aceptó seguimiento. Al terminar toca «Terminar calle».",
        "steps": [
            "Comienza la calle (confirma la ubicación si puedes).",
            "Por cada casa: ¿Abrieron?, qué se realizó, material entregado, ¿aceptó seguimiento?, ¿cuándo regresar?",
            "«Guardar y agregar otra vivienda» para seguir con la próxima.",
            "«Terminar calle» al acabar; puedes reabrirla desde «Mis calles».",
        ],
        "link": {"to": "/mentoria/puerta-a-puerta", "label": "Abrir puerta a puerta"},
    },
    # ------------------------------------------------------------------ células
    {
        "id": "mi-celula", "category": "celulas", "audience": ["lider_celula", "coordinacion"],
        "title": "¿Dónde veo mi célula y registro la reunión?",
        "keywords": ["celula", "célula", "mi celula", "reunion de celula", "asistencia", "b-02", "reporte semanal"],
        "answer": "En «Mi Célula» ves tu célula, sus integrantes y reuniones. El reporte semanal es el B-02 en Formularios CAP: la asistencia y los datos de la célula ya vienen llenos.",
        "link": {"to": "/celulas/dashboard", "label": "Abrir Mi Célula"},
    },
    {
        "id": "crear-celula", "category": "celulas", "audience": ["lider_grupo", "coordinacion"],
        "title": "¿Cómo creo una célula desde mi grupo frontal?",
        "keywords": ["crear celula", "crear célula", "abrir celula", "nueva celula", "anfitrion", "anfitrión", "casa", "integrantes de la celula"],
        "answer": "Abre «Mis células» (o el botón en tu grupo en Mi inicio) y toca «Crear célula». Llena nombre, día y hora, cuántos caben, la dirección y referencia de la casa, el anfitrión, quién la dirige y los integrantes desde Persona 360.",
        "steps": [
            "La célula nace «En formación»: ya puedes agregar gente y reportar reuniones.",
            "La pastora o la coordinación general la aprueban (B-01) y pasa a «Activa».",
            "Cuando llega alguien nuevo, entra a la célula → «Nueva persona», llena sus datos y queda como integrante (si ya existe en Persona 360, te lo muestra para no duplicar).",
            "Para reportar la reunión toca «B-02 · Reporte semanal de la reunión»: la célula ya viene escogida.",
        ],
        "link": {"to": "/mis-celulas", "label": "Abrir Mis células"},
    },
    {
        "id": "como-voy", "category": "inicio", "audience": ["todos"],
        "title": "¿Cómo sé si voy bien? (mi avance)",
        "keywords": ["como voy", "mi avance", "estadisticas", "estadísticas", "progreso", "puntos", "puntuacion", "voy bien", "voy mal", "salud"],
        "answer": "En Mi inicio y en tu perfil está «¿Cómo voy?»: un porcentaje general con su nivel (Excelente, Muy bien, Aprobado o Necesita reforzar) y una barra por cada cosa: exámenes, formularios entregados, seguimiento a personas, Consolidación y trabajos.",
        "steps": [
            "Exámenes: 20 puntos por presentarlo, 20 por hacerlo a tiempo y 60 según tu nota.",
            "Abajo te dice qué te falta para mejorar.",
            "La pastora, la coordinación y tu líder de rama ven el mismo avance en tu perfil.",
        ],
        "link": {"to": "/mi-inicio", "label": "Ver mi avance"},
    },
    # ------------------------------------------------------------------ coordinación
    {
        "id": "crear-usuario", "category": "coordinacion", "audience": ["coordinacion"],
        "title": "¿Cómo le creo el usuario a una persona (activar su cuenta)?",
        "keywords": ["crear usuario", "crear cuenta", "activar", "dar acceso", "nuevo usuario", "clave temporal", "gestion de accesos", "gestión de accesos"],
        "answer": "En «Gestión de accesos» toca «Crear acceso», elige a la persona desde su Perfil 360, escribe su correo, nivel «Persona» y una clave temporal. Entrégale la clave en privado; al entrar la cambia.",
        "steps": [
            "Abre «Gestión de accesos».",
            "Toca el botón de crear acceso y busca a la persona (debe existir en Personas).",
            "Escribe su correo. Nivel recomendado para servidores: «Persona» (solo ve lo suyo).",
            "Genera la clave temporal con el botón de llave y entrégasela por privado junto con el enlace de la plataforma.",
            "Sus asignaciones (grupo frontal, Puerta, visitas, formularios) le aparecen solas en «Mi inicio».",
        ],
        "notes": "Antes de crear la cuenta, asegúrate de que la persona ya esté puesta en su grupo frontal o en su Puerta: eso es lo que hace que vea su trabajo.",
        "link": {"to": "/nucleo", "label": "Abrir Gestión de accesos"},
    },
    {
        "id": "dar-privilegio", "category": "coordinacion", "audience": ["coordinacion"],
        "title": "¿Cómo le doy (o quito) un privilegio a una persona?",
        "keywords": ["privilegio", "permiso", "dar permiso", "quitar permiso", "modulo", "módulo", "capacidad", "uno por uno"],
        "answer": "En «Gestión de accesos» busca su fila, marca o desmarca los módulos que puede usar y toca «Guardar». Lo que no está marcado queda fuera, aunque sea líder.",
        "notes": "Al guardar se cierran sus sesiones anteriores y debe volver a entrar para ver el cambio.",
        "link": {"to": "/nucleo", "label": "Abrir Gestión de accesos"},
    },
    {
        "id": "reset-clave-coordinacion", "category": "coordinacion", "audience": ["coordinacion"],
        "title": "Una persona olvidó su clave, ¿cómo le mando una nueva?",
        "keywords": ["olvido clave", "olvidó", "restablecer", "enlace", "whatsapp", "nueva contraseña", "solicitud de contraseña", "desbloquear"],
        "answer": "En «Gestión de accesos» → «Contraseñas olvidadas», toca «Enviar enlace» en su solicitud (o búscala por nombre), y luego «Enviar por WhatsApp».",
        "steps": [
            "Abre «Gestión de accesos». Arriba verás «Pidieron ayuda» con quienes tocaron «¿Olvidaste tu contraseña?».",
            "Toca «Enviar enlace» (o busca a la persona y toca «Nueva contraseña»).",
            "Toca «Enviar por WhatsApp» o «Copiar mensaje» y mándaselo.",
            "La persona abre el enlace, crea su contraseña y entra. Su cuenta queda desbloqueada.",
        ],
        "link": {"to": "/nucleo", "label": "Abrir Gestión de accesos"},
    },
    {
        "id": "desactivar-usuario", "category": "coordinacion", "audience": ["coordinacion"],
        "title": "¿Cómo desactivo la cuenta de alguien?",
        "keywords": ["desactivar", "inactivo", "quitar acceso", "dormir cuenta", "bloquear usuario"],
        "answer": "En «Gestión de accesos» cambia su estado a «Inactivo» y guarda. No se borra nada; puedes reactivarla después.",
        "link": {"to": "/nucleo", "label": "Abrir Gestión de accesos"},
    },
    {
        "id": "asignar-puerta", "category": "coordinacion", "audience": ["coordinacion", "puerta"],
        "title": "¿Cómo pongo a alguien en el equipo de una Puerta?",
        "keywords": ["asignar puerta", "equipo de puerta", "agregar a puerta", "encargado", "lider operativo", "colaborador"],
        "answer": "Abre la Puerta y toca «Asignar equipo». Elige a la persona y su función (supervisor/encargado, líder operativo, asistente, colaborador o servidor) y guarda. Desde ese momento ve esa Puerta en su inicio.",
        "notes": "El supervisor debe ser miembro activo de la Junta.",
        "link": {"to": "/puertas/dashboard", "label": "Abrir Puertas"},
    },
    {
        "id": "quien-esta-al-dia", "category": "coordinacion", "audience": ["coordinacion", "lider_grupo"],
        "title": "¿Cómo veo quién no ha enviado formularios o no está dando seguimiento?",
        "keywords": ["quien esta al dia", "quien no ha enviado", "atrasados", "cumplimiento", "no entrego", "no reporta", "seguimiento", "trabajo", "metas", "asignaciones", "estadisticas"],
        "answer": "Abre «¿Quién está al día?». Muestra cada persona con su color (Atrasado, Atención, Al día) y por qué: formularios vencidos, pedidos sin llenar, personas sin seguimiento, atrasos en Consolidación (próxima acción vencida o persona parada 7 días) y trabajos sin hacer. Los atrasados salen primero y nadie se cuenta dos veces.",
        "steps": [
            "Toca un número de arriba para ver solo los atrasados.",
            "Usa los filtros Formularios, Seguimiento o Trabajos, o busca por nombre o grupo.",
            "Toca una persona para ver el detalle y la nota que dejó (su excusa, si la dio).",
        ],
        "notes": "La pastora, coordinación general y Consolidación ven toda la iglesia; cada líder de grupo frontal ve su rama. También está en el Panel General y en Mi inicio del líder.",
        "link": {"to": "/cumplimiento", "label": "Abrir ¿Quién está al día?"},
    },
    {
        "id": "calendario-config", "category": "coordinacion", "audience": ["coordinacion"],
        "title": "¿Cómo activo o pauso el calendario de entregas de un formulario?",
        "keywords": ["activar calendario", "pausar", "configurar formularios", "desde cuando", "frecuencias"],
        "answer": "En «Formularios CAP» → «Cumplimiento» → ajustes del calendario: activa o pausa cada formulario y la fecha desde la que se cuenta.",
        "link": {"to": "/formularios?tab=cumplimiento", "label": "Abrir cumplimiento"},
    },
    {
        "id": "preguntas-sin-respuesta", "category": "coordinacion", "audience": ["coordinacion"],
        "title": "¿Cómo sé qué preguntas no pudo responder el asistente?",
        "keywords": ["sin respuesta", "preguntas", "mejorar manual", "asistente", "no supo"],
        "answer": "En «Cómo usar la plataforma», coordinación ve abajo la lista «Preguntas que no encontraron respuesta» para saber qué explicar o agregar al manual.",
        "link": {"to": "/ayuda", "label": "Abrir ayuda"},
    },
    # ------------------------------------------------------------------ general
    {
        "id": "logica-general", "category": "general", "audience": ["todos"],
        "title": "¿Cómo está conectado todo en la plataforma?",
        "keywords": ["como funciona", "logica", "lógica", "conectado", "flujo", "proceso", "perfil 360", "todo"],
        "answer": "Todo gira alrededor del Perfil 360 de cada persona. Un visitante se registra → el grupo frontal de turno lo recibe → su líder lo reparte a un mentor → el mentor lo llama y lo lleva por MCD, NPT y la Fiesta de Bienvenida → luego sigue en consolidación, discipulado y célula. Las Puertas atienden necesidades y los Formularios CAP reportan el trabajo.",
        "steps": [
            "Perfil 360: una sola ficha por persona; nunca dupliques.",
            "Visitas: registro → grupo de turno → mentor → seguimiento con semáforo.",
            "Grupos frontales: árbol desde el grupo de la pastora; cada integrante puede abrir su rama.",
            "Puertas: las células detectan, las Puertas responden, el liderazgo supervisa.",
            "Formularios CAP: cada responsable entrega a tiempo; lo atrasado se ve en procesos.",
        ],
    },
    {
        "id": "pedir-ayuda", "category": "general", "audience": ["todos"],
        "title": "No encuentro lo que busco, ¿a quién le pregunto?",
        "keywords": ["ayuda", "no entiendo", "no se", "no sé", "soporte", "contacto", "coordinadora", "a quien"],
        "answer": "Pregúntale a tu líder de grupo o a coordinación general. Tu pregunta también queda guardada para que coordinación mejore este manual.",
    },
]
