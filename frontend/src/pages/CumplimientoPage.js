import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertOctagon, CheckCircle2, ChevronDown, CircleDashed, ClipboardList, Loader2, RefreshCw, Search, TriangleAlert, UserRoundCheck, Users } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

// Colores de estado del sistema: siempre con ícono y texto, nunca solo color.
const STATUS = {
  red: { label: 'Atrasado', icon: AlertOctagon, text: 'text-[#b42324]', bg: 'bg-[#fdecec]', border: 'border-[#dc3c3d]' },
  yellow: { label: 'Atención', icon: TriangleAlert, text: 'text-[#8a5a00]', bg: 'bg-[#fff6dd]', border: 'border-[#fbb315]' },
  green: { label: 'Cumplió', icon: CheckCircle2, text: 'text-[#067a19]', bg: 'bg-[#e8f8eb]', border: 'border-[#0aac23]' },
  pending: { label: 'Por entregar', icon: CircleDashed, text: 'text-[#3d4a63]', bg: 'bg-[#eef1f6]', border: 'border-[#9aa7bd]' },
  none: { label: 'Sin tareas aún', icon: CircleDashed, text: 'text-slate-600', bg: 'bg-slate-100', border: 'border-slate-300' },
};
const TILE_HELP = {
  red: 'Tienen algo vencido',
  yellow: 'Entregaron tarde o justificaron',
  green: 'Ya entregaron o hicieron lo que les tocaba',
  pending: 'Les toca y están a tiempo, pero todavía no han hecho nada',
  none: 'Todavía no se les ha asignado nada',
};
const ITEM_STATUS = { overdue: 'Vencido', excused: 'Justificado', not_done: 'Dijo que no lo hizo', red: 'Rojo', yellow: 'Amarillo', stalled: 'Parado (7 días sin actividad)', no_next: 'Sin próxima acción' };
const EXAM_STATUS = { overdue: 'No lo presentó (venció)', reinforce: 'Necesita reforzar' };
const KIND = { person: 'Consolidación', contact: 'Contacto con seguimiento', assigned_visit: 'Visita asignada', household: 'Casa por regresar' };

const fmtDay = (value) => { if (!value) return ''; const d = new Date(value.length === 10 ? `${value}T12:00:00` : value); return d.toLocaleDateString('es', { day: 'numeric', month: 'short' }); };
const fold = (text) => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function Badge({ color }) {
  const s = STATUS[color]; const Icon = s.icon;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${s.bg} ${s.text}`}><Icon className="h-3.5 w-3.5" />{s.label}</span>;
}

function Chip({ n, label, warn }) {
  if (!n) return null;
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${warn ? 'bg-[#fdecec] text-[#b42324]' : 'bg-[#fff6dd] text-[#8a5a00]'}`}>{n} {label}</span>;
}

function ItemList({ title, items, render }) {
  if (!items?.length) return null;
  return <div><p className="text-xs font-bold uppercase text-slate-500">{title}</p><ul className="mt-1 space-y-1.5">{items.map((item, i) => <li key={i} className="rounded-lg bg-[#F8F6F0] px-3 py-2 text-[14px] text-slate-800">{render(item)}{item.note && <span className="mt-0.5 block text-xs text-slate-600">Su nota: «{item.note}»</span>}</li>)}</ul></div>;
}

