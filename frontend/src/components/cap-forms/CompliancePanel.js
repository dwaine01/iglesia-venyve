import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { BellRing, CheckCircle2, ChevronRight, Clock3, Loader2, ShieldQuestion, TriangleAlert, XCircle } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

/* Cumplimiento de los reportes CAP: quién entregó, quién está ATRASADO y por qué.
 * La coordinación, la pastora y Consolidación ven toda la iglesia; cada líder, su gente.
 * Los estados llevan siempre ícono y palabra (no solo color). */

export const DELIVERY = {
  on_time: { label: 'A tiempo', Icon: CheckCircle2, color: '#0aac23', text: '#006c10' },
  late: { label: 'Entregado tarde', Icon: Clock3, color: '#fbb315', text: '#8a5a00' },
  overdue: { label: 'Atrasado', Icon: XCircle, color: '#dc3c3d', text: '#b42324' },
  excused: { label: 'Justificado', Icon: ShieldQuestion, color: '#9a7a2f', text: '#6b5520' },
  pending: { label: 'En plazo', Icon: Clock3, color: '#94a3b8', text: '#475569' },
};
const fmtDay = (iso) => (iso ? new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '');

export function DeliveryLabel({ status, count }) {
  const meta = DELIVERY[status];
  if (!meta) return null;
  const { Icon } = meta;
  return <span className="inline-flex items-center gap-1 text-sm" style={{ color: meta.text }}><Icon className="h-4 w-4" style={{ color: meta.color }} aria-hidden="true" /><b>{meta.label}</b>{count != null && <span className="text-slate-700">{count}</span>}</span>;
}

function Bar({ data }) {
  const keys = ['on_time', 'late', 'excused', 'overdue'];
  const total = keys.reduce((sum, key) => sum + (data[key] || 0), 0);
  if (!total) return <div className="h-3 rounded-full bg-[#EEECE6]" />;
  return (
    <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={keys.map((key) => `${DELIVERY[key].label}: ${data[key] || 0}`).join(', ')}>
      {keys.filter((key) => data[key]).map((key) => <div key={key} title={`${DELIVERY[key].label}: ${data[key]}`} style={{ width: `${(data[key] / total) * 100}%`, background: DELIVERY[key].color }} />)}
    </div>
  );
}

