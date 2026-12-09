import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertOctagon, CalendarCheck, CheckCircle2, ChevronRight, Clock, Inbox, Loader2, Phone, RefreshCw, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

const fmtDay = (v) => (v ? new Date(`${v}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '');

function RequestCard({ r, onAnswered }) {
  const { API, getAuthHeaders } = useAuth();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const send = async (status) => {
    if (status === 'declined' && !note.trim()) { toast.error('Escribe por qué no procede'); return; }
    setBusy(status);
    try { await axios.post(`${API}/api/leadership-requests/${r.request_id}/answer`, { status, answer: note.trim() || null }, getAuthHeaders()); toast.success('Respondida. Le llegó el aviso.'); onAnswered(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo responder')); } finally { setBusy(''); }
  };
  return (
    <div className={`rounded-2xl border-l-4 bg-white p-4 shadow-sm ${r.overdue ? 'border-[#dc3c3d]' : r.priority === 'alta' ? 'border-[#fbb315]' : 'border-[#D9D4C7]'}`} data-testid={`request-${r.request_id}`}>
      <div className="flex flex-wrap items-center gap-2">
        <b className="text-[16px] text-[#101D36]">{r.title}</b>
        {r.overdue && <span className="inline-flex items-center gap-1 rounded-full bg-[#fdecec] px-2 py-0.5 text-xs font-bold text-[#b42324]"><AlertOctagon className="h-3.5 w-3.5" />Vencida</span>}
        {r.priority === 'alta' && <span className="inline-flex items-center gap-1 rounded-full bg-[#fff6dd] px-2 py-0.5 text-xs font-bold text-[#8a5a00]"><TriangleAlert className="h-3.5 w-3.5" />Urgente</span>}
        {r.status === 'in_progress' && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-700"><Clock className="h-3.5 w-3.5" />En proceso</span>}
      </div>
      <p className="text-xs text-slate-500">De {r.from_name || 'un líder'} · para {r.target_label}{r.due_date ? ` · para el ${fmtDay(r.due_date)}` : ''}</p>
      {r.detail && <p className="mt-2 whitespace-pre-line text-[15px] text-slate-800">{r.detail}</p>}
      {r.person && <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-[#F8F6F0] p-2 text-sm"><span>Persona: <b>{r.person.name}</b></span>{r.person.phone && <a href={`tel:${r.person.phone}`} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-[#101D36] px-3 font-semibold text-white"><Phone className="h-4 w-4" />Llamar</a>}<Link to={`/personas/${r.person.person_id}`} className="text-[#0879BE] underline">Ver perfil</Link></div>}
      {r.answer && <p className="mt-2 rounded-lg bg-[#F8F6F0] p-2 text-sm text-slate-700">Respuesta: {r.answer}</p>}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Tu respuesta (opcional; obligatoria si no procede)" className="mt-2 w-full rounded-xl border border-slate-300 p-2 text-[15px]" />
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <button type="button" disabled={Boolean(busy)} onClick={() => send('done')} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-emerald-700 text-sm font-bold text-white">{busy === 'done' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Resuelta</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => send('in_progress')} className="min-h-11 rounded-xl border border-slate-300 text-sm font-semibold">En proceso</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => send('declined')} className="min-h-11 rounded-xl border border-red-300 text-sm font-semibold text-red-700">No procede</button>
      </div>
    </div>
  );
}

// Tablero del día (se usa en «Mi día» y en el inicio de la pastora).
export function MyDayBoard({ onTotal, compactLinks = false }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await axios.get(`${API}/api/leadership-requests/my-day`, getAuthHeaders()); setData(res.data); setError(''); if (onTotal) onTotal(res.data.total); }
    catch (e) { setError(apiErrorMessage(e, 'No se pudo cargar tu día')); } finally { setLoading(false); }
  }, [API, getAuthHeaders, onTotal]);
  useEffect(() => { load(); }, [load]);
  if (error) return <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>;
  if (!data) return <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;
  const urgent = data.blocks.filter((b) => b.urgent);
  return (
    <div className="space-y-4">
      {urgent.length > 0 && <section className="rounded-2xl border-2 border-[#dc3c3d] bg-[#fdecec] p-4" data-testid="my-day-urgent">
        <p className="flex items-center gap-2 text-[16px] font-bold text-[#b42324]"><AlertOctagon className="h-5 w-5" />Urgente o atrasado</p>
        <ul className="mt-1 space-y-1 text-[15px] text-[#7f1d1d]">{urgent.map((b) => <li key={b.key}><Link to={b.link} className="underline">{b.label}: {b.urgent}</Link></li>)}</ul>
      </section>}
      <section className="grid grid-cols-2 gap-2 lg:grid-cols-3" data-testid="my-day-blocks">
        {data.blocks.map((b) => (
          <Link key={b.key} to={b.link} className={`rounded-2xl border-2 bg-white p-3 transition hover:shadow-md ${b.urgent ? 'border-[#dc3c3d]' : b.count ? 'border-[#fbb315]' : 'border-[#E8E5DE]'}`} data-testid={`my-day-${b.key}`}>
            <span className="flex items-center gap-1 text-xs font-bold text-slate-600">{b.urgent ? <AlertOctagon className="h-4 w-4 text-[#b42324]" /> : b.count ? <TriangleAlert className="h-4 w-4 text-[#8a5a00]" /> : <CheckCircle2 className="h-4 w-4 text-[#067a19]" />}{b.urgent ? 'Urgente' : b.count ? 'Pendiente' : 'Al día'}</span>
            <b className="mt-1 block text-3xl text-[#101D36]">{b.count}</b>
            <span className="block text-sm font-semibold leading-snug text-[#101D36]">{b.label}</span>
            {b.detail && <span className="block text-xs text-slate-500">{b.detail}</span>}
          </Link>
        ))}
      </section>
      <section id="solicitudes" className="space-y-2">
        <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><Inbox className="h-5 w-5 text-[#9A7A2F]" />Solicitudes de líderes</h2>
          <button type="button" onClick={load} disabled={loading} className="flex h-10 w-10 items-center justify-center rounded-xl border bg-white" aria-label="Actualizar"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button></div>
        {data.requests.length ? <div className="grid gap-2 xl:grid-cols-2">{data.requests.map((r) => <RequestCard key={r.request_id} r={r} onAnswered={load} />)}</div> : <p className="rounded-2xl bg-white p-4 text-slate-600">No hay solicitudes pendientes.</p>}
      </section>
      {!compactLinks && <Link to="/como-van-mis-lideres" className="flex min-h-14 items-center justify-between rounded-2xl bg-white px-4 font-semibold text-[#101D36] shadow-sm">¿Cómo van mis líderes?<ChevronRight className="h-5 w-5 text-slate-400" /></Link>}
    </div>
  );
}

export default function MiDiaPage() {
  const { user } = useAuth();
  const [total, setTotal] = useState(null);
  const today = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="my-day-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white lg:px-8">
        <div className="mx-auto max-w-2xl lg:max-w-6xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><CalendarCheck className="h-4 w-4" />{today}</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Mi día</h1>
          <p className="mt-1 text-sm text-white/70">{total === null ? 'Lo que espera tu respuesta.' : total ? `${user?.nombre?.split(' ')[0] || ''}, tienes ${total} ${total === 1 ? 'cosa' : 'cosas'} por resolver.` : 'No tienes nada pendiente. ¡Bendiciones!'}</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl px-4 py-4 lg:max-w-6xl lg:px-8"><MyDayBoard onTotal={setTotal} /></main>
    </div>
  );
}
