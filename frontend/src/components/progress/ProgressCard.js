import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { Activity, AlertOctagon, CheckCircle2, Clock, TriangleAlert } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { BandBadge } from '../exams/examUi';

// «¿Cómo voy?»: qué tanto aprende la persona y qué tanto responde a lo que se le asigna.
// Barras de magnitud en un solo tono; el estado general lleva ícono y texto.
function Bar({ label, value }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-sm"><span className="text-slate-700">{label}</span><b className="text-[#101D36]">{value === null || value === undefined ? 'Sin datos' : `${value}%`}</b></div>
      <div className="mt-1 h-2.5 rounded-full bg-[#EEECE6]" role="img" aria-label={`${label}: ${value ?? 'sin datos'}%`}>
        {value !== null && value !== undefined && <div className="h-2.5 rounded-full bg-[#101D36]" style={{ width: `${Math.max(2, Math.min(100, value))}%` }} />}
      </div>
    </div>
  );
}

const CONS_STATUS = { overdue: 'vencido', stalled: '7 días o más sin actividad', no_next: 'sin próximo paso' };

/** Lo vencido, cosa por cosa, con el lugar donde se resuelve. */
function missingLinks(row) {
  if (!row) return [];
  const out = [];
  (row.consolidation.items || []).forEach((i) => out.push({ to: i.link || '/procesos/consolidacion/mi-panel', label: `Consolidación · ${i.title || 'Caso'}`, hint: [CONS_STATUS[i.status], i.next_action].filter(Boolean).join(' · ') }));
  (row.visits.items || []).filter((i) => i.color === 'red').forEach((i) => out.push({ to: i.registration_id ? `/visitantes-por-dia/${i.registration_id}` : '/visitantes?tab=seguimiento', label: `Seguimiento · ${i.name}`, hint: i.reason }));
  (row.forms.items || []).filter((i) => i.status === 'overdue').forEach((i) => out.push({ to: '/formularios', label: `${i.form_code} · ${i.title}`, hint: `vencido · ${i.period_label}` }));
  (row.requests.items || []).forEach((i) => out.push({ to: '/formularios', label: `${i.form_code} · ${i.title}`, hint: 'te lo pidieron y venció' }));
  (row.work.items || []).filter((i) => i.status !== 'excused').forEach((i) => out.push({ to: '/mi-inicio', label: `Trabajo · ${i.title}`, hint: 'sin hacer' }));
  (row.exams.items || []).filter((i) => i.status === 'overdue').forEach((i) => out.push({ to: '/examenes', label: `Examen · ${i.title}`, hint: 'vencido sin presentar' }));
  return out.slice(0, 20);
}

