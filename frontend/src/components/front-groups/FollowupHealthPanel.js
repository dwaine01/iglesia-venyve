import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { ArrowLeft, CheckCircle2, ChevronRight, Loader2, Table2, TriangleAlert, XCircle } from 'lucide-react';

import { Link } from 'react-router-dom';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';
import { ReportLine } from './ReportBox';

/* Semáforo del seguimiento a las visitas: salud global, tendencia por semana, grupos
 * (el más débil primero), mentores y cada visita con su motivo. Los colores de estado
 * siempre van con su ícono y su palabra (nunca solo color). */

const STATUS = {
  green: { color: '#0aac23', label: 'Al día', Icon: CheckCircle2, text: '#006c10' },
  yellow: { color: '#fbb315', label: 'Atención', Icon: TriangleAlert, text: '#8a5a00' },
  red: { color: '#dc3c3d', label: 'Sin seguimiento', Icon: XCircle, text: '#b42324' },
};
const ORDER = ['green', 'yellow', 'red'];
const VERDICT = { green: 'Va bien', yellow: 'Necesita atención', red: 'Hay un problema' };
const PERIODS = [[30, '30 días'], [60, '60 días'], [90, '90 días']];
const fmtWeek = (key) => (key ? new Date(`${key}T12:00:00`).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '');
const fmtDate = (iso) => (iso ? new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString('es', { day: 'numeric', month: 'short' }) : '');

function StatusLabel({ status, count, pct }) {
  const { Icon, label, text, color } = STATUS[status];
  return (
    <span className="inline-flex items-center gap-1.5 text-sm" style={{ color: text }}>
      <Icon className="h-4 w-4" style={{ color }} aria-hidden="true" />
      <b>{label}</b>{count != null && <span className="text-slate-700">{count}{pct != null ? ` (${pct}%)` : ''}</span>}
    </span>
  );
}

// Una barra horizontal partida en verde / amarillo / rojo (2px de separación entre tramos).
function StatusBar({ counts, height = 'h-4', testId }) {
  if (!counts.total) return <div className={`${height} rounded-full bg-[#EEECE6]`} />;
  return (
    <div className={`flex ${height} gap-[2px] overflow-hidden rounded-full`} role="img" aria-label={ORDER.map((key) => `${STATUS[key].label}: ${counts[key]}`).join(', ')} data-testid={testId}>
      {ORDER.filter((key) => counts[key]).map((key) => (
        <div key={key} title={`${STATUS[key].label}: ${counts[key]} de ${counts.total} (${counts[`${key}_pct`]}%)`} style={{ width: `${(counts[key] / counts.total) * 100}%`, background: STATUS[key].color }} className="h-full first:rounded-l-full last:rounded-r-full" />
      ))}
    </div>
  );
}

function Trend({ trend }) {
  const [asTable, setAsTable] = useState(false);
  const [hover, setHover] = useState(null);
  if (!trend.length) return null;
  const max = Math.max(...trend.map((week) => week.total), 1);
  return (
    <section className="space-y-2" data-testid="health-trend">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-[#101D36]">Tendencia por semana de turno</h3>
        <button type="button" onClick={() => setAsTable((value) => !value)} className="inline-flex min-h-9 items-center gap-1 rounded-full border border-[#D9D4C7] px-3 text-xs font-semibold text-slate-700"><Table2 className="h-3.5 w-3.5" />{asTable ? 'Ver gráfica' : 'Ver tabla'}</button>
      </div>
      {asTable ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-xs text-slate-500"><th className="py-1">Semana</th><th>Visitas</th><th>Al día</th><th>Atención</th><th>Sin seguimiento</th><th>En la Fiesta</th></tr></thead>
          <tbody>{trend.map((week) => <tr key={week.week_key} className="border-t border-[#EEECE6]"><td className="py-1.5">{fmtWeek(week.week_key)}</td><td>{week.total}</td><td>{week.green}</td><td>{week.yellow}</td><td>{week.red}</td><td>{week.delivered}</td></tr>)}</tbody>
        </table>
      ) : (
        <div>
          <div className="relative flex h-36 items-end gap-2 border-b border-[#c2c2c2]">
            {trend.map((week) => (
              <button type="button" key={week.week_key} onMouseEnter={() => setHover(week.week_key)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(week.week_key)} onBlur={() => setHover(null)}
                className="relative flex h-full min-w-0 flex-1 flex-col justify-end gap-[2px] px-[10%]" aria-label={`Semana del ${fmtWeek(week.week_key)}: ${week.total} visitas, ${week.green} al día, ${week.yellow} en atención, ${week.red} sin seguimiento`}>
                {[...ORDER].reverse().filter((key) => week[key]).map((key, index) => (
                  <span key={key} style={{ height: `${(week[key] / max) * 100}%`, background: STATUS[key].color }} className={`block w-full ${index === 0 ? 'rounded-t-[4px]' : ''}`} />
                ))}
                {hover === week.week_key && (
                  <span className="absolute bottom-full left-1/2 z-10 mb-1 w-40 -translate-x-1/2 rounded-lg border border-[#E8E5DE] bg-white p-2 text-left text-xs text-slate-700 shadow-lg">
                    <b className="block text-[#101D36]">Semana del {fmtWeek(week.week_key)}</b>
                    {week.total} visitas · {week.health_pct}% al día<br />{week.yellow} en atención · {week.red} sin seguimiento<br />{week.delivered} en la Fiesta
                  </span>
                )}
              </button>
            ))}
          </div>
          <div className="mt-1 flex gap-2">{trend.map((week) => <span key={week.week_key} className="min-w-0 flex-1 truncate text-center text-[11px] text-slate-500">{fmtWeek(week.week_key)}</span>)}</div>
        </div>
      )}
    </section>
  );
}

