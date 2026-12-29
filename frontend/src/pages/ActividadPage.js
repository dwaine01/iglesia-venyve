import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Activity, ChevronDown, ChevronRight, Clock, Loader2, LogIn, Search, UserX, Users } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

/* Quién usa la plataforma (solo la pastora): quién entra, cuánto tiempo y en qué secciones. */
const PERIODS = [[1, 'Hoy'], [7, '7 días'], [30, '30 días'], [90, '90 días']];
const DAYS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

const fmtMin = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);
function ago(iso) {
  if (!iso) return 'Nunca ha entrado';
  const d = new Date(iso); const mins = Math.round((Date.now() - d) / 60000);
  if (mins < 5) return 'Ahora mismo';
  if (mins < 60) return `Hace ${mins} min`;
  const h = Math.round(mins / 60);
  if (h < 24) return `Hace ${h} h`;
  const days = Math.round(h / 24);
  return days === 1 ? 'Ayer' : `Hace ${days} días`;
}
function hora(isoStr, withSec = false) {
  if (!isoStr) return '';
  const d = new Date(isoStr); const h = d.getHours(); const m = String(d.getMinutes()).padStart(2, '0'); const sec = String(d.getSeconds()).padStart(2, '0');
  const h12 = h % 12 === 0 ? 12 : h % 12;
  const part = h < 12 ? 'de la mañana' : h < 19 ? 'de la tarde' : 'de la noche';
  return `${h12}:${m}${withSec ? `:${sec}` : ''} ${part}`;
}
const clock = (iso) => hora(iso);
const dateLabel = (iso) => (iso ? new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
function HistoryLine({ h }) {
  if (!h) return null;
  if (!h.activated) return <span className="block text-xs font-semibold text-[#b42324]">Nunca activó su cuenta (sigue con la clave temporal)</span>;
  return <span className="block text-xs text-slate-500">{h.first_entry ? `Primera entrada: ${dateLabel(h.first_entry)}` : 'Cuenta activada'}{h.last_action ? ` · Última acción registrada: ${dateLabel(h.last_action)}` : ''}</span>;
}
const dayLabel = (s) => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); return `${DAYS[dt.getDay()]} ${d}`; };

function Tile({ icon: Icon, label, value, tone = '#101D36' }) {
  return <div className="rounded-2xl border border-[#E8E5DE] bg-white p-4">
    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500"><Icon className="h-4 w-4" style={{ color: tone }} />{label}</div>
    <p className="mt-1 text-3xl font-bold" style={{ color: tone }}>{value}</p>
  </div>;
}

function DayBars({ series }) {
  const max = Math.max(1, ...series.map((s) => s.people));
  return <div className="rounded-2xl border border-[#E8E5DE] bg-white p-4">
    <p className="mb-3 text-sm font-semibold text-[#101D36]">Personas que entraron cada día</p>
    <div className="flex h-36 items-end gap-1">
      {series.map((s) => <div key={s.day} className="group flex flex-1 flex-col items-center justify-end" title={`${dayLabel(s.day)}: ${s.people} personas · ${fmtMin(s.minutes)}`}>
        <span className="mb-1 text-[10px] font-semibold text-slate-600">{s.people || ''}</span>
        <div className="w-full rounded-t-md bg-[#C8A951]" style={{ height: `${(s.people / max) * 100}%`, minHeight: s.people ? 4 : 0 }} />
      </div>)}
    </div>
    {series.length <= 31 && <div className="mt-1 flex gap-1">{series.map((s) => <span key={s.day} className="flex-1 truncate text-center text-[9px] text-slate-400">{series.length > 14 ? s.day.slice(8) : dayLabel(s.day)}</span>)}</div>}
  </div>;
}

const RATE = { bueno: ['#067a19', '#e7f7ea'], parcial: ['#8a5a00', '#fff4d6'], bajo: ['#b42324', '#fdeaea'], sin_datos: ['#3d4a63', '#eef1f6'] };
function RatingBadge({ r }) {
  if (!r) return null;
  const [fg, bg] = RATE[r.nivel] || RATE.sin_datos;
  return <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ color: fg, background: bg }}>{r.texto}</span>;
}
const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
/* «lunes 21 de diciembre» */
const longDay = (s) => { const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); return `${WEEKDAYS[dt.getDay()]} ${d} de ${MONTHS[m - 1]}`; };
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const veces = (n) => `${n} ${n === 1 ? 'vez' : 'veces'}`;
const daySecs = (d) => (d.sessions?.length ? d.sessions.reduce((a, x) => a + (x.seconds || 0), 0) : (d.minutes || 0) * 60);

