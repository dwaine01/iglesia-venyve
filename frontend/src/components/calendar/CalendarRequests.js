import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { CheckCircle2, Loader2, Send, X, XCircle } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

const LABEL = { retiro: 'Retiro', invasion: 'Invasión', congreso: 'Congreso', reunion: 'Reunión', capacitacion: 'Capacitación', celebracion: 'Celebración',
  escuela: 'Escuela', aniversario: 'Aniversario', cierre: 'Cierre', encuentro: 'Encuentro', taller: 'Taller', otro: 'Otra' };
const STATE_CLS = { requested: 'bg-[#fff6dd] text-[#8a5a00]', pending_pastor: 'bg-[#eef1f6] text-[#3d4a63]', approved: 'bg-[#e8f8eb] text-[#067a19]', rejected: 'bg-[#fdecec] text-[#b42324]' };
const errText = (error, fallback) => { const d = error?.response?.data?.detail; return typeof d === 'object' && d?.message ? d.message : apiErrorMessage(error, fallback); };

function Conflicts({ data }) {
  if (!data?.conflicts?.length) return null;
  return <div className="rounded-xl border border-[#dc3c3d] bg-[#fdecec] p-3 text-sm text-[#b42324]">
    <p className="font-semibold">Fecha ocupada · no disponible</p>
    <ul className="list-disc pl-5">{data.conflicts.map((c, i) => <li key={i}>{c.title} — {c.when}{c.people ? ` · ${c.people} persona(s)` : ''}</li>)}</ul>
    {data.people > 0 && <p>Impacto: {data.people} persona(s) tendrían que escoger.</p>}
  </div>;
}

/** Pedir una actividad: pasa por la coordinadora general y la pastora tiene la última palabra. */
export function RequestForm({ onClose, onSent }) {
  const { API, getAuthHeaders } = useAuth();
  const [opts, setOpts] = useState(null);
  const [f, setF] = useState({ title: '', category: 'reunion', start_date: '', end_date: '', start_time: '', location: '', description: '', audience: { all_church: false, cell_ids: [], front_group_ids: [], ministry_ids: [], door_keys: [], roles: [] } });
  const [check, setCheck] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { axios.get(`${API}/api/calendar/request-options`, getAuthHeaders()).then((r) => setOpts(r.data)).catch(() => setOpts({ cells: [], front_groups: [], ministries: [], categories: Object.keys(LABEL) })); }, [API, getAuthHeaders]);
  const key = JSON.stringify([f.start_date, f.end_date, f.start_time, f.audience]);
  useEffect(() => {
    if (!f.start_date) { setCheck(null); return undefined; }
    const t = setTimeout(() => axios.post(`${API}/api/calendar/check`, { title: f.title || 'x', start_date: f.start_date, end_date: f.end_date || null, start_time: f.start_time || null, audience: f.audience, status: 'proposed' }, getAuthHeaders())
      .then((r) => setCheck(r.data)).catch(() => setCheck(null)), 500);
    return () => clearTimeout(t);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (k, id) => setF((x) => ({ ...x, audience: { ...x.audience, [k]: x.audience[k].includes(id) ? x.audience[k].filter((v) => v !== id) : [...x.audience[k], id] } }));
  const send = async () => {
    setBusy(true);
    try {
      await axios.post(`${API}/api/calendar/requests`, { ...f, end_date: f.end_date || null, start_time: f.start_time || null, location: f.location || null, description: f.description || null }, getAuthHeaders());
      toast.success('Solicitud enviada. Primero la revisa la coordinación general y la pastora tiene la última palabra.'); onSent();
    } catch (error) { toast.error(errText(error, 'No se pudo enviar')); } finally { setBusy(false); }
  };
  const input = 'min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base';
  const Pick = ({ k, list, prefix }) => list?.length ? <div className="flex flex-wrap gap-1.5">{list.map((o) => <button key={o.id} type="button" onClick={() => toggle(k, o.id)} className={`rounded-full border px-3 py-1.5 text-sm ${f.audience[k].includes(o.id) ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-slate-300 bg-white'}`}>{prefix}{o.name}</button>)}</div> : null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true">
      <div className="max-h-[92vh] w-full max-w-xl space-y-3 overflow-y-auto rounded-t-2xl bg-white p-4 sm:rounded-2xl">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#101D36]">Solicitar una actividad</h2><button type="button" onClick={onClose} aria-label="Cerrar" className="p-2"><X className="h-5 w-5" /></button></div>
        <p className="text-sm text-slate-600">Toda actividad pasa por el calendario. Primero la revisa la coordinadora general y la pastora tiene la última palabra. Nada se anuncia hasta que se aprueba.</p>
        <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="¿Qué actividad? (ej.: reunión extra de la célula)" className={input} />
        <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={input} aria-label="Tipo">{(opts?.categories || Object.keys(LABEL)).map((c) => <option key={c} value={c}>{LABEL[c] || c}</option>)}</select>
        <div className="grid gap-2 sm:grid-cols-3">
          <label className="text-xs text-slate-600">Día<input type="date" value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} className={input} /></label>
          <label className="text-xs text-slate-600">Hasta (si dura más)<input type="date" value={f.end_date} onChange={(e) => setF({ ...f, end_date: e.target.value })} className={input} /></label>
          <label className="text-xs text-slate-600">Hora<input type="time" value={f.start_time} onChange={(e) => setF({ ...f, start_time: e.target.value })} className={input} /></label>
        </div>
        <input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="Lugar" className={input} />
        <div className="space-y-2 rounded-xl border bg-[#F8F6F0] p-3">
          <p className="text-sm font-semibold text-[#101D36]">¿Para quién es?</p>
          <Pick k="cell_ids" list={opts?.cells} prefix="Célula " />
          <Pick k="front_group_ids" list={opts?.front_groups} prefix="Grupo " />
          <Pick k="ministry_ids" list={opts?.ministries} prefix="" />
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.audience.all_church} onChange={(e) => setF({ ...f, audience: { ...f.audience, all_church: e.target.checked } })} className="h-5 w-5" />Toda la iglesia</label>
        </div>
        <textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} rows={3} placeholder="Explica para qué es" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
        <Conflicts data={check} />
        {check?.conflicts?.length > 0 && <p className="text-sm text-slate-600">Puedes enviarla igual, pero lo mejor es escoger otra fecha: una fecha ocupada solo se usa por fuerza mayor, con memorando de la coordinación general.</p>}
        <button type="button" disabled={busy || f.title.trim().length < 3 || !f.start_date} onClick={send} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] font-semibold text-white disabled:opacity-40" data-testid="calendar-request-send">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Enviar solicitud</button>
      </div>
    </div>
  );
}