export function CompliancePanel({ compact = false }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [reminding, setReminding] = useState(false);
  const load = useCallback(() => {
    axios.get(`${API}/api/cap-forms/compliance`, getAuthHeaders()).then((r) => { setData(r.data); setError(''); })
      .catch((e) => setError(e?.response?.status === 403 ? 'hidden' : apiErrorMessage(e, 'No se pudo cargar el cumplimiento')));
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const remind = async () => {
    setReminding(true);
    try {
      const response = await axios.post(`${API}/api/cap-forms/compliance/remind`, {}, getAuthHeaders());
      toast.success(response.data.people ? `Aviso enviado a ${response.data.people} ${response.data.people === 1 ? 'persona atrasada' : 'personas atrasadas'}` : 'No hay nadie atrasado');
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo enviar el aviso')); } finally { setReminding(false); }
  };

  if (error === 'hidden') return <p className="text-sm text-slate-500">Este resumen lo ven la coordinación general, la pastora, Consolidación y los líderes de grupo frontal.</p>;
  if (error) return <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</p>;
  if (!data) return <div className="flex justify-center py-8"><Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /></div>;
  const late = data.people.filter((row) => row.overdue > 0 || row.excused > 0);
  const shown = compact ? late.slice(0, 5) : data.people;

  return (
    <div className="space-y-4" data-testid="cap-compliance">
      <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">{data.scope === 'iglesia' ? 'Reportes de toda la iglesia' : 'Reportes de tu gente'}</p>
        {data.expected ? (
          <>
            <div className="mt-1 flex flex-wrap items-end gap-x-3"><p className="font-['Spectral'] text-5xl font-bold leading-none text-[#101D36]">{data.compliance_pct}%</p><p className="pb-1 text-[15px] text-slate-700">de los reportes que ya vencieron fueron entregados</p></div>
            <div className="mt-3"><Bar data={data.counts} /></div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{['on_time', 'late', 'excused', 'overdue', 'pending'].map((key) => <DeliveryLabel key={key} status={key} count={data.counts[key]} />)}</div>
          </>
        ) : <p className="mt-1 text-[15px] text-slate-600">Todavía no ha vencido ningún reporte en este período. Aquí aparecerán quiénes entregaron y quiénes están atrasados.</p>}
        {!compact && data.counts.overdue > 0 && (
          <button type="button" onClick={remind} disabled={reminding} className="mt-3 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white disabled:opacity-60" data-testid="cap-remind">
            {reminding ? <Loader2 className="h-5 w-5 animate-spin" /> : <BellRing className="h-5 w-5" />}Recordar a los atrasados
          </button>
        )}
      </section>

      {!compact && data.by_form.length > 0 && (
        <section className="space-y-2">
          <h3 className="text-base font-semibold text-[#101D36]">Por formulario</h3>
          {data.by_form.map((row) => (
            <div key={row.form_code} className="rounded-xl border border-[#E8E5DE] bg-white p-3">
              <div className="flex items-start justify-between gap-2"><span className="min-w-0"><b className="text-[15px] text-[#101D36]">{row.form_code} · {row.title}</b><span className="block text-xs text-slate-500">{row.rule}</span></span><span className="shrink-0 text-[15px] font-bold text-[#101D36]">{row.compliance_pct ?? '—'}{row.compliance_pct != null ? '%' : ''}</span></div>
              <p className="mt-1 text-sm text-slate-700">{row.delivered} de {row.expected} entregados{row.overdue ? ` · ` : ''}{row.overdue ? <DeliveryLabel status="overdue" count={row.overdue} /> : null}{row.excused ? <> · <DeliveryLabel status="excused" count={row.excused} /></> : null}</p>
            </div>
          ))}
        </section>
      )}

      <section className="space-y-2" data-testid="cap-compliance-people">
        <h3 className="text-base font-semibold text-[#101D36]">{compact ? 'Quiénes están atrasados' : 'Por persona (los más atrasados primero)'}</h3>
        {shown.length ? (
          <ul className="divide-y divide-[#EEECE6] rounded-xl border border-[#E8E5DE] bg-white">
            {shown.map((row) => (
              <li key={row.person_id || row.name}>
                <button type="button" onClick={() => setOpen(open === row.person_id ? null : row.person_id)} aria-expanded={open === row.person_id} className="w-full p-3 text-left">
                  <div className="flex items-center justify-between gap-2"><b className="min-w-0 truncate text-[15px] text-[#101D36]">{row.name || 'Persona'}</b><span className="shrink-0 text-sm font-semibold text-slate-700">{row.delivered}/{row.expected}</span></div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3">{row.overdue > 0 && <DeliveryLabel status="overdue" count={row.overdue} />}{row.excused > 0 && <DeliveryLabel status="excused" count={row.excused} />}{row.late > 0 && <DeliveryLabel status="late" count={row.late} />}{!row.overdue && !row.excused && !row.late && <DeliveryLabel status="on_time" />}</div>
                </button>
                {open === row.person_id && row.overdue_items.length > 0 && (
                  <ul className="space-y-1.5 px-3 pb-3">
                    {row.overdue_items.map((item, index) => (
                      <li key={index} className="rounded-lg bg-[#F8F6F0] p-2.5 text-sm">
                        <b>{item.form_code}</b> · {item.period_label}{item.ctx_label ? ` · ${item.ctx_label}` : ''} · venció {fmtDay(item.due)}
                        <div><DeliveryLabel status={item.status} /></div>
                        {item.excuse?.note && <p className="text-slate-700">Motivo: «{item.excuse.note}»</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="rounded-xl bg-white p-3 text-[15px] text-slate-600">{compact ? 'Nadie está atrasado. ¡Gloria a Dios!' : 'Todavía no hay entregas vencidas.'}</p>}
        {!compact && <Link to="/cumplimiento" className="inline-flex min-h-12 w-full items-center justify-center gap-1 rounded-xl border-2 border-[#101D36] text-[15px] font-semibold text-[#101D36]" data-testid="cap-accountability-open">Ver todo por persona: formularios, seguimiento y trabajos<ChevronRight className="h-4 w-4" /></Link>}
        {compact && <Link to="/formularios?tab=cumplimiento" className="inline-flex min-h-12 w-full items-center justify-center gap-1 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid="cap-compliance-open">Ver todo el cumplimiento<ChevronRight className="h-4 w-4" /></Link>}
      </section>

      {!compact && (data.without_responsible.length > 0 || data.without_account.length > 0) && (
        <section className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {data.without_responsible.length > 0 && <p><b>Sin responsable asignado en el sistema:</b> {data.without_responsible.join(', ')}. Asígnalo en Sistema Celular o en Puertas para que cuente.</p>}
          {data.without_account.length > 0 && <p><b>Responsables sin cuenta en la plataforma:</b> {data.without_account.join(', ')}. No pueden enviar sus reportes hasta tener cuenta.</p>}
        </section>
      )}
    </div>
  );
}

export function ScheduleSettings() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { axios.get(`${API}/api/cap-forms/schedules`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData({ items: [] })); }, [API, getAuthHeaders]);
  const toggle = async (item) => {
    setBusy(item.form_code);
    try { const r = await axios.put(`${API}/api/cap-forms/schedules`, { form_code: item.form_code, enabled: !item.enabled }, getAuthHeaders()); setData(r.data); toast.success(item.enabled ? 'Calendario pausado' : 'Calendario activado desde esta semana'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo cambiar')); } finally { setBusy(''); }
  };
  if (!data) return null;
  return (
    <section className="space-y-2" data-testid="cap-schedules">
      <h3 className="text-base font-semibold text-[#101D36]">Calendario de entregas</h3>
      <p className="text-sm text-slate-600">Cada formulario periódico se le pide solo a su responsable, según el cuaderno. Los formularios por evento (A-01, B-01, B-03, D-02, D-03) se llenan cuando ocurre el hecho o cuando los pides.</p>
      <ul className="divide-y divide-[#EEECE6] rounded-xl border border-[#E8E5DE] bg-white">
        {data.items.map((item) => (
          <li key={item.form_code} className="flex items-center justify-between gap-3 p-3">
            <span className="min-w-0"><b className="block text-[15px] text-[#101D36]">{item.form_code} · {item.title}</b><span className="text-xs text-slate-500">{item.label} · {item.grace_days} días de gracia{item.enabled ? ` · cuenta desde ${fmtDay(item.since)}` : ''}</span></span>
            <button type="button" role="switch" aria-checked={item.enabled} onClick={() => toggle(item)} disabled={!data.can_edit || busy === item.form_code} className={`relative h-8 w-14 shrink-0 rounded-full transition ${item.enabled ? 'bg-emerald-600' : 'bg-slate-300'} disabled:opacity-50`} aria-label={`${item.enabled ? 'Pausar' : 'Activar'} ${item.form_code}`}>
              <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition ${item.enabled ? 'left-7' : 'left-1'}`} />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
