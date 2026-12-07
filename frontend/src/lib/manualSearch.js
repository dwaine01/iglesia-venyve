// Buscador del Manual CAP (en el celular, sin servidor): sin acentos ni mayúsculas,
// plural y singular («células» encuentra «célula» y «celular»), sinónimos sencillos
// («casa» también busca «hogar») y las palabras del título pesan más.

const STOP = new Set(('de la el los las y a en que para por con del al un una unos unas como se su sus o u mi mis es lo le les me te nos ni sin sobre '
  + 'entre hay donde cuando cual quien que como esta este estos estas ese esa eso ser son fue era muy mas pero tambien cada todo toda todos todas '
  + 'hace hacer debe deben puede pueden tiene tienen va van ya si no le las algo').split(' '));

// Ida y vuelta: cada grupo es un mismo tema dicho de varias formas.
const SYNONYM_GROUPS = [
  ['casa', 'hogar'],
  ['lider', 'liderazgo'],
  ['nuevo', 'visitante', 'recien'],
  ['visita', 'visitacion', 'visitante'],
  ['pastora', 'pastor', 'pastoral'],
  ['formulario', 'reporte', 'registro'],
  ['reunion', 'encuentro'],
  ['mentor', 'mentoria', 'discipulado'],
  ['consolidar', 'consolidacion'],
  ['bienvenida', 'recibir'],
  ['junta', 'directiva'],
  ['oracion', 'intercesion'],
  ['dinero', 'recurso', 'financiero', 'presupuesto'],
  ['problema', 'dificultad'],
  ['nino', 'menor'],
];

export const norm = (value) => (value || '').normalize('NFC').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export function stem(word) {
  if (word.length > 5 && word.endsWith('es')) return word.slice(0, -2);
  if (word.length > 4 && word.endsWith('s')) return word.slice(0, -1);
  return word;
}

const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function synonymsFor(base) {
  const found = new Set([base]);
  SYNONYM_GROUPS.forEach((group) => {
    if (group.some((item) => base.startsWith(stem(item)) || stem(item).startsWith(base))) group.forEach((item) => found.add(stem(item)));
  });
  return [...found];
}

// Términos de la búsqueda: cada uno con sus variantes (prefijos) para encontrarlo.
export function parseQuery(query) {
  const words = norm(query).split(/[^a-z0-9ñ-]+/).filter((word) => word.length >= 2 && !STOP.has(word));
  const seen = new Set();
  return words.map(stem).filter((word) => (seen.has(word) ? false : seen.add(word))).map((base) => {
    const variants = base.length >= 3 ? synonymsFor(base) : [base];
    return { base, variants, re: new RegExp(`(^|[^a-z0-9])(${variants.map(escapeRe).join('|')})[a-z0-9]*`, 'g') };
  });
}

const blockText = (block) => [block.text, ...(block.head || []), ...((block.rows || []).flat())].filter(Boolean).join(' ');

// Índice plano de todo lo que se puede encontrar: secciones del manual y formularios del cuaderno.
export function buildIndex(manual) {
  const entries = [];
  manual.parts.forEach((part) => part.chapters.forEach((chapter) => chapter.sections.forEach((section) => {
    const body = section.blocks.map(blockText).join(' ');
    entries.push({
      kind: 'section', chapterId: chapter.id, sectionId: section.id, chapterNumber: chapter.number, chapterTitle: chapter.title, partTitle: part.title,
      title: section.title, page: section.page, body, titleNorm: norm(section.title), chapterNorm: norm(chapter.title), bodyNorm: norm(body),
    });
  })));
  const notebook = manual.forms_notebook;
  (notebook?.forms || []).forEach((form) => {
    const body = form.kind === 'matrix'
      ? [form.intro, ...form.areas.flatMap((area) => [area.area, ...area.questions.map((q) => q.q)]), form.calc, form.protocol].join(' ')
      : [...Object.entries(form.meta || {}).map(([key, value]) => `${key}: ${value}`), ...(form.items || []), form.how, form.rule].join(' ');
    entries.push({
      kind: 'form', chapterId: 'cuaderno', sectionId: form.id, chapterNumber: null, chapterTitle: 'Cuaderno integrado de formularios', partTitle: 'Formularios (edición ampliada)',
      title: form.kind === 'matrix' ? form.title : `${form.code} · ${form.title}`, page: form.page, body, titleNorm: norm(`${form.code} ${form.title}`), chapterNorm: 'cuaderno formularios', bodyNorm: norm(body),
    });
  });
  return entries;
}

