import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertOctagon, CalendarClock, CheckCircle2, ClipboardList, FilePlus2, Gauge, Inbox, Loader2, Search, Send, TriangleAlert, Users, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { isPastoralAuthority } from '../lib/accessControl';
import { loadCatalog } from './FormularioPage';
import { ReportBox, ReportLine } from '../components/front-groups/ReportBox';
import { CompliancePanel, DeliveryLabel, ScheduleSettings } from '../components/cap-forms/CompliancePanel';

/* Formularios CAP: «Mis formularios» para todos (lo que me pidieron, lo que envié) y, para la
 * coordinación general y la pastora, «Recibidos», «Pedir» y «Pedidos». */

const STATUS_STYLE = { draft: 'bg-slate-100 text-slate-700', submitted: 'bg-sky-100 text-sky-800', returned: 'bg-amber-100 text-amber-900', reviewed: 'bg-emerald-100 text-emerald-800' };
const REQ_STATUS = { pending: ['Pendiente', 'bg-amber-100 text-amber-900'], submitted: ['Enviado', 'bg-emerald-100 text-emerald-800'], cancelled: ['Cancelado', 'bg-slate-100 text-slate-600'] };
const fmtDay = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '');
const Card = ({ children, className = '', ...rest }) => <div className={`rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm ${className}`} {...rest}>{children}</div>;
const Code = ({ code }) => <span className="rounded bg-[#101D36] px-2 py-0.5 text-sm font-bold text-white">{code}</span>;

