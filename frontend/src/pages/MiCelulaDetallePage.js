import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, CheckCircle2, ClipboardList, Home, Loader2, MapPin, Pencil, TriangleAlert, UserMinus, UserPlus, Users, XCircle } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { PersonSearch } from '../components/cells/PersonSearch';
import { CellDeleteControl } from '../components/cells/CellDeleteControl';
import { PrecellWeekCard } from '../components/cells/PrecellWeekCard';
import { CellStatus } from './MisCelulasPage';

const ROLE = { leader: 'Líder', host: 'Anfitrión', member: 'Integrante', assistant: 'Colíder' };
const newKey = () => `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

function NewPerson({ cellId, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const empty = { nombre: '', apellido: '', telefono: '', email: '', fecha_nacimiento: '', direccion: '', como_llego: '' };
  const [form, setForm] = useState(empty);
  const [key, setKey] = useState(newKey());
  const [match, setMatch] = useState(null);
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const field = 'mt-1 block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';

  const send = async (confirm = false) => {
    setSaving(true);
    try {
      const body = { ...Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() || null])), idempotency_key: key, confirm_distinct_person: confirm, distinct_reason: confirm ? 'Confirmado por el líder de la célula: es otra persona' : null };
      const res = await axios.post(`${API}/api/front-group-cells/${cellId}/members/new`, body, getAuthHeaders());
      if (res.data.status === 'added') { toast.success(`${form.nombre} ya es integrante de la célula`); setForm(empty); setKey(newKey()); setMatch(null); onDone(res.data.cell); }
      else setMatch(res.data);
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo registrar')); } finally { setSaving(false); }
  };
  const pick = async (personId) => {
    try { const res = await axios.post(`${API}/api/front-group-cells/${cellId}/members`, { person_id: personId }, getAuthHeaders()); toast.success(res.data.note || 'Agregada a la célula'); setForm(empty); setKey(newKey()); setMatch(null); onDone(res.data.cell); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo agregar')); }
  };

  return (
    <form onSubmit={(e) => { e.preventDefault(); send(false); }} className="space-y-2" data-testid="cell-new-person">
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm font-semibold">Nombre<input required value={form.nombre} onChange={(e) => set('nombre', e.target.value)} className={field} /></label>
        <label className="text-sm font-semibold">Apellido<input required value={form.apellido} onChange={(e) => set('apellido', e.target.value)} className={field} /></label>
      </div>
      <label className="block text-sm font-semibold">Teléfono<input type="tel" value={form.telefono} onChange={(e) => set('telefono', e.target.value)} className={field} /></label>
      <label className="block text-sm font-semibold">Correo (opcional)<input type="email" value={form.email} onChange={(e) => set('email', e.target.value)} className={field} /></label>
      <label className="block text-sm font-semibold">Fecha de nacimiento (opcional)<input type="date" value={form.fecha_nacimiento} onChange={(e) => set('fecha_nacimiento', e.target.value)} className={field} /></label>
      <label className="block text-sm font-semibold">Dirección (opcional)<input value={form.direccion} onChange={(e) => set('direccion', e.target.value)} className={field} /></label>
      <label className="block text-sm font-semibold">¿Cómo llegó a la célula? (opcional)<input value={form.como_llego} onChange={(e) => set('como_llego', e.target.value)} placeholder="Ej.: la invitó la anfitriona" className={field} /></label>
      {match && <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
        <p>{match.message}</p>
        {match.candidates.map((c) => <button type="button" key={c.person_id} onClick={() => pick(c.person_id)} className="block min-h-11 w-full rounded-lg bg-white px-3 text-left">{c.nombre || c.name} {c.apellido || ''}{c.person_number ? ` · #${c.person_number}` : ''} — <b>es esta persona</b></button>)}
        {match.status === 'possible_match' && <button type="button" onClick={() => send(true)} className="min-h-11 w-full rounded-lg border border-amber-400 font-semibold">No, es otra persona: crearla</button>}
      </div>}
      <button type="submit" disabled={saving} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] font-bold text-white disabled:opacity-60" data-testid="cell-new-person-submit">{saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <UserPlus className="h-5 w-5" />}Registrar y agregar a la célula</button>
    </form>
  );
}