const countMatches = (re, text) => { re.lastIndex = 0; let total = 0; while (re.exec(text) && total < 25) total += 1; return total; };

export function search(index, query, limit = 40) {
  const terms = parseQuery(query);
  if (!terms.length) return { terms, results: [] };
  const phrase = norm(query).trim();
  const results = [];
  index.forEach((entry) => {
    let matched = 0;
    let score = 0;
    terms.forEach((term) => {
      const inTitle = countMatches(term.re, entry.titleNorm);
      const inChapter = countMatches(term.re, entry.chapterNorm);
      const inBody = countMatches(term.re, entry.bodyNorm);
      if (inTitle || inChapter || inBody) matched += 1;
      score += inTitle * 8 + inChapter * 3 + Math.min(inBody, 12);
    });
    if (!matched) return;
    if (phrase.length > 4 && (entry.bodyNorm.includes(phrase) || entry.titleNorm.includes(phrase))) score += 20;
    results.push({ entry, matched, score });
  });
  // Primero las que tienen TODAS las palabras; luego por puntaje.
  results.sort((a, b) => (b.matched - a.matched) || (b.score - a.score));
  const best = results[0]?.matched || 0;
  const filtered = results.filter((item) => item.matched >= Math.max(1, best - (terms.length > 2 ? 1 : 0)));
  return { terms, results: filtered.slice(0, limit), total: filtered.length };
}

// Trocito del texto alrededor de la primera coincidencia.
export function snippet(rawText, terms, size = 190) {
  const text = (rawText || '').normalize('NFC');
  const normalized = norm(text);
  let first = -1;
  terms.forEach((term) => {
    term.re.lastIndex = 0;
    const match = term.re.exec(normalized);
    if (match) {
      const at = match.index + match[1].length;
      if (first === -1 || at < first) first = at;
    }
  });
  if (first === -1) return text.slice(0, size) + (text.length > size ? '…' : '');
  const start = Math.max(0, first - 60);
  const cut = text.slice(start, start + size);
  return `${start > 0 ? '…' : ''}${cut.slice(start > 0 ? cut.indexOf(' ') + 1 : 0)}${start + size < text.length ? '…' : ''}`;
}

// Partes del texto marcadas para resaltar: [{text, hit}]
export function markParts(rawText, terms) {
  const text = (rawText || '').normalize('NFC');
  if (!terms?.length || !text) return [{ text, hit: false }];
  const normalized = norm(text);
  const ranges = [];
  terms.forEach((term) => {
    term.re.lastIndex = 0;
    let match = term.re.exec(normalized);
    while (match) {
      const start = match.index + match[1].length;
      ranges.push([start, match.index + match[0].length]);
      match = term.re.exec(normalized);
    }
  });
  if (!ranges.length) return [{ text, hit: false }];
  ranges.sort((a, b) => a[0] - b[0]);
  const parts = [];
  let cursor = 0;
  ranges.forEach(([start, end]) => {
    if (start < cursor) return;
    if (start > cursor) parts.push({ text: text.slice(cursor, start), hit: false });
    parts.push({ text: text.slice(start, end), hit: true });
    cursor = end;
  });
  if (cursor < text.length) parts.push({ text: text.slice(cursor), hit: false });
  return parts;
}