function PersonCard({ row }) {
  const [open, setOpen] = useState(false);
  const s = STATUS[row.color];
  return (
    <div className={`rounded-2xl border-l-4 bg-white shadow-sm ${s.border}`} data-testid={`acc-person-${row.person_id}`}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-start gap-3 p-4 text-left">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><b className="text-[16px] text-[#101D36]">{row.name}</b><Badge color={row.color} /></div>
          {row.groups.length > 0 && <p className="mt-0.5 truncate text-xs text-slate-500">{row.groups.join(' · ')}</p>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Chip n={row.forms.overdue} label={row.forms.overdue === 1 ? 'formulario vencido' : 'formularios vencidos'} warn />
            <Chip n={row.requests.overdue} label={row.requests.overdue === 1 ? 'pedido sin llenar' : 'pedidos sin llenar'} warn />
            <Chip n={row.visits.red} label={row.visits.red === 1 ? 'persona sin seguimiento' : 'personas sin seguimiento'} warn />
            <Chip n={row.work.overdue + row.work.not_done} label="trabajos sin hacer" warn />
            <Chip n={row.consolidation.overdue + row.consolidation.stalled} label="atrasados en Consolidación" warn />
            <Chip n={row.consolidation.no_next} label="sin próxima acción" />
            <Chip n={row.exams.overdue} label={row.exams.overdue === 1 ? 'examen sin presentar' : 'exámenes sin presentar'} warn />
            <Chip n={row.exams.reinforce} label="examen por reforzar" />
            <Chip n={row.forms.excused + row.work.excused} label="justificados" />
            <Chip n={row.visits.yellow} label="seguimientos en amarillo" />
            {row.color === 'green' && <span className="text-xs text-slate-500">Cumplió: entregó o hizo lo que le tocaba</span>}
            {row.color === 'pending' && <span className="text-xs text-slate-500">Le toca y está a tiempo, pero todavía no ha entregado ni hecho nada</span>}
            {row.color === 'none' && <span className="text-xs text-slate-500">Todavía no tiene formularios, seguimientos, Consolidación, trabajos ni exámenes asignados</span>}
          </div>
        </div>
        <ChevronDown className={`mt-1 h-5 w-5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-[#EEECE6] p-4">
          <div className="grid grid-cols-2 gap-2 text-center text-xs text-slate-600 sm:grid-cols-4">
            <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-lg text-[#101D36]">{row.forms.delivered}/{row.forms.expected}</b>formularios entregados</div>
            <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-lg text-[#101D36]">{row.visits.green}/{row.visits.total}</b>seguimientos al día</div>
            <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-lg text-[#101D36]">{row.work.done}</b>trabajos hechos</div>
            <div className="rounded-lg bg-[#F8F6F0] p-2"><b className="block text-lg text-[#101D36]">{row.requests.overdue}</b>pedidos vencidos</div>
          </div>
          <ItemList title="Formularios del calendario" items={row.forms.items} render={(i) => <><b>{i.form_code}</b> {i.title} · {i.period_label}{i.ctx_label ? ` · ${i.ctx_label}` : ''} · <span className={i.status === 'overdue' ? 'font-semibold text-[#b42324]' : 'text-[#8a5a00]'}>{ITEM_STATUS[i.status]}</span> (vencía {fmtDay(i.due)})</>} />
          <ItemList title="Lo que ya entregó" items={row.forms.done_items || []} render={(i) => <><b>{i.form_code}</b> {i.title} · {i.period_label}{i.late ? ' · entregado tarde' : ''}</>} />
          <ItemList title="Le toca entregar (todavía a tiempo)" items={row.forms.pending_items || []} render={(i) => <><b>{i.form_code}</b> {i.title} · {i.period_label} · vence {fmtDay(i.due)}</>} />
          <ItemList title="Formularios que le pidieron" items={row.requests.items} render={(i) => <><b>{i.form_code}</b> {i.title} · vencía {fmtDay(i.due)}{i.requested_by ? ` · lo pidió ${i.requested_by}` : ''}</>} />
          <ItemList title="Seguimiento a personas" items={row.visits.items} render={(i) => <><b>{i.name}</b> · <span className={i.color === 'red' ? 'font-semibold text-[#b42324]' : 'text-[#8a5a00]'}>{ITEM_STATUS[i.color]}</span> · {i.reason}</>} />
          <ItemList title="Consolidación y Mi Trabajo" items={row.consolidation.items} render={(i) => <><b>{i.title}</b> · {KIND[i.kind] || i.kind}{i.stage ? ` (${i.stage})` : ''} · <span className={i.status === 'no_next' ? 'text-[#8a5a00]' : 'font-semibold text-[#b42324]'}>{ITEM_STATUS[i.status]}</span>{i.next_action ? ` · ${i.next_action}` : ''}{i.due ? ` · ${fmtDay(i.due)}` : ''}</>} />
          <ItemList title="Exámenes" items={row.exams.items} render={(i) => <><b>{i.title}</b> · <span className={i.status === 'overdue' ? 'font-semibold text-[#b42324]' : 'text-[#8a5a00]'}>{EXAM_STATUS[i.status]}</span>{i.pct !== undefined ? ` · ${i.pct}%` : ''}{i.due ? ` · vencía ${fmtDay(i.due)}` : ''}</>} />
          <ItemList title="Trabajos asignados" items={row.work.items} render={(i) => <><b>{i.title}</b> · <span className={i.status === 'excused' ? 'text-[#8a5a00]' : 'font-semibold text-[#b42324]'}>{ITEM_STATUS[i.status]}</span>{i.due ? ` · vencía ${fmtDay(i.due)}` : ''}</>} />
          {row.person_id && <Link to={`/personas/${row.person_id}`} className="inline-block text-sm font-semibold text-[#0879BE] underline">Ver su Perfil 360</Link>}
        </div>
      )}
    </div>
  );
}

const FILTERS = [
  ['behind', 'Atrasados'], ['on_time', 'Cumplieron'], ['pending', 'Por entregar'], ['no_tasks', 'Sin tareas aún'], ['forms', 'Formularios'], ['visits', 'Seguimiento'], ['consolidation', 'Consolidación'], ['exams', 'Exámenes'], ['work', 'Trabajos'], ['all', 'Todos'],
];

export default function CumplimientoPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState('behind');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setData((await axios.get(`${API}/api/accountability`, getAuthHeaders())).data); }
    catch (requestError) { setError(apiErrorMessage(requestError, 'No se pudo cargar el cumplimiento')); }
    finally { setLoading(false); }
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const q = fold(query.trim());
    return data.people.filter((row) => {
      if (q && !fold(`${row.name} ${row.groups.join(' ')}`).includes(q)) return false;
      if (filter === 'behind') return row.color === 'red' || row.color === 'yellow';
      if (filter === 'on_time') return row.color === 'green';
      if (filter === 'pending') return row.color === 'pending';
      if (filter === 'no_tasks') return row.color === 'none';
      if (filter === 'forms') return row.forms.overdue + row.forms.excused + row.requests.overdue > 0;
      if (filter === 'visits') return row.visits.red + row.visits.yellow > 0;
      if (filter === 'consolidation') return row.consolidation.overdue + row.consolidation.stalled + row.consolidation.no_next > 0;
      if (filter === 'exams') return row.exams.overdue + row.exams.reinforce > 0;
      if (filter === 'work') return row.work.overdue + row.work.not_done + row.work.excused > 0;
      return true;
    });
  }, [data, filter, query]);

  const t = data?.totals;
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="accountability-page">
      <header className="bg-[#101D36] px-4 pb-6 pt-7 text-white">
        <div className="mx-auto max-w-3xl lg:max-w-5xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><UserRoundCheck className="h-4 w-4" />Cumplimiento</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">¿Quién está al día?</h1>
          <p className="mt-2 text-sm text-white/70">Todo lo que se le asignó a cada persona: formularios, pedidos, seguimiento a personas, Consolidación y trabajos. {data?.scope === 'mi_rama' ? 'Ves a la gente de tu rama.' : 'Ves a toda la iglesia.'}</p>
        </div>
      </header>
      <main className="mx-auto max-w-3xl lg:max-w-5xl space-y-4 px-4 py-4">
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {t && <>
          <section className="rounded-2xl bg-white p-3 text-sm text-slate-700 shadow-sm">
            Aquí ves a <b>{t.people}</b> responsables (líderes, mentores, encargados e integrantes de grupos frontales). Cada uno está en una sola casilla según lo que se le asignó: formularios, pedidos, seguimiento a personas, Consolidación, trabajos y exámenes.
          </section>
          <section className="grid grid-cols-2 gap-2 sm:grid-cols-5" data-testid="acc-totals">
            {[['red', 'behind'], ['yellow', 'behind'], ['pending', 'pending'], ['green', 'on_time'], ['none', 'no_tasks']].map(([color, f]) => { const s = STATUS[color]; const Icon = s.icon; return (
              <button type="button" key={color} onClick={() => setFilter(f)} className={`rounded-2xl border-2 bg-white p-3 text-left ${s.border}`}>
                <span className={`flex items-center gap-1 text-xs font-bold ${s.text}`}><Icon className="h-4 w-4" />{s.label}</span>
                <b className="mt-1 block text-3xl text-[#101D36]">{t[color] ?? 0}</b><span className="text-xs text-slate-500">{TILE_HELP[color]}</span>
              </button>); })}
          </section>
          <section className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            <div className="rounded-xl bg-white p-3 shadow-sm"><ClipboardList className="h-4 w-4 text-[#9A7A2F]" /><b className="block text-xl text-[#101D36]">{t.forms_overdue}</b>formularios vencidos</div>
            <div className="rounded-xl bg-white p-3 shadow-sm"><ClipboardList className="h-4 w-4 text-[#9A7A2F]" /><b className="block text-xl text-[#101D36]">{t.requests_overdue}</b>pedidos sin llenar</div>
            <div className="rounded-xl bg-white p-3 shadow-sm"><Users className="h-4 w-4 text-[#9A7A2F]" /><b className="block text-xl text-[#101D36]">{t.visits_red}</b>personas sin seguimiento</div>
            <div className="rounded-xl bg-white p-3 shadow-sm"><UserRoundCheck className="h-4 w-4 text-[#9A7A2F]" /><b className="block text-xl text-[#101D36]">{t.work_overdue}</b>trabajos sin hacer</div>
            <div className="col-span-2 rounded-xl bg-white p-3 shadow-sm sm:col-span-4"><Users className="h-4 w-4 text-[#9A7A2F]" /><b className="block text-xl text-[#101D36]">{t.consolidation_behind}</b>atrasados en Consolidación (próxima acción vencida o persona parada)</div>
          </section>
          <div className="flex gap-2">
            <div className="relative flex-1"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar persona o grupo" className="min-h-11 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-base" aria-label="Buscar persona" /></div>
            <button type="button" onClick={load} disabled={loading} className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-slate-300 bg-white" aria-label="Actualizar"><RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist">
            {FILTERS.map(([key, label]) => <button type="button" role="tab" key={key} aria-selected={filter === key} onClick={() => setFilter(key)} className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-semibold ${filter === key ? 'bg-[#101D36] text-white' : 'bg-white text-slate-700'}`}>{label}</button>)}
          </div>
          <div className="grid items-start gap-2 lg:grid-cols-2">
            {rows.length ? rows.map((row) => <PersonCard key={row.person_id} row={row} />) : <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600">{filter === 'behind' ? 'Nadie atrasado. ¡Todos al día!' : 'No hay personas en esta vista.'}</p>}
          </div>
          <Link to="/mi-trabajo/supervision" className="block rounded-xl bg-white p-3 text-sm font-semibold text-[#0879BE] underline shadow-sm">Ver la carga de trabajo de cada mentor (Supervisar Mi Trabajo)</Link>
          <p className="text-xs text-slate-500">Se cuenta lo que tiene fecha en la plataforma: el calendario de formularios, los pedidos con fecha límite, el semáforo de visitas (últimos 60 días), Consolidación y Mi Trabajo del mentor, y los trabajos con fecha de entrega. Una misma persona no se cuenta dos veces. «Justificado» es cuando la persona dejó su motivo.</p>
        </>}
      </main>
    </div>
  );
}
