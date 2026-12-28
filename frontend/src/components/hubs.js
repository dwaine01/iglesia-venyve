import { FileText, Headphones,
  Activity, Award, Baby, BarChart3, BookHeart, BookMarked, BookOpen, Bus, Calendar, Church, CircleHelp,
  ClipboardCheck, ClipboardList, Compass, Crown, DatabaseBackup, DatabaseZap, DoorOpen, Droplets, FlaskConical, Footprints, Gauge, Gavel, GitMerge,
  GraduationCap, Heart, HeartHandshake, IdCard, Landmark, MapPinned, Network, Presentation, RadioTower, Search, ShieldCheck, Home, Trash2, UserPlus, Users,
} from 'lucide-react';

// Centros de la pastora: en vez de 47 botones, 8 puertas de entrada. Nada se pierde:
// cada centro lleva a todos los módulos de su tema, con lo que necesita atención resaltado.
export const HUBS = {
  supervision: {
    title: 'Supervisión', subtitle: 'Cómo va la iglesia, sus líderes y quién necesita ayuda', icon: Gauge,
    items: [
      ['/como-van-mis-lideres', Network, '¿Cómo van mis líderes?', 'Salud de cada equipo frontal, sus ramas, células e integrantes'],
      ['/cumplimiento', ClipboardCheck, '¿Quién está al día?', 'Por persona: formularios, seguimiento, Consolidación, exámenes y trabajos'],
      ['/visitantes-por-dia', Users, 'Visitantes por día', 'Quién vino el domingo o el miércoles, quién lo atiende y cómo va', 'visits'],
      ['/seguimiento-visitas', Gauge, 'Semáforo por mentor y grupo', 'El seguimiento agrupado por mentor, grupo e iglesia'],
      ['/dashboard-general', Crown, 'Panel General', 'Los números grandes de toda la iglesia'],
      ['/procesos/dashboard', Activity, 'Panel de Procesos', 'Consolidación, discipulado y mentoría en conjunto'],
      ['/estadisticas', BarChart3, 'Estadísticas globales', 'Tendencias y comparaciones'],
      ['/actividad', Activity, '¿Quién usa la plataforma?', 'Quién entra, cuánto tiempo y qué hace'],
      ['/resumen-semanal', BarChart3, 'Resumen de la semana', 'Cómo fue la semana; te llega cada lunes'],
    ],
  },
  estructura: {
    title: 'Personas y estructura', subtitle: 'La membresía y cómo está organizada', icon: IdCard,
    items: [
      ['/personas', IdCard, 'Personas', 'La membresía, una por una (Perfil 360)'],
      ['/camino', Footprints, 'Camino del nuevo creyente', 'En qué paso va cada persona y quién se quedó trabada'],
      ['/listados', ClipboardList, 'Listados: visitas, asistiendo y miembros', 'Tres listas separadas para ver, imprimir o bajar a Excel'],
      ['/grupo-frontal', Network, 'Grupos frontales', 'El árbol de grupos y el turno de visitas'],
      ['/mis-celulas', Home, 'Células por aprobar', 'Células nuevas abiertas desde los grupos frontales', 'cells'],
      ['/celulas/dashboard', RadioTower, 'Sistema celular', 'Todas las células, redes y su salud'],
      ['/puertas/dashboard', DoorOpen, '9 Puertas', 'Equipos y casos de cada Puerta'],
      ['/liderazgo', Award, 'Liderazgo', 'Desarrollo de líderes'],
      ['/directorio', Search, 'Directorio de talentos', 'Dones y habilidades de la gente'],
      ['/ministerios', Church, 'Ministerios', 'Ministerios y sus integrantes'],
      ['/parejas', Heart, 'Ministerio de Parejas', 'Todas las parejas y unir esposo con esposa'],
    ],
  },
  ruta: {
    title: 'Ruta del discípulo', subtitle: 'Desde la primera visita hasta servir', icon: BookHeart,
    items: [
      ['/visitantes', UserPlus, 'Registro de visitantes', 'Quién llegó y a quién se le entregó'],
      ['/procesos/consolidacion', Activity, 'Consolidación', 'Personas nuevas en acompañamiento'],
      ['/procesos/discipulado', BookHeart, 'Educación / Discipulado', 'Clases y avance'],
      ['/procesos/mentoria', HeartHandshake, 'Mentoría', 'Mentores y sus discípulos'],
      ['/mentores', HeartHandshake, 'Mentores de la iglesia', 'Nombrar mentores para ayudar a los grupos con las visitas'],
      ['/procesos/cap', Compass, 'Encuentra tu lugar para servir', 'Ubicación en el servicio'],
      ['/formacion', GraduationCap, 'Formación', 'Cursos y programas'],
      ['/examenes?tab=resultados', GraduationCap, 'Resultados de exámenes', 'Quién lo hizo, promedios y lo que más se falla', 'exams'],
      ['/bautismos', Droplets, 'Bautismos', 'Eventos y candidatos'],
      ['/presentaciones', Baby, 'Presentación de niños', 'Eventos y familias'],
    ],
  },
  evangelismo: {
    title: 'Evangelismo', subtitle: 'Invasiones, campañas y el mapa', icon: Footprints,
    items: [
      ['/invasiones/reporte-pastora', Presentation, 'Reporte de invasiones', 'Resultados listos para presentar'],
      ['/mentoria/supervision', BarChart3, 'Avance de las invasiones', 'Calles, casas y personas alcanzadas'],
      ['/campanas/ven-y-come/control', Bus, 'Campaña Ven y Come', 'Control de la campaña'],
      ['/mapas', MapPinned, 'Mapa 360', 'Dónde vive la gente, células y casas visitadas'],
    ],
  },
  cuidado: {
    title: 'Cuidado y operaciones', subtitle: 'Atención pastoral, eventos y turnos', icon: ShieldCheck,
    items: [
      ['/cuidado-pastoral', ShieldCheck, 'Cuidado pastoral', 'Casos y consejería'],
      ['/operaciones', Calendar, 'Operaciones', 'Eventos, servicios y turnos'],
      ['/puerta-2', DoorOpen, 'Puerta 2 · Bienvenida', 'Guardias, hoja de guardia y Fiesta de Bienvenida'],
      ['/traduccion', Headphones, 'Traducción en vivo al inglés', 'Encenderla en el culto y el QR para la gente'],
    ],
  },
  reportes: {
    title: 'Reportes y manuales', subtitle: 'Lo que te reportan y los manuales del modelo', icon: ClipboardList,
    items: [
      ['/reportes', FileText, 'Reportes para imprimir', 'Membresía, jóvenes, damas, caballeros, niños, parejas, visitas del mes: PDF y Excel'],
      ['/formularios', ClipboardList, 'Rendimiento de reportes', 'Cuánto entrega cada equipo frontal; desde ahí abres cualquier reporte'],
      ['/manual-cap', BookMarked, 'Manual CAP', 'Consultar el modelo y el cuaderno'],
      ['/presentacion', Presentation, 'Manual de 7 semanas', 'El manual de presentación'],
      ['/libreria', BookOpen, 'Librería 360', 'Libros y materiales'],
      ['/ayuda', CircleHelp, 'Cómo usar la plataforma', 'Pregunta y te digo los pasos'],
    ],
  },
  gobierno: {
    title: 'Gobierno y administración', subtitle: 'Junta, finanzas, accesos y mantenimiento', icon: Gavel,
    items: [
      ['/junta/dashboard', Gavel, 'Junta directiva', 'Sesiones, actas y acuerdos'],
      ['/finanzas', Landmark, 'Contabilidad y finanzas', 'Ingresos, gastos y reportes'],
      ['/activar-lideres', UserPlus, 'Activar líderes', 'Crear el acceso de cada líder y enviarle su enlace'],
      ['/nucleo', DatabaseZap, 'Gestión de accesos', 'Cuentas, privilegios y contraseñas', 'passwords'],
      ['/admin/duplicados', GitMerge, 'Personas duplicadas', 'Unir fichas repetidas'],
      ['/admin/historial-borrados', Trash2, 'Historial de borrados', 'Qué se borró y quién'],
      ['/admin/datos-de-prueba', FlaskConical, 'Datos de prueba', 'Limpiar datos de prueba'],
      ['/admin/migracion-c11', DatabaseBackup, 'Migración de datos', 'Herramienta técnica'],
    ],
  },
};


export const hubPaths = (key) => HUBS[key].items.map(([to]) => to.split('?')[0]);
export const inHub = (key, pathname) => pathname === `/centro/${key}` || hubPaths(key).some((p) => pathname === p || pathname.startsWith(`${p}/`));