export function ProgressCard({ personId, title }) {
  const { API, getAuthHeaders, user } = useAuth();
  const [data, setData] = useState(null);
  const [hidden, setHidden] = useState(false);
  const own = user?.person_id === personId;
  useEffect(() => {
    if (!personId) return;
    axios.get(`${API}/api/accountability/person/${personId}`, getAuthHeaders()).then((res) => setData(res.data)).catch(() => setHidden(true));
  }, [API, getAuthHeaders, personId]);
  if (hidden || !data || !data.has_data) return null;
  const row = data.row;
  const pending = row ? [
    [row.forms.overdue + row.requests.overdue, 'formularios vencidos'],
    [row.visits.red, 'personas sin seguimiento'],
    [row.consolidation.overdue + row.consolidation.stalled, 'atrasos en Consolidación'],
    [row.work.overdue + row.work.not_done, 'trabajos sin hacer'],
    [row.exams.overdue, 'exámenes sin presentar'],
  ].filter(([n]) => n > 0) : [];
  return (
    <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="progress-card">
      <h2 className="flex items-center gap-2 text-base font-bold text-[#101D36]"><Activity className="h-5 w-5 text-[#9A7A2F]" />{title || (own ? '¿Cómo voy?' : 'Avance de la persona')}</h2>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <span className="text-4xl font-extrabold text-[#101D36]">{data.overall ?? '—'}{data.overall !== null && data.overall !== undefined ? '%' : ''}</span>
        <BandBadge band={data.band} />
      </div>
      <p className="text-xs text-slate-500">Promedio de lo que aplica: exámenes, formularios, seguimiento, Consolidación y trabajos.</p>
      <div className="mt-3 space-y-2.5">{Object.entries(data.parts).map(([key, part]) => <Bar key={key} label={part.label} value={part.pct} />)}</div>
      {data.exam_points?.length > 0 && <div className="mt-3 border-t border-[#EEECE6] pt-2">
        <p className="text-xs font-bold uppercase text-slate-500">Exámenes</p>
        <ul className="mt-1 space-y-1 text-sm">{data.exam_points.map((e) => (
          <li key={e.exam_id} className="flex flex-wrap items-center gap-x-2">
            <span className="min-w-0 flex-1 truncate">{e.title}</span>
            {e.presented ? <span className="inline-flex items-center gap-1 text-[#067a19]"><CheckCircle2 className="h-3.5 w-3.5" />Presentó</span> : <span className="inline-flex items-center gap-1 text-[#b42324]"><AlertOctagon className="h-3.5 w-3.5" />No presentó</span>}
            {e.presented && (e.on_time ? <span className="inline-flex items-center gap-1 text-[#067a19]"><Clock className="h-3.5 w-3.5" />A tiempo</span> : <span className="inline-flex items-center gap-1 text-[#8a5a00]"><Clock className="h-3.5 w-3.5" />Tarde</span>)}
            <b>{e.points} pts</b>
          </li>
        ))}</ul>
        <p className="mt-1 text-[11px] text-slate-500">Cada examen: 20 por presentarlo + 20 por hacerlo a tiempo + 60 × la nota.</p>
      </div>}
      {row && (row.forms.done_items?.length > 0 || row.visits.green > 0 || row.work.done > 0) && <div className="mt-3 rounded-xl bg-[#e8f8eb] p-3 text-sm text-[#067a19]">
        <p className="flex items-center gap-1 font-semibold"><CheckCircle2 className="h-4 w-4" />{own ? 'Lo que ya hiciste' : 'Lo que ya hizo'}</p>
        <ul className="mt-1 list-disc pl-5">
          {(row.forms.done_items || []).map((i, n) => <li key={`f${n}`}>Entregó {i.form_code} · {i.period_label}{i.late ? ' (tarde)' : ''}</li>)}
          {row.visits.green > 0 && <li>{row.visits.green} persona(s) con seguimiento al día</li>}
          {row.work.done > 0 && <li>{row.work.done} trabajo(s) hecho(s)</li>}
        </ul>
      </div>}
      {row?.forms.pending_items?.length > 0 && <div className="mt-3 rounded-xl bg-[#eef1f6] p-3 text-sm text-[#3d4a63]">
        <p className="flex items-center gap-1 font-semibold"><Clock className="h-4 w-4" />{own ? 'Te toca entregar (todavía a tiempo)' : 'Le toca entregar (todavía a tiempo)'}</p>
        <ul className="mt-1 list-disc pl-5">{row.forms.pending_items.map((i, n) => <li key={n}>{i.form_code} · {i.period_label}</li>)}</ul>
      </div>}
      {pending.length > 0 && <div className="mt-3 rounded-xl bg-[#fff6dd] p-3 text-sm text-[#8a5a00]">
        <p className="flex items-center gap-1 font-semibold"><TriangleAlert className="h-4 w-4" />{own ? 'Te falta' : 'Le falta'}</p>
        <ul className="mt-1 list-disc pl-5">{pending.map(([n, label]) => <li key={label}>{n} {label}</li>)}</ul>
        {/* Cada cosa vencida con su enlace: un toque y estás en el caso. */}
        {missingLinks(row).length > 0 && <ul className="mt-2 space-y-1.5">{missingLinks(row).map((item, i) => (
          <li key={i}><Link to={item.to} className="flex min-h-11 items-center justify-between gap-2 rounded-lg bg-white px-3 text-[14px] font-medium text-[#101D36] shadow-sm" data-testid="progress-missing-link">
            <span className="min-w-0"><span className="block truncate">{item.label}</span>{item.hint && <span className="block truncate text-xs font-normal text-slate-500">{item.hint}</span>}</span>
            <span className="shrink-0 text-xs font-semibold text-[#8a5a00]">Ir →</span></Link></li>))}</ul>}
        {own && <Link to="/mi-inicio" className="mt-1 inline-block font-semibold underline">Ir a Mi inicio</Link>}
      </div>}
    </section>
  );
}
