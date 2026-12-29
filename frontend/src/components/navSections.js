// Menú por secciones. Los permisos los sigue decidiendo getNavItems (AppLayout): aquí solo se
// ordena lo que cada persona YA puede ver, en grupos plegables, para que la lista no sea eterna.

export const SECTIONS = [
  { key: 'inicio', label: 'Inicio', fixed: true },
  { key: 'supervision', label: 'Supervisión y paneles' },
  { key: 'estructura', label: 'Personas y estructura' },
  { key: 'ruta', label: 'Ruta del discípulo' },
  { key: 'evangelismo', label: 'Evangelismo e invasiones' },
  { key: 'cuidado', label: 'Cuidado y operaciones' },
  { key: 'manuales', label: 'Manuales y formularios' },
  { key: 'gobierno', label: 'Gobierno y administración' },
  { key: 'cuenta', label: 'Mi cuenta' },
];

const RULES = [
  ['inicio', ['/mi-inicio', '/mi-dia', '/mi-trabajo', '/procesos/consolidacion/mi-panel', '/solicitudes', '/pedir-a-la-pastora', '/pedir-a-coordinacion']],
  ['supervision', ['/como-van-mis-lideres', '/cumplimiento', '/visitantes-por-dia', '/seguimiento-visitas', '/dashboard-general', '/como-va-la-iglesia', '/procesos/dashboard', '/estadisticas', '/']],
  ['estructura', ['/personas', '/grupo-frontal', '/mis-celulas', '/celulas/dashboard', '/puertas/dashboard', '/liderazgo', '/directorio', '/ministerios']],
  ['ruta', ['/visitantes', '/procesos/consolidacion', '/procesos/discipulado', '/procesos/mentoria', '/procesos/cap', '/formacion', '/examenes', '/bautismos', '/presentaciones']],
  ['evangelismo', ['/mentoria/visitas', '/mentoria/supervision', '/invasiones/reporte-pastora', '/campanas/ven-y-come/control', '/mapas', '/bitacora', '/codigos']],
  ['cuidado', ['/cuidado-pastoral', '/operaciones']],
  ['manuales', ['/manual-cap', '/formularios', '/presentacion', '/libreria', '/ayuda']],
  ['gobierno', ['/junta/dashboard', '/finanzas', '/nucleo', '/admin/']],
  ['cuenta', ['/mi-perfil', '/mis-estadisticas']],
];

function rank(to) {
  const path = (to || '').split('?')[0];
  for (const [, prefixes] of RULES) {
    const i = prefixes.findIndex((p) => (p === '/' ? path === '/' : p.endsWith('/') ? path.startsWith(p) : path === p));
    if (i >= 0) return i;
  }
  return 99;
}

export function sectionOf(to) {
  const path = (to || '').split('?')[0];
  for (const [key, prefixes] of RULES) {
    if (prefixes.some((p) => (p === '/' ? path === '/' : p.endsWith('/') ? path.startsWith(p) : path === p))) return key;
  }
  return 'estructura';
}

// Agrupa una lista plana (sin separadores) en secciones, sin repetir rutas.
export function groupNav(items) {
  const seen = new Set();
  const buckets = Object.fromEntries(SECTIONS.map((s) => [s.key, []]));
  items.forEach((item) => {
    if (item.type === 'separator' || !item.to || seen.has(item.to)) return;
    seen.add(item.to);
    buckets[sectionOf(item.to)].push(item);
  });
  return SECTIONS.map((s) => ({ ...s, items: [...buckets[s.key]].sort((a, b) => rank(a.to) - rank(b.to)) })).filter((s) => s.items.length);
}

export function activeSection(groups, pathname) {
  const match = (item) => pathname === item.to || (item.to !== '/' && pathname.startsWith(`${item.to}/`)) || (item.extraActiveMatch && item.extraActiveMatch(pathname));
  return (groups.find((g) => g.items.some(match)) || {}).key;
}

const fold = (text) => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const matchesQuery = (item, query) => fold(item.label).includes(fold(query.trim()));
