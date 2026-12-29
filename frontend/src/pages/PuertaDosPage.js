import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { useSearchParams } from 'react-router-dom';
import { Award, CalendarDays, ClipboardCheck, ClipboardList, Loader2, PartyPopper, Printer, Trophy } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

const card = 'space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-4';
const input = 'min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base';
const btn = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-xl px-4 font-semibold disabled:opacity-40';
const fmt = (iso, opts = { weekday: 'short', day: 'numeric', month: 'short' }) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es', opts) : '');
const pctColor = (n) => (n == null ? 'text-slate-400' : n >= 85 ? 'text-[#067a19]' : n >= 60 ? 'text-amber-700' : 'text-[#b42324]');

function Checks({ items, value, onChange, disabled }) {
  return <ul className="space-y-1">{items.map((it) => <li key={it.key}>
    <label className="flex min-h-11 items-start gap-3 rounded-lg px-2 py-2 hover:bg-[#F8F6F0]">
      <input type="checkbox" className="mt-0.5 h-5 w-5" disabled={disabled} checked={Boolean(value[it.key])} onChange={(e) => onChange({ ...value, [it.key]: e.target.checked })} />
      <span className="text-[15px] text-[#101D36]">{it.label}{it.minutes ? <span className="text-slate-500"> · {it.minutes} min</span> : null}</span>
    </label></li>)}</ul>;
}

/* ------------------------------------------------------------------ Calendario de guardias */
function Calendar({ api, headers, onOpenSheet }) {
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ wednesday: '', guard_group_id: '', fast_group_id: '' });
  const load = useCallback(() => axios.get(`${api}/api/door2/calendar`, headers).then((r) => setData(r.data)).catch(() => setData({ items: [], groups: [] })), [api, headers]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    try { const { data: d } = await axios.put(`${api}/api/door2/calendar`, { ...form, guard_group_id: form.guard_group_id || null, fast_group_id: form.fast_group_id || null }, headers); setData(d); toast.success('Semana guardada'); setForm({ wednesday: '', guard_group_id: '', fast_group_id: '' }); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); }
  };
  if (!data) return <Loader2 className="h-6 w-6 animate-spin text-slate-400" />;
  return <div className="space-y-4">
    <div className={card}>
      <p className="text-sm text-slate-600">El grupo de guardia recibe, registra y atiende a todos los visitantes del miércoles, el viernes, el sábado juvenil y el domingo. Ese grupo es el que recibe las visitas en la plataforma esa semana.</p>
      <div className="overflow-x-auto"><table className="w-full min-w-[560px] text-left text-sm">
        <thead><tr className="bg-[#14605A] text-white"><th className="p-2">Miércoles</th><th className="p-2">Sábado</th><th className="p-2">Domingo</th><th className="p-2">Grupo de guardia</th><th className="p-2">Grupo de ayuno</th><th className="p-2">Hoja</th></tr></thead>
        <tbody>{data.items.map((w) => <tr key={w.wednesday} className="border-b">
          <td className="p-2">{fmt(w.wednesday)}</td><td className="p-2">{fmt(w.saturday)}</td><td className="p-2">{fmt(w.sunday)}</td>
          <td className="p-2 font-semibold">{w.guard_name || '—'}</td><td className="p-2">{w.fast_name || '—'}</td>
          <td className="p-2"><button type="button" onClick={() => onOpenSheet(w.wednesday)} className={`underline ${w.sheet?.submitted ? 'text-[#067a19]' : 'text-[#7A5F22]'}`}>{w.sheet?.submitted ? `Entregada · ${w.sheet.score}%` : 'Llenar'}</button></td>
        </tr>)}
        {!data.items.length && <tr><td colSpan={6} className="p-3 text-slate-500">Todavía no hay semanas en el calendario.</td></tr>}</tbody>
      </table></div>
    </div>
    {data.can_manage && <div className={card}>
      <p className="font-semibold text-[#101D36]">Poner o cambiar una semana</p>
      <label className="block text-xs text-slate-600">Miércoles de la semana<input type="date" value={form.wednesday} onChange={(e) => setForm({ ...form, wednesday: e.target.value })} className={input} /></label>
      <label className="block text-xs text-slate-600">Grupo de guardia<select value={form.guard_group_id} onChange={(e) => setForm({ ...form, guard_group_id: e.target.value })} className={input}><option value="">—</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <label className="block text-xs text-slate-600">Grupo de ayuno<select value={form.fast_group_id} onChange={(e) => setForm({ ...form, fast_group_id: e.target.value })} className={input}><option value="">—</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      {form.guard_group_id && form.guard_group_id === form.fast_group_id && <p className="text-sm font-semibold text-[#b42324]">Ningún grupo tiene ayuno y guardia el mismo fin de semana.</p>}
      <button type="button" disabled={!form.wednesday} onClick={save} className={`${btn} w-full bg-[#101D36] text-white`}>Guardar la semana</button>
      <p className="text-xs text-slate-500">Todo cambio queda anotado, con quién lo hizo y cuándo. Al grupo de guardia le llega un aviso.</p>
    </div>}
  </div>;
}

