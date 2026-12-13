import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CalendarDays, CheckSquare, ChevronLeft, ChevronRight, Clock, List, Loader2, MapPin, Plus, Repeat, Square, Trash2, Users, X } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { CalendarRequests, RequestForm } from '../components/calendar/CalendarRequests';
import { apiErrorMessage } from '../lib/apiErrors';

const MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
const DOW = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const WEEKDAYS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
// Estado con color + texto (nunca solo color).
const STATUS = {
  proposed: { label: 'Propuesta', chip: 'border-dashed border-[#9aa7bd] bg-[#eef1f6] text-[#3d4a63]' },
  confirmed: { label: 'Confirmada', chip: 'border-[#fbb315] bg-[#fff6dd] text-[#8a5a00]' },
  approved: { label: 'Aprobada', chip: 'border-[#0aac23] bg-[#e8f8eb] text-[#067a19]' },
  cancelled: { label: 'Cancelada', chip: 'border-slate-300 bg-slate-100 text-slate-500 line-through' },
};
const CATEGORY = { retiro: 'Retiro', invasion: 'Invasión', congreso: 'Congreso', reunion: 'Reunión', capacitacion: 'Capacitación', celebracion: 'Celebración',
  escuela: 'Escuela', aniversario: 'Aniversario', cierre: 'Cierre', encuentro: 'Encuentro', taller: 'Taller', otro: 'Otro' };

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtDay = (s) => { if (!s) return ''; const [y, m, d] = s.split('-').map(Number); const dt = new Date(y, m - 1, d); return `${WEEKDAYS[(dt.getDay() + 6) % 7]} ${d} de ${MONTHS[m - 1].toLowerCase()}`; };
const emptyForm = () => ({ title: '', category: 'otro', status: 'proposed', start_date: '', end_date: '', month_hint: '', start_time: '', end_time: '', location: '', responsible_name: '',
  description: '', pending: [], audience: { all_church: false, ministry_ids: [], door_keys: [], roles: [] }, recurrence: null, fixed: false });

function Chip({ ev, onOpen }) {
  const st = STATUS[ev.status] || STATUS.proposed;
  return <button type="button" onClick={() => onOpen(ev)} className={`block w-full truncate rounded border px-1.5 py-0.5 text-left text-[11px] font-semibold ${st.chip}`} title={`${ev.title} · ${st.label}`}>{ev.start_time ? `${ev.start_time} ` : ''}{ev.title}</button>;
}

function MonthGrid({ cursor, events, onOpen, cellDays }) {
  const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
  const start = new Date(first); start.setDate(1 - ((first.getDay() + 6) % 7));
  const today = iso(new Date());
  const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const byDay = useMemo(() => {
    const map = {};
    events.forEach((ev) => {
      let d = new Date(`${ev.start_date}T12:00:00`); const end = new Date(`${(ev.end_date || ev.start_date)}T12:00:00`);
      for (let n = 0; d <= end && n < 40; n += 1) { (map[iso(d)] ||= []).push(ev); d.setDate(d.getDate() + 1); }
    });
    return map;
  }, [events]);
  return (
    <div className="overflow-hidden rounded-xl border border-[#E8E5DE] bg-white">
      <div className="grid grid-cols-7 bg-[#F8F6F0] text-center text-xs font-semibold text-slate-600">{DOW.map((d) => <div key={d} className="py-2">{d}</div>)}</div>
      <div className="grid grid-cols-7">{cells.map((d) => {
        const key = iso(d); const list = byDay[key] || []; const other = d.getMonth() !== cursor.getMonth();
        return <div key={key} className={`min-h-[88px] border-t border-l border-[#F0ECE3] p-1 ${other ? 'bg-slate-50/60' : ''}`}>
          <p className={`mb-1 text-right text-xs ${key === today ? 'font-bold text-[#b42324]' : other ? 'text-slate-300' : 'text-slate-500'}`}>{d.getDate()}</p>
          {!other && cellDays?.[(d.getDay() + 6) % 7]?.length > 0 && <p className="mb-0.5 truncate rounded bg-[#efe7d3] px-1 text-[10px] text-[#6b5216]" title={cellDays[(d.getDay() + 6) % 7].map((c) => `${c.name} ${c.time || ''}`).join(', ')}>Células · {cellDays[(d.getDay() + 6) % 7].length}</p>}
          <div className="space-y-0.5">{list.slice(0, 3).map((ev, i) => <Chip key={`${ev.event_id}-${i}`} ev={ev} onOpen={onOpen} />)}{list.length > 3 && <p className="text-[10px] text-slate-500">+{list.length - 3} más</p>}</div>
        </div>;
      })}</div>
    </div>
  );
}