function ReviewCard({ ev, data, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState('');
  const [busy, setBusy] = useState(false);
  const conflicts = ev.request_conflicts;
  const act = async (action) => {
    setBusy(true);
    try { await axios.post(`${API}/api/calendar/requests/${ev.event_id}/review`, { action, note: note || null, memo: memo || null }, getAuthHeaders()); toast.success(action === 'reject' ? 'Respondida: no aprobada' : action === 'forward' ? 'Pasó el filtro: ahora decide la pastora' : 'Aprobada: ya está en el calendario y se avisó'); onDone(); }
    catch (error) { toast.error(errText(error, 'No se pudo')); } finally { setBusy(false); }
  };
  const canForward = data.is_filter && ev.status === 'requested';
  const canApprove = data.is_pastor;
  return (
    <div className="space-y-2 rounded-xl border border-[#E8E5DE] bg-white p-3">
      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="font-semibold text-slate-900">{ev.title}</p><p className="text-xs text-slate-600">{LABEL[ev.category]} · {ev.start_date}{ev.start_time ? ` ${ev.start_time}` : ''}{ev.location ? ` · ${ev.location}` : ''}</p><p className="text-xs text-slate-500">Pide: {ev.requested_by_name} · Para: {ev.audience_text}</p></div>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATE_CLS[ev.status]}`}>{ev.status_label}</span></div>
      {ev.description && <p className="text-sm text-slate-700">{ev.description}</p>}
      {ev.filter_note && <p className="text-xs text-slate-600">Nota de la coordinación: {ev.filter_note}</p>}
      <Conflicts data={conflicts} />
      {(canForward || canApprove) && <>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Nota (opcional; si no se aprueba, di por qué)" className="min-h-11 w-full rounded-xl border border-slate-300 px-3" />
        {conflicts?.conflicts?.length > 0 && data.can_unlock && <textarea value={memo} onChange={(e) => setMemo(e.target.value)} rows={2} placeholder="Memorando para usar la fecha ocupada (fuerza mayor)" className="w-full rounded-xl border border-[#dc3c3d] p-2" />}
        <div className="flex flex-wrap gap-2">
          {canForward && <button type="button" disabled={busy} onClick={() => act('forward')} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#101D36] px-4 text-sm font-semibold text-white"><Send className="h-4 w-4" />Pasar a la pastora</button>}
          {canApprove && <button type="button" disabled={busy} onClick={() => act('approve')} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#067a19] px-4 text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4" />Aprobar</button>}
          <button type="button" disabled={busy} onClick={() => act('reject')} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-red-300 px-4 text-sm text-red-700"><XCircle className="h-4 w-4" />No aprobar</button>
        </div>
      </>}
    </div>
  );
}

/** Solicitudes: las que esperan decisión (coordinación/pastora) y las mías. */
export function CalendarRequests({ reloadKey }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const load = useCallback(() => { axios.get(`${API}/api/calendar/requests`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData({ mine: [], waiting: [] })); }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load, reloadKey]);
  if (!data) return null;
  return (
    <div className="space-y-4">
      {(data.is_filter || data.is_pastor) && <section className="space-y-2" data-testid="calendar-waiting"><h2 className="text-lg font-semibold text-[#101D36]">Por revisar ({data.waiting.length})</h2>
        {data.waiting.length ? data.waiting.map((ev) => <ReviewCard key={ev.event_id} ev={ev} data={data} onDone={load} />) : <p className="text-sm text-slate-500">No hay solicitudes esperando.</p>}</section>}
      <section className="space-y-2"><h2 className="text-lg font-semibold text-[#101D36]">Mis solicitudes</h2>
        {data.mine.length ? data.mine.map((ev) => <div key={ev.event_id} className="flex items-center justify-between gap-2 rounded-xl border border-[#E8E5DE] bg-white p-3 text-sm">
          <span><b>{ev.title}</b><span className="block text-xs text-slate-600">{ev.start_date}{ev.start_time ? ` ${ev.start_time}` : ''}{ev.decision_note ? ` · ${ev.decision_note}` : ''}</span></span>
          <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${STATE_CLS[ev.status] || ''}`}>{ev.status_label}</span></div>) : <p className="text-sm text-slate-500">Todavía no has pedido ninguna actividad.</p>}</section>
    </div>
  );
}
