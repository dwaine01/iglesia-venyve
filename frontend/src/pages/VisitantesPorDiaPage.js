import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertOctagon, ArrowLeft, CalendarDays, Check, CheckCircle2, HandHeart, Loader2, Phone, Search, TriangleAlert, UserCheck, Users } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { AssignVisitorPanel } from '../components/front-groups/AssignVisitorPanel';
import { DuplicateRequests, DuplicateVisitorButton } from '../components/front-groups/DuplicateVisitor';
import { apiErrorMessage } from '../lib/apiErrors';

// Estado con ícono y texto (nunca solo color).
const COLOR = {
  green: { label: 'En seguimiento', icon: CheckCircle2, cls: 'bg-[#e8f8eb] text-[#067a19]', border: 'border-[#0aac23]' },
  yellow: { label: 'Atención', icon: TriangleAlert, cls: 'bg-[#fff6dd] text-[#8a5a00]', border: 'border-[#fbb315]' },
  red: { label: 'Sin seguimiento', icon: AlertOctagon, cls: 'bg-[#fdecec] text-[#b42324]', border: 'border-[#dc3c3d]' },
};
const STEPS = [['called', 'Llamada'], ['mcd', 'MCD'], ['npt', 'NPT'], ['welcome_party', 'Fiesta']];

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lastWeekday = (weekday, weeksBack = 0) => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() - weekday + 7) % 7) - 7 * weeksBack); return iso(d); };
const fmtDay = (v) => (v ? new Date(`${v}T12:00:00`).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }) : '');