function EventRow({ ev, onOpen }) {
  const st = STATUS[ev.status] || STATUS.proposed;
  return (
    <button type="button" onClick={() => onOpen(ev)} className="flex w-full items-start gap-3 rounded-xl border border-[#E8E5DE] bg-white p-3 text-left hover:border-[#C8A951]">
      <span className="w-14 shrink-0 text-center">{ev.start_date ? <><b className="block text-xl text-[#101D36]">{Number(ev.start_date.slice(8))}</b><span className="text-[11px] uppercase text-slate-500">{MONTHS[Number(ev.start_date.slice(5, 7)) - 1].slice(0, 3)}</span></> : <CalendarDays className="mx-auto h-6 w-6 text-slate-400" />}</span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-slate-900">{ev.title}</span>
        <span className="block text-xs text-slate-600">{CATEGORY[ev.category] || 'Actividad'}{ev.recurrence_text ? ` · ${ev.recurrence_text}` : ''}{ev.end_date && ev.end_date !== ev.start_date ? ` · hasta ${fmtDay(ev.end_date)}` : ''}{ev.start_time ? ` · ${ev.start_time}` : ''}{ev.location ? ` · ${ev.location}` : ''}</span>
        <span className="block text-xs text-slate-500">{ev.audience_text}</span>
      </span>
      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${st.chip}`}>{ev.status_label || st.label}</span>
    </button>
  );
}

function MultiPick({ label, options, value, onChange }) {
  return <div><p className="mb-1 text-sm font-semibold text-[#101D36]">{label}</p><div className="flex flex-wrap gap-1.5">{options.map((o) => {
    const on = value.includes(o.id);
    return <button key={o.id} type="button" onClick={() => onChange(on ? value.filter((x) => x !== o.id) : [...value, o.id])} className={`rounded-full border px-3 py-1.5 text-sm ${on ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-slate-300 bg-white text-slate-700'}`}>{o.name}</button>;
  })}</div></div>;
}

