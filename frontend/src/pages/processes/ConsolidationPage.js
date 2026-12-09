import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertTriangle, BadgeCheck, GraduationCap, Route, Search, UsersRound } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { ConsolidationIntakeDialog } from '../../components/processes/ConsolidationIntakeDialog';
import { ConsolidationJourneyCard } from '../../components/processes/ConsolidationJourneyCard';
import { ConsolidationAssignmentDesk } from '../../components/processes/ConsolidationAssignmentDesk';
import { InvasionHeaderActions, InvasionHub } from '../../components/invasions/InvasionHub';
import { ProcessError, ProcessLoading, ProcessShell } from '../../components/processes/ProcessShell';
import { toast } from 'sonner';
import { hasCapability, isGeneralCoordinator, isPastoralAuthority, mentorAccessSuffix, mentorAccessDisabled } from '../../lib/accessControl';
import { ConsolidationPanorama } from '../../components/processes/ConsolidationPanorama';

const metrics = [
  ['total', 'Rutas registradas', Route],
  ['active', 'En progreso', UsersRound],
  ['members', 'Miembros activos', BadgeCheck],
  ['mentor_transfer_required', 'Transferencia requerida', AlertTriangle],
];
const filters = [['all', 'Todas'], ['visitor_followup', 'Seguimiento'], ['complete_cycle', 'Ciclo completo'], ['direct_church', 'Iglesia'], ['cell', 'Célula']];
const entryNames = { complete_cycle: 'Ciclo completo', direct_church: 'Iglesia', cell: 'Célula', visitor_followup: 'Seguimiento' };