export default function MiCelulaDetallePage() {
  const { cellId } = useParams();
  const navigate = useNavigate();
  const { API, getAuthHeaders } = useAuth();
  const [cell, setCell] = useState(null);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(null);
  const [starting, setStarting] = useState('');
  const [isManager, setIsManager] = useState(false);
  const [editing, setEditing] = useState(false);
  const [edit, setEdit] = useState({});

  const load = useCallback(async () => {
    try {
      const [res, mine] = await Promise.all([axios.get(`${API}/api/front-group-cells/${cellId}`, getAuthHeaders()), axios.get(`${API}/api/front-group-cells/mine`, getAuthHeaders())]);
      setCell(res.data); setIsManager(Boolean(mine.data.is_manager));
    } catch (e) { setError(apiErrorMessage(e, 'No se pudo abrir la célula')); }
  }, [API, cellId, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const addExisting = async (person) => {
    try { const res = await axios.post(`${API}/api/front-group-cells/${cellId}/members`, { person_id: person.person_id }, getAuthHeaders()); setCell(res.data.cell); toast.success(res.data.note || `${person.name} agregada`); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo agregar')); }
  };
  const remove = async (member) => {
    if (!window.confirm(`¿Sacar a ${member.name} de la célula? No se borra su historial.`)) return;
    try { const res = await axios.delete(`${API}/api/front-group-cells/${cellId}/members/${member.person_id}`, getAuthHeaders()); setCell(res.data.cell); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo')); }
  };
  const startForm = async (code) => {
    setStarting(code);
    try { const res = await axios.post(`${API}/api/cap-forms/submissions`, { form_code: code, prefill: { celula: cellId } }, getAuthHeaders()); navigate(`/formularios/llenar/${res.data.submission_id}`); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo abrir el formulario')); } finally { setStarting(''); }
  };
  const decide = async (approve) => {
    const note = approve ? '' : window.prompt('¿Por qué no se aprueba? (le llega al líder)') || '';
    try { const res = await axios.post(`${API}/api/front-group-cells/${cellId}/approval`, { approve, note: note || null }, getAuthHeaders()); setCell(res.data); toast.success(approve ? 'Célula aprobada' : 'Célula no aprobada'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo')); }
  };
  const saveEdit = async () => {
    const body = Object.fromEntries(Object.entries(edit).filter(([k]) => !k.startsWith('_')));
    try { const res = await axios.put(`${API}/api/front-group-cells/${cellId}`, body, getAuthHeaders()); setCell(res.data); setEditing(false); setEdit({}); if (res.data.schedule_request) toast.message(res.data.schedule_request, { duration: 9000 }); else toast.success('Guardado'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); }
  };

  if (error) return <div className="mx-auto max-w-2xl lg:max-w-5xl p-4"><div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div><Link to="/mis-celulas" className="mt-3 inline-block font-semibold text-[#0879BE]">Volver a Mis células</Link></div>;
  if (!cell) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;
  const field = 'mt-1 block min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';

  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="cell-detail-page">
      <main className="mx-auto max-w-2xl lg:max-w-5xl space-y-3 px-4 py-4">
        <CellDeleteControl cellId={cell.cell_id} cellName={cell.name} afterDeletePath="/mis-celulas" />
        <Link to="/mis-celulas" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600"><ArrowLeft className="h-4 w-4" />Mis células</Link>

        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-bold text-[#101D36]">{cell.name}</h1><CellStatus cell={cell} /></div>
          {cell.front_group_name && <p className="text-xs text-slate-500">Grupo frontal: {cell.front_group_name} · Código {cell.code} · desde {cell.opened_at}</p>}
          <dl className="mt-3 space-y-2 text-[15px]">
            <div className="flex gap-2"><CalendarClock className="mt-0.5 h-5 w-5 shrink-0 text-[#9A7A2F]" /><div><dt className="text-xs text-slate-500">Día y hora</dt><dd className="font-semibold">{cell.meeting_day} · {cell.meeting_time}</dd></div></div>
            <div className="flex gap-2"><MapPin className="mt-0.5 h-5 w-5 shrink-0 text-[#9A7A2F]" /><div><dt className="text-xs text-slate-500">Lugar</dt><dd className="font-semibold">{cell.address}</dd>{cell.place_reference && <dd className="text-sm text-slate-600">{cell.place_reference}</dd>}<dd><a href={`https://maps.google.com/?q=${encodeURIComponent(cell.address)}`} target="_blank" rel="noreferrer" className="text-sm font-semibold text-[#0879BE] underline">Ver en el mapa</a></dd></div></div>
            <div className="flex gap-2"><Home className="mt-0.5 h-5 w-5 shrink-0 text-[#9A7A2F]" /><div><dt className="text-xs text-slate-500">Anfitrión</dt><dd className="font-semibold">{cell.host?.name || 'Sin anfitrión'}</dd></div></div>
            <div className="flex gap-2"><Users className="mt-0.5 h-5 w-5 shrink-0 text-[#9A7A2F]" /><div><dt className="text-xs text-slate-500">Quienes la dirigen · integrantes</dt><dd className="font-semibold">{cell.leader?.name || 'Sin líder'}{cell.co_leader ? ` y ${cell.co_leader.name}` : ''} · {cell.member_count} de {cell.capacity}</dd></div></div>
          </dl>
          {!editing ? <button type="button" onClick={() => setEditing(true)} className="mt-3 inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-sm font-semibold"><Pencil className="h-4 w-4" />Cambiar datos</button> : (
            <div className="mt-3 space-y-2 border-t pt-3">
              <label className="block text-sm font-semibold">Día<select defaultValue={cell.meeting_day} onChange={(e) => setEdit((x) => ({ ...x, meeting_day: e.target.value }))} className={field}>{['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'].map((d) => <option key={d}>{d}</option>)}</select></label>
              <label className="block text-sm font-semibold">Hora<input type="time" defaultValue={cell.meeting_time} onChange={(e) => setEdit((x) => ({ ...x, meeting_time: e.target.value }))} className={field} /></label>
              <label className="block text-sm font-semibold">Capacidad<input type="number" min={3} max={60} defaultValue={cell.capacity} onChange={(e) => setEdit((x) => ({ ...x, capacity: Number(e.target.value) }))} className={field} /></label>
              <label className="block text-sm font-semibold">Referencia del lugar<input defaultValue={cell.place_reference || ''} onChange={(e) => setEdit((x) => ({ ...x, place_reference: e.target.value }))} className={field} /></label>
              <p className="text-sm font-semibold">Cambiar anfitrión</p><PersonSearch onPick={(p) => setEdit((x) => ({ ...x, host_person_id: p.person_id, _host: p.name }))} />{edit._host && <p className="text-sm">Nuevo anfitrión: <b>{edit._host}</b></p>}
              <p className="text-sm font-semibold">{cell.co_leader ? 'Cambiar colíder' : 'Agregar colíder'}</p><PersonSearch onPick={(p) => setEdit((x) => ({ ...x, co_leader_person_id: p.person_id, _co: p.name }))} placeholder="Buscar al colíder" />{edit._co && <p className="text-sm">Nuevo colíder: <b>{edit._co}</b></p>}
              <div className="flex gap-2"><button type="button" onClick={() => { setEditing(false); setEdit({}); }} className="min-h-11 flex-1 rounded-xl border">Cancelar</button><button type="button" onClick={saveEdit} className="min-h-11 flex-1 rounded-xl bg-[#101D36] font-semibold text-white">Guardar</button></div>
            </div>
          )}
          {isManager && cell.status === 'planned' && <div className="mt-3 flex gap-2 border-t pt-3">
            <button type="button" onClick={() => decide(true)} className="inline-flex min-h-12 flex-1 items-center justify-center gap-1 rounded-xl bg-emerald-700 font-bold text-white" data-testid="cell-approve"><CheckCircle2 className="h-5 w-5" />Aprobar</button>
            <button type="button" onClick={() => decide(false)} className="inline-flex min-h-12 flex-1 items-center justify-center gap-1 rounded-xl border border-red-300 font-semibold text-red-700"><XCircle className="h-5 w-5" />No aprobar</button>
          </div>}
          {cell.status === 'planned' && !isManager && <p className="mt-3 rounded-xl bg-[#fff6dd] p-3 text-sm text-[#8a5a00]">Según el Manual CAP (B-01), la pastora o la coordinación general aprueban la apertura. Mientras tanto ya puedes agregar integrantes y reportar reuniones.</p>}
        </section>
        <PrecellWeekCard cellId={cell.cell_id} />

        <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm" data-testid="cell-reports">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><ClipboardList className="h-5 w-5 text-[#9A7A2F]" />Reportar lo que pasó</h2>
          {cell.forms.map((f) => (
            <button type="button" key={f.code} onClick={() => startForm(f.code)} disabled={Boolean(starting)} className={`flex min-h-14 w-full items-center gap-3 rounded-xl px-4 text-left ${f.main ? 'bg-[#101D36] text-white' : 'border border-[#E8E5DE] text-[#101D36]'}`} data-testid={`cell-form-${f.code}`}>
              {starting === f.code ? <Loader2 className="h-5 w-5 animate-spin" /> : <ClipboardList className="h-5 w-5" />}
              <span><b className="block">{f.code} · {f.title}</b><span className={`text-xs ${f.main ? 'text-white/70' : 'text-slate-500'}`}>{f.who}</span></span>
            </button>
          ))}
          {cell.reports.length > 0 && <div className="pt-2"><p className="text-xs font-bold uppercase text-slate-500">Últimos reportes</p>
            <ul className="mt-1 divide-y">{cell.reports.map((r) => <li key={r.submission_id}><Link to={r.status === 'draft' || r.status === 'returned' ? `/formularios/llenar/${r.submission_id}` : `/formularios/ver/${r.submission_id}`} className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm"><span><b>{r.form_code}</b> {r.date || (r.created_at || '').slice(0, 10)}{r.held ? ` · ${r.held}` : ''} · {r.author_name}</span><span className="text-xs text-slate-500">{r.status_label}</span></Link></li>)}</ul>
          </div>}
        </section>

        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><Users className="h-5 w-5 text-[#9A7A2F]" />Integrantes ({cell.member_count})</h2>
          <ul className="divide-y">{cell.members.map((m) => <li key={m.person_id} className="flex min-h-12 items-center gap-2 py-1.5"><span className="min-w-0 flex-1"><b className="text-[15px]">{m.name}</b><span className="block text-xs text-slate-500">{ROLE[m.role] || 'Integrante'} · desde {m.joined_at}</span></span>{!['leader', 'host', 'assistant'].includes(m.role) && <button type="button" onClick={() => remove(m)} className="flex h-10 w-10 items-center justify-center rounded-lg border" aria-label={`Sacar a ${m.name}`}><UserMinus className="h-4 w-4 text-slate-500" /></button>}</li>)}</ul>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setAdding(adding === 'existing' ? null : 'existing')} className={`min-h-12 rounded-xl border-2 font-semibold ${adding === 'existing' ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#101D36] text-[#101D36]'}`}>Ya está en Persona 360</button>
            <button type="button" onClick={() => setAdding(adding === 'new' ? null : 'new')} className={`min-h-12 rounded-xl border-2 font-semibold ${adding === 'new' ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#101D36] text-[#101D36]'}`} data-testid="cell-new-person-open">Nueva persona</button>
          </div>
          {adding === 'existing' && <PersonSearch onPick={addExisting} exclude={cell.members.map((m) => m.person_id)} placeholder="Buscar persona para agregar" blockOtherCell={!isManager} cellId={cell.cell_id} />}
          {adding === 'new' && <NewPerson cellId={cellId} onDone={setCell} />}
        </section>
      </main>
    </div>
  );
}