function Editor({ initial, options, onClose, onSaved }) {
  const { API, getAuthHeaders } = useAuth();
  const [f, setF] = useState(() => ({ ...emptyForm(), ...initial, audience: { ...emptyForm().audience, ...(initial?.audience || {}) }, pending: initial?.pending || [] }));
  const [busy, setBusy] = useState(false);
  const [newPending, setNewPending] = useState('');
  const [check, setCheck] = useState(null); // { conflicts, people, can_unlock }
  const [memo, setMemo] = useState('');
  const checkKey = JSON.stringify([f.start_date, f.end_date, f.start_time, f.recurrence, f.audience, f.status]);
  useEffect(() => {
    const timer = setTimeout(() => {
      const body = { ...emptyForm(), title: f.title || 'x', status: f.status, start_date: f.recurrence ? null : (f.start_date || null), end_date: f.recurrence ? null : (f.end_date || null),
        start_time: f.start_time || null, audience: f.audience, recurrence: f.recurrence, event_id: initial?.event_id || null };
      axios.post(`${API}/api/calendar/check`, body, getAuthHeaders()).then((res) => setCheck(res.data)).catch(() => setCheck(null));
    }, 500);
    return () => clearTimeout(timer);
  }, [checkKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const blocked = Boolean(check?.conflicts?.length) && f.status !== 'cancelled';
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const setAud = (k, v) => setF((x) => ({ ...x, audience: { ...x.audience, [k]: v } }));
  const input = 'min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base';
  const save = async () => {
    setBusy(true);
    const body = { ...f, start_date: f.recurrence ? null : (f.start_date || null), end_date: f.recurrence ? null : (f.end_date || null), month_hint: f.month_hint || null,
      start_time: f.start_time || null, end_time: f.end_time || null, location: f.location || null, responsible_name: f.responsible_name || null, description: f.description || null,
      override_memo: blocked ? memo : null };
    ['event_id', 'status_label', 'recurrence_text', 'tbd', 'audience_text', 'created_at', 'updated_at', 'approved_at', 'created_by', 'source', 'occurrence', 'deleted', 'overrides'].forEach((k) => delete body[k]);
    try {
      if (initial?.event_id) await axios.put(`${API}/api/calendar/${initial.event_id}`, body, getAuthHeaders());
      else await axios.post(`${API}/api/calendar`, body, getAuthHeaders());
      toast.success(f.status === 'approved' && initial?.status !== 'approved' ? 'Aprobada: les llegó el aviso a los que les toca' : 'Guardado'); onSaved();
    } catch (error) { const d = error?.response?.data?.detail; toast.error(typeof d === 'object' && d?.message ? d.message : apiErrorMessage(error, 'No se pudo guardar')); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`¿Borrar «${f.title}» del calendario?`)) return;
    try { await axios.delete(`${API}/api/calendar/${initial.event_id}`, getAuthHeaders()); toast.success('Borrada'); onSaved(); } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo borrar')); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-2xl space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#101D36]">{initial?.event_id ? 'Editar actividad' : 'Nueva actividad'}</h2><button type="button" onClick={onClose} aria-label="Cerrar" className="p-2"><X className="h-5 w-5" /></button></div>
        <input value={f.title} onChange={(e) => set('title', e.target.value)} placeholder="Nombre de la actividad" className={input} />
        <div className="grid gap-2 sm:grid-cols-2">
          <select value={f.category} onChange={(e) => set('category', e.target.value)} className={input} aria-label="Tipo">{options.categories.map((c) => <option key={c} value={c}>{CATEGORY[c] || c}</option>)}</select>
          <select value={f.status} onChange={(e) => set('status', e.target.value)} className={input} aria-label="Estado">{options.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        </div>
        {f.status === 'approved' && initial?.status !== 'approved' && <p className="rounded-lg bg-[#e8f8eb] px-3 py-2 text-sm text-[#067a19]">Al guardar como aprobada, les llega el aviso a todos los que les toca.</p>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.recurrence)} onChange={(e) => set('recurrence', e.target.checked ? { freq: 'monthly', weekday: null, nth: 1, until: null } : null)} className="h-5 w-5" />Es una reunión que se repite</label>
        {f.recurrence ? (
          <div className="grid gap-2 sm:grid-cols-3">
            <select value={f.recurrence.freq} onChange={(e) => set('recurrence', { ...f.recurrence, freq: e.target.value })} className={input} aria-label="Frecuencia"><option value="weekly">Cada semana</option><option value="biweekly">Cada quince días</option><option value="monthly">Una vez al mes</option></select>
            <select value={f.recurrence.weekday ?? ''} onChange={(e) => set('recurrence', { ...f.recurrence, weekday: e.target.value === '' ? null : Number(e.target.value) })} className={input} aria-label="Día"><option value="">Día por definir</option>{WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            {f.recurrence.freq === 'monthly' ? <select value={f.recurrence.nth || 1} onChange={(e) => set('recurrence', { ...f.recurrence, nth: Number(e.target.value) })} className={input} aria-label="Semana del mes">{['Primer', 'Segundo', 'Tercer', 'Cuarto'].map((t, i) => <option key={t} value={i + 1}>{t} del mes</option>)}</select>
              : <input type="date" value={f.recurrence.until || ''} onChange={(e) => set('recurrence', { ...f.recurrence, until: e.target.value || null })} className={input} aria-label="Hasta" />}
          </div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-3">
            <label className="text-xs text-slate-600">Desde<input type="date" value={f.start_date || ''} onChange={(e) => set('start_date', e.target.value)} className={input} /></label>
            <label className="text-xs text-slate-600">Hasta<input type="date" value={f.end_date || ''} onChange={(e) => set('end_date', e.target.value)} className={input} /></label>
            <label className="text-xs text-slate-600">Sin fecha: mes aproximado<input type="month" value={f.month_hint || ''} onChange={(e) => set('month_hint', e.target.value)} className={input} /></label>
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs text-slate-600">Hora<input type="time" value={f.start_time || ''} onChange={(e) => set('start_time', e.target.value)} className={input} /></label>
          <label className="text-xs text-slate-600 sm:col-span-2">Lugar<input value={f.location || ''} onChange={(e) => set('location', e.target.value)} className={input} /></label>
        </div>
        <label className="block text-xs text-slate-600">Responsable<input value={f.responsible_name || ''} onChange={(e) => set('responsible_name', e.target.value)} className={input} placeholder="Nombre de quien la lleva" /></label>
        <textarea value={f.description || ''} onChange={(e) => set('description', e.target.value)} rows={3} placeholder="Notas" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
        <div className="space-y-2 rounded-xl border bg-[#F8F6F0] p-3">
          <p className="flex items-center gap-1 text-sm font-semibold text-[#101D36]"><Users className="h-4 w-4" />¿A quién le toca? (a ellos les llega el aviso al aprobarla)</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.audience.all_church} onChange={(e) => setAud('all_church', e.target.checked)} className="h-5 w-5" />Toda la iglesia</label>
          <MultiPick label="Grupos" options={options.roles} value={f.audience.roles} onChange={(v) => setAud('roles', v)} />
          <MultiPick label="Ministerios y departamentos" options={options.ministries} value={f.audience.ministry_ids} onChange={(v) => setAud('ministry_ids', v)} />
          <MultiPick label="Puertas" options={options.doors} value={f.audience.door_keys} onChange={(v) => setAud('door_keys', v)} />
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(f.fixed)} onChange={(e) => set('fixed', e.target.checked)} className="h-5 w-5" />Fecha fija (nadie más podrá usar este día sin memorando de la coordinación general)</label>
        {blocked && <div className="space-y-2 rounded-xl border border-[#dc3c3d] bg-[#fdecec] p-3 text-sm text-[#b42324]" data-testid="calendar-conflicts">
          <p className="font-semibold">Fecha ocupada · no disponible</p>
          <ul className="list-disc pl-5">{check.conflicts.map((c, i) => <li key={i}>{c.title} — {c.when}{c.people ? ` · ${c.people} persona(s)` : ''}</li>)}</ul>
          <p>Impacto: {check.conflicts.length} actividad(es) fija(s){check.people ? ` y ${check.people} persona(s) que tendrían que escoger` : ''}.</p>
          {check.can_unlock
            ? <><p className="font-semibold">Si es de fuerza mayor, escribe el memorando para desbloquearla (queda guardado):</p>
              <textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={3} placeholder="Por qué es de fuerza mayor y qué se hará con lo que se afecta" className="w-full rounded-lg border border-[#dc3c3d] bg-white p-2 text-base text-slate-900" data-testid="calendar-memo" /></>
            : <p className="font-semibold">Escoge otra fecha. Para usar esta, la coordinación general tiene que mandar un memorando y desbloquearla.</p>}
        </div>}
        <div className="space-y-1">
          <p className="text-sm font-semibold text-[#101D36]">Por confirmar</p>
          {f.pending.map((p, i) => <p key={i} className="flex items-center justify-between rounded-lg bg-amber-50 px-3 py-1.5 text-sm text-amber-900">{p}<button type="button" onClick={() => set('pending', f.pending.filter((_, j) => j !== i))} aria-label={`Quitar ${p}`}><X className="h-4 w-4" /></button></p>)}
          <div className="flex gap-2"><input value={newPending} onChange={(e) => setNewPending(e.target.value)} placeholder="Ej.: confirmar lugar" className={input} /><button type="button" onClick={() => { if (newPending.trim()) { set('pending', [...f.pending, newPending.trim()]); setNewPending(''); } }} className="min-h-11 rounded-xl border px-3"><Plus className="h-4 w-4" /></button></div>
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" disabled={busy || f.title.trim().length < 2 || (blocked && (!check?.can_unlock || memo.trim().length < 20))} onClick={save} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#101D36] px-5 font-semibold text-white disabled:opacity-40">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar</button>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl border px-4">Cancelar</button>
          {initial?.event_id && <button type="button" onClick={remove} className="ml-auto inline-flex min-h-11 items-center gap-1 rounded-xl border border-red-300 px-4 text-red-700"><Trash2 className="h-4 w-4" />Borrar</button>}
        </div>
      </div>
    </div>
  );
}

function Detail({ ev, onClose, onEdit, canManage }) {
  const st = STATUS[ev.status] || STATUS.proposed;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="w-full max-w-lg space-y-3 rounded-t-2xl bg-white p-4 sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2"><div><p className="text-xs font-semibold uppercase text-[#9A7A2F]">{CATEGORY[ev.category] || 'Actividad'}</p><h2 className="text-xl font-bold text-[#101D36]">{ev.title}</h2></div><button type="button" onClick={onClose} aria-label="Cerrar" className="p-2"><X className="h-5 w-5" /></button></div>
        <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-semibold ${st.chip}`}>{ev.status_label || st.label}</span>{ev.fixed && <span className="ml-2 inline-block rounded-full border border-[#101D36] px-2 py-0.5 text-xs font-semibold text-[#101D36]">Fecha fija</span>}
        <div className="space-y-1 text-sm text-slate-700">
          <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4" />{ev.recurrence_text || (ev.start_date ? `${fmtDay(ev.start_date)}${ev.end_date && ev.end_date !== ev.start_date ? ` al ${fmtDay(ev.end_date)}` : ''}` : `Fecha por definir${ev.month_hint ? ` (${MONTHS[Number(ev.month_hint.slice(5, 7)) - 1]} ${ev.month_hint.slice(0, 4)})` : ''}`)}</p>
          {ev.start_time && <p className="flex items-center gap-2"><Clock className="h-4 w-4" />{ev.start_time}</p>}
          {ev.location && <p className="flex items-center gap-2"><MapPin className="h-4 w-4" />{ev.location}</p>}
          <p className="flex items-center gap-2"><Users className="h-4 w-4" />{ev.audience_text}</p>
          {ev.responsible_name && <p>Responsable: <b>{ev.responsible_name}</b></p>}
        </div>
        {ev.description && <p className="whitespace-pre-line text-sm text-slate-800">{ev.description}</p>}
        {ev.overrides?.length > 0 && canManage && <div className="rounded-xl bg-[#fdecec] p-3 text-sm text-[#b42324]"><p className="font-semibold">Fecha desbloqueada con memorando</p>{ev.overrides.map((o, i) => <p key={i} className="mt-1 whitespace-pre-line">{o.by}: {o.memo}</p>)}</div>}
        {ev.pending?.length > 0 && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><p className="font-semibold">Por confirmar</p><ul className="list-disc pl-5">{ev.pending.map((p) => <li key={p}>{p}</li>)}</ul></div>}
        <div className="flex gap-2">
          {ev.link && <Link to={ev.link} className="min-h-11 rounded-xl bg-[#101D36] px-4 py-3 text-sm font-semibold text-white">Abrir la invasión</Link>}
          {canManage && !ev.readonly && <button type="button" onClick={onEdit} className="min-h-11 rounded-xl bg-[#101D36] px-4 font-semibold text-white">Editar</button>}
        </div>
      </div>
    </div>
  );
}

function BoardDecisions({ items, onChange }) {
  const { API, getAuthHeaders } = useAuth();
  const toggle = async (i) => {
    const next = items.map((it, j) => (j === i ? { ...it, done: !it.done } : it));
    try { await axios.put(`${API}/api/calendar/meta/board-decisions`, { items: next }, getAuthHeaders()); onChange(next); } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar')); }
  };
  if (!items?.length) return null;
  return <section className="space-y-2 rounded-xl border border-[#E8E5DE] bg-white p-4">
    <h2 className="text-lg font-semibold text-[#101D36]">Decisiones de la Junta antes de aprobar</h2>
    {items.map((it, i) => <button key={i} type="button" onClick={() => toggle(i)} className="flex w-full items-start gap-2 text-left text-sm">{it.done ? <CheckSquare className="mt-0.5 h-5 w-5 shrink-0 text-[#067a19]" /> : <Square className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />}<span className={it.done ? 'text-slate-500 line-through' : 'text-slate-800'}>{it.text}</span></button>)}
  </section>;
}

/** Calendario general de la iglesia. */
export default function CalendarioPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [cursor, setCursor] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [mode, setMode] = useState('month');
  const [statusFilter, setStatusFilter] = useState('all');
  const [open, setOpen] = useState(null);
  const [editing, setEditing] = useState(null);
  const [cellsWeek, setCellsWeek] = useState(null);
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'solicitudes' ? 'solicitudes' : 'calendario';
  const [requesting, setRequesting] = useState(false);
  const [reqKey, setReqKey] = useState(0);
  useEffect(() => { axios.get(`${API}/api/calendar/cells-week`, getAuthHeaders()).then((res) => setCellsWeek(res.data.by_weekday)).catch(() => setCellsWeek(null)); }, [API, getAuthHeaders]);
  const load = useCallback(() => {
    axios.get(`${API}/api/calendar`, { ...getAuthHeaders(), params: { year_from: '2026-12-01', year_to: '2027-12-31' } })
      .then((res) => setData(res.data)).catch((error) => { toast.error(apiErrorMessage(error, 'No se pudo cargar el calendario')); setData({ events: [], tbd: [], recurring: [] }); });
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  const filt = useCallback((list) => (statusFilter === 'all' ? list : list.filter((e) => e.status === statusFilter)), [statusFilter]);
  if (!data) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  const monthKey = iso(cursor).slice(0, 7);
  const events = filt(data.events);
  const monthEvents = events.filter((e) => e.start_date.slice(0, 7) === monthKey || (e.end_date || '').slice(0, 7) === monthKey);
  const tbdThisMonth = filt(data.tbd).filter((e) => e.month_hint === monthKey);
  const move = (n) => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + n, 1));
  const counts = ['proposed', 'confirmed', 'approved'].map((k) => [k, [...data.events.filter((e) => !e.occurrence && !e.readonly), ...data.tbd, ...data.recurring].filter((e) => e.status === k).length]);

  return (
    <div className="mx-auto max-w-6xl space-y-4 p-4">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div><h1 className="flex items-center gap-2 text-2xl font-bold text-[#101D36]"><CalendarDays className="h-6 w-6 text-[#9A7A2F]" />Calendario 360</h1>
          <p className="text-sm text-slate-600">{data.can_manage ? 'Lo propuesto es un borrador: nadie recibe avisos hasta que se aprueba.' : 'Las actividades que te tocan a ti y a toda la iglesia.'}</p></div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setRequesting(true)} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[#101D36] bg-white px-4 font-semibold text-[#101D36]" data-testid="calendar-request"><Plus className="h-4 w-4" />Solicitar una actividad</button>
          {data.can_manage && <button type="button" onClick={() => setEditing({})} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#101D36] px-4 font-semibold text-white" data-testid="calendar-new"><Plus className="h-4 w-4" />Nueva actividad</button>}
        </div>
      </header>
      <div className="flex rounded-xl border bg-white p-1 sm:w-fit">
        <button type="button" onClick={() => setParams({})} className={`min-h-10 flex-1 rounded-lg px-4 text-sm font-semibold ${tab === 'calendario' ? 'bg-[#101D36] text-white' : ''}`}>Calendario</button>
        <button type="button" onClick={() => setParams({ tab: 'solicitudes' })} className={`min-h-10 flex-1 rounded-lg px-4 text-sm font-semibold ${tab === 'solicitudes' ? 'bg-[#101D36] text-white' : ''}`}>Solicitudes</button>
      </div>
      {requesting && <RequestForm onClose={() => setRequesting(false)} onSent={() => { setRequesting(false); setReqKey((k) => k + 1); setParams({ tab: 'solicitudes' }); }} />}
      {tab === 'solicitudes' ? <CalendarRequests reloadKey={reqKey} /> : <>

      {data.can_manage && <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setStatusFilter('all')} className={`rounded-full border px-3 py-1.5 text-sm ${statusFilter === 'all' ? 'border-[#101D36] bg-[#101D36] text-white' : 'bg-white'}`}>Todas</button>
        {counts.map(([k, n]) => <button key={k} type="button" onClick={() => setStatusFilter(k)} className={`rounded-full border px-3 py-1.5 text-sm ${statusFilter === k ? 'border-[#101D36] bg-[#101D36] text-white' : STATUS[k].chip}`}>{STATUS[k].label} · {n}</button>)}
      </div>}

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => move(-1)} aria-label="Mes anterior" className="flex h-11 w-11 items-center justify-center rounded-xl border bg-white"><ChevronLeft className="h-5 w-5" /></button>
          <p className="min-w-[150px] text-center text-lg font-semibold text-[#101D36]">{MONTHS[cursor.getMonth()]} {cursor.getFullYear()}</p>
          <button type="button" onClick={() => move(1)} aria-label="Mes siguiente" className="flex h-11 w-11 items-center justify-center rounded-xl border bg-white"><ChevronRight className="h-5 w-5" /></button>
        </div>
        <div className="flex rounded-xl border bg-white p-1">
          <button type="button" onClick={() => setMode('month')} className={`flex min-h-9 items-center gap-1 rounded-lg px-3 text-sm ${mode === 'month' ? 'bg-[#101D36] text-white' : ''}`}><CalendarDays className="h-4 w-4" />Mes</button>
          <button type="button" onClick={() => setMode('list')} className={`flex min-h-9 items-center gap-1 rounded-lg px-3 text-sm ${mode === 'list' ? 'bg-[#101D36] text-white' : ''}`}><List className="h-4 w-4" />Lista</button>
        </div>
      </div>

      {mode === 'month' ? <MonthGrid cursor={cursor} events={events} onOpen={setOpen} cellDays={cellsWeek} /> : (
        <div className="space-y-2">{monthEvents.length ? monthEvents.map((ev, i) => <EventRow key={`${ev.event_id}-${i}`} ev={ev} onOpen={setOpen} />) : <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">Nada este mes.</p>}</div>
      )}
      {tbdThisMonth.length > 0 && <section className="space-y-2"><h2 className="text-sm font-semibold text-slate-700">Este mes, con fecha por definir</h2>{tbdThisMonth.map((ev) => <EventRow key={ev.event_id} ev={ev} onOpen={setOpen} />)}</section>}

      {data.can_manage && <BoardDecisions items={data.board_decisions} onChange={(items) => setData({ ...data, board_decisions: items })} />}
      {filt(data.tbd).length > 0 && <section className="space-y-2"><h2 className="text-lg font-semibold text-[#101D36]">Por ubicar en el calendario ({filt(data.tbd).length})</h2>{filt(data.tbd).map((ev) => <EventRow key={ev.event_id} ev={ev} onOpen={setOpen} />)}</section>}
      {filt(data.recurring).length > 0 && <section className="space-y-2"><h2 className="flex items-center gap-2 text-lg font-semibold text-[#101D36]"><Repeat className="h-5 w-5" />Reuniones que se repiten</h2>{filt(data.recurring).map((ev) => <EventRow key={ev.event_id} ev={ev} onOpen={setOpen} />)}</section>}

      </>}
      {open && <Detail ev={open} canManage={data.can_manage} onClose={() => setOpen(null)} onEdit={() => { const base = [...data.tbd, ...data.recurring, ...data.events].find((e) => e.event_id === open.event_id && !e.occurrence) || open; setEditing(base.occurrence ? data.recurring.find((r) => r.event_id === open.event_id) : base); setOpen(null); }} />}
      {editing && data.options && <Editor initial={editing} options={data.options} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}
