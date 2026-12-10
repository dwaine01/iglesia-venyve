import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Loader2, Printer, RotateCcw, Send, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { DerivedBox, FieldInput } from '../components/cap-forms/FormFields';

/* Llenar (o ver) un formulario CAP: se guarda solo mientras se escribe; los recuadros azules
 * traen los datos del sistema; «Enviar a la coordinación» lo manda a la coordinadora general
 * y a la pastora. Ellas lo ven aquí mismo y lo marcan revisado o lo devuelven. */

const STATUS_STYLE = { draft: 'bg-slate-100 text-slate-700', submitted: 'bg-sky-100 text-sky-800', returned: 'bg-amber-100 text-amber-900', reviewed: 'bg-emerald-100 text-emerald-800' };
const ACTION_LABEL = { submitted: 'Enviado', resubmitted: 'Reenviado corregido', returned: 'Devuelto para corregir', reviewed: 'Revisado' };
const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

let catalogPromise = null;
export function loadCatalog(API, headers, fresh = false) {
  if (fresh) catalogPromise = null;
  if (!catalogPromise) catalogPromise = axios.get(`${API}/api/cap-forms/catalog`, headers).then((response) => response.data).catch((error) => { catalogPromise = null; throw error; });
  return catalogPromise;
}

// Encabezado y pie iguales al formulario de papel del cuaderno CAP.
function firstDateAnswer(form, answers) {
  const field = form.fields.find((item) => ['date', 'period'].includes(item.t) && answers[item.k]);
  if (!field) return '';
  const value = answers[field.k];
  return typeof value === 'object' ? `${value.start || ''} a ${value.end || ''}` : value;
}

function PaperHeader({ form, doc, answers }) {
  const reference = `${form.code}-${String(doc.submission_id || '').slice(0, 8).toUpperCase()}`;
  return (
    <section className="rounded-2xl border border-[#D9D4C7] bg-white p-4 text-[15px] leading-6 text-slate-700 shadow-sm" data-testid="cap-paper-header">
      {Object.entries(form.meta || {}).map(([key, value]) => <p key={key}><b className="text-[#101D36]">{key}:</b> {value}</p>)}
      <div className="mt-2 grid grid-cols-1 gap-1 border-t border-[#EEECE6] pt-2 sm:grid-cols-2">
        <p><b className="text-[#101D36]">Referencia / ID:</b> {reference}</p>
        <p><b className="text-[#101D36]">Período / fecha:</b> {firstDateAnswer(form, answers) || 'según lo que llenes abajo'}</p>
      </div>
    </section>
  );
}

function AutoItem({ entry, doc }) {
  const received = [...(doc.reviews || [])].reverse().find((item) => item.action === 'reviewed');
  return (
    <p className="text-[15px] text-slate-600" data-testid={`cap-auto-${entry.n}`}>
      Se registra solo: la entrega queda {doc.submitted_at ? <b>hecha el {fmtWhen(doc.submitted_at)}</b> : 'hecha cuando tocas «Enviar»'}
      {' '}y la recepción {received ? <b>la hizo {received.by_name} el {fmtWhen(received.at)}</b> : 'cuando la coordinación lo revise'}.
    </p>
  );
}

function PaperFooter({ form, doc }) {
  return (
    <section className="space-y-1.5 rounded-2xl border border-[#D9D4C7] bg-white p-4 text-[15px] leading-6 text-slate-700 shadow-sm" data-testid="cap-paper-footer">
      {form.how && <p><b className="text-[#101D36]">Cómo se maneja:</b> {form.how}</p>}
      {form.rule && <p><b className="text-[#101D36]">Regla de uso:</b> {form.rule}</p>}
      <div className="grid grid-cols-1 gap-1 border-t border-[#EEECE6] pt-2 sm:grid-cols-2">
        <p><b className="text-[#101D36]">Responsable / firma:</b> {doc.author_name || 'quien envía'}</p>
        <p><b className="text-[#101D36]">Fecha:</b> {doc.submitted_at ? fmtWhen(doc.submitted_at) : 'al enviar'}</p>
      </div>
      <Link to={`/manual-cap?cap=cuaderno&sec=cuaderno-${form.code}`} className="inline-block pt-1 font-semibold text-[#0879BE] underline print:hidden">Verlo en el Manual CAP</Link>
    </section>
  );
}

