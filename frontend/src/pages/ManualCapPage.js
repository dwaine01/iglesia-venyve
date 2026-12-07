import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft, BookMarked, BookOpen, ChevronDown, ChevronLeft, ChevronRight, Download, FileText, Loader2, Search, Square, TriangleAlert, X,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { buildIndex, markParts, parseQuery, search, snippet } from '../lib/manualSearch';

/* Manual CAP: consulta del Manual del Modelo CAP (25 capítulos, por partes y secciones)
 * y del cuaderno integrado de formularios. Buscador por tema («célula en casa»),
 * índice navegable y lectura cómoda en el celular. */

const LAST_KEY = 'vv-manual-cap-last';
const TOPICS = ['Célula', 'Grupo frontal', 'Consolidación', 'Nueve puertas', 'Mentores', 'Retiro', 'Reuniones', 'Formularios', 'Junta Directiva', 'Cuerpo pastoral', 'Comunicación', 'Indicadores'];

const chapterLabel = (chapter) => (chapter.number ? `Capítulo ${chapter.number}` : 'Presentación');
const readLast = () => { try { return JSON.parse(localStorage.getItem(LAST_KEY) || 'null'); } catch { return null; } };
const saveLast = (value) => { try { localStorage.setItem(LAST_KEY, JSON.stringify(value)); } catch { /* sin almacenamiento */ } };

function Mark({ text, terms }) {
  if (!terms?.length) return text;
  return markParts(text, terms).map((part, index) => (part.hit
    ? <mark key={index} className="rounded bg-amber-200 px-0.5 text-inherit">{part.text}</mark>
    : <React.Fragment key={index}>{part.text}</React.Fragment>));
}

// Agrupa viñetas y casillas seguidas para dibujarlas como listas.
function groupBlocks(blocks) {
  const groups = [];
  blocks.forEach((block) => {
    const listType = ['li', 'num', 'check'].includes(block.type) ? block.type : null;
    const last = groups[groups.length - 1];
    if (listType && last?.list === listType) last.items.push(block);
    else groups.push(listType ? { list: listType, items: [block] } : { block });
  });
  return groups;
}

const blankify = (text) => text.replace(/_{3,}/g, ' _____ ');