function Badge({ color, text }) {
  const c = COLOR[color]; const Icon = c.icon;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${c.cls}`}><Icon className="h-3 w-3" />{text || c.label}</span>;
}

function VisitorTile({ v, onChanged }) {
  const c = COLOR[v.color];
  return (
    <Link to={`/visitantes-por-dia/${v.registration_id}`} className={`block rounded-xl border-l-4 bg-white p-3 shadow-sm transition hover:shadow-md ${c.border}`} data-testid={`visitor-tile-${v.registration_id}`}>
      <p className="truncate text-[15px] font-bold text-[#101D36]">{v.name || 'Sin nombre'}</p>
      <div className="mt-1"><Badge color={v.color} /></div>
      <p className="mt-1 line-clamp-2 text-xs text-slate-600">{v.reason}</p>
      <p className="mt-1 truncate text-xs text-slate-700"><UserCheck className="mr-0.5 inline h-3.5 w-3.5" />{v.mentor_name || 'Sin mentor'}</p>
      {v.asked?.length > 0 && <p className="mt-1 line-clamp-2 text-[11px] text-[#7A5F22]">Pidió: {v.asked.join(' · ')}</p>}
      <div className="mt-1.5 flex items-center gap-1" aria-label="Pasos del seguimiento">
        {STEPS.map(([k, label]) => <span key={k} title={label} className={`flex h-5 min-w-5 items-center justify-center rounded px-1 text-[10px] font-bold ${v.steps[k] ? 'bg-[#101D36] text-white' : 'bg-[#EEECE6] text-slate-500'}`}>{v.steps[k] ? <Check className="h-3 w-3" /> : label[0]}</span>)}
        {v.prayer && <HandHeart className="ml-auto h-4 w-4 text-[#9A7A2F]" aria-label="Pidió oración" />}
      </div>
      {!v.mentor_name && <AssignVisitorPanel registrationId={v.registration_id} onDone={onChanged} compact />}
    </Link>
  );
}

export default function VisitantesPorDiaPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const from = params.get('desde') || '';
  const to = params.get('hasta') || '';
  const noMentor = params.get('sin_mentor') === '1';
  const search = params.get('buscar') || '';
  const estado = params.get('estado') || '';
  const grupo = params.get('grupo') || '';
  const mentor = params.get('mentor') || '';
  const pidio = params.get('pidio') || '';
  const filtering = Boolean(estado || grupo || mentor || pidio);
  const setFilter = (patch) => {
    const next = { ...(estado ? { estado } : {}), ...(grupo ? { grupo } : {}), ...(mentor ? { mentor } : {}), ...(pidio ? { pidio } : {}), ...patch };
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    setTyped(''); setParams(next);
  };
  const [typed, setTyped] = useState(search);
  useEffect(() => {
    const t = setTimeout(() => {
      const q = typed.trim();
      if (q === search) return;
      setParams(q.length >= 2 ? { buscar: q } : {});
    }, 450);
    return () => clearTimeout(t);
  }, [typed]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    setData(null);
    try { setData((await axios.get(`${API}/api/front-group-health/by-day`, { ...getAuthHeaders(), params: filtering ? { ...(estado ? { estado } : {}), ...(grupo ? { group_id: grupo } : {}), ...(mentor ? { mentor_id: mentor } : {}), ...(pidio ? { pidio } : {}) } : search ? { q: search } : noMentor ? { without_mentor: true } : from ? { date_from: from, date_to: to || from } : {} })).data); setError(''); }
    catch (e) { setError(apiErrorMessage(e, 'No se pudieron cargar los visitantes')); }
  }, [API, getAuthHeaders, from, to, noMentor, search, filtering, estado, grupo, mentor, pidio]);
  useEffect(() => { load(); }, [load]);

  const quick = useMemo(() => [
    ['Este domingo', lastWeekday(0)], ['Domingo pasado', lastWeekday(0, 1)], ['Este miércoles', lastWeekday(3)], ['Miércoles pasado', lastWeekday(3, 1)],
  ], []);
  const byDay = useMemo(() => {
    const map = new Map();
    (data?.items || []).forEach((v) => { const k = v.service?.date || 'sin fecha'; if (!map.has(k)) map.set(k, []); map.get(k).push(v); });
    return [...map.entries()];
  }, [data]);
  const pick = (d1, d2) => setTyped('') || setParams(d1 ? { desde: d1, ...(d2 && d2 !== d1 ? { hasta: d2 } : {}) } : {});
  const c = data?.counts;

  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="visitors-by-day-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white lg:px-8">
        <div className="mx-auto max-w-2xl lg:max-w-6xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><CalendarDays className="h-4 w-4" />Visitas</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">{filtering ? 'Visitas por estado' : search ? 'Buscar visitante' : noMentor ? 'Visitas sin mentor' : 'Visitantes por día'}</h1>
          <p className="mt-1 text-sm text-white/70">Quién nos visitó, quién le da seguimiento y cómo va cada uno.</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-4 lg:max-w-6xl lg:px-8">
        <div className="relative" data-testid="visitors-search">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Buscar por nombre, sin importar el día en que vino"
            className="min-h-12 w-full rounded-2xl border border-slate-300 bg-white pl-10 pr-3 text-[16px] shadow-sm" aria-label="Buscar visitante por nombre" />
        </div>
        {data?.states && <div className="space-y-2 rounded-2xl bg-white p-3 shadow-sm" data-testid="visitors-states">
          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">{data.states.map((st) => {
            const tone = { sin_asignar: 'text-[#b42324]', grupo: 'text-[#8a5a00]', sin_contacto: 'text-[#b42324]', seguimiento: 'text-[#067a19]', pausa: 'text-slate-500' }[st.key];
            const on = estado === st.key;
            return <button type="button" key={st.key} onClick={() => setFilter({ estado: on ? '' : st.key })} data-testid={`visitors-state-${st.key}`}
              className={`min-h-14 rounded-xl border px-2 text-left ${on ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-slate-200 bg-[#F8F6F0]'}`}>
              <b className={`block text-xl ${on ? 'text-white' : tone}`}>{st.count}</b><span className="text-xs font-semibold leading-tight">{st.label}</span></button>;
          })}</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <select value={grupo} onChange={(e) => setFilter({ grupo: e.target.value })} className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm" aria-label="Filtrar por grupo frontal">
              <option value="">Todos los grupos frontales</option>{(data.group_options || []).map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>
            <select value={mentor} onChange={(e) => setFilter({ mentor: e.target.value })} className="min-h-11 rounded-xl border border-slate-300 px-3 text-sm" aria-label="Filtrar por mentor">
              <option value="">Todos los mentores</option>{(data.mentor_options || []).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
          </div>
          {(data.asked_options || []).length > 0 && <div>
            <p className="mb-1 text-xs font-semibold text-slate-600">Lo que pidieron en la tableta</p>
            <div className="flex flex-wrap gap-1.5">{data.asked_options.map((a) => <button type="button" key={a.key} onClick={() => setFilter({ pidio: pidio === a.key ? '' : a.key })}
              className={`min-h-9 rounded-full px-3 text-xs font-semibold ${pidio === a.key ? 'bg-[#101D36] text-white' : a.key === 'no_seguimiento' ? 'bg-[#fdecec] text-[#7f1d1d]' : 'bg-[#F8F6F0] text-slate-700'}`}>{a.label} · {a.count}</button>)}</div>
          </div>}
          {filtering && <button type="button" onClick={() => setParams({})} className="text-sm font-semibold text-[#9A7A2F] underline">Quitar filtros</button>}
          <p className="text-xs text-slate-500">Cuentan las visitas de los últimos 6 meses. «Sin contacto» es con mentor pero sin llamada en 7 días.</p>
        </div>}
        {search && data && <p className="text-sm text-slate-600">{data.items?.length ? `${data.items.length} ${data.items.length === 1 ? 'visita encontrada' : 'visitas encontradas'} con «${search}». Toca la persona para asignarla.` : `No encontré ninguna visita con «${search}».`}</p>}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          <button type="button" onClick={() => { setTyped(''); setParams({ sin_mentor: '1' }); }} className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${noMentor ? 'bg-[#b42324] text-white' : 'bg-white text-[#b42324] shadow-sm'}`} data-testid="visitors-no-mentor">Sin mentor</button>
          {quick.map(([label, d]) => <button type="button" key={label} onClick={() => pick(d)} className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${!noMentor && from === d && !to ? 'bg-[#101D36] text-white' : 'bg-white text-slate-700 shadow-sm'}`}>{label}</button>)}
        </div>
        <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-white p-3 shadow-sm">
          <label className="text-sm">Desde<input type="date" value={from} onChange={(e) => pick(e.target.value, to)} className="mt-1 block min-h-11 rounded-xl border border-slate-300 px-3" /></label>
          <label className="text-sm">Hasta<input type="date" value={to} min={from || undefined} onChange={(e) => pick(from || e.target.value, e.target.value)} className="mt-1 block min-h-11 rounded-xl border border-slate-300 px-3" /></label>
          {data?.services?.length > 0 && <div className="flex flex-wrap gap-1.5">{data.services.slice(0, 6).map((s) => <button type="button" key={s.date} onClick={() => pick(s.date)} className="min-h-9 rounded-full bg-[#F8F6F0] px-3 text-xs font-semibold text-slate-700">{new Date(`${s.date}T12:00:00`).toLocaleDateString('es', { weekday: 'short', day: 'numeric', month: 'short' })} · {s.count}</button>)}</div>}
        </div>
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {c && <section className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="visitors-day-counts">
          <div className="rounded-2xl bg-white p-3 shadow-sm"><Users className="h-4 w-4 text-[#9A7A2F]" /><b className="block text-3xl text-[#101D36]">{c.total}</b><span className="text-xs text-slate-600">visitantes nuevos</span></div>
          <div className="rounded-2xl bg-white p-3 shadow-sm"><CheckCircle2 className="h-4 w-4 text-[#067a19]" /><b className="block text-3xl text-[#101D36]">{c.green}</b><span className="text-xs text-slate-600">en seguimiento</span></div>
          <div className="rounded-2xl bg-white p-3 shadow-sm"><TriangleAlert className="h-4 w-4 text-[#8a5a00]" /><b className="block text-3xl text-[#101D36]">{c.yellow}</b><span className="text-xs text-slate-600">en atención</span></div>
          <div className="rounded-2xl bg-white p-3 shadow-sm"><AlertOctagon className="h-4 w-4 text-[#b42324]" /><b className="block text-3xl text-[#101D36]">{c.red}</b><span className="text-xs text-slate-600">sin seguimiento</span></div>
        </section>}
        <DuplicateRequests onChanged={load} />
        {noMentor && <p className="rounded-xl bg-[#fdecec] p-3 text-sm text-[#7f1d1d]">Todas las visitas de los últimos 60 días que todavía no tienen mentor. Se reparten desde Mi inicio del líder del grupo de turno o desde la Puerta 2.</p>}
        {data && !data.items.length && <p className="rounded-2xl bg-white p-4 text-slate-600">{noMentor ? 'Todas las visitas tienen mentor.' : `No hubo visitantes registrados ${from ? `el ${fmtDay(from)}` : 'todavía'}.`}</p>}
        {byDay.map(([day, list]) => (
          <section key={day} className="space-y-2">
            <h2 className="text-[16px] font-bold capitalize text-[#101D36]">{fmtDay(day)} · {list.length} {list.length === 1 ? 'visitante' : 'visitantes'}</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{list.map((v) => <VisitorTile key={v.registration_id} v={v} onChanged={load} />)}</div>
          </section>
        ))}
        <p className="text-xs text-slate-500">Verde: contactado en los últimos 7 días o ya en la Fiesta. Amarillo: recién asignado sin llamar (hasta 3 días), sin repartir (hasta 2 días) o 8 a 14 días sin contacto. Rojo: más tiempo sin seguimiento. MCD: Mi Conexión con Dios · NPT: Nací Para Triunfar.</p>
      </main>
    </div>
  );
}