function SubmissionRow({ item, to, showAuthor }) {
  return (
    <Link to={to} className="block rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm hover:bg-[#FBFAF7]" data-testid={`cap-row-${item.submission_id}`}>
      <div className="flex flex-wrap items-center gap-2"><Code code={item.form_code} /><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLE[item.status]}`}>{item.status_label}</span></div>
      <p className="mt-1 text-[16px] font-semibold text-[#101D36]">{item.form_title}</p>
      {item.summary && <p className="text-sm text-slate-600">{item.summary}</p>}
      {showAuthor && <p className="mt-1 text-sm text-slate-700"><b>{item.author_name || 'Sin nombre'}</b>{item.context?.groups?.length ? ` · ${item.context.groups.join(', ')}` : ''}{item.context?.cell_name ? ` · Célula ${item.context.cell_name}` : ''}</p>}
      <p className="mt-0.5 text-xs text-slate-500">{item.submitted_at ? `Enviado ${fmtDay(item.submitted_at)}` : `Editado ${fmtDay(item.updated_at)}`}{item.highlight ? ` · ${item.highlight}` : ''}</p>
    </Link>
  );
}

// ------------------------------------------------------------------ mis formularios
function Mine({ catalog }) {
  const { API, getAuthHeaders } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [due, setDue] = useState([]);
  const [starting, setStarting] = useState('');
  useEffect(() => {
    axios.get(`${API}/api/cap-forms/mine`, getAuthHeaders()).then((r) => setData(r.data)).catch((e) => toast.error(apiErrorMessage(e, 'No se pudieron cargar tus formularios')));
    axios.get(`${API}/api/cap-forms/obligations/mine`, getAuthHeaders()).then((r) => setDue(r.data.items || [])).catch(() => setDue([]));
  }, [API, getAuthHeaders]);
  const start = async (formCode, requestId, prefill, busyKey) => {
    setStarting(busyKey || requestId || formCode);
    try {
      const response = await axios.post(`${API}/api/cap-forms/submissions`, { form_code: formCode, request_id: requestId || null, prefill: prefill || {} }, getAuthHeaders());
      navigate(`/formularios/llenar/${response.data.submission_id}`);
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo abrir el formulario')); setStarting(''); }
  };
  if (!data) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /></div>;
  const startable = catalog.forms.filter((form) => form.can_start);
  const open = data.submissions.filter((item) => ['draft', 'returned'].includes(item.status));
  const sent = data.submissions.filter((item) => ['submitted', 'reviewed'].includes(item.status));
  return (
    <div className="space-y-5" data-testid="cap-mine">
      {due.length > 0 && (
        <section className="space-y-2" data-testid="cap-due">
          <h2 className="text-lg font-semibold text-[#101D36]">Te toca entregar</h2>
          <p className="text-sm text-slate-600">Según el calendario del Modelo CAP. No hace falta que te lo pidan: si vence y no lo envías, sales atrasado.</p>
          {due.map((item) => (
            <Card key={item.key} className={item.status === 'overdue' ? 'border-rose-300' : item.status === 'excused' ? 'border-amber-300' : ''} data-testid={`cap-due-${item.form_code}`}>
              <div className="flex flex-wrap items-center gap-2"><Code code={item.form_code} /><DeliveryLabel status={item.status} /></div>
              <p className="mt-1 text-[17px] font-bold text-[#101D36]">{item.form_title}</p>
              <p className="text-[15px] text-slate-700">{item.period_label}{item.ctx_label ? ` · ${item.ctx_label}` : ''}</p>
              <p className={`text-sm ${item.status === 'overdue' ? 'font-semibold text-rose-700' : 'text-slate-500'}`}>{item.status === 'overdue' ? 'Venció' : 'Vence'} el {fmtDay(item.due)}{item.returned ? ' · te lo devolvieron para corregir' : ''}</p>
              <button type="button" onClick={() => start(item.form_code, null, item.prefill, item.key)} disabled={Boolean(starting)} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid={`cap-due-fill-${item.form_code}`}>
                {starting === item.key ? <Loader2 className="h-5 w-5 animate-spin" /> : <FilePlus2 className="h-5 w-5" />}Llenar ahora
              </button>
              {item.status !== 'pending' && <div className="mt-3"><ReportBox kind="obligation" itemId={item.key} current={item.excuse} title="¿Por qué no lo has enviado? Déjale el motivo a tu coordinación" /></div>}
            </Card>
          ))}
        </section>
      )}
      {data.requests.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-[#101D36]">Te pidieron llenar</h2>
          {data.requests.map((request) => (
            <Card key={request.request_id} className={request.overdue ? 'border-rose-300' : 'border-amber-300'} data-testid={`cap-request-${request.request_id}`}>
              <div className="flex items-center gap-2"><Code code={request.form_code} />{request.due_date && <span className={`inline-flex items-center gap-1 text-sm font-semibold ${request.overdue ? 'text-rose-700' : 'text-amber-900'}`}><CalendarClock className="h-4 w-4" />{request.overdue ? 'Venció el' : 'Antes del'} {fmtDay(request.due_date)}</span>}</div>
              <p className="mt-1 text-[17px] font-bold text-[#101D36]">{request.form_title}</p>
              {request.note && <p className="text-[15px] text-slate-700">«{request.note}»</p>}
              <p className="text-xs text-slate-500">Lo pidió {request.requested_by_name}</p>
              <div className="mt-3"><ReportBox kind="form_request" itemId={request.request_id} current={request.last_report} title="¿No lo puedes llenar a tiempo? Avísale a la coordinación" /></div>
              <button type="button" onClick={() => start(request.form_code, request.request_id)} disabled={Boolean(starting)} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid={`cap-request-fill-${request.request_id}`}>
                {starting === request.request_id ? <Loader2 className="h-5 w-5 animate-spin" /> : <FilePlus2 className="h-5 w-5" />}{request.submission_id ? 'Seguir llenando' : 'Llenar ahora'}
              </button>
            </Card>
          ))}
        </section>
      )}
      {open.length > 0 && <section className="space-y-2"><h2 className="text-lg font-semibold text-[#101D36]">Sin terminar o para corregir</h2>{open.map((item) => <SubmissionRow key={item.submission_id} item={item} to={`/formularios/llenar/${item.submission_id}`} />)}</section>}
      {startable.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-semibold text-[#101D36]">Elegir un formulario para llenar</h2>
          <p className="text-sm text-slate-600">Cualquiera puede llenar el formulario que necesite. Al enviarlo le llega a la coordinación general y a la pastora.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {startable.map((form) => (
              <button type="button" key={form.code} onClick={() => start(form.code)} disabled={Boolean(starting)} className="flex min-h-14 items-center gap-3 rounded-xl border border-[#D9D4C7] bg-white px-3 text-left" data-testid={`cap-start-${form.code}`}>
                <Code code={form.code} /><span className="min-w-0 text-[15px] font-semibold text-[#101D36]">{form.title}{form.meta?.['Responsable y frecuencia'] && <span className="block text-xs font-normal text-slate-500">{form.meta['Responsable y frecuencia']}</span>}</span>{starting === form.code && <Loader2 className="ml-auto h-4 w-4 animate-spin" />}
              </button>
            ))}
          </div>
        </section>
      )}
      <section className="space-y-2"><h2 className="text-lg font-semibold text-[#101D36]">Enviados</h2>{sent.length ? sent.map((item) => <SubmissionRow key={item.submission_id} item={item} to={`/formularios/ver/${item.submission_id}`} />) : <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600">Todavía no has enviado formularios.</p>}</section>
      {!due.length && !data.requests.length && !startable.length && !data.submissions.length && <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600">Cuando la coordinación general te pida un formulario, aparecerá aquí y te llegará un aviso.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ coordinación: recibidos
function Received({ catalog }) {
  const { API, getAuthHeaders } = useAuth();
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('submitted');
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    axios.get(`${API}/api/cap-forms/inbox`, { ...getAuthHeaders(), params: { form_code: code || undefined, status: status || undefined } }).then((r) => setData(r.data)).catch((e) => toast.error(apiErrorMessage(e, 'No se pudieron cargar los recibidos')));
  }, [API, getAuthHeaders, code, status]);
  const countFor = (formCode) => Object.values(data?.counts?.[formCode] || {}).reduce((a, b) => a + b, 0);
  return (
    <div className="space-y-3" data-testid="cap-received">
      <div className="flex flex-wrap gap-2">{[['submitted', 'Por revisar'], ['returned', 'Devueltos'], ['reviewed', 'Revisados'], ['', 'Todos']].map(([key, label]) => <button type="button" key={key || 'all'} onClick={() => setStatus(key)} aria-pressed={status === key} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${status === key ? 'bg-[#101D36] text-white' : 'border border-[#D9D4C7] bg-white text-slate-700'}`}>{label}</button>)}</div>
      <select value={code} onChange={(e) => setCode(e.target.value)} className="h-12 w-full rounded-xl border border-[#D9D4C7] bg-white px-3 text-base">
        <option value="">Todos los formularios</option>
        {catalog.forms.map((form) => <option key={form.code} value={form.code}>{form.code} · {form.title}{data ? ` (${countFor(form.code)})` : ''}</option>)}
      </select>
      {!data ? <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /></div>
        : data.items.length ? data.items.map((item) => <SubmissionRow key={item.submission_id} item={item} to={`/formularios/ver/${item.submission_id}`} showAuthor />)
          : <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600">No hay formularios {status === 'submitted' ? 'por revisar' : 'en esta lista'}.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ coordinación: pedir
function RequestForm({ catalog, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const [code, setCode] = useState('');
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [chosen, setChosen] = useState([]);
  const [due, setDue] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [audiences, setAudiences] = useState([]);
  const [audience, setAudience] = useState('');
  useEffect(() => { axios.get(`${API}/api/cap-forms/options/audiences`, getAuthHeaders()).then((r) => setAudiences(r.data.items || [])).catch(() => setAudiences([])); }, [API, getAuthHeaders]);
  useEffect(() => {
    const timer = setTimeout(() => {
      axios.get(`${API}/api/cap-forms/options/accounts`, { ...getAuthHeaders(), params: { q } }).then((r) => setResults(r.data.items || [])).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(timer);
  }, [API, getAuthHeaders, q]);
  const toggle = (account) => setChosen((list) => (list.some((item) => item.user_id === account.user_id) ? list.filter((item) => item.user_id !== account.user_id) : [...list, account]));
  const submit = async () => {
    setBusy(true);
    try {
      const response = await axios.post(`${API}/api/cap-forms/requests`, { form_code: code, user_ids: chosen.map((item) => item.user_id), audience: audience || null, due_date: due || null, note: note.trim() || null }, getAuthHeaders());
      toast.success(`Pedido enviado a ${response.data.created} ${response.data.created === 1 ? 'persona' : 'personas'}`);
      setChosen([]); setAudience(''); setNote(''); setDue(''); onDone();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo enviar el pedido')); } finally { setBusy(false); }
  };
  const form = catalog.forms.find((item) => item.code === code);
  return (
    <div className="space-y-4" data-testid="cap-request-form">
      <Card>
        <p className="mb-2 text-[16px] font-semibold text-[#101D36]">1. ¿Qué formulario?</p>
        <select value={code} onChange={(e) => setCode(e.target.value)} className="h-12 w-full rounded-xl border border-[#D9D4C7] bg-white px-3 text-base" data-testid="cap-request-code">
          <option value="">Escoge el formulario…</option>
          {catalog.forms.map((item) => <option key={item.code} value={item.code}>{item.code} · {item.title}</option>)}
        </select>
        {form?.meta?.['Responsable y frecuencia'] && <p className="mt-2 text-sm text-slate-600"><b>Lo llena normalmente:</b> {form.meta['Responsable y frecuencia']}</p>}
      </Card>
      <Card>
        <p className="mb-2 text-[16px] font-semibold text-[#101D36]">2. ¿A quién se lo pides?</p>
        <p className="text-sm text-slate-600">A todo un grupo de una vez:</p>
        <div className="mb-3 mt-1 grid gap-2">
          {audiences.map((item) => (
            <button type="button" key={item.key} onClick={() => setAudience(audience === item.key ? '' : item.key)} aria-pressed={audience === item.key}
              className={`flex min-h-12 items-center justify-between gap-2 rounded-xl border px-3 text-left text-[15px] ${audience === item.key ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#D9D4C7] bg-white text-[#101D36]'}`} data-testid={`cap-audience-${item.key}`}>
              <span className="flex items-center gap-2"><Users className="h-4 w-4" />{item.label}</span><span className="text-xs opacity-80">{item.accounts} con cuenta{item.people > item.accounts ? ` de ${item.people}` : ''}</span>
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-600">O personas una por una:</p>
        {chosen.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{chosen.map((item) => <span key={item.user_id} className="inline-flex min-h-10 items-center gap-1 rounded-full bg-[#F3EFE4] pl-3 pr-1 text-[15px] text-[#5C4A1E]">{item.name}<button type="button" onClick={() => toggle(item)} className="h-8 w-8 rounded-full" aria-label="Quitar"><X className="mx-auto h-4 w-4" /></button></span>)}</div>}
        <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre…" className="h-12 w-full rounded-xl border border-[#D9D4C7] bg-white pl-9 pr-3 text-base" data-testid="cap-request-search" /></div>
        <ul className="mt-2 max-h-72 divide-y divide-[#EEECE6] overflow-y-auto rounded-xl border border-[#E8E5DE]">
          {results.map((account) => { const on = chosen.some((item) => item.user_id === account.user_id); return (
            <li key={account.user_id}><button type="button" onClick={() => toggle(account)} aria-pressed={on} className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 text-left text-[15px] ${on ? 'bg-[#FBF6EA] font-semibold' : ''}`}>{account.name}<span className={`h-5 w-5 rounded border-2 ${on ? 'border-[#101D36] bg-[#101D36]' : 'border-slate-300'}`} aria-hidden="true" /></button></li>
          ); })}
          {!results.length && <li className="p-3 text-sm text-slate-500">Sin resultados. Solo aparecen personas con cuenta en la plataforma.</li>}
        </ul>
      </Card>
      <Card>
        <p className="mb-2 text-[16px] font-semibold text-[#101D36]">3. Fecha límite y nota (opcional)</p>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} className="h-12 w-full rounded-xl border border-[#D9D4C7] bg-white px-3 text-base" />
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1000} placeholder="Por ejemplo: «Es el reporte de noviembre de tu célula»" className="mt-2 w-full rounded-xl border border-[#D9D4C7] p-3 text-base" />
      </Card>
      <button type="button" onClick={submit} disabled={busy || !code || (!chosen.length && !audience)} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 text-[17px] font-bold text-white disabled:opacity-50" data-testid="cap-request-send">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}{audience ? `Pedir a ${(audiences.find((item) => item.key === audience) || {}).label?.toLowerCase() || 'todos'}${chosen.length ? ` y ${chosen.length} más` : ''}` : chosen.length ? `Pedir a ${chosen.length} ${chosen.length === 1 ? 'persona' : 'personas'}` : 'Pedir formulario'}
      </button>
    </div>
  );
}

function Requests() {
  const { API, getAuthHeaders } = useAuth();
  const [status, setStatus] = useState('pending');
  const [items, setItems] = useState(null);
  const load = useCallback(() => {
    axios.get(`${API}/api/cap-forms/requests`, { ...getAuthHeaders(), params: { status: status || undefined } }).then((r) => setItems(r.data.items)).catch((e) => toast.error(apiErrorMessage(e, 'No se pudieron cargar los pedidos')));
  }, [API, getAuthHeaders, status]);
  useEffect(() => { setItems(null); load(); }, [load]);
  const cancel = async (id) => {
    if (!window.confirm('¿Cancelar este pedido?')) return;
    try { await axios.delete(`${API}/api/cap-forms/requests/${id}`, getAuthHeaders()); toast.success('Pedido cancelado'); load(); } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo cancelar')); }
  };
  return (
    <div className="space-y-3" data-testid="cap-requests">
      <div className="flex flex-wrap gap-2">{[['pending', 'Pendientes'], ['submitted', 'Enviados'], ['cancelled', 'Cancelados'], ['', 'Todos']].map(([key, label]) => <button type="button" key={key || 'all'} onClick={() => setStatus(key)} aria-pressed={status === key} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${status === key ? 'bg-[#101D36] text-white' : 'border border-[#D9D4C7] bg-white text-slate-700'}`}>{label}</button>)}</div>
      {!items ? <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /></div> : items.length ? items.map((item) => {
        const [label, style] = REQ_STATUS[item.status] || [item.status, ''];
        return (
          <Card key={item.request_id} className={item.overdue ? 'border-rose-300' : ''}>
            <div className="flex flex-wrap items-center gap-2"><Code code={item.form_code} /><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>{label}</span>{item.overdue && <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700"><TriangleAlert className="h-3.5 w-3.5" />Vencido</span>}</div>
            <p className="mt-1 text-[16px] font-semibold text-[#101D36]">{item.assignee_name}</p>
            <p className="text-sm text-slate-600">{item.form_title}{item.due_date ? ` · antes del ${fmtDay(item.due_date)}` : ''}</p>
            {item.last_report && <div className="mt-1"><ReportLine report={item.last_report} /></div>}
            <div className="mt-2 flex flex-wrap gap-2">
              {item.submission_id && item.status === 'submitted' && <Link to={`/formularios/ver/${item.submission_id}`} className="inline-flex min-h-10 items-center rounded-full bg-[#101D36] px-4 text-sm font-semibold text-white">Ver lo enviado</Link>}
              {item.status === 'pending' && <button type="button" onClick={() => cancel(item.request_id)} className="min-h-10 rounded-full border border-[#D9D4C7] px-4 text-sm font-semibold text-slate-700">Cancelar pedido</button>}
            </div>
          </Card>
        );
      }) : <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600">No hay pedidos en esta lista.</p>}
    </div>
  );
}

// ------------------------------------------------------------------ rendimiento (pastora)
const HEALTH_UI = {
  green: ['Va bien', 'bg-[#e8f8eb] text-[#067a19]', 'border-[#0aac23]', CheckCircle2],
  yellow: ['Atención', 'bg-[#fff6dd] text-[#8a5a00]', 'border-[#fbb315]', TriangleAlert],
  red: ['Necesita ayuda', 'bg-[#fdecec] text-[#b42324]', 'border-[#dc3c3d]', AlertOctagon],
  none: ['Sin entregas aún', 'bg-slate-100 text-slate-600', 'border-slate-300', Gauge],
};

function GroupPerformance({ g }) {
  const { API, getAuthHeaders } = useAuth();
  const [open, setOpen] = useState(false);
  const [reports, setReports] = useState(null);
  const [label, cls, border, Icon] = HEALTH_UI[g.health];
  const toggle = () => {
    setOpen((v) => !v);
    if (!reports && g.front_group_id) axios.get(`${API}/api/cap-forms/performance/${g.front_group_id}/reports`, getAuthHeaders()).then((r) => setReports(r.data.items)).catch(() => setReports([]));
  };
  return (
    <div className={`rounded-2xl border-l-4 bg-white shadow-sm ${border}`} data-testid={`perf-${g.front_group_id || 'otros'}`}>
      <button type="button" onClick={toggle} aria-expanded={open} className="w-full p-4 text-left">
        <div className="flex flex-wrap items-center gap-2"><b className="text-[16px] text-[#101D36]">{g.name}</b><span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${cls}`}><Icon className="h-3.5 w-3.5" />{label}</span></div>
        {g.leaders && <p className="text-sm text-slate-600">{g.leaders}</p>}
        <div className="mt-2 flex items-baseline gap-2"><span className="text-3xl font-extrabold text-[#101D36]">{g.pct ?? '—'}{g.pct !== null ? '%' : ''}</span><span className="text-sm text-slate-600">entregado · {g.on_time_pct ?? 0}% a tiempo</span></div>
        <div className="mt-1 h-2.5 rounded-full bg-[#EEECE6]" role="img" aria-label={`${g.pct ?? 0}% entregado`}><div className="h-2.5 rounded-full bg-[#101D36]" style={{ width: `${Math.min(100, g.pct || 0)}%` }} /></div>
        <p className="mt-1 text-xs text-slate-600">{g.delivered} de {g.expected} reportes · {g.overdue} vencidos · {g.excused} justificados</p>
        <div className="mt-2 flex flex-wrap gap-1.5">{g.by_form.map((f) => <span key={f.code} className="rounded-full bg-[#F8F6F0] px-2 py-0.5 text-xs text-slate-700"><b>{f.code}</b> {f.delivered}/{f.expected}</span>)}</div>
      </button>
      {open && <div className="space-y-2 border-t border-[#EEECE6] p-3">
        {!g.front_group_id ? <p className="text-sm text-slate-600">Puertas, dirección y células que no salieron de un grupo frontal. Míralos en la lista completa.</p>
          : reports === null ? <Loader2 className="h-5 w-5 animate-spin text-[#9A7A2F]" />
          : reports.length ? reports.map((item) => <SubmissionRow key={item.submission_id} item={item} to={`/formularios/ver/${item.submission_id}`} showAuthor />)
          : <p className="text-sm text-slate-600">Todavía no hay reportes enviados por este equipo.</p>}
      </div>}
    </div>
  );
}

function Performance() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => { axios.get(`${API}/api/cap-forms/performance`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData({ groups: [], total: {} })); }, [API, getAuthHeaders]);
  if (!data) return <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;
  return (
    <div className="space-y-3" data-testid="cap-performance">
      <section className="rounded-2xl bg-white p-4 shadow-sm">
        <p className="text-xs font-semibold uppercase text-slate-500">Toda la iglesia</p>
        <p className="text-4xl font-extrabold text-[#101D36]">{data.total.pct ?? '—'}{data.total.pct !== null && data.total.pct !== undefined ? '%' : ''}</p>
        <p className="text-sm text-slate-600">{data.total.delivered || 0} de {data.total.expected || 0} reportes que ya vencieron fueron entregados · {data.total.overdue || 0} vencidos{data.total.pending ? ` · ${data.total.pending} por entregar (todavía a tiempo)` : ''}</p>
      </section>
      <div className="grid items-start gap-2 lg:grid-cols-2">{data.groups.map((g) => <GroupPerformance key={g.front_group_id || 'otros'} g={g} />)}</div>
      <p className="text-xs text-slate-500">Cuenta las entregas del calendario (B-002 semanal de cada integrante, B-02 de cada célula, C-001, C-01, C-02…). Toca un equipo para ver sus reportes y abrir cualquiera.</p>
    </div>
  );
}

// ------------------------------------------------------------------ página
export default function FormulariosPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params, setParams] = useSearchParams();
  const [catalog, setCatalog] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { loadCatalog(API, getAuthHeaders(), true).then(setCatalog).catch((e) => setError(apiErrorMessage(e, 'No se pudieron cargar los formularios'))); }, [API, getAuthHeaders]);
  const { user } = useAuth();
  const pastoralView = isPastoralAuthority(user) && params.get('lista') !== '1';
  const tab = params.get('tab') || (catalog?.is_manager ? 'recibidos' : 'mios');
  const tabs = catalog?.is_manager
    ? [['recibidos', 'Recibidos', Inbox], ['cumplimiento', 'Cumplimiento', Gauge], ['pedir', 'Pedir', Send], ['pedidos', 'Pedidos', ClipboardList], ['mios', 'Míos', FilePlus2]]
    : [];
  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-12" data-testid="formularios-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-5 text-white">
        <div className="mx-auto max-w-2xl lg:max-w-5xl">
          <p className="text-sm text-[#D4B871]">Modelo CAP</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">{pastoralView ? 'Rendimiento de reportes' : 'Formularios'}</h1>
          <p className="mt-1 text-[15px] text-white/80">{catalog?.is_manager ? 'Pide formularios, recíbelos y revísalos.' : 'Llena en línea los formularios que te pidan y envíalos con un botón.'}</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-4 lg:max-w-5xl">
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!catalog && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {catalog && pastoralView && <>
          <Performance />
          <button type="button" onClick={() => setParams({ lista: '1', tab: 'recibidos' })} className="min-h-11 w-full rounded-xl border border-slate-300 bg-white text-sm font-semibold text-[#101D36]">Ver la lista completa de formularios</button>
        </>}
        {catalog && !pastoralView && tabs.length > 0 && (
          <div className="grid grid-cols-5 gap-1 rounded-2xl bg-white p-1 shadow-sm" role="tablist">
            {tabs.map(([key, label, Icon]) => <button type="button" role="tab" key={key} aria-selected={tab === key} onClick={() => setParams({ tab: key })} className={`flex min-h-12 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold ${tab === key ? 'bg-[#101D36] text-white' : 'text-slate-600'}`} data-testid={`cap-tab-${key}`}><Icon className="h-4 w-4" />{label}</button>)}
          </div>
        )}
        {!pastoralView && catalog && tab === 'mios' && <Mine catalog={catalog} />}
        {!pastoralView && catalog?.is_manager && tab === 'recibidos' && <Received catalog={catalog} />}
        {!pastoralView && catalog?.is_manager && tab === 'cumplimiento' && <div className="space-y-6"><CompliancePanel /><ScheduleSettings /></div>}
        {!pastoralView && catalog?.is_manager && tab === 'pedir' && <RequestForm catalog={catalog} onDone={() => setParams({ tab: 'pedidos' })} />}
        {!pastoralView && catalog?.is_manager && tab === 'pedidos' && <Requests />}
        {catalog && <p className="text-xs text-slate-500">{catalog.edition}</p>}
      </main>
    </div>
  );
}