export default function ConsolidationPage() {
  const { API, getAuthHeaders, user } = useAuth();
  const [data, setData] = useState({ dashboard: {}, items: [], groups: [], assignees: [], routing: null });
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const canAssign = isPastoralAuthority(user) || hasCapability(user, 'consolidation.assign');
      const [dashboard, enrollments, groups, catalog, mentors, routing] = await Promise.all([
        axios.get(`${API}/api/processes/consolidation/dashboard`, getAuthHeaders()),
        axios.get(`${API}/api/processes/enrollments?process_key=consolidation&unique_person=true`, getAuthHeaders()), // una tarjeta por persona
        axios.get(`${API}/api/front-groups`, getAuthHeaders()).catch(() => ({ data: { items: [] } })),
        axios.get(`${API}/api/processes/catalog`, getAuthHeaders()),
        axios.get(`${API}/api/mentorship/mentors`, getAuthHeaders()).catch((mentorError) => { toast.error(mentorError?.response?.data?.detail || 'No se pudo cargar la lista de mentores'); return { data: { items: [] } }; }),
        canAssign ? axios.get(`${API}/api/front-group-routing/overview`, getAuthHeaders()) : Promise.resolve({ data: null }),
      ]);
      const mentorOptions = new Map((catalog.data.assignees || []).map((item) => [item.person_id, item]));
      (mentors.data.items || []).forEach((item) => mentorOptions.set(item.person_id, { person_id: item.person_id, name: `${item.lbs_qualified ? `${item.name} (LBS)` : item.name}${mentorAccessSuffix(item)}`, role: 'mentor', lbs_qualified: item.lbs_qualified, has_account: item.has_account, account_active: item.account_active, disabled: mentorAccessDisabled(item) }));
      setData({ dashboard: dashboard.data, items: (enrollments.data.items || []).filter((item) => item.definition_version >= 2), groups: routing.data?.available_groups?.length ? routing.data.available_groups : groups.data.items || [], assignees: Array.from(mentorOptions.values()), routing: routing.data?.rotation || null });
    } catch (requestError) { setError(requestError?.response?.data?.detail || 'No se pudo cargar Consolidación'); } finally { setLoading(false); }
  }, [API, getAuthHeaders, user]);
  useEffect(() => { load(); }, [load]);
  const visible = useMemo(() => filter === 'all' ? data.items : data.items.filter((item) => item.entry_mode === filter), [data.items, filter]);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(24);
  const shown = useMemo(() => {
    const q = query.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    if (!q) return visible;
    return visible.filter((item) => `${item.person?.name || ''} ${item.person?.person_number || ''} ${item.responsible?.name || ''}`.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().includes(q));
  }, [visible, query]);
  const canAssign = isPastoralAuthority(user) || hasCapability(user, 'consolidation.assign');
  // C3: pastoral, coordinador general y encargados ven el panorama ampliado (reemplaza las tarjetas y el embudo).
  const panoramaViewer = canAssign || isGeneralCoordinator(user);
  return <ProcessShell title="Consolidación" eyebrow="Ruta oficial" description="Cuatro puertas de entrada, un solo recorrido y un historial permanente hasta Membresía, Retiro, Graduación y Discipulado." actions={<div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center"><InvasionHeaderActions onDark /><Link to="/procesos/consolidacion/graduaciones" className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-white/40 px-5 text-base font-semibold text-white hover:bg-white/10 sm:w-auto" data-testid="consolidation-graduations-link"><GraduationCap className="h-5 w-5" />Graduaciones</Link><ConsolidationIntakeDialog groups={data.groups} assignees={data.assignees} onCreated={load} canAssign={canAssign} routing={data.routing} /></div>}>
    {loading ? <ProcessLoading /> : error ? <ProcessError message={error} /> : <>
{panoramaViewer ? <ConsolidationPanorama groups={data.groups} /> :       <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" data-testid="consolidation-metrics">{metrics.map(([key, label, Icon]) => <article key={key} className="border border-slate-200 bg-white p-4"><Icon className="h-5 w-5 text-amber-600" /><strong className="mt-5 block font-['Spectral'] text-3xl text-slate-950" data-testid={`consolidation-metric-${key}`}>{data.dashboard[key] || 0}</strong><span className="text-xs text-slate-500">{label}</span></article>)}</section>}
      {canAssign && <ConsolidationAssignmentDesk routing={data.routing} groups={data.groups} onAssigned={load} canConfigure={isPastoralAuthority(user) || hasCapability(user, 'front_groups.rotation.manage')} />}
      {/* Invasiones: después del panorama (lo primero que se ve es cómo va Consolidación). */}
      <InvasionHub showAction={user?.rol === 'persona'} />
      <section className="space-y-4"><div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="font-['Spectral'] text-2xl font-semibold">Expedientes activos e históricos</h2><p className="text-sm text-slate-500">La puerta de entrada se conserva aunque todas converjan en MCD.</p></div><div className="flex flex-wrap gap-2">{filters.map(([value, label]) => <button key={value} onClick={() => setFilter(value)} className={`border px-3 py-2 text-xs font-semibold ${filter === value ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-600'}`} data-testid={`consolidation-filter-${value}`}>{label}</button>)}</div></div>
      <div className="relative max-w-md"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(e) => { setQuery(e.target.value); setLimit(24); }} placeholder="Buscar persona, número VV o mentor" className="min-h-10 w-full rounded-full border border-slate-300 bg-white pl-9 pr-3 text-sm" /></div>
      {shown.length ? <><div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{shown.slice(0, limit).map((item) => <ConsolidationJourneyCard key={item.enrollment_id} item={item} />)}</div>
        {shown.length > limit && <button type="button" onClick={() => setLimit((n) => n + 24)} className="mx-auto block min-h-11 rounded-xl border border-slate-300 bg-white px-5 text-sm font-semibold text-[#101D36]">Ver más ({shown.length - limit} restantes)</button>}</> : <div className="border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500" data-testid="consolidation-empty-state">No hay rutas en este filtro.</div>}</section>
      <section className="grid gap-5 xl:grid-cols-2" data-testid="consolidation-reports"><article className="border bg-white p-5"><h2 className="font-['Spectral'] text-2xl font-semibold">Efectividad por puerta</h2><div className="mt-4 space-y-3">{Object.entries(data.dashboard.by_entry || {}).map(([key, value]) => <div key={key}><div className="mb-1 flex justify-between text-xs"><span>{entryNames[key] || key}</span><b>{value}</b></div><div className="h-2 bg-slate-100"><div className="h-full bg-amber-500" style={{ width: `${data.dashboard.total ? value / data.dashboard.total * 100 : 0}%` }} /></div></div>)}</div><div className="mt-5 grid grid-cols-3 gap-2 border-t pt-4 text-center"><div><b>{data.dashboard.membership_conversion_pct || 0}%</b><span className="block text-[10px] text-slate-500">A membresía</span></div><div><b>{data.dashboard.retreat_conversion_pct || 0}%</b><span className="block text-[10px] text-slate-500">A Retiro</span></div><div><b>{data.dashboard.avg_days_to_membership ?? '—'}</b><span className="block text-[10px] text-slate-500">Días a membresía</span></div></div></article><article className="border bg-white p-5"><h2 className="font-['Spectral'] text-2xl font-semibold">{panoramaViewer ? 'Alertas del proceso' : 'Embudo formativo'}</h2>{!panoramaViewer && <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3">{Object.entries(data.dashboard.by_stage || {}).map(([stage, value]) => <div key={stage} className="border border-slate-100 p-3"><b className="text-xl">{value}</b><span className="block text-[10px] uppercase text-slate-500">{stage.replaceAll('_', ' ')}</span></div>)}</div>}<div className={`mt-4 border p-3 text-sm ${data.dashboard.active_alerts ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`} data-testid="consolidation-alert-summary">{data.dashboard.active_alerts || 0} alertas operativas activas</div></article></section>
    </>}
  </ProcessShell>;
}