export function VisitanteDetallePage() {
  const { registrationId } = useParams();
  const { API, getAuthHeaders } = useAuth();
  const [v, setV] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => {
    axios.get(`${API}/api/front-group-health/visitor/${registrationId}`, getAuthHeaders()).then((r) => setV(r.data)).catch((e) => setError(apiErrorMessage(e, 'No se pudo abrir el visitante')));
  }, [API, getAuthHeaders, registrationId]);
  useEffect(() => { reload(); }, [reload]);
  if (error) return <div className="mx-auto max-w-2xl p-4"><div className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div></div>;
  if (!v) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;
  const when = (x) => (x ? new Date(x).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="visitor-detail-page">
      <main className="mx-auto max-w-2xl space-y-3 px-4 py-4 lg:max-w-4xl">
        <button type="button" onClick={() => window.history.back()} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600"><ArrowLeft className="h-4 w-4" />Visitantes</button>
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h1 className="text-2xl font-bold text-[#101D36]">{v.name}</h1>
          <p className="text-sm text-slate-600">Visitó el {fmtDay(v.service?.date)}{v.first_visit ? ' · primera vez' : ''}{v.invited_by ? ` · lo invitó ${v.invited_by}` : ''}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2"><Badge color={v.color} /><span className="text-sm text-slate-700">{v.reason}</span></div>
          {v.phone && <a href={`tel:${v.phone}`} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#101D36] px-4 font-semibold text-white"><Phone className="h-4 w-4" />{v.phone}</a>}
        </section>
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="font-bold text-[#101D36]">Quién lo atiende</h2>
          <p className="mt-1 text-[15px]">{v.assigned_name ? <><b>{v.assigned_name}</b>{v.assigned_at ? ` · desde ${when(v.assigned_at)}` : ''}</> : 'Todavía nadie (sin repartir)'}</p>
          {v.group_name && <p className="text-sm text-slate-600">Grupo frontal de turno: {v.group_name}</p>}
          {v.assigned_name && <p className="mt-2 text-xs text-slate-500">Si con {v.assigned_name.split(' ')[0]} no se logró el contacto, la Puerta 2 puede cambiarlo.</p>}
          <AssignVisitorPanel registrationId={registrationId} onDone={reload} assignedName={v.assigned_name || null} />
          <DuplicateVisitorButton registrationId={registrationId} serviceDate={v.service?.date} name={v.name} onDone={(d) => (d?.done ? window.history.back() : reload())} />
          <p className="text-sm text-slate-600">Estado: {v.status_label}{v.stage?.label ? ` · ${v.stage.label}` : ''}</p>
          <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">{v.steps.map((s) => <div key={s.key} className={`rounded-lg p-2 text-xs ${s.done ? 'bg-[#e8f8eb] text-[#067a19]' : 'bg-[#F8F6F0] text-slate-500'}`}><b className="block">{s.done ? '✓ ' : ''}{s.label}</b>{s.done && <span>{when(s.done_at)}{s.done_by ? ` · ${s.done_by}` : ''}</span>}</div>)}</div>
        </section>
        {(v.requests?.length > 0 || v.prayer_request) && <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-1 font-bold text-[#101D36]"><HandHeart className="h-5 w-5 text-[#9A7A2F]" />Lo que pidió</h2>
          {v.requests?.length > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{v.requests.map((r) => <span key={r} className="rounded-full bg-[#F8F6F0] px-2.5 py-1 text-sm">{r}</span>)}</div>}
          {v.prayer_request && <p className="mt-2 whitespace-pre-line rounded-lg bg-[#FFFDF7] p-3 text-[15px]">«{v.prayer_request}»</p>}
          {v.counseling_note && <p className="mt-2 text-sm"><b>Consejería:</b> {v.counseling_note}</p>}
          {v.needs_note && <p className="mt-1 text-sm"><b>Necesidades:</b> {v.needs_note}</p>}
        </section>}
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="font-bold text-[#101D36]">Llamadas e intentos ({v.attempts?.length || 0})</h2>
          {v.attempts?.length ? <ul className="mt-1 divide-y text-sm">{[...v.attempts].reverse().map((a, i) => <li key={i} className="py-1.5"><b>{a.kind_label || a.kind}</b> · {a.outcome_label || a.outcome} <span className="text-xs text-slate-500">{when(a.at)}{a.by_name ? ` · ${a.by_name}` : ''}</span>{a.note && <span className="block text-slate-600">{a.note}</span>}</li>)}</ul> : <p className="mt-1 text-sm text-slate-500">Todavía no hay llamadas registradas.</p>}
        </section>
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="font-bold text-[#101D36]">Reportes del mentor ({v.reports?.length || 0})</h2>
          {v.reports?.length ? <ul className="mt-1 divide-y text-sm">{v.reports.map((r, i) => <li key={i} className="py-1.5"><b>{r.label || r.outcome}</b> <span className="text-xs text-slate-500">{when(r.at)}{r.by_name ? ` · ${r.by_name}` : ''}</span>{r.note && <span className="block text-slate-600">{r.note}</span>}</li>)}</ul> : <p className="mt-1 text-sm text-slate-500">Sin reportes todavía.</p>}
        </section>
        {v.person_id && <Link to={`/personas/${v.person_id}`} className="block rounded-2xl bg-white p-4 text-center font-semibold text-[#0879BE] shadow-sm">Abrir su Perfil 360</Link>}
      </main>
    </div>
  );
}