/* ------------------------------------------------------------------ CAP-P2-001 */
function GuardSheet({ api, headers, wednesday, setWednesday }) {
  const [data, setData] = useState(null);
  const [f, setF] = useState({ checks: {}, visitors: '', incidents: '', signed_by: '' });
  const load = useCallback(() => {
    if (!wednesday) return;
    axios.get(`${api}/api/door2/guard-sheet/${wednesday}`, headers).then((r) => {
      setData(r.data); const s = r.data.sheet || {};
      setF({ checks: s.checks || {}, visitors: s.visitors ?? '', incidents: s.incidents || '', signed_by: s.signed_by || '' });
    }).catch((e) => toast.error(apiErrorMessage(e, 'No se pudo cargar')));
  }, [api, headers, wednesday]);
  useEffect(() => { load(); }, [load]);
  const save = async (submit) => {
    try { const { data: d } = await axios.put(`${api}/api/door2/guard-sheet`, { wednesday, ...f, visitors: f.visitors === '' ? null : Number(f.visitors), submit }, headers); setData(d); toast.success(submit ? 'Hoja entregada' : 'Guardado'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); }
  };
  return <div className={card} id="print-area">
    <div className="flex flex-wrap items-end gap-2 print:hidden">
      <label className="block flex-1 text-xs text-slate-600">Miércoles de la semana<input type="date" value={wednesday} onChange={(e) => setWednesday(e.target.value)} className={input} /></label>
      {data && <button type="button" onClick={() => window.print()} className={`${btn} border`}><Printer className="h-4 w-4" />Imprimir copia</button>}
    </div>
    {!wednesday ? <p className="text-sm text-slate-500">Escoge la semana.</p> : !data ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : <>
      <div><p className="text-xs font-semibold uppercase text-[#14605A]">Primera Iglesia del Nazareno · Ven y Ve · Puerta 2 · CAP-P2-001</p>
        <h2 className="text-xl font-bold text-[#101D36]">Hoja semanal de guardia</h2>
        <p className="text-sm text-slate-700">{fmt(data.wednesday, { day: 'numeric', month: 'long' })}, {fmt(data.saturday, { day: 'numeric', month: 'long' })} y {fmt(data.sunday, { day: 'numeric', month: 'long' })} · Grupo: <b>{data.guard_group || 'sin grupo asignado'}</b></p>
        {data.sheet?.submitted && <p className="text-sm font-semibold text-[#067a19]">Entregada · calificación {data.sheet.score}%</p>}</div>
      <Checks items={data.items} value={f.checks} onChange={(checks) => setF({ ...f, checks })} disabled={!data.can_fill} />
      <label className="block text-xs text-slate-600">¿Cuántos visitantes atendieron?<input inputMode="numeric" value={f.visitors} disabled={!data.can_fill} onChange={(e) => setF({ ...f, visitors: e.target.value.replace(/\D/g, '') })} className={input} /></label>
      <label className="block text-xs text-slate-600">Informe de incidencias<textarea rows={3} value={f.incidents} disabled={!data.can_fill} onChange={(e) => setF({ ...f, incidents: e.target.value })} className="w-full rounded-xl border border-slate-300 p-3 text-base" /></label>
      <label className="block text-xs text-slate-600">Responsable de la guardia (firma)<input value={f.signed_by} disabled={!data.can_fill} onChange={(e) => setF({ ...f, signed_by: e.target.value })} className={input} /></label>
      {data.can_fill ? <div className="flex gap-2 print:hidden"><button type="button" onClick={() => save(false)} className={`${btn} flex-1 border`}>Guardar</button><button type="button" onClick={() => save(true)} className={`${btn} flex-[2] bg-[#067a19] text-white`}>Entregar la hoja</button></div>
        : <p className="text-sm text-slate-500 print:hidden">La llena el grupo de guardia de esa semana.</p>}
    </>}
  </div>;
}