/* Arriba de todo, en palabras: qué días entró, cuántas veces, a qué hora y cuánto duró cada vez. */
function PeriodStory({ items, range }) {
  const days = [...items].filter((d) => d.sessions?.length || d.visits).sort((a, b) => a.day.localeCompare(b.day));
  if (!days.length) return null;
  const total = days.reduce((a, d) => a + daySecs(d), 0);
  const visits = days.reduce((a, d) => a + (d.sessions?.length || d.visits || 0), 0);
  const when = range === 'week' ? 'Esta semana' : range === 'last' ? 'La semana pasada' : range === 'day' ? 'Ese día' : range === 'all' ? 'Desde que tiene acceso' : 'En los últimos 30 días';
  const names = days.map((d) => WEEKDAYS[new Date(`${d.day}T12:00`).getDay()]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : names[0];
  return <div className="rounded-xl border-2 border-[#E9C77B] bg-white p-3 text-[14px] leading-relaxed text-slate-700" data-testid="activity-period-story">
    <p className="text-[15px] text-[#101D36]"><b>{when}</b> entró <b>{days.length} {days.length === 1 ? 'día' : 'días'}</b>{days.length <= 7 && range !== 'day' ? <> (el {list})</> : ''}, <b>{veces(visits)}</b> en total, y estuvo <b>{dur(total)}</b>.</p>
    {days.length <= 14 && <ul className="mt-2 space-y-1.5">{days.map((d) => {
      const ss = [...(d.sessions || [])].sort((a, b) => String(a.start).localeCompare(String(b.start)));
      return <li key={d.day}><b className="text-[#101D36]">{cap(longDay(d.day))}:</b> {ss.length
        ? <>entró {veces(ss.length)} — {ss.map((x) => `a las ${clock(x.start)} (${dur(x.seconds)})`).join(', ')}. {ss.length > 1 ? <>Total del día: <b>{dur(daySecs(d))}</b>.</> : ''}</>
        : <>de {clock(d.first_seen)} a {clock(d.last_seen)}, {fmtMin(d.minutes)}.</>}</li>;
    })}</ul>}
  </div>;
}

/* Un día: cerrado muestra el resumen; al tocarlo se ven las entradas una por una. */
function DayCard({ d, startOpen }) {
  const [open, setOpen] = useState(startOpen);
  const ss = [...(d.sessions || [])].sort((a, b) => String(a.start).localeCompare(String(b.start)));
  const n = ss.length || d.visits || 0;
  return <div className="rounded-xl border border-[#E8E5DE] bg-white text-sm">
    <button type="button" onClick={() => setOpen(!open)} className="flex min-h-14 w-full items-center justify-between gap-2 px-3 py-2 text-left">
      <span><span className="block font-bold text-[#101D36]">{cap(longDay(d.day))}</span>
        <span className="block text-[13px] text-slate-600">Entró <b>{veces(n)}</b> · <b>{dur(daySecs(d))}</b> en total{d.actions ? <> · <span className="font-semibold text-[#067a19]">guardó {d.actions}</span></> : ''}</span></span>
      <span className="shrink-0 text-xs font-semibold text-[#7A5F22]">{open ? 'cerrar ▲' : 'ver el día ▼'}</span>
    </button>
    {open && <div className="space-y-2 border-t border-slate-100 px-3 pb-3 pt-2">
      {d.minutes ? <p className="text-[13px] text-slate-700">Trabajó <b className="text-[#067a19]">{fmtMin(Math.max(0, d.minutes - (d.idle_minutes || 0)))}</b>{d.idle_minutes ? <>, sin tocar <b className="text-[#b42324]">{fmtMin(d.idle_minutes)}</b></> : ''}. {d.actions ? <>Guardó <b>{d.actions}</b> {d.actions === 1 ? 'cosa' : 'cosas'}.</> : 'No guardó nada.'}{d.short_visits ? <span className="text-slate-500"> (Además abrió {veces(d.short_visits)} por unos segundos.)</span> : ''}</p> : null}
      {d.rating && d.rating.nivel !== 'sin_datos' && <RatingBadge r={d.rating} />}
      {ss.length > 0 ? <ol className="space-y-1.5">{ss.map((x, i) => <SessionCard key={i} n={i + 1} x={x} />)}</ol> : <p className="text-xs text-slate-500">De {clock(d.first_seen)} a {clock(d.last_seen)}</p>}
    </div>}
  </div>;
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function weekRange(offset = 0) {
  const t = new Date(); t.setHours(0, 0, 0, 0);
  const monday = new Date(t); monday.setDate(t.getDate() - ((t.getDay() + 6) % 7) - offset * 7);
  const sunday = new Date(monday); sunday.setDate(monday.getDate() + 6);
  return [iso(monday), iso(offset === 0 ? t : sunday)];
}
function dur(sec) {
  if (sec < 60) { const n = Math.max(sec, 1); return `${n} ${n === 1 ? 'segundo' : 'segundos'}`; }
  const mins = Math.round(sec / 60);
  if (mins < 60) return `${mins} ${mins === 1 ? 'minuto' : 'minutos'}`;
  const h = Math.floor(mins / 60); const m = mins % 60;
  return `${h} ${h === 1 ? 'hora' : 'horas'}${m ? ` y ${m} ${m === 1 ? 'minuto' : 'minutos'}` : ''}`;
}

/* Lo que hizo, agrupado por hora: «8 de la noche: Formularios 25 min, Consolidación 10 min · guardó 2». */
function byHour(x) {
  const hours = new Map();
  const key = (iso) => { const d = new Date(iso); return d.getHours(); };
  (x.route || []).forEach((r) => {
    if (!r.at) return;
    const h = key(r.at);
    const e = hours.get(h) || { h, places: new Map(), saved: [] };
    e.places.set(r.section, (e.places.get(r.section) || 0) + (r.seconds || 0));
    hours.set(h, e);
  });
  (x.actions || []).forEach((a) => {
    if (!a.at) return;
    const h = key(a.at);
    const e = hours.get(h) || { h, places: new Map(), saved: [] };
    e.saved.push(a.label);
    hours.set(h, e);
  });
  return [...hours.values()].sort((m, n) => m.h - n.h);
}
const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? 'de la mañana' : h < 19 ? 'de la tarde' : 'de la noche'}`;

function SessionCard({ n, x }) {
  const [open, setOpen] = useState(false);
  const [onlySaved, setOnlySaved] = useState(true);
  const idlePct = x.minutes ? Math.round((x.idle_minutes / x.minutes) * 100) : 0;
  const lazy = x.detailed && x.minutes >= 5 && idlePct >= 70 && !x.actions.length;
  const dot = x.rating?.nivel === 'bueno' ? 'bg-[#0aac23]' : x.rating?.nivel === 'parcial' ? 'bg-[#fbb315]' : x.rating?.nivel === 'bajo' ? 'bg-[#dc3c3d]' : 'bg-slate-300';
  return <li className={`rounded-xl border text-xs ${lazy ? 'border-red-200 bg-red-50/60' : 'border-[#E8E5DE] bg-[#FFFDF8]'}`}>
    {/* Una sola línea: hora, cuánto duró y si trabajó. Se toca para ver más. */}
    <button type="button" onClick={() => setOpen(!open)} className="flex min-h-12 w-full items-center gap-2 px-3 py-2 text-left">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot}`} />
      <span className="min-w-0 flex-1 text-[13px] text-slate-700"><b className="text-[#101D36]">{n}.</b> De {clock(x.start)} a {clock(x.end)} · <b>{dur(x.seconds)}</b>{x.device ? <span className="text-slate-500"> · {x.device.startsWith('Celular') ? '📱' : x.device === 'Tableta' ? '📱' : '💻'} {x.device}</span> : ''}{x.detailed ? <> · {x.actions.length ? <span className="font-semibold text-[#067a19]">guardó {x.actions.length}</span> : <span className="text-[#b42324]">no guardó nada</span>}</> : ''}</span>
      <span className="shrink-0 text-[11px] font-semibold text-[#7A5F22]">{open ? '▲' : 'ver ▼'}</span>
    </button>
    {open && <div className="space-y-2 border-t border-slate-100 px-3 pb-3 pt-2">
      <p className="text-[13px] text-slate-700">Entró a las <b>{clock(x.start)}</b> y salió a las <b>{clock(x.end)}</b>. Duró <b>{dur(x.seconds)}</b>.{x.detailed ? <> Trabajando <b className="text-[#067a19]">{fmtMin(x.active_minutes)}</b>, sin tocar <b className="text-[#b42324]">{fmtMin(x.idle_minutes)}</b>.</> : ''}</p>
      {x.rating && <RatingBadge r={x.rating} />}
      {x.detailed && <div className="flex gap-1.5">
        <button type="button" onClick={() => setOnlySaved(true)} className={`min-h-9 rounded-full px-3 font-semibold ${onlySaved ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Solo lo que guardó</button>
        <button type="button" onClick={() => setOnlySaved(false)} className={`min-h-9 rounded-full px-3 font-semibold ${!onlySaved ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Por hora</button>
      </div>}
      {x.detailed && onlySaved && (x.actions.length
        ? <ul className="space-y-0.5">{x.actions.map((a, i) => <li key={i}><span className="text-slate-500">{clock(a.at)}</span> · <span className="font-semibold text-[#067a19]">{a.label}</span></li>)}</ul>
        : <p className="text-slate-500">No guardó, envió ni cambió nada en esta entrada.</p>)}
      {x.detailed && !onlySaved && <ul className="space-y-1.5">{byHour(x).map((h) => <li key={h.h} className="rounded-lg bg-white p-2">
        <p className="font-semibold text-[#101D36]">{hourLabel(h.h)}</p>
        <p className="text-slate-700">{[...h.places.entries()].map(([name, sec]) => `${name}${sec ? ` (${dur(sec)})` : ''}`).join(' · ') || '—'}</p>
        {h.saved.length > 0 && <p className="font-semibold text-[#067a19]">Guardó: {h.saved.join(', ')}</p>}
      </li>)}{!byHour(x).length && <li className="text-slate-500">Sin recorrido registrado.</li>}</ul>}
      {!x.detailed && <p className="text-slate-500">Secciones: {x.sections.join(' → ')}</p>}
    </div>}
  </li>;
}

function PersonRow({ p, open, onToggle }) {
  const { API, getAuthHeaders } = useAuth();
  const [range, setRange] = useState('week');
  const [day, setDay] = useState(iso(new Date()));
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    if (!open) return;
    const [start, end] = range === 'week' ? weekRange(0) : range === 'last' ? weekRange(1) : range === 'day' ? [day, day] : range === 'all' ? ['todo', iso(new Date())] : [iso(new Date(Date.now() - 29 * 86400000)), iso(new Date())];
    setDetail(null);
    axios.get(`${API}/api/activity/user/${p.user_id}`, { ...getAuthHeaders(), params: { start, end } }).then((r) => setDetail(r.data)).catch(() => setDetail({ items: [], totals: { days: 0, visits: 0, minutes: 0 } }));
  }, [open, range, day, API, getAuthHeaders, p.user_id]);
  const chip = (key, label) => <button type="button" onClick={() => setRange(key)} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${range === key ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{label}</button>;
  return <li className="border-b border-slate-100 last:border-0">
    <button type="button" onClick={onToggle} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left active:bg-slate-50">
      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${p.online ? 'bg-[#0aac23]' : 'bg-slate-300'}`} title={p.online ? 'En línea ahora' : 'No está en la aplicación ahora'} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold text-[#101D36]">{p.name}</span>
        <span className="block truncate text-xs text-slate-500">{p.role} · {p.online ? <b className="text-[#067a19]">en línea ahora</b> : `última vez ${ago(p.last_seen).toLowerCase()}`} · {p.top_sections.map((s) => s.name).slice(0, 2).join(', ')}</span>
      </span>
      <span className="shrink-0 text-right"><span className="block text-sm font-bold text-[#101D36]">{fmtMin(p.minutes)}</span><span className="block text-[11px] text-slate-500">{p.days} {p.days === 1 ? 'día' : 'días'} · {p.visits} {p.visits === 1 ? 'entrada' : 'entradas'}</span>{p.visits > 0 && <span className="block text-[11px] text-slate-500">≈ {fmtMin(Math.round(p.minutes / p.visits))} por entrada</span>}{p.idle_minutes > 0 && <span className="block text-[11px] font-semibold text-[#b42324]">{fmtMin(p.idle_minutes)} sin tocar nada</span>}</span>
      {open ? <ChevronDown className="h-4 w-4 shrink-0 text-slate-400" /> : <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
    </button>
    {open && <div className="space-y-2 bg-[#FBF9F4] px-3 pb-3 pt-2" data-testid="activity-person-detail">
      <div className="flex flex-wrap items-center gap-1.5">{chip('week', 'Esta semana')}{chip('last', 'Semana pasada')}{chip('30', '30 días')}{chip('all', 'Todo')}{chip('day', 'Un día')}
        {range === 'day' && <input type="date" value={day} max={iso(new Date())} onChange={(e) => e.target.value && setDay(e.target.value)} className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-sm" />}</div>
      <div className="rounded-xl bg-white p-3 text-xs"><p className="font-semibold text-[#101D36]">Desde que tiene acceso</p><HistoryLine h={p.history} /></div>
      {!detail ? <Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" /> : <>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-white p-2"><p className="text-xl font-bold text-[#101D36]">{detail.totals.visits}</p><p className="text-[11px] text-slate-500">veces que entró</p></div>
          <div className="rounded-xl bg-white p-2"><p className="text-xl font-bold text-[#101D36]">{detail.totals.days}</p><p className="text-[11px] text-slate-500">{detail.totals.days === 1 ? 'día' : 'días'}</p></div>
          <div className="rounded-xl bg-white p-2"><p className="text-xl font-bold text-[#8a5a00]">{fmtMin(detail.totals.minutes)}</p><p className="text-[11px] text-slate-500">en pantalla</p></div>
        </div>
        {!detail.items.length ? <p className="rounded-xl bg-white p-3 text-sm text-slate-500">No entró en este periodo.</p>
          : <><PeriodStory items={detail.items} range={range} />
            <p className="pt-1 text-xs font-semibold text-slate-500">Toca un día para ver cada entrada:</p>
            {[...detail.items].sort((a, b) => b.day.localeCompare(a.day)).map((d) => <DayCard key={d.day} d={d} startOpen={range === 'day'} />)}</>}
      </>}
    </div>}
  </li>;
}

export default function ActividadPage() {
  const { API, getAuthHeaders } = useAuth();
  const [days, setDays] = useState(7);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(null);
  const [tab, setTab] = useState('active');
  const load = useCallback(() => {
    setData(null); setError('');
    axios.get(`${API}/api/activity/summary`, { ...getAuthHeaders(), params: { days } }).then((r) => setData(r.data)).catch((e) => setError(apiErrorMessage(e, 'No se pudo cargar la actividad')));
  }, [API, getAuthHeaders, days]);
  useEffect(() => { load(); }, [load]);
  // El punto verde es «en vivo»: se refresca solo cada minuto, sin parpadear.
  useEffect(() => {
    const t = setInterval(() => { axios.get(`${API}/api/activity/summary`, { ...getAuthHeaders(), params: { days } }).then((r) => setData(r.data)).catch(() => {}); }, 60000);
    return () => clearInterval(t);
  }, [API, getAuthHeaders, days]);
  const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const list = useMemo(() => (data ? (tab === 'active' ? data.active : data.inactive) : []).filter((p) => !q || norm(p.name).includes(norm(q))), [data, tab, q]);

  return <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-5 pb-24" data-testid="activity-page">
    <header className="rounded-2xl bg-gradient-to-br from-[#101D36] to-[#24365c] p-5 text-white">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E9C77B]"><Activity className="h-4 w-4" />Solo la pastora</p>
      <h1 className="mt-1 font-['Spectral'] text-2xl font-bold">¿Quién usa la plataforma?</h1>
      <p className="mt-1 text-sm text-white/75">Quién entra, cuánto tiempo se queda y en qué partes trabaja. Se cuenta el tiempo con la aplicación abierta en pantalla.</p>
      <div className="mt-3 flex flex-wrap gap-2">{PERIODS.map(([n, label]) => <button key={n} type="button" onClick={() => setDays(n)} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${days === n ? 'bg-[#E9C77B] text-[#101D36]' : 'bg-white/10 text-white'}`}>{label}</button>)}</div>
    </header>
    {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
    {!data && !error && <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" />}
    {data && <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile icon={Users} label="Con acceso" value={data.totals.with_access} />
        <Tile icon={LogIn} label={days === 1 ? 'Entraron hoy' : 'Entraron'} value={data.totals.entered} tone="#067a19" />
        <Tile icon={Clock} label="Tiempo total" value={fmtMin(data.totals.minutes)} tone="#8a5a00" />
        <Tile icon={UserX} label="No entraron" value={data.totals.never_in_period} tone="#b42324" />
      </div>
      {days > 1 && <DayBars series={data.series} />}
      {data.top_sections.length > 0 && <div className="rounded-2xl border border-[#E8E5DE] bg-white p-4">
        <p className="mb-2 text-sm font-semibold text-[#101D36]">Lo que más se usa</p>
        <div className="space-y-1.5">{data.top_sections.map((s) => <div key={s.name} className="flex items-center gap-2 text-sm"><span className="w-40 shrink-0 truncate sm:w-56">{s.name}</span><div className="h-2.5 flex-1 rounded-full bg-slate-100"><div className="h-2.5 rounded-full bg-[#101D36]" style={{ width: `${(s.minutes / data.top_sections[0].minutes) * 100}%` }} /></div><span className="w-16 shrink-0 text-right text-xs text-slate-500">{fmtMin(s.minutes)}</span></div>)}</div>
      </div>}
      <section className="overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white">
        <div className="flex border-b border-slate-100">
          <button type="button" onClick={() => setTab('active')} className={`min-h-12 flex-1 text-sm font-semibold ${tab === 'active' ? 'border-b-2 border-[#C8A951] text-[#101D36]' : 'text-slate-500'}`}>Entraron ({data.active.length})</button>
          <button type="button" onClick={() => setTab('inactive')} className={`min-h-12 flex-1 text-sm font-semibold ${tab === 'inactive' ? 'border-b-2 border-[#C8A951] text-[#101D36]' : 'text-slate-500'}`}>No entraron ({data.inactive.length})</button>
        </div>
        <div className="relative p-3"><Search className="absolute left-6 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar persona" className="min-h-11 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-base" /></div>
        {tab === 'active'
          ? <ul>{list.map((p) => <PersonRow key={p.user_id} p={p} open={open === p.user_id} onToggle={() => setOpen(open === p.user_id ? null : p.user_id)} />)}{!list.length && <li className="p-4 text-sm text-slate-500">Nadie todavía en este periodo.</li>}</ul>
          : <ul>{list.map((p) => <li key={p.user_id} className="flex min-h-14 items-center gap-3 border-b border-slate-100 px-3 py-2 last:border-0"><UserX className="h-4 w-4 shrink-0 text-[#b42324]" /><span className="min-w-0 flex-1"><span className="block truncate font-semibold text-[#101D36]">{p.name}</span><span className="block text-xs text-slate-500">{p.role}</span><HistoryLine h={p.history} /></span>{p.last_seen && <span className="shrink-0 text-xs text-slate-500">Última vez: {ago(p.last_seen).toLowerCase()}</span>}</li>)}{!list.length && <li className="p-4 text-sm text-slate-500">Todos entraron en este periodo.</li>}</ul>}
      </section>
      {data.never_activated > 0 && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-[#b42324]"><b>{data.never_activated}</b> {data.never_activated === 1 ? 'persona tiene' : 'personas tienen'} acceso pero <b>nunca activaron su cuenta</b>: no han entrado ni una vez desde que se les dio acceso. Están en «No entraron».</p>}
      <p className="px-1 text-xs text-slate-500">Los minutos y las secciones se miden desde que se activó este módulo. Para lo de antes, cada persona muestra si activó su cuenta, cuándo entró por primera vez y la última acción que dejó registrada.</p>
    </>}
  </div>;
}
