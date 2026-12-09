import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import { Camera, ChevronRight, ClipboardCheck, GraduationCap, Loader2, PenLine, RotateCcw, Search, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { BandBadge, PendingBadge, SCALE_TEXT, SOURCE_LABEL, fmtDate } from '../components/exams/examUi';

function MyExams({ data }) {
  return (
    <div className="space-y-3" data-testid="exams-mine">
      {data.items.map((exam) => {
        const done = exam.online || exam.paper;
        const canTake = exam.settings.open && !exam.online;
        return (
          <div key={exam.exam_id} className="rounded-2xl bg-white p-4 shadow-sm" data-testid={`exam-${exam.exam_id}`}>
            <p className="text-xs font-semibold uppercase text-[#9A7A2F]">{exam.group} · {exam.code}</p>
            <h2 className="mt-0.5 text-[17px] font-bold text-[#101D36]">{exam.title}</h2>
            <p className="text-sm text-slate-600">{exam.questions} preguntas{exam.settings.due_date ? ` · fecha límite ${fmtDate(`${exam.settings.due_date}T12:00:00`)}` : ''}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {!done && <PendingBadge label="Por hacer" />}
              {['online', 'paper'].map((src) => exam[src] && (
                <Link key={src} to={`/examenes/resultado/${exam[src].result_id}`} className="inline-flex items-center gap-1.5 text-sm" data-testid={`exam-result-${src}`}>
                  <span className="text-slate-500">{SOURCE_LABEL[src]}:</span><BandBadge band={exam[src].band} pct={exam[src].pct} /><ChevronRight className="h-4 w-4 text-slate-400" />
                </Link>
              ))}
            </div>
            {canTake && <Link to={`/examenes/${exam.exam_id}/tomar`} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid={`exam-take-${exam.exam_id}`}><PenLine className="h-5 w-5" />Hacer el examen en línea</Link>}
            {!exam.settings.open && !exam.online && <p className="mt-2 text-sm text-slate-500">Todavía no está abierto en línea. Si lo hiciste en papel, la coordinación lo califica y aparece aquí.</p>}
          </div>
        );
      })}
      <p className="rounded-xl bg-white p-3 text-xs text-slate-500">Calificación: {SCALE_TEXT}. En línea cuenta el primer intento.</p>
    </div>
  );
}

const FILTERS = [['all', 'Todos'], ['pending', 'No lo han hecho'], ['reinforce', 'Necesitan reforzar'], ['passed', 'Aprobados']];

function ExamResults({ examId }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [due, setDue] = useState('');
  const [filter, setFilter] = useState('all');
  const [query, setQuery] = useState('');
  const load = useCallback(async () => {
    try { const res = await axios.get(`${API}/api/exams/${examId}/results`, getAuthHeaders()); setData(res.data); setDue(res.data.settings.due_date || ''); }
    catch (error) { toast.error(apiErrorMessage(error, 'No se pudieron cargar los resultados')); }
  }, [API, examId, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const saveSettings = async (open) => {
    try { await axios.put(`${API}/api/exams/${examId}/settings`, { open, due_date: due || null }, getAuthHeaders()); toast.success(open ? 'Examen abierto; se avisó a los integrantes' : 'Examen cerrado en línea'); load(); }
    catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar')); }
  };
  const reopen = async (person) => {
    if (!window.confirm(`¿Abrir otro intento en línea para ${person.name}? Su resultado en línea anterior deja de contar.`)) return;
    try { await axios.post(`${API}/api/exams/${examId}/reopen/${person.person_id}`, {}, getAuthHeaders()); toast.success('Puede volver a hacerlo'); load(); }
    catch (error) { toast.error(apiErrorMessage(error, 'No se pudo')); }
  };

  if (!data) return <div className="flex justify-center py-10"><Loader2 className="h-7 w-7 animate-spin text-[#9A7A2F]" /></div>;
  const s = data.summary;
  const fold = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const test = { all: () => true, pending: (p) => p.best_pct === null, reinforce: (p) => p.best_pct !== null && p.best_pct < 70, passed: (p) => p.best_pct !== null && p.best_pct >= 70 };
  const count = (key) => data.people.filter(test[key]).length;
  // De la mejor nota a la más baja (verdes primero); quienes no lo han hecho van al final.
  const shown = data.people.filter(test[filter]).filter((p) => !query.trim() || fold(p.name).includes(fold(query.trim())))
    .sort((a, b) => (b.best_pct ?? -1) - (a.best_pct ?? -1) || (a.name || '').localeCompare(b.name || ''));
  return (
    <div className="space-y-4" data-testid="exam-results">
      <div className="rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-[17px] font-bold text-[#101D36]">{data.exam.title}</h2>
        <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs text-slate-600 sm:grid-cols-4">
          <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-xl text-[#101D36]">{s.taken}/{s.audience}</b>lo hicieron</div>
          <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-xl text-[#101D36]">{s.average ?? '—'}{s.average !== null ? '%' : ''}</b>promedio</div>
          <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-xl text-[#101D36]">{s.passed}</b>aprobados</div>
          <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-xl text-[#101D36]">{s.reinforce}</b>necesitan reforzar</div>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2 border-t border-[#EEECE6] pt-3">
          <label className="text-sm">Fecha límite (opcional)<input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="mt-1 block min-h-11 rounded-xl border border-slate-300 px-3" /></label>
          <button type="button" onClick={() => saveSettings(true)} className="min-h-11 rounded-xl bg-[#101D36] px-4 text-sm font-semibold text-white">{data.settings.open ? 'Guardar y avisar' : 'Abrir en línea y avisar'}</button>
          {data.settings.open && <button type="button" onClick={() => saveSettings(false)} className="min-h-11 rounded-xl border border-slate-300 px-4 text-sm font-semibold">Cerrar en línea</button>}
        </div>
        <Link to={`/examenes/${data.exam.exam_id}/papel`} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#101D36] text-[15px] font-semibold text-[#101D36]" data-testid="exam-paper-open"><Camera className="h-5 w-5" />Corregir un examen en papel con foto</Link>
      </div>

      {data.hardest.length > 0 && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <h3 className="font-semibold text-amber-900">Lo que más se falla (para reforzar)</h3>
        <ul className="mt-1 space-y-1 text-sm text-amber-900">{data.hardest.map((h) => <li key={h.n}><b>{h.n}.</b> {h.text} <span className="text-xs">({h.misses} · Manual: {h.manual})</span></li>)}</ul>
      </div>}

      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([key, label]) => (
          <button key={key} type="button" onClick={() => setFilter(key)} className={`min-h-10 rounded-full px-3.5 text-sm font-semibold ${filter === key ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>
            {label} <span className="opacity-70">({count(key)})</span>
          </button>
        ))}
        <div className="relative ml-auto min-w-[12rem] flex-1 sm:flex-none">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar persona" className="min-h-10 w-full rounded-full border border-slate-300 bg-white pl-9 pr-3 text-sm" />
        </div>
      </div>

      {shown.length === 0 ? <p className="rounded-2xl bg-white p-4 text-sm text-slate-600">No hay personas en esta lista.</p> : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5" data-testid="exam-people-grid">
          {shown.map((p) => {
            const color = p.best_pct === null ? '#cbd5e1' : p.best_pct >= 80 ? '#0aac23' : p.best_pct >= 70 ? '#0b5cad' : '#fbb315';
            return (
              <div key={p.person_id} className="flex flex-col overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white shadow-sm" data-testid={`exam-person-${p.person_id}`}>
                <span className="h-1.5 w-full" style={{ background: color }} aria-hidden />
                <div className="flex flex-1 flex-col p-3">
                  <b className="line-clamp-2 min-h-[2.5rem] text-[14px] leading-tight text-[#101D36]">{p.name}</b>
                  <p className="mt-1 text-2xl font-extrabold text-[#101D36]">{p.best_pct === null ? '—' : `${p.best_pct}%`}</p>
                  <div className="mt-1">{p.best_pct === null ? <PendingBadge label="No lo ha hecho" /> : <BandBadge band={p.band} />}</div>
                  <div className="mt-1.5 flex flex-wrap gap-x-2 text-xs text-slate-600">
                    {['online', 'paper'].map((src) => p[src] && <Link key={src} to={`/examenes/resultado/${p[src].result_id}`} className="underline">{SOURCE_LABEL[src]}: {p[src].pct}%</Link>)}
                  </div>
                  <div className="mt-auto flex gap-1.5 pt-2">
                    <Link to={`/examenes/${data.exam.exam_id}/papel?persona=${p.person_id}&nombre=${encodeURIComponent(p.name)}`} title={p.paper ? 'Volver a corregir papel' : 'Corregir papel'} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs font-semibold"><Camera className="h-3.5 w-3.5" />Papel</Link>
                    {p.online && <button type="button" onClick={() => reopen(p)} title="Abrir otro intento en línea" className="inline-flex min-h-9 flex-1 items-center justify-center gap-1 rounded-lg border px-2 text-xs"><RotateCcw className="h-3.5 w-3.5" />Otro intento</button>}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function ExamenesPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(`${API}/api/exams`, getAuthHeaders()).then((res) => setData(res.data)).catch((e) => setError(apiErrorMessage(e, 'No se pudieron cargar los exámenes')));
  }, [API, getAuthHeaders]);
  const tab = params.get('tab') || 'mios';
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="exams-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white">
        <div className={`mx-auto max-w-2xl ${tab === 'resultados' ? 'lg:max-w-7xl' : 'lg:max-w-5xl'}`}>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><GraduationCap className="h-4 w-4" />Formación</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Exámenes</h1>
          <p className="mt-1 text-sm text-white/70">Hazlos en línea y se califican solos. Los de papel los corrige la coordinación con una foto.</p>
        </div>
      </header>
      <main className={`mx-auto max-w-2xl ${tab === 'resultados' ? 'sm:max-w-none lg:max-w-7xl' : 'lg:max-w-5xl'} space-y-4 px-4 py-4`}>
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {data?.is_manager && <div className="grid grid-cols-2 gap-1 rounded-2xl bg-white p-1 shadow-sm" role="tablist">
          {[['mios', 'Mis exámenes', GraduationCap], ['resultados', 'Resultados', ClipboardCheck]].map(([key, label, Icon]) => <button type="button" role="tab" key={key} aria-selected={tab === key} onClick={() => setParams({ tab: key })} className={`flex min-h-11 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold ${tab === key ? 'bg-[#101D36] text-white' : 'text-slate-600'}`}><Icon className="h-4 w-4" />{label}</button>)}
        </div>}
        {data && tab === 'mios' && <MyExams data={data} />}
        {data?.is_manager && tab === 'resultados' && data.items.map((exam) => <ExamResults key={exam.exam_id} examId={exam.exam_id} />)}
      </main>
    </div>
  );
}