/* ------------------------------------------------------------------ CAP-P2-002 */
const emptyParty = { group_id: '', date: '', time: '', place: '', responsibles: '', invited: '', attended: '', prep: {}, program: {}, control: {}, notes: '', signed_by_red: '' };
function Parties({ api, headers }) {
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => axios.get(`${api}/api/door2/parties`, headers).then((r) => setData(r.data)).catch(() => setData({ items: [], groups: [] })), [api, headers]);
  useEffect(() => { load(); }, [load]);
  const save = async (submit) => {
    const body = { ...edit, invited: edit.invited === '' ? null : Number(edit.invited), attended: edit.attended === '' ? null : Number(edit.attended), submit };
    try { const { data: d } = await axios.put(`${api}/api/door2/parties`, body, headers); setData(d); toast.success(submit ? 'Control entregado a la coordinadora' : 'Guardado'); setEdit(null); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); }
  };
  const approve = async (p, authorize) => {
    try { const { data: d } = await axios.post(`${api}/api/door2/parties/approve`, { party_id: p.party_id, approve: true, authorize_regular: authorize }, headers); setData(d); toast.success('Firmada'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo firmar')); }
  };
  if (!data) return <Loader2 className="h-6 w-6 animate-spin text-slate-400" />;
  if (edit) {
    const ro = Boolean(edit.approved);
    const set = (k, v) => setEdit({ ...edit, [k]: v });
    return <div className={card} id="print-area">
      <p className="text-xs font-semibold uppercase text-[#14605A]">CAP-P2-002 · Protocolo de la Fiesta de Bienvenida al Reino</p>
      <h2 className="text-xl font-bold text-[#101D36]">{edit.party_id ? 'Fiesta de Bienvenida' : 'Nueva Fiesta de Bienvenida'}</h2>
      {edit.stage && <p className="text-sm font-semibold text-[#7A5F22]">Etapa de supervisión: {edit.stage}</p>}
      <p className="font-semibold text-[#101D36]">3. Planificación</p>
      <label className="block text-xs text-slate-600">Red responsable<select value={edit.group_id} disabled={ro || Boolean(edit.party_id)} onChange={(e) => set('group_id', e.target.value)} className={input}><option value="">Escoge la red</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
      <div className="grid grid-cols-2 gap-2"><label className="block text-xs text-slate-600">Fecha<input type="date" value={edit.date} disabled={ro} onChange={(e) => set('date', e.target.value)} className={input} /></label><label className="block text-xs text-slate-600">Hora<input type="time" value={edit.time || ''} disabled={ro} onChange={(e) => set('time', e.target.value)} className={input} /></label></div>
      <label className="block text-xs text-slate-600">Lugar<input value={edit.place || ''} disabled={ro} onChange={(e) => set('place', e.target.value)} className={input} /></label>
      <label className="block text-xs text-slate-600">Responsables<input value={edit.responsibles || ''} disabled={ro} onChange={(e) => set('responsibles', e.target.value)} className={input} /></label>
      <div className="grid grid-cols-2 gap-2"><label className="block text-xs text-slate-600">Invitados<input inputMode="numeric" value={edit.invited ?? ''} disabled={ro} onChange={(e) => set('invited', e.target.value.replace(/\D/g, ''))} className={input} /></label><label className="block text-xs text-slate-600">Asistentes<input inputMode="numeric" value={edit.attended ?? ''} disabled={ro} onChange={(e) => set('attended', e.target.value.replace(/\D/g, ''))} className={input} /></label></div>
      <p className="font-semibold text-[#101D36]">4. Preparación previa</p><Checks items={data.prep_items} value={edit.prep || {}} onChange={(v) => set('prep', v)} disabled={ro} />
      <p className="font-semibold text-[#101D36]">5–6. Programa (90 minutos) · marca lo que se hizo</p><Checks items={data.program_items} value={edit.program || {}} onChange={(v) => set('program', v)} disabled={ro} />
      <p className="font-semibold text-[#101D36]">8. Control posterior</p><Checks items={data.control_items} value={edit.control || {}} onChange={(v) => set('control', v)} disabled={ro} />
      <label className="block text-xs text-slate-600">10. Observaciones<textarea rows={3} value={edit.notes || ''} disabled={ro} onChange={(e) => set('notes', e.target.value)} className="w-full rounded-xl border border-slate-300 p-3 text-base" /></label>
      <label className="block text-xs text-slate-600">Firma del responsable de la red<input value={edit.signed_by_red || ''} disabled={ro} onChange={(e) => set('signed_by_red', e.target.value)} className={input} /></label>
      {edit.approved && <p className="text-sm font-semibold text-[#067a19]">Firmada por la coordinadora: {edit.approved_by}</p>}
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" onClick={() => setEdit(null)} className={`${btn} border`}>Volver</button>
        <button type="button" onClick={() => window.print()} className={`${btn} border`}><Printer className="h-4 w-4" />Imprimir copia</button>
        {!ro && <><button type="button" disabled={!edit.group_id || !edit.date} onClick={() => save(false)} className={`${btn} border`}>Guardar</button>
          <button type="button" disabled={!edit.group_id || !edit.date} onClick={() => save(true)} className={`${btn} flex-1 bg-[#067a19] text-white`}>Entregar a la coordinadora</button></>}
      </div>
      <p className="text-xs italic text-slate-500">Que cada invitado sienta el amor de una familia espiritual. Evitemos que la fiesta se sienta como una reunión administrativa.</p>
    </div>;
  }
  return <div className="space-y-3">
    <button type="button" onClick={() => setEdit({ ...emptyParty, group_id: data.groups.length === 1 ? data.groups[0].id : '' })} className={`${btn} w-full bg-[#101D36] text-white`}><PartyPopper className="h-4 w-4" />Planificar una fiesta</button>
    <ul className="space-y-2">{data.items.map((p) => <li key={p.party_id} className={card}>
      <div className="flex items-start justify-between gap-2"><div>
        <p className="font-semibold text-[#101D36]">{p.group_name} · {fmt(p.date, { weekday: 'long', day: 'numeric', month: 'long' })}{p.time ? ` · ${p.time}` : ''}</p>
        <p className="text-xs text-slate-600">{p.stage} · {p.attended ?? '—'} de {p.invited ?? '—'} invitados · {p.submitted ? (p.approved ? `firmada por ${p.approved_by}` : 'esperando la firma de la coordinadora') : 'en preparación'}</p></div>
        <span className={`text-lg font-bold ${pctColor(p.score)}`}>{p.score}%</span></div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setEdit({ ...emptyParty, ...p })} className={`${btn} border text-sm`}>Abrir</button>
        {data.can_manage && p.submitted && !p.approved && <><button type="button" onClick={() => approve(p, false)} className={`${btn} bg-[#067a19] text-sm text-white`}>Firmar</button>
          {p.stage !== 'Régimen regular autorizado' && <button type="button" onClick={() => approve(p, true)} className={`${btn} border border-[#067a19] text-sm text-[#067a19]`}>Firmar y autorizar sin supervisión</button>}</>}
      </div></li>)}
      {!data.items.length && <li className="text-sm text-slate-500">Todavía no hay fiestas.</li>}</ul>
  </div>;
}

