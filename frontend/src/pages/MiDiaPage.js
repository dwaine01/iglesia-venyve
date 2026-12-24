import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertOctagon, CalendarCheck, CheckCircle2, ChevronRight, Clock, Inbox, Loader2, Phone, RefreshCw, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { VerseCard } from '../components/common/VerseCard';
import { UpcomingActivitiesCard } from '../components/common/UpcomingActivitiesCard';
import { useAuth } from '../context/AuthContext';
import { isGeneralCoordinator, isPastoralAuthority } from '../lib/accessControl';
import { UrgentResolve } from './ResolverHoyPage';
import { apiErrorMessage } from '../lib/apiErrors';

const fmtDay = (v) => (v ? new Date(`${v}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '');

function RequestDetail({ r, onAnswered, onClose }) {
  const { API, getAuthHeaders } = useAuth();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const send = async (status) => {
    if (status === 'declined' && !note.trim()) { toast.error('Escribe por qué no procede'); return; }
    setBusy(status);
    try { await axios.post(`${API}/api/leadership-requests/${r.request_id}/answer`, { status, answer: note.trim() || null }, getAuthHeaders()); toast.success(`Respondida. ${r.from_name || 'Quien la envió'} recibe el aviso.`); onAnswered(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo responder')); } finally { setBusy(''); }
  };
  return (
    <div className="rounded-2xl border-2 border-[#101D36] bg-white p-4 shadow-md" data-testid={`request-detail-${r.request_id}`}>
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase text-[#9A7A2F]">Solicitud de</p>
          <p className="text-lg font-bold text-[#101D36]">{r.from_person_id ? <Link to={`/personas/${r.from_person_id}`} className="underline decoration-[#C8A951] underline-offset-4">{r.from_name || 'Ver perfil'}</Link> : (r.from_name || 'Nombre no disponible')}</p>
          {r.from_role && <p className="text-sm text-[#9A7A2F]">{r.from_role}</p>}
        </div>
        <button type="button" onClick={onClose} className="min-h-10 rounded-lg border px-3 text-sm">Cerrar</button>
      </div>
      <p className="mt-2 text-[17px] font-semibold text-[#101D36]">{r.title}</p>
      <p className="text-xs text-slate-500">Para {r.target_label} · enviada {r.created_at ? new Date(r.created_at).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}{r.due_date ? ` · para el ${fmtDay(r.due_date)}` : ''}</p>
      {r.detail && <p className="mt-2 whitespace-pre-line rounded-xl bg-[#F8F6F0] p-3 text-[15px] text-slate-800"><b>Justificación:</b> {r.detail}</p>}
      {r.person && <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-[#F8F6F0] p-3 text-sm"><span>Persona relacionada: <b>{r.person.name}</b></span>{r.person.phone && <a href={`tel:${r.person.phone}`} className="inline-flex min-h-10 items-center gap-1 rounded-lg bg-[#101D36] px-3 font-semibold text-white"><Phone className="h-4 w-4" />Llamar</a>}<Link to={`/personas/${r.person.person_id}`} className="text-[#0879BE] underline">Ver perfil</Link></div>}
      {r.answer && <p className="mt-2 rounded-lg bg-[#F8F6F0] p-2 text-sm text-slate-700">Tu respuesta anterior: {r.answer}</p>}
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Tu respuesta (opcional; obligatoria si no procede)" className="mt-3 w-full rounded-xl border border-slate-300 p-2 text-[15px]" />
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <button type="button" disabled={Boolean(busy)} onClick={() => send('done')} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-emerald-700 text-sm font-bold text-white">{busy === 'done' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}Resuelta</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => send('in_progress')} className="min-h-11 rounded-xl border border-slate-300 text-sm font-semibold">En proceso</button>
        <button type="button" disabled={Boolean(busy)} onClick={() => send('declined')} className="min-h-11 rounded-xl border border-red-300 text-sm font-semibold text-red-700">No procede</button>
      </div>
    </div>
  );
}

// Recuadro pequeño de una solicitud: quién la pide primero, luego qué pide.
function RequestTile({ r, onOpen }) {
  return (
    <button type="button" onClick={onOpen} className={`block w-full rounded-xl border-l-4 bg-white p-3 text-left shadow-sm transition hover:shadow-md ${r.overdue ? 'border-[#dc3c3d]' : r.priority === 'alta' ? 'border-[#fbb315]' : 'border-[#D9D4C7]'}`} data-testid={`request-${r.request_id}`}>
      <p className="text-xs text-slate-500">Solicitud de</p>
      <p className="truncate text-[15px] font-bold text-[#101D36]">{r.from_name || 'Nombre no disponible'}</p>
      {r.from_role && <p className="truncate text-xs text-[#9A7A2F]">{r.from_role}</p>}
      <p className="mt-1 line-clamp-2 text-sm text-slate-800">{r.title}</p>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {r.overdue && <span className="inline-flex items-center gap-1 rounded-full bg-[#fdecec] px-2 py-0.5 text-[11px] font-bold text-[#b42324]"><AlertOctagon className="h-3 w-3" />Vencida</span>}
        {r.priority === 'alta' && <span className="inline-flex items-center gap-1 rounded-full bg-[#fff6dd] px-2 py-0.5 text-[11px] font-bold text-[#8a5a00]"><TriangleAlert className="h-3 w-3" />Urgente</span>}
        {r.status === 'in_progress' && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-700"><Clock className="h-3 w-3" />En proceso</span>}
        {r.due_date && <span className="rounded-full bg-[#F8F6F0] px-2 py-0.5 text-[11px] text-slate-600">Para el {fmtDay(r.due_date)}</span>}
      </div>
    </button>
  );
}

// Tablero del día (se usa en «Mi día» y en el inicio de la pastora).
// Solo muestra lo que tiene algo; las solicitudes se abren al tocar su recuadro.
export function MyDayBoard({ onTotal }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showRequests, setShowRequests] = useState(() => window.location.hash === '#solicitudes');
  const [openId, setOpenId] = useState(null);
  const load = useCallback(async () => {
    setLoading(true);
    try { const res = await axios.get(`${API}/api/leadership-requests/my-day`, getAuthHeaders()); setData(res.data); setError(''); setOpenId(null); if (onTotal) onTotal(res.data.total); }
    catch (e) { setError(apiErrorMessage(e, 'No se pudo cargar tu día')); } finally { setLoading(false); }
  }, [API, getAuthHeaders, onTotal]);
  useEffect(() => { load(); }, [load]);
  if (error) return <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>;
  if (!data) return <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;
  const active = data.blocks.filter((b) => b.count > 0).sort((x, y) => (y.urgent > 0) - (x.urgent > 0));
  const opened = data.requests.find((r) => r.request_id === openId);
  return (
    <div className="space-y-4" data-testid="my-day-board">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[#101D36]">Lo que tienes pendiente</h2>
        <button type="button" onClick={load} disabled={loading} className="flex h-10 w-10 items-center justify-center rounded-xl border bg-white" aria-label="Actualizar"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      {!active.length && <p className="flex items-center gap-2 rounded-2xl bg-white p-4 text-[15px] text-[#067a19] shadow-sm"><CheckCircle2 className="h-5 w-5" />Todo al día. No hay nada pendiente.</p>}
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3" data-testid="my-day-blocks">
        {active.map((b) => {
          const body = (
            <>
              <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-xl font-extrabold ${b.urgent ? 'bg-[#fdecec] text-[#b42324]' : 'bg-[#fff6dd] text-[#8a5a00]'}`}>{b.count}</span>
              <span className="min-w-0 flex-1">
                <b className="block text-[16px] leading-snug text-[#101D36]">{b.label}</b>
                <span className="flex items-center gap-1 text-xs text-slate-600">{b.urgent ? <AlertOctagon className="h-3.5 w-3.5 text-[#b42324]" /> : <TriangleAlert className="h-3.5 w-3.5 text-[#8a5a00]" />}{b.urgent ? `${b.urgent} urgente${b.urgent === 1 ? '' : 's'}` : 'Pendiente'}{b.detail ? ` · ${b.detail}` : ''}</span>
              </span>
              <ChevronRight className={`h-5 w-5 shrink-0 text-slate-400 ${b.key === 'requests' && showRequests ? 'rotate-90' : ''}`} />
            </>
          );
          const cls = `flex min-h-20 w-full items-center gap-3 rounded-2xl border-2 bg-white px-4 py-3 text-left shadow-sm transition hover:shadow-md ${b.urgent ? 'border-[#dc3c3d]' : 'border-[#fbb315]'}`;
          return b.key === 'requests'
            ? <button type="button" key={b.key} onClick={() => setShowRequests((v) => !v)} aria-expanded={showRequests} className={cls} data-testid="my-day-requests">{body}</button>
            : <Link key={b.key} to={b.link} className={cls} data-testid={`my-day-${b.key}`}>{body}</Link>;
        })}
      </div>
      {showRequests && data.requests.length > 0 && <section id="solicitudes" className="space-y-2 rounded-2xl bg-[#EFEBE0] p-3">
        <h3 className="flex items-center gap-2 font-bold text-[#101D36]"><Inbox className="h-5 w-5 text-[#9A7A2F]" />Solicitudes de líderes ({data.requests.length})</h3>
        {opened ? <RequestDetail r={opened} onAnswered={load} onClose={() => setOpenId(null)} />
          : <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{data.requests.map((r) => <RequestTile key={r.request_id} r={r} onOpen={() => setOpenId(r.request_id)} />)}</div>}
      </section>}
    </div>
  );
}

export default function MiDiaPage() {
  const { user } = useAuth();
  const coordinator = isGeneralCoordinator(user) && !isPastoralAuthority(user);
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
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-4 lg:max-w-6xl lg:px-8">{coordinator ? <UrgentResolve /> : <Link to="/resolver-hoy" className="flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-[#b42324] px-4 text-lg font-bold text-white shadow" data-testid="mi-dia-resolver-hoy">📋 Asuntos para resolver hoy</Link>}<VerseCard /><UpcomingActivitiesCard /><MyDayBoard onTotal={setTotal} /></main>
    </div>
  );
}
