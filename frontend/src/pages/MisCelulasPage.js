import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate } from 'react-router-dom';
import { CalendarClock, ChevronRight, Home, Loader2, MapPin, Plus, TriangleAlert, Users, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { PersonSearch } from '../components/cells/PersonSearch';

const STATUS_CLS = { planned: 'bg-[#fff6dd] text-[#8a5a00]', active: 'bg-[#e8f8eb] text-[#067a19]', paused: 'bg-slate-100 text-slate-600' };

export function CellStatus({ cell }) {
  return <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${STATUS_CLS[cell.status] || 'bg-slate-100 text-slate-600'}`}>{cell.status_label}</span>;
}

function Chip({ person, onRemove }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-[#eef1f7] py-1 pl-3 pr-1 text-sm text-[#101D36]">{person.name}<button type="button" onClick={onRemove} className="flex h-7 w-7 items-center justify-center rounded-full" aria-label={`Quitar a ${person.name}`}><X className="h-4 w-4" /></button></span>;
}

function CreateCell({ data, onCreated, onCancel }) {
  const { API, getAuthHeaders, user } = useAuth();
  const [form, setForm] = useState({ front_group_id: data.groups[0]?.front_group_id || '', name: '', address: '', place_reference: '', meeting_day: '', meeting_time: '19:30', capacity: 12 });
  const [leader, setLeader] = useState(user?.person_id ? { person_id: user.person_id, name: `${user.nombre || 'Yo'} (yo)` } : null);
  const [coLeader, setCoLeader] = useState(null);
  const [host, setHost] = useState(null);
  const [members, setMembers] = useState([]);
  const [saving, setSaving] = useState(false);
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (!host) { toast.error('Escoge al anfitrión (el dueño de la casa)'); return; }
    if (!form.meeting_day) { toast.error('Escoge el día de la célula'); return; }
    setSaving(true);
    try {
      const res = await axios.post(`${API}/api/front-group-cells`, {
        ...form, capacity: Number(form.capacity), place_reference: form.place_reference || null,
        leader_person_id: leader?.person_id || null, co_leader_person_id: coLeader?.person_id || null, host_person_id: host.person_id, member_person_ids: members.map((m) => m.person_id),
      }, getAuthHeaders());
      toast.success('Célula creada. Coordinación la va a aprobar.');
      onCreated(res.data);
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo crear la célula')); } finally { setSaving(false); }
  };

  const field = 'mt-1 block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';
  const taken = [leader?.person_id, coLeader?.person_id, host?.person_id, ...members.map((m) => m.person_id)].filter(Boolean);
  // El anfitrión puede ser el mismo líder o su colíder (la célula en su casa).
  const hostTaken = members.map((m) => m.person_id);
  const me = user?.person_id ? { person_id: user.person_id, name: `${user.nombre || 'Yo'} (yo)` } : null;
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="cell-create-form">
      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-[#101D36]">1. La célula</h2>
        {data.groups.length > 1 && <label className="block text-sm font-semibold">Grupo frontal<select value={form.front_group_id} onChange={(e) => set('front_group_id', e.target.value)} className={field}>{data.groups.map((g) => <option key={g.front_group_id} value={g.front_group_id}>{g.name}</option>)}</select></label>}
        <label className="block text-sm font-semibold">Nombre de la célula<input required minLength={2} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Ej.: Célula Familia Pérez" className={field} /></label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block text-sm font-semibold">Día<select required value={form.meeting_day} onChange={(e) => set('meeting_day', e.target.value)} className={field}><option value="">Escoge…</option>{data.days.map((d) => <option key={d}>{d}</option>)}</select></label>
          <label className="block text-sm font-semibold">Hora<input required type="time" value={form.meeting_time} onChange={(e) => set('meeting_time', e.target.value)} className={field} /></label>
        </div>
        <label className="block text-sm font-semibold">¿Cuántos integrantes caben?<input required type="number" min={3} max={60} value={form.capacity} onChange={(e) => set('capacity', e.target.value)} className={field} /></label>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-[#101D36]">2. La casa</h2>
        <label className="block text-sm font-semibold">Dirección<input required minLength={3} value={form.address} onChange={(e) => set('address', e.target.value)} placeholder="Calle, número, ciudad" className={field} autoComplete="street-address" /></label>
        <label className="block text-sm font-semibold">Referencia del lugar (opcional)<input value={form.place_reference} onChange={(e) => set('place_reference', e.target.value)} placeholder="Ej.: apto 2B, portón azul, al lado del colmado" className={field} /></label>
        <div>
          <p className="text-sm font-semibold">Anfitrión (dueño de la casa) <span className="text-rose-600">*</span></p>
          {host ? <div className="mt-1"><Chip person={host} onRemove={() => setHost(null)} /></div> : (
            <div className="mt-1 space-y-2">
              {me && <button type="button" onClick={() => setHost(me)} className="inline-flex min-h-11 items-center gap-2 rounded-xl border-2 border-[#C8A951] bg-[#FFFDF7] px-3 text-[15px] font-semibold text-[#101D36]" data-testid="cell-host-me"><Home className="h-4 w-4 text-[#9A7A2F]" />Es en mi casa (yo soy el anfitrión)</button>}
              <PersonSearch onPick={setHost} exclude={hostTaken} placeholder="O busca al dueño de la casa en Persona 360" testId="cell-host-search" groupId={form.front_group_id} />
            </div>
          )}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
        <h2 className="text-lg font-bold text-[#101D36]">3. Las personas</h2>
        <div>
          <p className="text-sm font-semibold">Quién la dirige (líder de la célula)</p>
          {leader ? <div className="mt-1"><Chip person={leader} onRemove={() => setLeader(null)} /></div> : <div className="mt-1"><PersonSearch onPick={setLeader} exclude={taken.filter((x) => x !== host?.person_id)} groupId={form.front_group_id} /></div>}
        </div>
        <div>
          <p className="text-sm font-semibold">Colíder (quien la dirige contigo, por ejemplo tu esposa) <span className="font-normal text-slate-500">— opcional</span></p>
          {coLeader ? <div className="mt-1"><Chip person={coLeader} onRemove={() => setCoLeader(null)} /></div> : <div className="mt-1"><PersonSearch onPick={setCoLeader} exclude={taken.filter((x) => x !== host?.person_id)} placeholder="Buscar al colíder en Persona 360" testId="cell-coleader-search" groupId={form.front_group_id} /></div>}
        </div>
        <div>
          <p className="text-sm font-semibold">Integrantes ({members.length})</p>
          <div className="mt-1 flex flex-wrap gap-1.5">{members.map((m) => <Chip key={m.person_id} person={m} onRemove={() => setMembers((cur) => cur.filter((x) => x.person_id !== m.person_id))} />)}</div>
          <div className="mt-2"><PersonSearch onPick={(p) => setMembers((cur) => [...cur, p])} exclude={taken} placeholder="Agregar integrante desde Persona 360" testId="cell-member-search" blockOtherCell groupId={form.front_group_id} /></div>
          <p className="mt-1 text-xs text-slate-500">Escribe el nombre: si no aparece, toca «Registrar persona nueva» y queda en Persona 360 y en la célula.</p>
        </div>
      </section>

      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="min-h-12 flex-1 rounded-xl border border-slate-300 bg-white font-semibold">Cancelar</button>
        <button type="submit" disabled={saving} className="inline-flex min-h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-[#101D36] font-bold text-white disabled:opacity-60" data-testid="cell-create-submit">{saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}Crear célula</button>
      </div>
    </form>
  );
}

export function CellCard({ cell }) {
  return (
    <Link to={`/mis-celulas/${cell.cell_id}`} className="block rounded-2xl bg-white p-4 shadow-sm" data-testid={`cell-card-${cell.cell_id}`}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><b className="text-[17px] text-[#101D36]">{cell.name}</b><CellStatus cell={cell} /></div>
          <p className="mt-1 flex items-center gap-1 text-sm text-slate-600"><CalendarClock className="h-4 w-4" />{cell.meeting_day} · {cell.meeting_time}</p>
          <p className="flex items-center gap-1 text-sm text-slate-600"><MapPin className="h-4 w-4 shrink-0" /><span className="truncate">{cell.address}</span></p>
          <p className="flex items-center gap-1 text-sm text-slate-600"><Users className="h-4 w-4" />{cell.member_count} de {cell.capacity} integrantes{cell.host ? ` · Anfitrión: ${cell.host.name}` : ''}</p>
        </div>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-slate-400" />
      </div>
    </Link>
  );
}

export default function MisCelulasPage() {
  const { API, getAuthHeaders } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [pending, setPending] = useState([]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const res = await axios.get(`${API}/api/front-group-cells/mine`, getAuthHeaders());
      setData(res.data);
      if (res.data.is_manager) axios.get(`${API}/api/front-group-cells/admin/pending`, getAuthHeaders()).then((r) => setPending(r.data.items || [])).catch(() => {});
    } catch (e) { setError(apiErrorMessage(e, 'No se pudieron cargar las células')); }
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="my-cells-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white">
        <div className="mx-auto max-w-2xl lg:max-w-5xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><Home className="h-4 w-4" />Células</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Mis células</h1>
          <p className="mt-1 text-sm text-white/70">Abre una célula desde tu grupo frontal, escoge a sus integrantes y reporta cada reunión.</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl lg:max-w-5xl space-y-4 px-4 py-4">
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {data && creating && <CreateCell data={data} onCancel={() => setCreating(false)} onCreated={(cell) => navigate(`/mis-celulas/${cell.cell_id}`)} />}
        {data && !creating && <>
          {pending.length > 0 && <section className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 p-4" data-testid="cells-pending">
            <h2 className="font-semibold text-amber-900">Células por aprobar ({pending.length})</h2>
            {pending.map((cell) => <CellCard key={cell.cell_id} cell={cell} />)}
          </section>}
          {data.can_create && data.groups.length > 0 && <button type="button" onClick={() => setCreating(true)} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#101D36] text-[17px] font-bold text-white" data-testid="cell-create-open"><Plus className="h-6 w-6" />Crear célula</button>}
          {data.cells.length ? <div className="grid gap-2 lg:grid-cols-2">{data.cells.map((cell) => <CellCard key={cell.cell_id} cell={cell} />)}</div>
            : <p className="rounded-2xl bg-white p-4 text-[15px] text-slate-600">{data.can_create && data.groups.length ? 'Todavía no has abierto células. Toca «Crear célula».' : 'No tienes células a tu cargo. Las abren los líderes de grupo frontal.'}</p>}
        </>}
      </main>
    </div>
  );
}
