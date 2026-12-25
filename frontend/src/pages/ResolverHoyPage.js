import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertOctagon, BellRing, CheckCircle2, ChevronRight, ClipboardCheck, IdCard, List, Loader2, Phone, Search, SkipForward, UserX } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

/* Resolver hoy (coordinación general y pastora): poner a todos al día y dejar Persona 360 completo. */
const norm = (s) => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const hora = (iso) => { if (!iso) return ''; const d = new Date(iso); const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'de la mañana' : h < 19 ? 'de la tarde' : 'de la noche'}`; };

function BehindCard({ p, kinds, onChanged, readOnly }) {
  const { API, getAuthHeaders } = useAuth();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('called');
  const [note, setNote] = useState('');
  const [tell, setTell] = useState(true);
  const [busy, setBusy] = useState('');
  const remind = async () => {
    setBusy('remind');
    try { await axios.post(`${API}/api/resolve-today/remind`, { person_id: p.person_id }, getAuthHeaders()); toast.success(`Le llegó el recordatorio a ${p.name}`); onChanged(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo enviar el recordatorio')); } finally { setBusy(''); }
  };
  const done = async () => {
    setBusy('done');
    try { await axios.post(`${API}/api/resolve-today/done`, { person_id: p.person_id, kind, note, notify_pastor: tell }, getAuthHeaders()); toast.success('Anotado'); setOpen(false); setNote(''); onChanged(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo anotar')); } finally { setBusy(''); }
  };
  return <li className={`rounded-2xl border p-4 ${p.done_today ? 'border-emerald-200 bg-emerald-50/50' : p.color === 'red' ? 'border-red-200 bg-white' : 'border-amber-200 bg-white'}`}>
    <div className="flex items-start gap-3">
      <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-full ${p.color === 'red' ? 'bg-[#dc3c3d]' : 'bg-[#fbb315]'}`} />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-[#101D36]">{p.name}</p>
        {p.groups?.length > 0 && <p className="text-xs text-slate-500">{p.groups.join(' · ')}</p>}
        <ul className="mt-1 space-y-0.5 text-sm text-slate-700">{p.what.map((w) => <li key={w}>• {w}</li>)}</ul>
        {p.done_today && <p className="mt-2 flex items-center gap-1 text-sm font-semibold text-[#067a19]"><CheckCircle2 className="h-4 w-4" />Hoy: {p.done_today.kind}{p.done_today.note ? ` — ${p.done_today.note}` : ''} ({p.done_today.by_name}, {hora(p.done_today.at)})</p>}
      </div>
    </div>
    {p.step && <div className={`mt-3 rounded-xl px-3 py-2 text-sm font-semibold ${p.step.level >= 3 ? 'bg-red-50 text-[#b42324]' : p.step.level === 2 ? 'bg-amber-50 text-[#8a5a00]' : 'bg-[#EEF1F6] text-[#101D36]'}`}>
      {p.step.text}{p.step.wait && <span className="block text-xs font-normal">{p.step.wait}</span>}
    </div>}
    {p.history?.length > 0 && <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Lo que se ha hecho ({p.history.length})</summary>
      <ul className="mt-1 space-y-0.5">{p.history.map((h, i) => <li key={i}>{h.day?.split('-').reverse().join('/')} · {h.kind}{h.note ? ` — ${h.note}` : ''} ({h.by_name})</li>)}</ul></details>}
    {!readOnly && p.step?.level === 3 && <button type="button" onClick={async () => { const note = window.prompt('¿Algo que quieras decirle a la pastora? (opcional)') || ''; try { await axios.post(`${API}/api/resolve-today/escalate`, { person_id: p.person_id, note }, getAuthHeaders()); toast.success('Se lo pasaste a la pastora'); onChanged(); } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo pasar a la pastora')); } }} className="mt-2 min-h-11 w-full rounded-xl bg-[#b42324] font-bold text-white">Pasárselo a la pastora</button>}
    {!readOnly && <div className="mt-3 grid grid-cols-3 gap-2">
      {p.phone ? <a href={`tel:${p.phone}`} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-300 text-sm font-semibold text-[#101D36]"><Phone className="h-4 w-4" />Llamar</a> : <span className="inline-flex min-h-11 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">Sin teléfono</span>}
      <button type="button" disabled={busy === 'remind'} onClick={remind} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-[#C8A951] text-sm font-semibold text-[#7A5F22] disabled:opacity-50">{busy === 'remind' ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}Recordarle</button>
      <button type="button" onClick={() => setOpen(!open)} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-[#101D36] text-sm font-semibold text-white"><CheckCircle2 className="h-4 w-4" />Lo resolví</button>
    </div>}
    {open && !readOnly && <div className="mt-3 space-y-2 rounded-xl bg-[#FBF9F4] p-3">
      <p className="text-sm font-semibold text-[#101D36]">¿Qué hiciste?</p>
      <div className="flex flex-wrap gap-1.5">{Object.entries(kinds).map(([k, label]) => <button key={k} type="button" onClick={() => setKind(k)} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${kind === k ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{label}</button>)}</div>
      <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} placeholder="Cuéntalo en pocas palabras (ej.: lo llamé, dijo que mañana entrega el B-02)" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} className="h-5 w-5" />Avisarle a la pastora</label>
      <button type="button" disabled={busy === 'done'} onClick={done} className="min-h-11 w-full rounded-xl bg-[#067a19] font-bold text-white disabled:opacity-60">Guardar lo que hice</button>
    </div>}
  </li>;
}

const SI_NO = ['Sí', 'No', 'No sabe'];
const WELCOME_Q = [['casado', '¿Es casado/a?', SI_NO], ['hijos', '¿Tiene hijos? ¿Cuántos?'], ['cristiano', '¿Es cristiano/a?', SI_NO], ['iglesia', '¿A qué iglesia va?'],
  ['de_donde', '¿De dónde nos visita?'], ['volver', '¿Quiere volver a visitarnos?', SI_NO], ['seguimiento', '¿Quiere seguimiento?', SI_NO]];

function ProfileCard({ p, onChanged, readOnly }) {
  const { API, getAuthHeaders } = useAuth();
  const [field, setField] = useState(null);
  const [reason, setReason] = useState('');
  const [trying, setTrying] = useState(false);
  const [tryKind, setTryKind] = useState('called');
  const [tryNote, setTryNote] = useState('');
  const saveTry = async () => {
    try { await axios.post(`${API}/api/resolve-today/profile-contact`, { person_id: p.person_id, kind: tryKind, note: tryNote }, getAuthHeaders()); toast.success('Intento anotado'); setTrying(false); setTryNote(''); onChanged(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo anotar')); }
  };
  const [call, setCall] = useState({});
  const saveCall = async (reached) => {
    try { const r = await axios.post(`${API}/api/resolve-today/welcome-call`, { person_id: p.person_id, reached, ...call }, getAuthHeaders()); toast.success(r.data.saved ? 'Contactada y corroborada' : 'Anotado: no contestó'); setField(null); setCall({}); onChanged(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar la llamada')); }
  };
  const [handTo, setHandTo] = useState('consolidacion');
  const [handNote, setHandNote] = useState('');
  const saveHandoff = async () => {
    try { await axios.post(`${API}/api/resolve-today/handoff`, { person_id: p.person_id, to: handTo, note: handNote }, getAuthHeaders()); toast.success('Entrega anotada'); setField(null); setHandNote(''); onChanged(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo anotar la entrega')); }
  };
  const save = async () => {
    try { await axios.post(`${API}/api/resolve-today/exempt`, { person_id: p.person_id, field: field.field, reason }, getAuthHeaders()); toast.success('Justificado'); setField(null); setReason(''); onChanged(); }
    catch (e) { toast.error(apiErrorMessage(e, 'Escribe por qué no se puede conseguir')); }
  };
  return <li className="rounded-2xl border border-[#E8E5DE] bg-white p-4">
    <div className="flex items-start justify-between gap-2">
      <p className="font-semibold text-[#101D36]">{p.name}</p>
      <Link to={`/personas/${p.person_id}`} className="inline-flex min-h-10 shrink-0 items-center gap-1 rounded-xl bg-[#101D36] px-3 text-sm font-semibold text-white"><IdCard className="h-4 w-4" />{readOnly ? 'Ver ficha' : 'Completar ficha'}</Link>
    </div>
    {p.is_new && <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
      <span className="rounded-full bg-[#e7f7ea] px-3 py-1 font-semibold text-[#067a19]">Persona nueva · no necesita foto todavía</span>
      {p.handed_to ? <span className="rounded-full bg-slate-100 px-3 py-1 font-semibold text-slate-700">Entregada a: {p.handed_to}</span> : <span className="rounded-full bg-red-50 px-3 py-1 font-semibold text-[#b42324]">Todavía no se la entregó a nadie</span>}
    </div>}
    <p className="mt-1 text-xs text-slate-500">{readOnly ? 'Le falta:' : 'Le falta (toca un dato si no se puede conseguir):'}</p>
    <div className="mt-1 flex flex-wrap gap-1.5">{p.missing.map((m) => readOnly ? <span key={m.field} className="rounded-full bg-red-50 px-3 py-1.5 text-xs font-semibold text-[#b42324]">{m.label}</span> : <button key={m.field} type="button" onClick={() => setField(m)} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${field?.field === m.field ? 'bg-[#b42324] text-white' : 'bg-red-50 text-[#b42324]'}`}>{m.label}</button>)}</div>
    {p.justified?.length > 0 && <div className="mt-2 rounded-xl bg-slate-50 p-2 text-xs text-slate-600"><p className="font-semibold">Justificado:</p>{p.justified.map((j) => <p key={j.field}>• {j.label}: {j.reason} ({j.by_name})</p>)}</div>}
    {p.history?.length > 0 && <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Intentos para completarla ({p.history.length})</summary>
      <ul className="mt-1 space-y-0.5">{p.history.map((h, i) => <li key={i}>{h.day?.split('-').reverse().join('/')} · {h.kind}{h.note ? ` — ${h.note}` : ''} ({h.by_name})</li>)}</ul></details>}
    {!readOnly && <div className="mt-2 grid grid-cols-2 gap-2">
      {p.phone ? <a href={`tel:${p.phone}`} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-slate-300 text-sm font-semibold text-[#101D36]"><Phone className="h-4 w-4" />Llamar</a> : <span className="inline-flex min-h-11 items-center justify-center rounded-xl border border-dashed border-slate-300 text-xs text-slate-400">Sin teléfono</span>}
      <button type="button" onClick={() => setTrying(!trying)} className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl border border-[#C8A951] text-sm font-semibold text-[#7A5F22]"><ClipboardCheck className="h-4 w-4" />Anotar intento</button>
    </div>}
    {trying && !readOnly && <div className="mt-2 space-y-2 rounded-xl bg-[#FBF9F4] p-3">
      <div className="flex flex-wrap gap-1.5">{[['called', 'Le llamé'], ['wrote', 'Le escribí'], ['reminded', 'Le recordé'], ['other', 'Otra cosa']].map(([k, l]) => <button key={k} type="button" onClick={() => setTryKind(k)} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${tryKind === k ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>{l}</button>)}</div>
      <textarea value={tryNote} onChange={(e) => setTryNote(e.target.value)} rows={2} placeholder="Ej.: no contestó; dijo que manda la foto mañana" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
      <button type="button" onClick={saveTry} className="min-h-11 w-full rounded-xl bg-[#067a19] font-bold text-white">Guardar intento</button>
    </div>}
    {p.welcome_call && <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-semibold text-[#067a19]">✓ Contactada y corroborada ({p.welcome_call.by_name})</summary>
      <ul className="mt-1 space-y-0.5">{WELCOME_Q.filter(([k]) => p.welcome_call.answers?.[k]).map(([k, l]) => <li key={k}>{l} <b>{p.welcome_call.answers[k]}</b></li>)}{p.welcome_call.note && <li>Nota: {p.welcome_call.note}</li>}</ul></details>}
    {field?.field === 'llamada' && !readOnly && <div className="mt-2 space-y-2 rounded-xl bg-[#FBF9F4] p-3">
      <p className="text-sm font-semibold text-[#101D36]">Llámala, termina su ficha y pregúntale…</p>
      {p.phone && <a href={`tel:${p.phone}`} className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-xl bg-[#101D36] text-sm font-semibold text-white"><Phone className="h-4 w-4" />Llamar ahora</a>}
      {WELCOME_Q.map(([k, l, opts]) => <div key={k}><p className="text-sm text-[#101D36]">{l}</p>
        {opts ? <div className="mt-1 flex flex-wrap gap-1.5">{opts.map((o) => <button key={o} type="button" onClick={() => setCall({ ...call, [k]: call[k] === o ? '' : o })} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${call[k] === o ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>{o}</button>)}</div>
          : <input value={call[k] || ''} onChange={(e) => setCall({ ...call, [k]: e.target.value })} className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base" />}</div>)}
      <label className="flex items-start gap-2 rounded-xl border border-[#C8A951] bg-white p-3 text-sm text-[#101D36]"><input type="checkbox" checked={Boolean(call.corroborated)} onChange={(e) => setCall({ ...call, corroborated: e.target.checked })} className="mt-0.5 h-5 w-5" /><span>Le leí los datos que puso en la tableta y los corregí en su ficha (<Link to={`/personas/${p.person_id}`} className="font-semibold underline">abrir ficha</Link>).</span></label>
      <textarea value={call.note || ''} onChange={(e) => setCall({ ...call, note: e.target.value })} rows={2} placeholder="Algo más que dijo (oración, necesidad…)" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
      <div className="flex gap-2"><button type="button" onClick={() => saveCall(false)} className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white text-sm font-semibold">No contestó</button><button type="button" disabled={!call.corroborated} onClick={() => saveCall(true)} className="min-h-11 flex-[2] rounded-xl bg-[#067a19] font-semibold text-white disabled:opacity-50">Contactada y corroborada</button></div>
    </div>}
    {field?.field === 'traspaso' && !readOnly && <div className="mt-2 space-y-2 rounded-xl bg-[#FBF9F4] p-3">
      <p className="text-sm font-semibold text-[#101D36]">¿A quién se la entregaste?</p>
      <div className="flex flex-wrap gap-1.5">{[['consolidacion', 'Consolidación'], ['puerta2', 'Puerta 2'], ['grupo_frontal', 'Grupo frontal de turno'], ['otro', 'Otro']].map(([k, l]) => <button key={k} type="button" onClick={() => setHandTo(k)} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${handTo === k ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>{l}</button>)}</div>
      <textarea value={handNote} onChange={(e) => setHandNote(e.target.value)} rows={2} placeholder="Ej.: se la pasé a la hermana Ana de consolidación" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
      <div className="flex gap-2"><button type="button" onClick={() => setField(null)} className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white font-semibold">Cancelar</button><button type="button" onClick={saveHandoff} className="min-h-11 flex-[2] rounded-xl bg-[#067a19] font-semibold text-white">Guardar entrega</button></div>
    </div>}
    {field && !['traspaso', 'llamada'].includes(field.field) && !readOnly && <div className="mt-2 space-y-2 rounded-xl bg-[#FBF9F4] p-3">
      <p className="text-sm font-semibold text-[#101D36]">«{field.label}» no se puede conseguir porque…</p>
      <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Ej.: investigué y no tiene teléfono; no quiso dar su dirección" className="w-full rounded-xl border border-slate-300 p-3 text-base" />
      <div className="flex gap-2"><button type="button" onClick={() => setField(null)} className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white font-semibold">Cancelar</button><button type="button" disabled={reason.trim().length < 5} onClick={save} className="min-h-11 flex-[2] rounded-xl bg-[#101D36] font-semibold text-white disabled:opacity-50">Guardar justificación</button></div>
    </div>}
  </li>;
}

/** Uno por uno: un solo asunto a la vez, en rojo y arriba. Al resolverlo, sale el siguiente.
 *  Se usa en «Mi día» (pantalla principal de la coordinadora) y en «Asuntos para resolver hoy». */
export function OneByOne({ data, onChanged, onShowList, home = false, preview = false }) {
  const [skipped, setSkipped] = useState([]);
  const queue = useMemo(() => {
    const people = (data?.behind || []).filter((p) => !p.done_today).sort((a, b) => (a.color === 'red' ? 0 : 1) - (b.color === 'red' ? 0 : 1) || (b.step?.level || 0) - (a.step?.level || 0));
    const fichas = data?.show_profiles ? (data?.incomplete || []) : [];
    return [...people.map((p) => ({ type: 'behind', id: `b:${p.person_id}`, p })), ...fichas.map((p) => ({ type: 'profile', id: `f:${p.person_id}`, p }))];
  }, [data]);
  if (!data) return null;
  const left = queue.filter((x) => !skipped.includes(x.id));
  const current = left[0] || queue[0];
  const done = (data.log || []).length;
  const total = queue.length + done;
  if (!queue.length) return <div className="rounded-2xl border-2 border-[#0aac23] bg-[#e7f7ea] p-5 text-center" data-testid="one-by-one-done">
    <p className="text-xl font-bold text-[#067a19]">¡Terminaste todo por hoy!</p>
    <p className="mt-1 text-sm text-slate-700">{done ? `Resolviste ${done} ${done === 1 ? 'asunto' : 'asuntos'} hoy. La pastora ya lo puede ver.` : 'No hay asuntos pendientes.'}</p>
  </div>;
  return <section className="space-y-3 rounded-2xl border-2 border-[#dc3c3d] bg-[#fdeaea] p-3 shadow" data-testid="one-by-one">
    <div className="flex items-center justify-between gap-2 px-1">
      <p className="flex items-center gap-2 text-lg font-bold text-[#b42324]"><AlertOctagon className="h-6 w-6" />{home ? 'URGENTE: ' : ''}{queue.length} {queue.length === 1 ? 'asunto por resolver' : 'asuntos por resolver'}</p>
      {done > 0 && <span className="shrink-0 text-xs font-semibold text-[#067a19]">{done} hechos hoy</span>}
    </div>
    <div className="h-2 overflow-hidden rounded-full bg-white"><div className="h-full rounded-full bg-[#067a19]" style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} /></div>
    <p className="px-1 text-sm text-[#7a1a1b]">Resuélvelo y te sale el siguiente. {current.type === 'behind' ? 'Una persona atrasada:' : 'Una ficha incompleta:'}</p>
    <ul className={preview ? 'pointer-events-none' : ''}>{current.type === 'behind'
      ? <BehindCard key={current.id} p={current.p} kinds={data.kinds} onChanged={onChanged} readOnly={false} />
      : <ProfileCard key={current.id} p={current.p} onChanged={onChanged} readOnly={false} />}</ul>
    {!preview && <div className="flex flex-wrap gap-2">
      {queue.length > 1 && <button type="button" onClick={() => setSkipped(left.length > 1 ? [...skipped, current.id] : [])} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white font-semibold text-[#101D36]" data-testid="one-by-one-skip"><SkipForward className="h-4 w-4" />Dejar para después</button>}
      <button type="button" onClick={onShowList} className="inline-flex min-h-11 flex-1 items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white font-semibold text-[#101D36]"><List className="h-4 w-4" />Ver toda la lista<ChevronRight className="h-4 w-4" /></button>
    </div>}
  </section>;
}

/** Para «Mi día»: carga sola y se refresca. */
export function UrgentResolve() {
  const { API, getAuthHeaders } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const load = useCallback(() => axios.get(`${API}/api/resolve-today`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData(null)), [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  if (!data) return <div className="flex min-h-16 items-center justify-center rounded-2xl bg-[#fdeaea]"><Loader2 className="h-6 w-6 animate-spin text-[#b42324]" /></div>;
  return <OneByOne data={data} onChanged={load} onShowList={() => navigate('/resolver-hoy?lista=1')} home />;
}

export default function ResolverHoyPage() {
  const { API, getAuthHeaders, user } = useAuth();
  // La pastora solo mira (Pamela es quien actúa).
  const readOnly = ['pastor', 'pastora'].includes(String(user?.rol || '').toLowerCase()) || String(user?.access_level || '').toLowerCase() === 'pastor';
  const [data, setData] = useState(null);
  const [tab, setTab] = useState('profiles');
  const [q, setQ] = useState('');
  const [fieldFilter, setFieldFilter] = useState(null);
  const [params] = useSearchParams();
  const [listMode, setListMode] = useState(readOnly || params.get('lista') === '1');
  const [peek, setPeek] = useState(false); // la pastora mira lo que le sale ahora mismo a Pamela
  const load = useCallback(() => axios.get(`${API}/api/resolve-today`, getAuthHeaders()).then((r) => setData(r.data)).catch((e) => toast.error(apiErrorMessage(e, 'No se pudo cargar'))), [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (data && !data.show_profiles && tab === 'profiles') setTab('behind'); }, [data, tab]);
  const behind = useMemo(() => (data?.behind || []).filter((p) => !q || norm(p.name).includes(norm(q))), [data, q]);
  const incomplete = useMemo(() => (data?.incomplete || []).filter((p) => (!q || norm(p.name).includes(norm(q))) && (!fieldFilter || p.missing.some((m) => m.field === fieldFilter))), [data, q, fieldFilter]);
  const pendingBehind = (data?.behind || []).filter((p) => !p.done_today).length;
  const tabBtn = (key, label) => <button type="button" onClick={() => setTab(key)} className={`min-h-12 flex-1 text-sm font-semibold ${tab === key ? 'border-b-2 border-[#C8A951] text-[#101D36]' : 'text-slate-500'}`}>{label}</button>;

  return <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5 pb-24" data-testid="resolve-today-page">
    <header className="rounded-2xl bg-gradient-to-br from-[#101D36] to-[#24365c] p-5 text-white">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E9C77B]"><ClipboardCheck className="h-4 w-4" />{readOnly ? 'Solo la pastora' : 'Coordinación general'}</p>
      <h1 className="mt-1 font-['Spectral'] text-2xl font-bold">{readOnly ? '¿Cómo va la coordinación general?' : 'Asuntos para resolver hoy'}</h1>
      <p className="mt-1 text-sm text-white/75">Acompaña a cada persona hasta que se ponga al día. Lo que hagas queda anotado y la pastora se entera.</p>
      {data && <div className={`mt-3 grid gap-2 text-center ${data.show_profiles ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <div className="rounded-xl bg-white/10 p-2"><p className="text-2xl font-bold">{pendingBehind}</p><p className="text-[11px] text-white/70">personas por atender</p></div>
        {data.show_profiles && <div className="rounded-xl bg-white/10 p-2"><p className="text-2xl font-bold">{data.incomplete_total}</p><p className="text-[11px] text-white/70">fichas incompletas</p></div>}
        <div className="rounded-xl bg-white/10 p-2"><p className="text-2xl font-bold">{data.log.length}</p><p className="text-[11px] text-white/70">cosas hechas hoy</p></div>
      </div>}
    </header>
    {!data ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" /> : <>
      {readOnly && <button type="button" onClick={() => setPeek(!peek)} className="min-h-12 w-full rounded-xl border-2 border-[#101D36] bg-white font-bold text-[#101D36]" data-testid="peek-coordinator">{peek ? 'Cerrar lo que ve Pamela' : '👁 Ver lo que le sale a Pamela ahora'}</button>}
      {readOnly && peek && <div className="space-y-2 rounded-2xl border-4 border-dashed border-slate-300 bg-[#F8F6F0] p-3" data-testid="peek-coordinator-view">
        <p className="text-center text-xs font-semibold uppercase tracking-wide text-slate-500">Así le sale ahora a Pamela en «Mi día» · solo para mirar · ella no se entera</p>
        <OneByOne data={data} onChanged={load} onShowList={() => {}} home preview />
      </div>}
      {!readOnly && !listMode && <OneByOne data={data} onChanged={load} onShowList={() => setListMode(true)} />}
      {!readOnly && listMode && <button type="button" onClick={() => setListMode(false)} className="min-h-11 w-full rounded-xl bg-[#b42324] font-bold text-white" data-testid="one-by-one-back">Resolver uno por uno</button>}
      {data.health && (() => {
        const h = data.health;
        const tone = h.color === 'green' ? ['#067a19', '#e7f7ea', '#0aac23', '🟢 Al día'] : h.color === 'yellow' ? ['#8a5a00', '#fff4d6', '#fbb315', '🟡 En camino'] : ['#b42324', '#fdeaea', '#dc3c3d', '🔴 Atrasada'];
        const Tile = ({ n, label, sub }) => <div className="rounded-xl bg-white p-3"><p className="text-3xl font-bold" style={{ color: tone[0] }}>{n}</p><p className="text-sm font-semibold text-[#101D36]">{label}</p>{sub && <p className="text-xs text-slate-500">{sub}</p>}</div>;
        return <div className="rounded-2xl border-2 p-4" style={{ borderColor: tone[2], background: tone[1] }} data-testid="coordination-health">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-600">¿Cómo va la coordinadora general?</p>
          <p className="mt-0.5 text-xl font-bold" style={{ color: tone[0] }}>{tone[3]}</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <Tile n={h.unattended} label={`de ${h.behind} personas atrasadas`} sub="llevan 2 días o más sin que nadie las atienda" />
            <Tile n={h.actions_7d} label="cosas hechas en 7 días" sub={`trabajó ${h.days_active_7d} de los últimos 7 días`} />
            <Tile n={h.incomplete} label="fichas incompletas" sub={h.incomplete_week_ago != null ? `hace una semana: ${h.incomplete_week_ago}` : 'todavía no hay dato de hace una semana'} />
          </div>
          {!data.profiles_for_coordination && <p className="mt-2 text-xs text-slate-600">Las fichas todavía no están activadas para Pamela, así que no cuentan en su calificación.</p>}
        </div>;
      })()}
      {listMode && <>
      <div className="flex rounded-2xl border border-[#E8E5DE] bg-white">{data.show_profiles && tabBtn('profiles', `Fichas (${data.incomplete_total})`)}{tabBtn('behind', `Equipos y líderes (${pendingBehind})`)}{tabBtn('log', `Hecho hoy (${data.log.length})`)}</div>
      {tab !== 'log' && <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar persona" className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-base" /></div>}
      {tab === 'behind' && (behind.length ? <ul className="space-y-3">{behind.sort((a, b) => Number(Boolean(a.done_today)) - Number(Boolean(b.done_today))).map((p) => <BehindCard key={p.person_id} p={p} kinds={data.kinds} onChanged={load} readOnly={readOnly} />)}</ul>
        : <p className="rounded-2xl bg-emerald-50 p-4 text-center font-semibold text-[#067a19]">¡Todos al día! No hay nadie atrasado.</p>)}
      {tab === 'profiles' && data.by_field?.length > 0 && <div className="rounded-2xl border border-[#E8E5DE] bg-white p-3">
        <p className="mb-2 text-sm font-semibold text-[#101D36]">Qué falta en Persona 360 (toca para ver quiénes)</p>
        {data.new_people > 0 && <p className="mb-2 rounded-xl bg-[#e7f7ea] px-3 py-2 text-xs text-[#067a19]">{data.new_people} {data.new_people === 1 ? 'persona nueva (visita de la tableta o nuevo creyente) no cuenta' : 'personas nuevas (visitas de la tableta o nuevos creyentes) no cuentan'} para foto, membresía, carné ni célula. A ellas se les pide la llamada y la entrega.</p>}
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">{data.by_field.map((f) => <button key={f.field} type="button" onClick={() => setFieldFilter(fieldFilter === f.field ? null : f.field)} className={`flex min-h-11 items-center justify-between rounded-xl px-3 text-left text-sm ${fieldFilter === f.field ? 'bg-[#101D36] text-white' : 'bg-red-50 text-[#7a1a1b]'}`}><span>{f.count} {f.count === 1 ? 'perfil necesita' : 'perfiles necesitan'} <b>{f.label.toLowerCase()}</b></span><span className="text-xs">{fieldFilter === f.field ? 'quitar filtro' : 'ver'}</span></button>)}</div>
      </div>}
      {tab === 'profiles' && (incomplete.length ? <ul className="space-y-3">{incomplete.map((p) => <ProfileCard key={p.person_id} p={p} onChanged={load} readOnly={readOnly} />)}</ul>
        : <p className="rounded-2xl bg-emerald-50 p-4 text-center font-semibold text-[#067a19]">Todas las fichas están completas.</p>)}
      {tab === 'log' && (data.log.length ? <ul className="space-y-2">{data.log.map((a, i) => <li key={i} className="rounded-xl border border-[#E8E5DE] bg-white p-3 text-sm"><p className="font-semibold text-[#101D36]">{a.person_name} · {a.kind}</p>{a.note && <p className="text-slate-700">{a.note}</p>}<p className="text-xs text-slate-500">{a.by_name} · {hora(a.at)}</p></li>)}</ul>
        : <p className="flex items-center gap-2 rounded-2xl bg-white p-4 text-sm text-slate-500"><UserX className="h-4 w-4" />Todavía no se ha anotado nada hoy.</p>)}
      </>}
    </>}
  </div>;
}