function ReviewPanel({ doc, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState('');
  const act = async (action) => {
    setBusy(action);
    try {
      await axios.post(`${API}/api/cap-forms/submissions/${doc.submission_id}/review`, { action, comment: comment.trim() || null }, getAuthHeaders());
      toast.success(action === 'reviewed' ? 'Marcado como revisado' : 'Devuelto para corregir');
      setComment(''); onDone();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar')); } finally { setBusy(''); }
  };
  return (
    <section className="space-y-2 rounded-2xl border-2 border-[#101D36] bg-white p-4" data-testid="cap-review-panel">
      <h3 className="text-base font-bold text-[#101D36]">Revisión de la coordinación</h3>
      <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={2000} placeholder="Comentario (obligatorio si lo devuelves para corregir)" className="w-full rounded-xl border border-[#D9D4C7] p-3 text-base" />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => act('reviewed')} disabled={Boolean(busy)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-[15px] font-semibold text-white disabled:opacity-60" data-testid="cap-review-ok">{busy === 'reviewed' ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}Revisado</button>
        <button type="button" onClick={() => act('returned')} disabled={Boolean(busy) || !comment.trim()} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-amber-600 text-[15px] font-semibold text-amber-900 disabled:opacity-50" data-testid="cap-review-return">{busy === 'returned' ? <Loader2 className="h-5 w-5 animate-spin" /> : <RotateCcw className="h-5 w-5" />}Devolver</button>
      </div>
    </section>
  );
}

function ReadValue({ field, value, doc, names, derived, labels = {} }) {
  if (field.t === 'derived') return <DerivedBox label={field.label} result={derived?.[field.k]} />;
  const empty = value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);
  if (empty) return <p className="text-[15px] text-slate-400">Sin respuesta</p>;
  const computed = doc.computed?.[field.k];
  switch (field.t) {
    case 'person': return <p className="text-[15px] font-semibold">{names[value] || 'Persona'}</p>;
    case 'people': return <p className="text-[15px]">{value.map((id) => names[id] || 'Persona').join(', ')}</p>;
    case 'multiselect': return <p className="text-[15px]">{value.join(', ')}</p>;
    case 'door_multi': return <p className="text-[15px]">{value.map((key) => labels[key] || key).join(', ')}</p>;
    case 'cell': case 'door': case 'submission_ref': case 'finding_ref': return <p className="text-[15px] font-semibold">{labels[value] || value}</p>;
    case 'yesno': return <p className="text-[15px] font-semibold">{value ? 'Sí' : 'No'}</p>;
    case 'period': return <p className="text-[15px]">{value.start} a {value.end}</p>;
    case 'findings': return <ol className="list-decimal pl-5 text-[15px]">{value.map((item) => <li key={item}>{item}</li>)}</ol>;
    case 'attendance': return <p className="text-[15px]">{computed ? `${computed.present} presentes · ${computed.absent} ausentes · ${computed.excused} justificados · ${computed.new_visitors} visitantes nuevos · ${computed.returning_visitors} que repiten` : `${Object.keys(value.entries || {}).length} personas marcadas`}</p>;
    case 'matrix': return <p className="text-[15px] font-semibold">{computed ? `Puntaje ${computed.score} · ${computed.band}${computed.final ? '' : ' (no definitiva)'}` : 'Respondida'}</p>;
    case 'scale': return <p className="text-[15px]">{Object.entries(value).map(([key, n]) => `${key}: ${n}`).join(' · ')}{computed ? ` · promedio ${computed.average}` : ''}</p>;
    default: return <p className="whitespace-pre-line text-[15px]">{String(value)}</p>;
  }
}

export default function FormularioPage({ mode = 'fill' }) {
  const { submissionId } = useParams();
  const navigate = useNavigate();
  const { API, getAuthHeaders } = useAuth();
  const [catalog, setCatalog] = useState(null);
  const [doc, setDoc] = useState(null);
  const [answers, setAnswers] = useState({});
  const [names, setNames] = useState({});
  const [derived, setDerived] = useState({});
  const [deriving, setDeriving] = useState(false);
  const [save, setSave] = useState({ state: 'idle', at: null, missing: [] });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const dirty = useRef(false);

  const load = useCallback(async () => {
    try {
      const [cat, sub] = await Promise.all([loadCatalog(API, getAuthHeaders()), axios.get(`${API}/api/cap-forms/submissions/${submissionId}`, getAuthHeaders())]);
      setCatalog(cat); setDoc(sub.data); setAnswers(sub.data.answers || {}); setNames(sub.data.people_names || {});
      if (sub.data.derived && Object.keys(sub.data.derived).length) setDerived(sub.data.derived);
    } catch (requestError) { setError(apiErrorMessage(requestError, 'No se pudo abrir el formulario')); }
  }, [API, getAuthHeaders, submissionId]);
  useEffect(() => { load(); }, [load]);

  const form = useMemo(() => catalog?.forms.find((item) => item.code === doc?.form_code), [catalog, doc]);
  const editable = mode === 'fill' && doc?.can_edit;

  // Guardado automático.
  useEffect(() => {
    if (!editable || !dirty.current) return undefined;
    setSave((value) => ({ ...value, state: 'saving' }));
    const timer = setTimeout(async () => {
      try {
        const response = await axios.put(`${API}/api/cap-forms/submissions/${submissionId}`, { answers }, getAuthHeaders());
        setSave({ state: 'saved', at: response.data.saved_at, missing: response.data.missing || [] });
      } catch (requestError) { setSave((value) => ({ ...value, state: 'error' })); toast.error(apiErrorMessage(requestError, 'No se pudo guardar')); }
    }, 1000);
    return () => clearTimeout(timer);
  }, [answers, editable, API, getAuthHeaders, submissionId]);

  // Datos del sistema: se vuelven a traer cuando cambia la célula, la persona, el período, etc.
  const deriveKey = useMemo(() => {
    if (!form) return '';
    const needs = new Set(form.fields.filter((field) => field.t === 'derived').flatMap((field) => field.needs || []));
    return JSON.stringify([...needs].map((key) => answers[key] ?? null));
  }, [form, answers]);
  const refreshDerived = useCallback(async () => {
    if (!form || !form.fields.some((field) => field.t === 'derived')) return;
    setDeriving(true);
    try {
      const response = await axios.post(`${API}/api/cap-forms/derive`, { form_code: form.code, answers }, getAuthHeaders());
      setDerived(response.data);
    } catch { /* el recuadro dice que no se pudo */ } finally { setDeriving(false); }
  }, [API, getAuthHeaders, form, answers]);
  useEffect(() => {
    if (!editable) return undefined;
    const timer = setTimeout(refreshDerived, 400);
    return () => clearTimeout(timer);
  }, [deriveKey, editable]); // eslint-disable-line react-hooks/exhaustive-deps

  const setField = (key, value) => { dirty.current = true; setAnswers((current) => { const next = { ...current }; if (value === null || value === undefined) delete next[key]; else next[key] = value; return next; }); };
  const setName = (id, name) => setNames((current) => ({ ...current, [id]: name }));

  const send = async () => {
    if (!window.confirm('¿Enviar el formulario a la coordinación general? Después solo se puede cambiar si te lo devuelven.')) return;
    setSending(true);
    try {
      await axios.put(`${API}/api/cap-forms/submissions/${submissionId}`, { answers }, getAuthHeaders());
      await axios.post(`${API}/api/cap-forms/submissions/${submissionId}/submit`, {}, getAuthHeaders());
      toast.success('¡Enviado! Le llegó a la coordinación general');
      navigate(`/formularios/ver/${submissionId}`, { replace: true });
      dirty.current = false; await load();
    } catch (requestError) { toast.error(apiErrorMessage(requestError, 'No se pudo enviar')); } finally { setSending(false); }
  };

  if (error) return <div className="mx-auto max-w-2xl p-4"><div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div><Link to="/formularios" className="mt-3 inline-block font-semibold text-[#0879BE]">Volver a Formularios</Link></div>;
  if (!doc || !form) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;

  const lastReturn = [...(doc.reviews || [])].reverse().find((item) => item.action === 'returned');

  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="cap-form-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-4 text-white print:bg-white print:text-black">
        <div className="mx-auto max-w-2xl">
          <Link to="/formularios" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-white/80 print:hidden"><ArrowLeft className="h-4 w-4" />Formularios</Link>
          <p className="mt-1 text-sm text-[#D4B871]">Formulario {form.code}</p>
          <h1 className="font-['Spectral'] text-2xl font-bold leading-tight">{form.title}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span className={`rounded-full px-3 py-1 font-semibold ${STATUS_STYLE[doc.status]}`}>{doc.status_label}</span>
            {doc.author_name && <span className="text-white/80">{doc.author_name}</span>}
            {doc.submitted_at && <span className="text-white/60">· enviado {fmtWhen(doc.submitted_at)}</span>}
          </div>
          {doc.context && (doc.context.groups?.length > 0 || doc.context.cell_name) && <p className="mt-1 text-sm text-white/80" data-testid="cap-context">
            {doc.context.groups?.length > 0 && <>Grupo frontal: <b>{doc.context.groups.join(', ')}</b></>}
            {doc.context.cell_name && <>{doc.context.groups?.length ? ' · ' : ''}Célula: <Link to={`/mis-celulas/${doc.context.cell_id}`} className="font-semibold underline">{doc.context.cell_name}</Link></>}
          </p>}
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 pb-8 pt-4">
        {lastReturn && doc.status === 'returned' && <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-[15px] text-amber-900"><RotateCcw className="mt-0.5 h-5 w-5 shrink-0" /><span><b>Para corregir ({lastReturn.by_name}):</b> {lastReturn.comment}</span></p>}
        <PaperHeader form={form} doc={doc} answers={answers} />
        {(form.paper_items?.length ? form.paper_items : [{ n: null, text: '', has_fields: true }]).map((entry) => {
          const fields = form.fields.filter((field) => (entry.n === null ? field.k !== 'nota' : field.item === entry.n))
            .filter((field) => !field.show_if || answers[field.show_if.k] === field.show_if.eq); // p. ej. salida en grupo del B-002
          return (
            <section key={entry.n ?? 'all'} className="rounded-2xl bg-white p-4 shadow-sm" data-testid={`cap-item-${entry.n ?? 'all'}`}>
              {entry.n !== null && <h2 className="mb-3 border-b border-[#EEECE6] pb-2 text-[17px] font-bold leading-snug text-[#101D36]"><span className="text-[#9A7A2F]">{entry.n}.</span> {entry.text}</h2>}
              {!entry.has_fields && entry.covered_by && <p className="text-[15px] text-slate-600">Va junto con el punto {entry.covered_by}: lo calcula el sistema con los datos de la plataforma.</p>}
              {!entry.has_fields && entry.auto && <AutoItem entry={entry} doc={doc} />}
              <div className="space-y-4">
                {fields.map((field) => (
                  <div key={field.k} data-testid={`cap-field-${field.k}`}>
                    {field.t === 'derived' ? (
                      <DerivedBox label={field.short_label || field.label} result={derived[field.k]} loading={deriving} onRefresh={editable ? refreshDerived : undefined} />
                    ) : (
                      <>
                        <p className="mb-2 text-[15px] font-semibold leading-snug text-slate-800">{field.short_label || field.label}{field.req && <span className="text-rose-600"> *</span>}</p>
                        {editable
                          ? <FieldInput field={field} value={answers[field.k]} onChange={(value) => setField(field.k, value)} answers={answers} names={names} setName={setName} matrix={catalog.matrix} />
                          : <ReadValue field={field} value={answers[field.k]} doc={doc} names={names} derived={derived} labels={doc.labels} />}
                      </>
                    )}
                  </div>
                ))}
              </div>
            </section>
          );
        })}
        {form.fields.filter((field) => field.k === 'nota').map((field) => (
          <section key={field.k} className="rounded-2xl bg-white p-4 shadow-sm" data-testid={`cap-field-${field.k}`}>
            <p className="mb-2 text-[16px] font-semibold leading-snug text-[#101D36]">{field.label}</p>
            {editable
              ? <FieldInput field={field} value={answers[field.k]} onChange={(value) => setField(field.k, value)} answers={answers} names={names} setName={setName} matrix={catalog.matrix} />
              : <ReadValue field={field} value={answers[field.k]} doc={doc} names={names} derived={derived} labels={doc.labels} />}
          </section>
        ))}
        <PaperFooter form={form} doc={doc} />

        {(doc.reviews || []).length > 0 && (
          <section className="rounded-2xl bg-white p-4 shadow-sm">
            <h3 className="text-base font-bold text-[#101D36]">Historial</h3>
            <ul className="mt-2 space-y-1.5 text-[15px]">{doc.reviews.map((item, index) => <li key={index}><b>{ACTION_LABEL[item.action] || item.action}</b> · {item.by_name} · {fmtWhen(item.at)}{item.comment ? <span className="block text-slate-600">«{item.comment}»</span> : null}</li>)}</ul>
          </section>
        )}
        {mode === 'view' && doc.can_review && <ReviewPanel doc={doc} onDone={load} />}
        {mode === 'view' && <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#D9D4C7] bg-white px-4 text-[15px] font-semibold text-[#101D36] print:hidden"><Printer className="h-4 w-4" />Imprimir</button>}
        {mode === 'view' && doc.can_edit && <Link to={`/formularios/llenar/${doc.submission_id}`} className="inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#101D36] text-[15px] font-semibold text-white">Corregir y reenviar</Link>}
      </main>

      {editable && (
        <div className="sticky bottom-0 z-30 border-t border-[#E8E5DE] bg-white/95 px-4 pb-[calc(env(safe-area-inset-bottom)+12px)] pt-3 backdrop-blur print:hidden" data-testid="cap-send-bar">
          <div className="mx-auto max-w-2xl">
            <p className="mb-2 text-xs text-slate-500">
              {save.state === 'saving' ? 'Guardando…' : save.state === 'saved' ? `Guardado ${fmtWhen(save.at)}` : save.state === 'error' ? 'No se pudo guardar; revisa tu conexión' : 'Se guarda solo mientras escribes'}
              {save.missing.length > 0 && ` · Faltan ${save.missing.length} preguntas obligatorias (*)`}
            </p>
            <button type="button" onClick={send} disabled={sending || save.state === 'saving'} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 text-[17px] font-bold text-white disabled:opacity-60" data-testid="cap-send">
              {sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}{doc.status === 'returned' ? 'Reenviar corregido' : 'Enviar a la coordinación'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