/* ------------------------------------------------------------------ CAP-P2-003 · Evaluación y supervisión */
const SCORE_OPTS = [[3, '3'], [2, '2'], [1, '1'], ['na', 'N/A']];
const emptyEval = { evaluation_id: null, group_id: '', party_id: null, date: '', stage: '', invited: '', attended: '', scores: {}, strengths: '', improvements: '', actions: '', actions_owner: '', actions_due: '', recommendation: '', serious_faults: false, serious_note: '', signed_by_red: '' };
function calc(scores) {
  const vals = Object.values(scores || {}).filter((v) => [1, 2, 3].includes(v));
  if (!vals.length) return null;
  const pct = Math.round((100 * vals.reduce((a, b) => a + b, 0)) / (3 * vals.length));
  return { pct, points: vals.reduce((a, b) => a + b, 0), possible: 3 * vals.length, label: pct >= 90 ? 'Satisfactorio' : pct >= 75 ? 'En desarrollo' : 'Requiere acompañamiento' };
}

/** Línea de tendencia de una red: sus evaluaciones (0–100 %), con la franja de 90 % y 75 %. */
function TrendLine({ series, trend }) {
  if (!series || series.length < 2) return null;
  const w = 260; const h = 64; const pad = 6;
  const x = (i) => pad + (i * (w - 2 * pad)) / (series.length - 1);
  const y = (p) => h - pad - (p / 100) * (h - 2 * pad);
  const color = trend === 'baja' ? '#b42324' : trend === 'sube' ? '#067a19' : '#7A5F22';
  const pts = series.map((d, i) => `${x(i)},${y(d.percent)}`).join(' ');
  return <svg viewBox={`0 0 ${w} ${h}`} className="mt-1 h-16 w-full max-w-xs" role="img" aria-label="Tendencia de la red">
    <line x1={pad} x2={w - pad} y1={y(90)} y2={y(90)} stroke="#cbd5e1" strokeDasharray="3 3" />
    <line x1={pad} x2={w - pad} y1={y(75)} y2={y(75)} stroke="#fca5a5" strokeDasharray="3 3" />
    <polyline points={pts} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    {series.map((d, i) => <circle key={`${d.date}${i}`} cx={x(i)} cy={y(d.percent)} r="4" fill={color} stroke="#fff" strokeWidth="2"><title>{`${d.stage} · ${d.date}: ${d.percent}%`}</title></circle>)}
  </svg>;
}