function Blocks({ blocks, terms }) {
  return groupBlocks(blocks).map((group, index) => {
    if (group.list === 'li') return <ul key={index} className="my-2 list-disc space-y-1.5 pl-6">{group.items.map((item, i) => <li key={i}><Mark text={item.text} terms={terms} /></li>)}</ul>;
    if (group.list === 'num') return <ol key={index} className="my-2 space-y-1.5 pl-1">{group.items.map((item, i) => <li key={i}><Mark text={item.text} terms={terms} /></li>)}</ol>;
    if (group.list === 'check') {
      return (
        <ul key={index} className="my-2 grid gap-1 sm:grid-cols-2">
          {group.items.map((item, i) => <li key={i} className="flex items-start gap-2"><Square className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" /><span><Mark text={item.text} terms={terms} /></span></li>)}
        </ul>
      );
    }
    const { block } = group;
    if (block.type === 'table') {
      return (
        <div key={index} className="my-3 overflow-x-auto rounded-lg border border-[#E8E5DE]">
          <table className="w-full min-w-[480px] text-left text-[15px]">
            <thead className="bg-[#F3EFE4] text-sm text-[#5C4A1E]"><tr>{block.head.map((cell) => <th key={cell} className="px-3 py-2 font-semibold">{cell}</th>)}</tr></thead>
            <tbody>{block.rows.map((row, r) => <tr key={r} className="border-t border-[#EEECE6] align-top">{row.map((cell, c) => <td key={c} className={`px-3 py-2 ${c === 0 ? 'font-semibold text-[#101D36]' : ''}`}><Mark text={cell} terms={terms} /></td>)}</tr>)}</tbody>
          </table>
        </div>
      );
    }
    if (block.type === 'h') return <h4 key={index} className="mt-4 text-[17px] font-bold text-[#101D36]"><Mark text={block.text} terms={terms} /></h4>;
    if (block.type === 'label') return <p key={index} className="mt-3 font-semibold text-[#101D36]"><Mark text={block.text} terms={terms} /></p>;
    if (block.type === 'field') return <p key={index} className="my-1 text-slate-700"><Mark text={blankify(block.text)} terms={terms} /></p>;
    return <p key={index} className="my-2.5"><Mark text={block.text} terms={terms} /></p>;
  });
}

function SearchBox({ value, onChange, autoFocus }) {
  const inputRef = useRef(null);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden="true" />
      <input ref={inputRef} type="search" value={value} onChange={(event) => onChange(event.target.value)} autoFocus={autoFocus} enterKeyHint="search"
        placeholder="Busca un tema: célula en casa, mentor, retiro…" aria-label="Buscar en el Manual CAP"
        className="h-14 w-full rounded-2xl border-0 bg-white pl-12 pr-12 text-[17px] text-[#101D36] shadow-sm outline-none ring-2 ring-transparent focus:ring-[#D4B871]" data-testid="manual-search" />
      {value && <button type="button" onClick={() => { onChange(''); inputRef.current?.focus(); }} className="absolute right-2 top-1/2 h-10 w-10 -translate-y-1/2 rounded-full text-slate-500" aria-label="Borrar búsqueda"><X className="mx-auto h-5 w-5" /></button>}
    </div>
  );
}

// ------------------------------------------------------------------ resultados
function Results({ query, found, onOpen }) {
  if (!found.terms.length) return <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600">Escribe una o dos palabras del tema que buscas.</p>;
  if (!found.results.length) {
    return (
      <div className="rounded-xl bg-white p-4 text-[15px] text-slate-700" data-testid="manual-no-results">
        No encontramos «{query}» en el manual. Prueba con otra palabra (por ejemplo «célula», «hogar», «mentor») o revisa el índice.
      </div>
    );
  }
  return (
    <section className="space-y-2" data-testid="manual-results">
      <p className="px-1 text-sm text-slate-600">{found.total} {found.total === 1 ? 'resultado' : 'resultados'} para «{query}»{found.total > found.results.length ? ` (los ${found.results.length} más relevantes)` : ''}</p>
      {found.results.map(({ entry }) => (
        <button type="button" key={`${entry.chapterId}-${entry.sectionId}`} onClick={() => onOpen(entry.chapterId, entry.sectionId)}
          className="block w-full rounded-2xl border border-[#E8E5DE] bg-white p-4 text-left shadow-sm hover:bg-[#FBFAF7]" data-testid={`manual-result-${entry.sectionId}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">{entry.chapterNumber ? `Cap. ${entry.chapterNumber} · ` : ''}{entry.chapterTitle}</p>
          <p className="mt-0.5 text-[17px] font-bold text-[#101D36]"><Mark text={entry.title} terms={found.terms} /></p>
          <p className="mt-1 text-[15px] leading-6 text-slate-700"><Mark text={snippet(entry.body, found.terms)} terms={found.terms} /></p>
          <p className="mt-1 text-xs text-slate-500">Pág. {entry.page}{entry.kind === 'form' ? ' del cuaderno' : ''}</p>
        </button>
      ))}
    </section>
  );
}

// ------------------------------------------------------------------ índice
function TableOfContents({ manual, onOpen, onDownload }) {
  const [openPart, setOpenPart] = useState(null);
  const last = readLast();
  const notebook = manual.forms_notebook;
  return (
    <div className="space-y-4" data-testid="manual-index">
      {last?.chapterId && (
        <button type="button" onClick={() => onOpen(last.chapterId, last.sectionId)} className="flex w-full items-center gap-3 rounded-2xl bg-[#101D36] p-4 text-left text-white" data-testid="manual-continue">
          <BookOpen className="h-6 w-6 shrink-0 text-[#D4B871]" />
          <span className="min-w-0"><span className="block text-xs text-white/70">Seguir leyendo</span><span className="block truncate text-[16px] font-semibold">{last.title}</span></span>
          <ChevronRight className="ml-auto h-5 w-5 shrink-0" />
        </button>
      )}

      {manual.parts.map((part) => {
        const open = openPart === part.id;
        return (
          <section key={part.id} className="overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white shadow-sm" data-testid={`manual-part-${part.id}`}>
            <button type="button" onClick={() => setOpenPart(open ? null : part.id)} aria-expanded={open} className="flex min-h-14 w-full items-center justify-between gap-2 px-4 text-left">
              <span><b className="block text-[16px] text-[#101D36]">{part.title}</b><span className="text-xs text-slate-500">{part.chapters.length} capítulos</span></span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
            </button>
            {open && (
              <ul className="divide-y divide-[#EEECE6] border-t border-[#EEECE6]">
                {part.chapters.map((chapter) => (
                  <li key={chapter.id}>
                    <button type="button" onClick={() => onOpen(chapter.id)} className="flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left hover:bg-[#FBFAF7]" data-testid={`manual-chapter-${chapter.id}`}>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F3EFE4] text-sm font-bold text-[#7A5F22]">{chapter.number || '•'}</span>
                      <span className="min-w-0 flex-1"><span className="block text-[15px] font-semibold text-[#101D36]">{chapter.title}</span><span className="text-xs text-slate-500">{chapter.sections.length} {chapter.sections.length === 1 ? 'sección' : 'secciones'} · pág. {chapter.page}</span></span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}

      {notebook && (
        <button type="button" onClick={() => onOpen('cuaderno')} className="flex w-full items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-left" data-testid="manual-notebook">
          <FileText className="h-6 w-6 shrink-0 text-amber-800" />
          <span className="min-w-0"><b className="block text-[16px] text-[#101D36]">{notebook.title}</b><span className="text-sm text-amber-900">12 formularios y anexo · Edición ampliada en revisión</span></span>
          <ChevronRight className="ml-auto h-5 w-5 shrink-0 text-amber-800" />
        </button>
      )}

      <div className="grid gap-2 sm:grid-cols-2">
        <button type="button" onClick={() => onDownload('manual')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#D9D4C7] bg-white text-[15px] font-semibold text-[#101D36]" data-testid="manual-download-manual"><Download className="h-4 w-4" />Manual completo (PDF)</button>
        <button type="button" onClick={() => onDownload('cuaderno')} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#D9D4C7] bg-white text-[15px] font-semibold text-[#101D36]" data-testid="manual-download-cuaderno"><Download className="h-4 w-4" />Cuaderno de formularios (PDF)</button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ lectura de un capítulo
function ChapterReader({ chapter, part, prev, next, sectionId, terms, onOpen, onBack, backLabel }) {
  const [tocOpen, setTocOpen] = useState(false);
  useEffect(() => {
    const target = sectionId && document.getElementById(`sec-${sectionId}`);
    if (target) {
      target.scrollIntoView({ block: 'start' });
      target.classList.add('ring-2', 'ring-amber-300');
      const timer = setTimeout(() => target.classList.remove('ring-2', 'ring-amber-300'), 2200);
      return () => clearTimeout(timer);
    }
    window.scrollTo({ top: 0 });
    return undefined;
  }, [chapter.id, sectionId]);

  return (
    <article className="space-y-4" data-testid={`manual-reader-${chapter.id}`}>
      <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-1 text-[15px] font-semibold text-[#0879BE]" data-testid="manual-back"><ArrowLeft className="h-4 w-4" />{backLabel}</button>
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">{chapterLabel(chapter)} · {part?.title}</p>
        <h2 className="mt-1 font-['Spectral'] text-2xl font-bold leading-tight text-[#101D36]">{chapter.title}</h2>
      </header>
      {chapter.sections.length > 1 && (
        <div className="rounded-2xl border border-[#E8E5DE] bg-white">
          <button type="button" onClick={() => setTocOpen((value) => !value)} aria-expanded={tocOpen} className="flex min-h-12 w-full items-center justify-between px-4 text-[15px] font-semibold text-[#101D36]">En este capítulo ({chapter.sections.length})<ChevronDown className={`h-5 w-5 text-slate-400 transition ${tocOpen ? 'rotate-180' : ''}`} /></button>
          {tocOpen && (
            <ul className="border-t border-[#EEECE6] py-1">
              {chapter.sections.map((section) => (
                <li key={section.id}><button type="button" onClick={() => { setTocOpen(false); onOpen(chapter.id, section.id); }} className="block min-h-11 w-full px-4 py-2 text-left text-[15px] text-slate-700 hover:bg-[#FBFAF7]">{section.title}</button></li>
              ))}
            </ul>
          )}
        </div>
      )}
      {chapter.sections.map((section) => (
        <section key={section.id} id={`sec-${section.id}`} className="scroll-mt-4 rounded-2xl bg-white p-4 text-[17px] leading-7 text-slate-800 shadow-sm transition sm:p-5">
          {(chapter.sections.length > 1 || section.kind === 'form') && (
            <h3 className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 text-[19px] font-bold leading-snug text-[#101D36]">
              <span><Mark text={section.title} terms={terms} /></span><span className="text-xs font-normal text-slate-400">pág. {section.page}</span>
            </h3>
          )}
          <Blocks blocks={section.blocks} terms={terms} />
        </section>
      ))}
      <nav className="grid grid-cols-2 gap-2 pt-2" aria-label="Capítulos">
        {prev ? <button type="button" onClick={() => onOpen(prev.id)} className="flex min-h-14 items-center gap-2 rounded-xl border border-[#D9D4C7] bg-white px-3 text-left text-sm"><ChevronLeft className="h-5 w-5 shrink-0" /><span className="min-w-0"><span className="block text-xs text-slate-500">Anterior</span><span className="block truncate font-semibold text-[#101D36]">{prev.title}</span></span></button> : <span />}
        {next ? <button type="button" onClick={() => onOpen(next.id)} className="flex min-h-14 items-center justify-end gap-2 rounded-xl border border-[#D9D4C7] bg-white px-3 text-right text-sm"><span className="min-w-0"><span className="block text-xs text-slate-500">Siguiente</span><span className="block truncate font-semibold text-[#101D36]">{next.title}</span></span><ChevronRight className="h-5 w-5 shrink-0" /></button> : <span />}
      </nav>
    </article>
  );
}

// ------------------------------------------------------------------ cuaderno de formularios
function NotebookReader({ notebook, sectionId, terms, onBack, backLabel }) {
  useEffect(() => {
    const target = sectionId && document.getElementById(`sec-${sectionId}`);
    if (target) target.scrollIntoView({ block: 'start' }); else window.scrollTo({ top: 0 });
  }, [sectionId]);
  return (
    <article className="space-y-4" data-testid="manual-reader-cuaderno">
      <button type="button" onClick={onBack} className="inline-flex min-h-10 items-center gap-1 text-[15px] font-semibold text-[#0879BE]"><ArrowLeft className="h-4 w-4" />{backLabel}</button>
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">Formularios</p>
        <h2 className="mt-1 font-['Spectral'] text-2xl font-bold leading-tight text-[#101D36]">{notebook.title}</h2>
        <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-[15px] text-amber-900"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /><span>{notebook.edition}. {notebook.note}</span></p>
      </header>
      <section className="rounded-2xl bg-white p-4 text-[16px] leading-7 shadow-sm">
        <h3 className="text-[18px] font-bold text-[#101D36]">Reglas de funcionamiento</h3>
        <ul className="mt-1 list-disc space-y-1 pl-6">{notebook.rules.map((rule) => <li key={rule}><Mark text={rule} terms={terms} /></li>)}</ul>
        <p className="mt-3 text-sm font-semibold text-slate-600">Ir a un formulario:</p>
        <div className="mt-1 flex flex-wrap gap-1.5">{notebook.forms.map((form) => <a key={form.id} href={`#sec-${form.id}`} className="rounded-full bg-[#F3EFE4] px-3 py-1.5 text-sm font-semibold text-[#7A5F22]">{form.kind === 'matrix' ? 'Anexo C-001' : form.code}</a>)}</div>
      </section>
      {notebook.forms.map((form) => (
        <section key={form.id} id={`sec-${form.id}`} className="scroll-mt-4 rounded-2xl bg-white p-4 text-[16px] leading-7 text-slate-800 shadow-sm sm:p-5" data-testid={`manual-form-${form.code}`}>
          <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 text-[19px] font-bold leading-snug text-[#101D36]">
            <span>{form.kind !== 'matrix' && <span className="mr-2 rounded bg-[#101D36] px-2 py-0.5 text-sm text-white">{form.code}</span>}<Mark text={form.title} terms={terms} /></span>
            <span className="text-xs font-normal text-slate-400">pág. {form.page}</span>
          </h3>
          {form.kind === 'matrix' ? (
            <>
              <p className="mt-2"><Mark text={form.intro} terms={terms} /></p>
              <div className="my-3 overflow-x-auto rounded-lg border border-[#E8E5DE]">
                <table className="w-full min-w-[420px] text-left text-[15px]">
                  <thead className="bg-[#F3EFE4] text-sm text-[#5C4A1E]"><tr><th className="px-3 py-2">Área / pregunta de diagnóstico</th><th className="px-3 py-2">Peso</th></tr></thead>
                  <tbody>
                    {form.areas.map((area) => (
                      <React.Fragment key={area.area}>
                        <tr className="border-t border-[#E8E5DE] bg-[#FBFAF7]"><td colSpan={2} className="px-3 py-1.5 font-bold text-[#101D36]">{area.area} ({area.points} puntos)</td></tr>
                        {area.questions.map((q) => <tr key={q.q} className="border-t border-[#EEECE6]"><td className="px-3 py-1.5"><Mark text={q.q} terms={terms} /></td><td className="px-3 py-1.5">{q.weight}</td></tr>)}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="my-2"><Mark text={form.calc} terms={terms} /></p>
              <p className="my-2"><b>Protocolo:</b> <Mark text={form.protocol} terms={terms} /></p>
            </>
          ) : (
            <>
              <dl className="mt-2 grid gap-1 text-[15px]">
                {Object.entries(form.meta).map(([key, value]) => <div key={key}><dt className="inline font-semibold text-[#101D36]">{key}: </dt><dd className="inline"><Mark text={value} terms={terms} /></dd></div>)}
              </dl>
              <p className="mt-3 text-sm font-semibold text-slate-600">Campos del formulario</p>
              <ol className="mt-1 space-y-1">{form.items.map((item) => <li key={item} className="rounded-lg bg-[#F8F6F0] px-3 py-1.5 text-[15px]"><Mark text={item} terms={terms} /></li>)}</ol>
              {form.how && <p className="mt-3"><b>Cómo se maneja:</b> <Mark text={form.how} terms={terms} /></p>}
              {form.rule && <p className="mt-2"><b>Regla de uso:</b> <Mark text={form.rule} terms={terms} /></p>}
              <Link to="/formularios" className="mt-3 inline-flex min-h-11 items-center rounded-xl bg-[#101D36] px-4 text-[15px] font-semibold text-white">Llenar en línea</Link>
            </>
          )}
        </section>
      ))}
    </article>
  );
}

// ------------------------------------------------------------------ página
export default function ManualCapPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params, setParams] = useSearchParams();
  const [manual, setManual] = useState(null);
  const [error, setError] = useState('');
  const urlQuery = params.get('q') || '';
  const [query, setQuery] = useState(urlQuery);
  const chapterId = params.get('cap');
  const sectionId = params.get('sec');

  useEffect(() => {
    axios.get(`${API}/api/manual-cap`, getAuthHeaders())
      .then((response) => setManual(response.data))
      .catch((requestError) => setError(apiErrorMessage(requestError, 'No se pudo cargar el manual')));
  }, [API, getAuthHeaders]);

  // La búsqueda queda en la dirección (para volver a los resultados con «atrás»). Solo se copia de la
  // dirección al cuadro cuando cambió por navegación (atrás/adelante), no por lo que se está escribiendo.
  const pushed = useRef(urlQuery);
  useEffect(() => {
    if (urlQuery !== pushed.current) { pushed.current = urlQuery; setQuery(urlQuery); }
  }, [urlQuery]);
  useEffect(() => {
    if (query === urlQuery) return undefined;
    const timer = setTimeout(() => {
      const nextParams = new URLSearchParams();
      if (query.trim()) nextParams.set('q', query);
      pushed.current = query.trim() ? query : '';
      setParams(nextParams, { replace: Boolean(urlQuery) === Boolean(query.trim()) });
    }, 250);
    return () => clearTimeout(timer);
  }, [query, urlQuery, setParams]);

  const index = useMemo(() => (manual ? buildIndex(manual) : []), [manual]);
  const found = useMemo(() => (urlQuery.trim() && index.length ? search(index, urlQuery) : { terms: [], results: [] }), [index, urlQuery]);
  const highlightTerms = useMemo(() => (urlQuery.trim() ? parseQuery(urlQuery) : []), [urlQuery]);
  const chapters = useMemo(() => (manual ? manual.parts.flatMap((part) => part.chapters.map((chapter) => ({ chapter, part }))) : []), [manual]);

  const open = useCallback((nextChapterId, nextSectionId) => {
    const nextParams = new URLSearchParams();
    if (urlQuery.trim()) nextParams.set('q', urlQuery);
    nextParams.set('cap', nextChapterId);
    if (nextSectionId) nextParams.set('sec', nextSectionId);
    setParams(nextParams);
  }, [setParams, urlQuery]);
  const back = useCallback(() => {
    const nextParams = new URLSearchParams();
    if (urlQuery.trim()) nextParams.set('q', urlQuery);
    setParams(nextParams);
  }, [setParams, urlQuery]);

  const download = async (which) => {
    try {
      const response = await axios.get(`${API}/api/manual-cap/pdf/${which}`, { ...getAuthHeaders(), responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = which === 'manual' ? 'Manual del Modelo CAP.pdf' : 'Cuaderno integrado de formularios CAP.pdf';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (requestError) { toast.error(apiErrorMessage(requestError, 'No se pudo descargar el PDF')); }
  };

  const position = chapters.findIndex((item) => item.chapter.id === chapterId);
  const current = position >= 0 ? chapters[position] : null;
  useEffect(() => {
    if (current) saveLast({ chapterId: current.chapter.id, sectionId, title: `${chapterLabel(current.chapter)} · ${current.chapter.title}` });
  }, [current, sectionId]);

  const reading = Boolean(current) || chapterId === 'cuaderno';
  const backLabel = urlQuery.trim() ? 'Volver a los resultados' : 'Volver al índice';

  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-16" data-testid="manual-cap-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-5 text-white">
        <div className="mx-auto max-w-3xl">
          <p className="flex items-center gap-1.5 text-sm text-[#D4B871]"><BookMarked className="h-4 w-4" />Consolidación y Activación por Puertas</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Manual CAP</h1>
          {!reading && <p className="mt-1 text-[15px] text-white/80">Busca cualquier tema o recorre el manual por partes y capítulos.</p>}
          {!reading && <div className="mt-4"><SearchBox value={query} onChange={setQuery} /></div>}
        </div>
      </header>
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-4">
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!manual && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {manual && !reading && !urlQuery.trim() && (
          <>
            <div className="flex flex-wrap gap-2" aria-label="Temas frecuentes">
              {TOPICS.map((topic) => <button type="button" key={topic} onClick={() => setQuery(topic)} className="min-h-10 rounded-full border border-[#D9CFB4] bg-white px-4 text-[15px] font-semibold text-[#7A5F22]" data-testid={`manual-topic-${topic}`}>{topic}</button>)}
            </div>
            <TableOfContents manual={manual} onOpen={open} onDownload={download} />
          </>
        )}
        {manual && !reading && urlQuery.trim() && <Results query={urlQuery} found={found} onOpen={open} />}
        {manual && current && (
          <ChapterReader chapter={current.chapter} part={current.part} prev={chapters[position - 1]?.chapter} next={chapters[position + 1]?.chapter}
            sectionId={sectionId} terms={highlightTerms} onOpen={open} onBack={back} backLabel={backLabel} />
        )}
        {manual && chapterId === 'cuaderno' && manual.forms_notebook && (
          <NotebookReader notebook={manual.forms_notebook} sectionId={sectionId} terms={highlightTerms} onBack={back} backLabel={backLabel} />
        )}
      </main>
    </div>
  );
}