export function FollowupHealthPanel({ groupId: initialGroupId = null, compact = false }) {
  const { API, getAuthHeaders } = useAuth();
  const [groupId, setGroupId] = useState(initialGroupId);
  const [days, setDays] = useState(60);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showAllVisits, setShowAllVisits] = useState(false);

  useEffect(() => setGroupId(initialGroupId), [initialGroupId]);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({ days: String(days) });
    if (groupId) params.set('group_id', groupId);
    try {
      const response = await axios.get(`${API}/api/front-group-health?${params.toString()}`, getAuthHeaders());
      setData(response.data); setError('');
    } catch (requestError) {
      setError(apiErrorMessage(requestError, 'No se pudo cargar el seguimiento'));
    } finally { setLoading(false); }
  }, [API, getAuthHeaders, groupId, days]);
  useEffect(() => { load(); }, [load]);

  if (error) return <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>;
  if (!data) return <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /></div>;

  const { totals } = data;
  const verdict = totals.verdict;
  const VerdictIcon = verdict ? STATUS[verdict].Icon : null;
  const visits = showAllVisits ? data.visits : data.visits.slice(0, 15);
  const drilled = groupId && groupId !== initialGroupId;

  return (
    <div className={`space-y-4 ${loading ? 'opacity-70' : ''}`} data-testid="followup-health">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          {drilled && <button type="button" onClick={() => setGroupId(initialGroupId)} className="mb-1 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-[#0879BE]" data-testid="health-back"><ArrowLeft className="h-4 w-4" />{initialGroupId ? 'Volver a mi grupo' : 'Volver a toda la iglesia'}</button>}
          <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">{data.scope.group ? `Grupo de ${data.scope.group.leader_name || data.scope.group.name} y sus ramas` : data.scope.whole_church ? 'Toda la iglesia' : 'Mis grupos'}</p>
        </div>
        <div className="flex gap-1" role="group" aria-label="Periodo">
          {PERIODS.map(([value, label]) => <button type="button" key={value} onClick={() => setDays(value)} aria-pressed={days === value} className={`min-h-9 rounded-full px-3 text-xs font-semibold ${days === value ? 'bg-[#101D36] text-white' : 'border border-[#D9D4C7] text-slate-700'}`}>{label}</button>)}
        </div>
      </div>

      {/* Titular: % al día con su veredicto (ícono + palabra). */}
      <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4" data-testid="health-headline">
        {totals.total ? (
          <>
            <div className="flex flex-wrap items-end gap-x-4 gap-y-1">
              <p className="font-['Spectral'] text-5xl font-bold leading-none text-[#101D36]">{totals.health_pct}%</p>
              <p className="pb-1 text-[15px] text-slate-700">de las visitas tienen el seguimiento al día</p>
            </div>
            {verdict && <p className="mt-2 inline-flex items-center gap-1.5 text-[15px] font-semibold" style={{ color: STATUS[verdict].text }}><VerdictIcon className="h-5 w-5" style={{ color: STATUS[verdict].color }} />{VERDICT[verdict]}</p>}
            <div className="mt-3"><StatusBar counts={totals} testId="health-bar" /></div>
            <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">{ORDER.map((key) => <StatusLabel key={key} status={key} count={totals[key]} pct={totals[`${key}_pct`]} />)}</div>
            <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#F8F6F0] p-2"><dt className="text-xs text-slate-600">Visitas</dt><dd className="text-xl font-bold text-[#101D36]">{totals.total}</dd></div>
              <div className="rounded-xl bg-[#F8F6F0] p-2"><dt className="text-xs text-slate-600">Contactadas</dt><dd className="text-xl font-bold text-[#101D36]">{totals.contacted_pct}%</dd></div>
              <div className="rounded-xl bg-[#F8F6F0] p-2"><dt className="text-xs text-slate-600">En la Fiesta</dt><dd className="text-xl font-bold text-[#101D36]">{totals.delivered_pct}%</dd></div>
            </dl>
            {totals.unassigned > 0 && <p className="mt-2 text-sm font-semibold" style={{ color: STATUS.red.text }}>{totals.unassigned} {totals.unassigned === 1 ? 'visita sigue' : 'visitas siguen'} sin repartir a un mentor.</p>}
          </>
        ) : <p className="text-[15px] text-slate-600">Todavía no hay visitas a cargo de grupos frontales en este periodo.</p>}
      </section>

      {!compact && <Trend trend={data.trend} />}

      {data.groups.length > 1 && (
        <section className="space-y-2" data-testid="health-groups">
          <h3 className="text-base font-semibold text-[#101D36]">Grupos frontales <span className="text-sm font-normal text-slate-500">(el que más ayuda necesita, primero)</span></h3>
          <ul className="space-y-2">
            {(compact ? data.groups.slice(0, 3) : data.groups).map((group) => (
              <li key={group.front_group_id || "sin-grupo"}>
                <button type="button" onClick={() => (group.front_group_id ? setGroupId(group.front_group_id) : window.location.assign("/visitantes-por-dia?sin_mentor=1"))} className="w-full rounded-xl border border-[#E8E5DE] bg-white p-3 text-left hover:bg-[#FBFAF7]" data-testid={`health-group-${group.front_group_id}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0"><b className="block truncate text-[15px] text-[#101D36]">{group.name}</b><span className="text-xs text-slate-600">{group.leader_name ? `Líder: ${group.leader_name} · ` : ''}{group.total} visitas · {group.delivered} en la Fiesta</span></span>
                    <span className="flex shrink-0 items-center gap-1 text-[15px] font-bold text-[#101D36]">{group.health_pct}%<ChevronRight className="h-4 w-4 text-slate-400" /></span>
                  </div>
                  <div className="mt-2"><StatusBar counts={group} height="h-2.5" /></div>
                  {group.red > 0 && <p className="mt-1"><StatusLabel status="red" count={group.red} /></p>}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!compact && data.mentors.length > 0 && (
        <section className="space-y-2" data-testid="health-mentors">
          <h3 className="text-base font-semibold text-[#101D36]">Mentores</h3>
          <ul className="divide-y divide-[#EEECE6] rounded-xl border border-[#E8E5DE] bg-white">
            {data.mentors.map((mentor) => (
              <li key={`${mentor.person_id}-${mentor.group_name}`} className="p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="min-w-0"><b className="block truncate text-[15px] text-[#101D36]">{mentor.name}</b><span className="text-xs text-slate-600">{mentor.group_name} · {mentor.total} {mentor.total === 1 ? 'persona' : 'personas'} · {mentor.delivered} en la Fiesta</span></span>
                  <span className="shrink-0 text-[15px] font-bold text-[#101D36]">{mentor.health_pct}%</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3">{ORDER.filter((key) => mentor[key]).map((key) => <StatusLabel key={key} status={key} count={mentor[key]} />)}</div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!compact && data.visits.length > 0 && (
        <section className="space-y-2" data-testid="health-visits">
          <h3 className="text-base font-semibold text-[#101D36]">Cada visita <span className="text-sm font-normal text-slate-500">(las que están en rojo, primero)</span></h3>
          <ul className="divide-y divide-[#EEECE6] rounded-xl border border-[#E8E5DE] bg-white">
            {visits.map((visit) => (
              <li key={visit.registration_id} className="p-3" data-testid={`health-visit-${visit.registration_id}`}>
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0"><b className="block truncate text-[15px] text-[#101D36]">{visit.name}</b>
                    <span className="text-xs text-slate-600">{visit.mentor_name ? `Mentor: ${visit.mentor_name}` : 'Sin mentor'}{data.groups.length > 1 && visit.group_name ? ` · ${visit.group_name}` : ''}{visit.service_date ? ` · Llegó el ${fmtDate(visit.service_date)}` : ''}</span></span>
                  <StatusLabel status={visit.color} />
                </div>
                <p className="mt-1 text-sm text-slate-700">{visit.reason}{visit.steps_done.length ? ` · ${visit.steps_done.length} de 4 pasos` : ''}</p>
                {visit.last_report && <div className="mt-1"><ReportLine report={visit.last_report} prefix="Su mentor reportó: " /></div>}
              </li>
            ))}
          </ul>
          {data.visits.length > 15 && <button type="button" onClick={() => setShowAllVisits((value) => !value)} className="min-h-11 text-sm font-semibold text-[#0879BE] underline">{showAllVisits ? 'Ver menos' : `Ver las ${data.visits.length} visitas`}</button>}
        </section>
      )}

      {compact && <Link to="/seguimiento-visitas" className="inline-flex min-h-12 w-full items-center justify-center gap-1 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid="health-open-full">Ver grupos, mentores y cada visita<ChevronRight className="h-4 w-4" /></Link>}
      {!compact && <p className="text-xs text-slate-500">Al día: contactada en los últimos {data.rules.green_days} días, seguimiento completado o entregada en la Fiesta. Atención: sin contacto entre {data.rules.green_days + 1} y {data.rules.yellow_days} días, o recién asignada/llegada. Sin seguimiento: más de {data.rules.yellow_days} días sin contacto, asignada hace más de {data.rules.first_call_days} días sin ninguna llamada, o sin repartir hace más de {data.rules.unassigned_days} días.</p>}
    </div>
  );
}