function Evaluations({ api, headers }) {
  const [data, setData] = useState(null);
  const [edit, setEdit] = useState(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => axios.get(`${api}/api/door2/evaluations`, headers).then((r) => setData(r.data)).catch(() => setData({ items: [], groups: [], sections: [], stages: [], recommendations: [] })), [api, headers]);
  useEffect(() => { load(); }, [load]);
  const save = async (submit) => {
    setSaving(true);
    try {
      const body = { ...edit, invited: edit.invited === '' ? null : Number(edit.invited), attended: edit.attended === '' ? null : Number(edit.attended), recommendation: edit.recommendation || null, actions_due: edit.actions_due || null, submit };
      const { data: d } = await axios.put(`${api}/api/door2/evaluations`, body, headers);
      setData(d); toast.success(submit ? 'Evaluación firmada y entregada' : 'Evaluación guardada'); setEdit(null);
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); } finally { setSaving(false); }
  };
  if (!data) return <Loader2 className="h-6 w-6 animate-spin text-slate-400" />;
  if (edit) {
    const locked = Boolean(edit.submitted);
    const res = calc(edit.scores);
    const set = (k, v) => setEdit({ ...edit, [k]: v });
    return <div className="space-y-3">
      <div className={card}>
        <p className="text-xs font-semibold uppercase tracking-wide text-[#C8A951]">CAP-P2-003 · Evaluación y supervisión</p>
        <label className="block text-xs text-slate-600">Red evaluada<select disabled={locked || !data.can_manage} value={edit.group_id} onChange={(e) => set('group_id', e.target.value)} className={input}><option value="">—</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}{edit.group_name && !data.groups.length && <option value={edit.group_id}>{edit.group_name}</option>}</select></label>
        {edit.red_responsible && <p className="text-sm text-slate-600">Responsable de la red: <b>{edit.red_responsible}</b></p>}
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-slate-600">Fecha de la actividad<input disabled={locked} type="date" value={edit.date} onChange={(e) => set('date', e.target.value)} className={input} /></label>
          <label className="block text-xs text-slate-600">Etapa<select disabled={locked} value={edit.stage} onChange={(e) => set('stage', e.target.value)} className={input}><option value="">—</option>{data.stages.map((st) => <option key={st}>{st}</option>)}</select></label>
          <label className="block text-xs text-slate-600">Invitados<input disabled={locked} inputMode="numeric" value={edit.invited ?? ''} onChange={(e) => set('invited', e.target.value.replace(/\D/g, ''))} className={input} /></label>
          <label className="block text-xs text-slate-600">Asistentes<input disabled={locked} inputMode="numeric" value={edit.attended ?? ''} onChange={(e) => set('attended', e.target.value.replace(/\D/g, ''))} className={input} /></label>
        </div>
        <p className="text-xs text-slate-500">3 satisfactorio · 2 en desarrollo, requiere mejoras · 1 insatisfactorio, requiere corrección y acompañamiento · N/A no aplica (no cuenta en el porcentaje).</p>
      </div>
      {data.sections.map((sec) => <div key={sec.key} className={card}>
        <p className="font-semibold text-[#101D36]">{sec.title}</p>
        <ul className="divide-y">{sec.items.map((it) => <li key={it.key} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="text-[15px] text-[#101D36]">{it.label}</span>
          <div className="flex gap-1">{SCORE_OPTS.map(([v, l]) => <button key={l} type="button" disabled={locked} onClick={() => set('scores', { ...edit.scores, [it.key]: edit.scores[it.key] === v ? undefined : v })}
            className={`min-h-10 min-w-11 rounded-lg border px-2 text-sm font-semibold ${edit.scores[it.key] === v ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-slate-300 text-slate-700'}`}>{l}</button>)}</div>
        </li>)}</ul>
      </div>)}
      <div className={card}>
        <p className="font-semibold text-[#101D36]">Resultado</p>
        {res ? <p className="text-[15px]">{res.points} de {res.possible} puntos · <b className={pctColor(res.pct)}>{res.pct}%</b> · {res.label}</p> : <p className="text-sm text-slate-500">Todavía sin calificar.</p>}
        <p className="text-xs text-slate-500">Satisfactorio: 90% o más · En desarrollo: de 75% a menos de 90% · Requiere acompañamiento: menos de 75%.</p>
        <label className="block text-xs text-slate-600">Fortalezas observadas<textarea disabled={locked} rows={2} value={edit.strengths || ''} onChange={(e) => set('strengths', e.target.value)} className={`${input} py-2`} /></label>
        <label className="block text-xs text-slate-600">Aspectos que requieren mejoramiento<textarea disabled={locked} rows={2} value={edit.improvements || ''} onChange={(e) => set('improvements', e.target.value)} className={`${input} py-2`} /></label>
        <label className="block text-xs text-slate-600">Plan de mejoramiento: acciones correctivas acordadas<textarea disabled={locked} rows={2} value={edit.actions || ''} onChange={(e) => set('actions', e.target.value)} className={`${input} py-2`} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-xs text-slate-600">Responsable<input disabled={locked} value={edit.actions_owner || ''} onChange={(e) => set('actions_owner', e.target.value)} className={input} /></label>
          <label className="block text-xs text-slate-600">Fecha de cumplimiento<input disabled={locked} type="date" value={edit.actions_due || ''} onChange={(e) => set('actions_due', e.target.value)} className={input} /></label>
        </div>
        <label className="flex min-h-11 items-start gap-3 rounded-lg bg-red-50 px-2 py-2"><input type="checkbox" disabled={locked} className="mt-0.5 h-5 w-5" checked={edit.serious_faults} onChange={(e) => set('serious_faults', e.target.checked)} />
          <span className="text-sm text-[#7a1d1d]">Hubo faltas de integridad doctrinal, confidencialidad, trato respetuoso o continuidad del cuidado de los visitantes. Se corrigen sin importar la puntuación.</span></label>
        {edit.serious_faults && <textarea disabled={locked} rows={2} placeholder="¿Qué pasó y cómo se corrige?" value={edit.serious_note || ''} onChange={(e) => set('serious_note', e.target.value)} className={`${input} py-2`} />}
        <label className="block text-xs text-slate-600">Recomendación de la coordinadora<select disabled={locked} value={edit.recommendation || ''} onChange={(e) => set('recommendation', e.target.value)} className={input}><option value="">—</option>{data.recommendations.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}</select></label>
        <p className="text-xs text-slate-500">La autorización regular solo se recomienda después de tres fiestas supervisadas, con resultado satisfactorio y las deficiencias corregidas.</p>
        <label className="block text-xs text-slate-600">Firma del responsable de la red (nombre)<input disabled={locked} value={edit.signed_by_red || ''} onChange={(e) => set('signed_by_red', e.target.value)} className={input} /></label>
        {locked && <p className="text-sm text-[#067a19]">Firmada por la coordinadora: {edit.signed_by_coordinator}{edit.submitted_at ? ` · recibida el ${fmt(String(edit.submitted_at).slice(0, 10))}` : ''}</p>}
        {edit.history?.length > 0 && <div><p className="text-xs font-semibold text-slate-600">Control acumulativo de la red</p>
          <ul className="text-sm">{edit.history.map((h) => <li key={`${h.stage}${h.date}`}>{h.stage} · {fmt(h.date)} · {h.percent ?? '—'}% {h.classification ? `(${h.classification})` : ''}</li>)}</ul></div>}
      </div>
      <div className="flex flex-wrap gap-2 print:hidden">
        <button type="button" onClick={() => setEdit(null)} className={`${btn} border`}>Volver</button>
        {!locked && data.can_manage && <><button type="button" disabled={saving || !edit.group_id || !edit.date || !edit.stage} onClick={() => save(false)} className={`${btn} border border-[#101D36]`}>Guardar</button>
          <button type="button" disabled={saving || !edit.group_id || !edit.date || !edit.stage} onClick={() => save(true)} className={`${btn} bg-[#067a19] text-white`}>Firmar y entregar</button></>}
        <button type="button" onClick={() => window.print()} className={`${btn} border`}><Printer className="h-4 w-4" />Imprimir</button>
      </div>
      <p className="text-center text-xs italic text-slate-500">«Pero hágase todo decentemente y con orden.» 1 Corintios 14:40</p>
    </div>;
  }
  return <div className="space-y-3">
    {data.health?.length > 0 && <div className={card} data-testid="door2-red-health">
      <p className="font-semibold text-[#101D36]">Salud de las redes</p>
      <p className="text-xs text-slate-500">La plataforma la calcula sola con las evaluaciones. Si una red queda en riesgo, a la pastora le llega un aviso.</p>
      <ul className="divide-y">{data.health.map((h) => <li key={h.group_id} className="py-2">
        <div className="flex items-center justify-between gap-2"><span className="font-semibold text-[#101D36]">{h.name}</span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${h.level === 'risk' ? 'bg-red-100 text-[#b42324]' : h.level === 'watch' ? 'bg-amber-100 text-amber-800' : h.level === 'good' ? 'bg-green-100 text-[#067a19]' : 'bg-slate-100 text-slate-500'}`}>{h.label}</span></div>
        {h.average != null && <p className="text-xs text-slate-600">{h.average}% en sus últimas evaluaciones{h.trend ? ` · ${h.trend === 'sube' ? 'va mejorando' : h.trend === 'baja' ? 'va bajando' : 'se mantiene'}` : ''}{h.serious ? ' · tiene faltas graves por corregir' : ''}</p>}
        {h.recurring?.length > 0 && <p className="text-xs text-amber-800">Falla seguido en: {h.recurring.join(', ')}</p>}
        {h.trend && <p className={`text-xs font-semibold ${h.trend === 'baja' ? 'text-[#b42324]' : h.trend === 'sube' ? 'text-[#067a19]' : 'text-slate-600'}`}>Tendencia: {h.trend === 'sube' ? '↑ a la alta' : h.trend === 'baja' ? '↓ a la baja' : '→ estable'}{h.slope != null ? ` (${h.slope > 0 ? '+' : ''}${h.slope} puntos por fiesta)` : ''}</p>}
        {h.early_warning && <p className="text-xs font-semibold text-[#b42324]">Alerta temprana: bajó en sus últimas tres evaluaciones.</p>}
        <TrendLine series={h.series} trend={h.trend} />
      </li>)}</ul>
    </div>}
    {data.can_manage && <button type="button" onClick={() => setEdit({ ...emptyEval })} className={`${btn} w-full bg-[#101D36] text-white`}><ClipboardList className="h-4 w-4" />Evaluar una fiesta</button>}
    <ul className="space-y-2">{data.items.map((ev) => <li key={ev.evaluation_id} className={card}>
      <div className="flex items-start justify-between gap-2"><div>
        <p className="font-semibold text-[#101D36]">{ev.group_name} · {fmt(ev.date, { weekday: 'long', day: 'numeric', month: 'long' })}</p>
        <p className="text-xs text-slate-600">{ev.stage} · {ev.result?.classification || 'sin calificar'} · {ev.submitted ? 'firmada' : 'en borrador'}{ev.serious_faults ? ' · faltas graves por corregir' : ''}</p></div>
        <span className={`text-lg font-bold ${pctColor(ev.result?.percent)}`}>{ev.result?.percent ?? '—'}{ev.result?.percent != null ? '%' : ''}</span></div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => setEdit({ ...emptyEval, ...ev })} className={`${btn} border text-sm`}>Abrir</button>
</div>
    </li>)}
      {!data.items.length && <li className="text-sm text-slate-500">Todavía no hay evaluaciones.</li>}</ul>
  </div>;
}

/* ------------------------------------------------------------------ Repartir mentores entre los grupos frontales */
function MentorDistribution({ api, headers }) {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => axios.get(`${api}/api/front-group-mentors/distribution`, headers).then((r) => setData(r.data)).catch(() => setData(false)), [api, headers]);
  useEffect(() => { load(); }, [load]);
  const place = async (personId, groupId) => {
    setBusy(personId);
    try { const { data: d } = await axios.put(`${api}/api/front-group-mentors/distribution/${personId}`, { group_id: groupId || null }, headers); setData(d); toast.success(groupId ? 'Mentor asignado al grupo' : 'Mentor quitado del grupo'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); } finally { setBusy(''); }
  };
  const even = async () => {
    setBusy('even');
    try { const { data: d } = await axios.post(`${api}/api/front-group-mentors/distribution/even`, {}, headers); setData(d); toast.success('Mentores repartidos parejo'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo repartir')); } finally { setBusy(''); }
  };
  if (data === null) return <Loader2 className="h-6 w-6 animate-spin text-slate-400" />;
  if (data === false) return <p className="text-sm text-slate-500">Los mentores los reparte la pastora, la coordinación general o la coordinadora de la Puerta 2.</p>;
  const Picker = ({ m, current }) => <select disabled={busy === m.person_id} value={current || ''} onChange={(e) => place(m.person_id, e.target.value)} className="min-h-10 rounded-lg border border-slate-300 px-2 text-sm" aria-label={`Grupo de ${m.name}`}>
    <option value="">Por repartir</option>{data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select>;
  return <div className="space-y-3">
    <div className={card}>
      <p className="font-semibold text-[#101D36]">{data.total_mentors} mentores · {data.groups.length} grupos frontales</p>
      <p className="text-sm text-slate-600">Los mentores que ya son de un grupo cuentan para ese grupo. Los demás se reparten aquí, y el líder del grupo los ve primero cuando asigna una visita.</p>
      {data.pending.length > 0 && <button type="button" disabled={busy === 'even'} onClick={even} className={`${btn} w-full bg-[#101D36] text-white`}>Repartir parejo los {data.pending.length} que faltan</button>}
    </div>
    {data.pending.length > 0 && <div className={card}>
      <p className="font-semibold text-[#b42324]">Por repartir · {data.pending.length}</p>
      <ul className="divide-y">{data.pending.map((m) => <li key={m.person_id} className="flex items-center justify-between gap-2 py-2">
        <span><span className="block text-[15px] font-semibold text-[#101D36]">{m.name}</span><span className="text-xs text-slate-500">{m.open_visits ? `acompañando ${m.open_visits}` : 'libre'}</span></span>
        <Picker m={m} /></li>)}</ul>
    </div>}
    {data.groups.map((g) => <div key={g.id} className={card}>
      <p className="flex items-center justify-between font-semibold text-[#101D36]"><span>{g.name}</span><span className={`text-sm ${g.count ? 'text-[#067a19]' : 'text-[#b42324]'}`}>{g.count} {g.count === 1 ? 'mentor' : 'mentores'}</span></p>
      <ul className="divide-y">{g.mentors.map((m) => <li key={m.person_id} className="flex items-center justify-between gap-2 py-2">
        <span><span className="block text-[15px] text-[#101D36]">{m.name}</span><span className="text-xs text-slate-500">{m.source === 'member' ? 'Es de este grupo' : 'Asignado'} · {m.open_visits ? `acompañando ${m.open_visits}` : 'libre'}</span></span>
        {m.source === 'assigned' ? <Picker m={m} current={g.id} /> : null}</li>)}
        {!g.mentors.length && <li className="py-2 text-sm text-slate-500">Este grupo todavía no tiene mentores.</li>}</ul>
    </div>)}
  </div>;
}

/* ------------------------------------------------------------------ Calificación */
function Summary({ api, headers }) {
  const [data, setData] = useState(null);
  useEffect(() => { axios.get(`${api}/api/door2/summary`, headers).then((r) => setData(r.data)).catch(() => setData({ items: [] })); }, [api, headers]);
  if (!data) return <Loader2 className="h-6 w-6 animate-spin text-slate-400" />;
  return <div className={card}>
    <p className="text-sm text-slate-600">Calificación de cada red: promedio de sus hojas de guardia y sus fiestas. Cada hoja de guardia sin entregar resta 10 puntos.</p>
    <ul className="divide-y">{data.items.map((r) => <li key={r.group_id} className="flex items-center justify-between gap-2 py-2">
      <div><p className="font-semibold text-[#101D36]">{r.name}{r.regular ? ' · autorizada' : ''}</p>
        <p className="text-xs text-slate-600">Guardias: {r.guard_sheets}/{r.guards} entregadas{r.guard_avg != null ? ` · ${r.guard_avg}%` : ''} · Fiestas: {r.parties} ({r.approved} firmadas){r.party_avg != null ? ` · ${r.party_avg}%` : ''}</p></div>
      <span className={`text-xl font-bold ${pctColor(r.grade)}`}>{r.grade == null ? '—' : `${r.grade}%`}</span></li>)}</ul>
  </div>;
}

const TABS = [['guardias', 'Guardias', CalendarDays], ['hoja', 'Hoja de guardia', ClipboardCheck], ['fiestas', 'Fiestas', PartyPopper], ['evaluacion', 'Evaluación', ClipboardList], ['mentores', 'Mentores', Award], ['nota', 'Calificación', Trophy]];

export default function PuertaDosPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'guardias';
  // Miércoles de esta semana (semana de lunes a domingo).
  const [wednesday, setWednesday] = useState(() => { const d = new Date(); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 2); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
  const headers = useMemo(() => getAuthHeaders(), [getAuthHeaders]);
  const go = (t) => setParams(t === 'guardias' ? {} : { tab: t });
  return <div className="mx-auto max-w-3xl space-y-4 p-4">
    <div className="print:hidden"><p className="text-xs font-semibold uppercase tracking-wide text-[#C8A951]">Puerta 2 · CAP</p>
      <h1 className="text-2xl font-bold text-[#101D36]">Bienvenida y Fiesta de Bienvenida al Reino</h1></div>
    <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#F1EEE6] p-1 sm:grid-cols-6 print:hidden">{TABS.map(([k, label, Icon]) => <button key={k} type="button" onClick={() => go(k)} className={`inline-flex min-h-12 items-center justify-center gap-1 rounded-lg text-sm font-semibold ${tab === k ? 'bg-white text-[#101D36] shadow' : 'text-slate-600'}`}><Icon className="h-4 w-4 max-[439px]:hidden" />{label}</button>)}</div>
    {tab === 'guardias' && <Calendar api={API} headers={headers} onOpenSheet={(w) => { setWednesday(w); go('hoja'); }} />}
    {tab === 'hoja' && <GuardSheet api={API} headers={headers} wednesday={wednesday} setWednesday={setWednesday} />}
    {tab === 'fiestas' && <Parties api={API} headers={headers} />}
    {tab === 'evaluacion' && <Evaluations api={API} headers={headers} />}
    {tab === 'mentores' && <MentorDistribution api={API} headers={headers} />}
    {tab === 'nota' && <Summary api={API} headers={headers} />}
  </div>;
}
