import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { ContactActions } from '../visitors/ContactActions';
import { CalendarCheck, Loader2, PartyPopper, UserCheck } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';
import { ReportLine } from './ReportBox';

const fmtServiceDate = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }) : '');
const fmtWeek = (iso) => (iso ? new Date(iso).toLocaleDateString('es', { day: 'numeric', month: 'long' }) : '');
const ROLE_LABELS = { leader: 'líder', co_leader: 'colíder' };
// Integrantes por grupo: una sola consulta aunque haya muchas visitas del mismo grupo.
const memberCache = new Map();
const loadMembers = (API, headers, groupId) => {
  if (!memberCache.has(groupId)) {
    memberCache.set(groupId, axios.get(`${API}/api/front-group-duty/groups/${groupId}/members`, headers).then((response) => response.data.items || []).catch(() => { memberCache.delete(groupId); return []; }));
  }
  return memberCache.get(groupId);
};

/* «Asignarle un mentor»: lista de los mentores de la iglesia con buscador y cuántas personas acompaña cada uno. */
function MentorPicker({ item, members, onAssign, saving }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const mentors = members.filter((m) => m.role === 'mentor_outside' || m.role === 'mentor_group' || m.is_mentor || m.role === 'other_group');
  const wide = members.some((m) => m.role === 'other_group');
  const norm = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const shown = mentors.filter((m) => !q || norm(m.name).includes(norm(q)) || norm(m.group_name).includes(norm(q)));
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border-2 border-[#C8A951] bg-[#FFFDF7] text-[15px] font-semibold text-[#7A5F22]" data-testid={`duty-mentor-${item.registration_id}`}><UserCheck className="h-4 w-4" />{wide ? 'Asignarle un mentor o alguien de un grupo frontal' : 'Asignarle un mentor'}</button>;
  return <div className="mt-2 space-y-2 rounded-lg border border-[#E8D9A8] bg-[#FFFDF7] p-2">
    <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={wide ? 'Buscar por nombre o por grupo frontal' : 'Buscar mentor por nombre'} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
    <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border bg-white">
      {shown.map((m) => <li key={m.person_id}><button type="button" disabled={saving || !m.has_account} onClick={() => { onAssign(m.person_id); setOpen(false); }} className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left disabled:opacity-50">
        <span className="min-w-0"><span className="block text-[15px] font-semibold text-[#101D36]">{m.name}</span><span className="block text-xs text-slate-500">{m.role === 'other_group' ? `Grupo frontal · ${m.group_name}` : m.role === 'mentor_group' ? 'Mentor asignado a este grupo' : m.role === 'mentor_outside' || m.is_mentor ? 'Mentor' : ''}</span></span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${!m.open_visits ? 'bg-emerald-100 text-emerald-800' : m.open_visits >= 3 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>{!m.has_account ? 'sin cuenta' : m.open_visits ? `acompañando ${m.open_visits} ${m.open_visits === 1 ? 'persona' : 'personas'}` : 'libre'}</span>
      </button></li>)}
      {!shown.length && <li className="p-3 text-sm text-slate-500">{mentors.length ? 'Ningún mentor con ese nombre.' : 'Todavía no hay mentores nombrados (la pastora o la coordinación general los califican).'}</li>}
    </ul>
    <button type="button" onClick={() => setOpen(false)} className="min-h-10 w-full rounded-lg border border-slate-300 bg-white text-sm font-semibold">Cerrar</button>
  </div>;
}

/* «Pasar a otro grupo frontal»: la visita la invitó alguien de otra red; su líder le asigna el mentor. */
function PassToGroup({ item, groupId, onAssigned }) {
  const { API, getAuthHeaders } = useAuth();
  const [open, setOpen] = useState(false);
  const [groups, setGroups] = useState(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open || groups) return;
    axios.get(`${API}/api/front-group-duty/branches`, getAuthHeaders()).then((r) => setGroups((r.data.groups || []).filter((g) => g.id !== groupId))).catch(() => setGroups([]));
  }, [API, getAuthHeaders, open, groups, groupId]);
  const pass = async (g) => {
    setSaving(true);
    try {
      const { data } = await axios.post(`${API}/api/front-group-duty/registrations/${item.registration_id}/assign`, { group_id: g.id }, getAuthHeaders());
      toast.success(`Visita pasada a ${g.name}. Su líder le asigna el mentor.`); setOpen(false); onAssigned(data);
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo pasar la visita')); } finally { setSaving(false); }
  };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 min-h-11 w-full rounded-lg border border-slate-300 bg-white text-sm font-semibold text-slate-700" data-testid={`duty-pass-${item.registration_id}`}>Pasar a otro grupo frontal{item.invited_by ? ` (lo invitó ${item.invited_by})` : ''}</button>;
  return <div className="mt-2 space-y-1 rounded-lg border bg-white p-2">
    <p className="px-1 text-xs text-slate-600">Escoge la red de quien la invitó. Su líder recibe un aviso y le asigna el mentor.</p>
    {!groups ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : <ul className="max-h-56 divide-y overflow-y-auto">{groups.map((g) => <li key={g.id}><button type="button" disabled={saving} onClick={() => pass(g)} className="min-h-11 w-full px-2 text-left text-[15px] font-semibold text-[#101D36] disabled:opacity-50">{g.name}</button></li>)}</ul>}
    <button type="button" onClick={() => setOpen(false)} className="min-h-10 w-full rounded-lg border text-sm">Cerrar</button>
  </div>;
}

function AssignSelect({ item, onAssigned }) {
  const { API, getAuthHeaders, user } = useAuth();
  const [members, setMembers] = useState(null);
  const [saving, setSaving] = useState(false);
  const groupId = item.duty_group?.front_group_id;

  useEffect(() => {
    if (!groupId) return;
    let alive = true;
    loadMembers(API, getAuthHeaders(), groupId).then((items) => { if (alive) setMembers(items); });
    return () => { alive = false; };
  }, [API, getAuthHeaders, groupId]);

  const assign = async (personId) => {
    setSaving(true);
    try {
      const response = await axios.post(`${API}/api/front-group-duty/registrations/${item.registration_id}/assign`, { person_id: personId || null }, getAuthHeaders());
      toast.success(personId ? `Visita entregada a ${response.data.assigned_name || 'la persona'}` : 'La visita quedó sin repartir');
      onAssigned(response.data);
    } catch (error) {
      toast.error(apiErrorMessage(error, 'No se pudo repartir la visita'));
    } finally { setSaving(false); }
  };

  if (!members) return <Loader2 className="h-4 w-4 animate-spin text-slate-400" />;
  const leads = members.some((m) => m.person_id === user?.person_id && (m.role === 'leader' || m.role === 'co_leader'));
  return (<>
    <MentorPicker item={item} members={members} onAssign={assign} saving={saving} />
    {(leads || members.some((m) => m.role === 'other_group')) && <PassToGroup item={item} groupId={groupId} onAssigned={onAssigned} />}
    <label className="mt-2 block">
      <span className="sr-only">Repartir a</span>
      <select value={item.assigned_person_id || ''} disabled={saving} onChange={(event) => assign(event.target.value)}
        className="h-11 w-full rounded-lg border border-[#D9D4C7] bg-white px-3 text-[15px]" data-testid={`duty-assign-${item.registration_id}`}>
        <option value="">{item.assigned_person_id ? 'Quitar asignación' : 'O entregar a alguien de mi grupo…'}</option>
        <optgroup label="Mi grupo">
          {members.filter((m) => m.role !== 'mentor_outside' && m.role !== 'mentor_group').map((member) => (
            <option key={member.person_id} value={member.person_id} disabled={!member.has_account}>
              {member.name}{ROLE_LABELS[member.role] ? ` (${ROLE_LABELS[member.role]})` : ''}{member.is_mentor ? ' · mentor' : ''}{member.has_account ? '' : ' · sin cuenta'}
            </option>
          ))}
        </optgroup>
        {members.some((m) => m.role === 'mentor_group') && <optgroup label="Mentores asignados a este grupo">
          {members.filter((m) => m.role === 'mentor_group').map((member) => <option key={member.person_id} value={member.person_id} disabled={!member.has_account}>{member.name}{member.open_visits ? ` · ${member.open_visits} visitas` : ' · libre'}</option>)}
        </optgroup>}
        {members.some((m) => m.role === 'mentor_outside') && <optgroup label="Necesito un mentor · mentores de la iglesia">
          {members.filter((m) => m.role === 'mentor_outside').map((member) => (
            <option key={member.person_id} value={member.person_id} disabled={!member.has_account}>
              {member.name} · {member.open_visits ? `${member.open_visits} ${member.open_visits === 1 ? 'visita' : 'visitas'} ahora` : 'libre'}{member.has_account ? '' : ' · sin cuenta'}
            </option>
          ))}
        </optgroup>}
      </select>
    </label>
  </>);
}

const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);
// Las visitas por servicio: «Domingo 6 de diciembre · 5 personas · 2 sin repartir».
export const byService = (items) => {
  const days = new Map();
  items.forEach((item) => {
    const key = `${item.service?.date || 'sin-fecha'}-${item.service?.kind || 'otro'}`;
    if (!days.has(key)) {
      const label = item.service?.date ? capitalize(fmtServiceDate(item.service.date)) : 'Sin fecha';
      days.set(key, { key, date: item.service?.date || '', title: item.service?.label ? `${label} · ${item.service.label}` : label, items: [], unassigned: 0 });
    }
    const day = days.get(key);
    day.items.push(item);
    if (!item.assigned_person_id) day.unassigned += 1;
  });
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
};

function StageChip({ stage }) {
  if (stage.delivered) return <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800"><PartyPopper className="h-3 w-3" />Entregada en la Fiesta</span>;
  if (stage.at_welcome_party) return <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900"><PartyPopper className="h-3 w-3" />Lista para la Fiesta de Bienvenida</span>;
  return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">{stage.stage_label}</span>;
}

// Visitas de la semana a cargo del Grupo Frontal de turno: el líder las reparte
// a sus integrantes y las acompaña hasta la Fiesta de Bienvenida.
export function VisitDutyPanel({ groupId }) {
  const { API, getAuthHeaders } = useAuth();
  const [current, setCurrent] = useState(null);
  const [inbox, setInbox] = useState(null);
  const [allMine, setAllMine] = useState(false);
  const [showDelivered, setShowDelivered] = useState(false);
  const [hidden, setHidden] = useState(false);

  const load = useCallback(async () => {
    memberCache.clear();
    const params = new URLSearchParams();
    if (groupId && !allMine) params.set('group_id', groupId);
    if (showDelivered) params.set('include_delivered', 'true');
    try {
      const [currentResponse, inboxResponse] = await Promise.all([
        axios.get(`${API}/api/front-group-duty/current`, getAuthHeaders()),
        axios.get(`${API}/api/front-group-duty/inbox?${params.toString()}`, getAuthHeaders()),
      ]);
      setCurrent(currentResponse.data); setInbox(inboxResponse.data); setHidden(false);
    } catch (error) {
      if (error?.response?.status === 403) { setHidden(true); return; }
      toast.error(apiErrorMessage(error, 'No se pudieron cargar las visitas de turno'));
    }
  }, [API, getAuthHeaders, groupId, allMine, showDelivered]);

  useEffect(() => { load(); }, [load]);

  if (hidden) return null;
  if (!current || !inbox) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-[#9A7A2F]" /></div>;
  const onDutyHere = current.configured && current.group?.front_group_id === groupId;
  if (!inbox.items.length && !onDutyHere && !inbox.can_see_all && !showDelivered) return null;

  const replace = (updated) => setInbox((value) => ({ ...value, items: value.items.map((item) => (item.registration_id === updated.registration_id ? updated : item)) }));

  return (
    <section className="space-y-3 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="visit-duty-panel">
      <div>
        <h2 className="flex items-center gap-2 font-['Spectral'] text-lg font-semibold text-[#101D36]"><CalendarCheck className="h-4 w-4 text-[#9A7A2F]" />Visitas de turno</h2>
        {current.configured ? (<>
          <p className={`mt-1 rounded-md px-3 py-2 text-sm ${onDutyHere ? 'bg-amber-50 text-amber-900' : 'bg-[#FBFAF7] text-slate-600'}`} data-testid="visit-duty-current">
            {onDutyHere ? <b>¡Esta semana le toca a este grupo!</b> : <>Esta semana está de turno: <b>{current.group?.name}</b>{current.group?.leader_name ? ` (líder: ${current.group.leader_name})` : ''}.</>}
            {' '}Semana del {fmtWeek(current.week_start)}.
            {current.team?.length > 0 && <span className="mt-1 block">Le toca a: <b>{current.team.map((p) => p.name).join(' y ')}</b>{current.team_chosen_by_hand ? ' (escogido para esta semana)' : ''}.</span>}
          </p>
          {current.team_is_me && <p className="mt-2 rounded-md bg-[#101D36] px-3 py-2 text-sm font-semibold text-white" data-testid="visit-duty-my-turn">¡Esta semana te toca a ti! {inbox.totals ? `Tienen ${inbox.totals.total} ${inbox.totals.total === 1 ? 'visita' : 'visitas'} para dar seguimiento.` : ''} Toca cada persona y, si no dan abasto, «Asignarle un mentor».</p>}
          {current.can_change_team && current.team_options?.length > 0 && <label className="mt-2 block text-xs font-semibold text-slate-600">Cambiar a quién le toca esta semana
            <select value="" onChange={async (e) => { const v = e.target.value; if (!v) return; try { const r = await axios.put(`${API}/api/front-group-duty/team`, { group_id: current.group.front_group_id, person_ids: v === 'auto' ? [] : v.split('+') }, getAuthHeaders()); setCurrent(r.data); toast.success('Turno actualizado'); } catch (err) { toast.error(apiErrorMessage(err, 'No se pudo cambiar el turno')); } }} className="mt-1 h-11 w-full rounded-lg border border-[#D9D4C7] bg-white px-3 text-[15px]">
              <option value="">Escoger…</option>
              {current.team_chosen_by_hand && <option value="auto">Volver al orden de la lista</option>}
              {current.team_options.map((o) => <option key={o.key} value={o.key}>{o.people.map((p) => p.name).join(' y ')}</option>)}
            </select></label>}
        </>) : <p className="mt-1 text-sm text-slate-500">La rotación semanal todavía no está configurada (Consolidación → Configurar rotación).</p>}
      </div>

      <div className="flex flex-wrap gap-2 text-xs">
        {groupId && <button type="button" onClick={() => setAllMine((value) => !value)} className="min-h-9 rounded-full border border-[#D9D4C7] px-3 font-semibold text-slate-700" data-testid="visit-duty-scope">{allMine ? 'Ver solo este grupo' : (inbox.can_see_all ? 'Ver todos los grupos' : 'Ver también mis ramas')}</button>}
        <button type="button" onClick={() => setShowDelivered((value) => !value)} className="min-h-9 rounded-full border border-[#D9D4C7] px-3 font-semibold text-slate-700" data-testid="visit-duty-delivered">{showDelivered ? 'Ocultar las ya entregadas' : 'Ver también las entregadas'}</button>
      </div>

      {inbox.totals && inbox.items.length > 0 && <p className="text-sm text-slate-600"><b>{inbox.totals.total}</b> visitas · <b>{inbox.totals.unassigned}</b> sin repartir · <b>{inbox.totals.at_welcome_party}</b> listas para la Fiesta</p>}

      {inbox.items.length ? byService(inbox.items).map((day) => (
        <div key={day.key} className="space-y-2" data-testid={`visit-duty-day-${day.key}`}>
          <h3 className="rounded-md bg-[#101D36] px-3 py-2 text-sm font-semibold text-white">
            {day.title} · {day.items.length} {day.items.length === 1 ? 'persona' : 'personas'}{day.unassigned ? ` · ${day.unassigned} sin repartir` : ''}
          </h3>
        <ul className="space-y-2">
          {[...day.items].sort((a, b) => Number(Boolean(a.assigned_person_id)) - Number(Boolean(b.assigned_person_id))).map((item) => (
            <li key={item.registration_id} className={`rounded-lg border p-3 ${item.assigned_person_id ? 'border-[#EEECE6]' : 'border-amber-300 bg-amber-50/40'}`} data-testid={`visit-duty-item-${item.registration_id}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold text-[#101D36]">{item.name}</p>
                  <p className="text-xs text-slate-500">{item.visitor_number}</p>
                  {(allMine || !groupId) && item.duty_group && <p className="text-xs text-[#7A5F22]">Grupo: {item.duty_group.name}</p>}
                </div>
                <StageChip stage={item.stage} />
              </div>
              <p className="mt-1 flex items-center gap-1 text-xs text-slate-600"><UserCheck className="h-3.5 w-3.5" />{item.assigned_name ? `Entregada a ${item.assigned_name}${item.assigned_by_name ? ` por ${item.assigned_by_name}` : ''}${item.assigned_at ? ` (${new Date(item.assigned_at).toLocaleDateString('es', { day: 'numeric', month: 'short' })})` : ''} · ${item.followup_label}` : 'Sin entregar todavía'}</p>
              {item.last_contact && <p className="mt-0.5 text-xs text-emerald-800" data-testid="duty-last-contact">Última gestión: {item.last_contact.by_name || 'Alguien'} {item.last_contact.verb} · {new Date(item.last_contact.at).toLocaleString('es', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}{item.contacts > 1 ? ` · ${item.contacts} gestiones` : ''}</p>}
              {item.assigned_person_id && !item.last_contact && <p className="mt-0.5 text-xs font-semibold text-[#b42324]">Todavía nadie lo ha llamado ni le ha escrito</p>}
              {item.last_report && <div className="mt-1"><ReportLine report={item.last_report} /></div>}
              {item.routed_by_inviter && item.guard_group_id && item.guard_group_id !== item.duty_group?.front_group_id && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid={`duty-routed-${item.registration_id}`}>Pasó sola a {item.duty_group?.name || 'la red de quien la invitó'}{item.invited_by ? ` (la invitó ${item.invited_by})` : ''}. La de guardia la sigue viendo hasta que le pongan mentor.</p>}
              {item.inviter_unmatched && !item.routed_by_inviter && <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" data-testid={`duty-unmatched-${item.registration_id}`}>Escribió que la invitó «{item.invited_by}», pero ese nombre no está en la lista. Averigüen de quién es y, si es de otra red, toquen «Pasar a otro grupo frontal».</p>}
              {!item.assigned_person_id && item.phone && <div className="mt-2" data-testid={`duty-contact-${item.registration_id}`}><p className="mb-1 text-xs text-slate-500">Todavía sin mentor: puedes llamarla tú mientras tanto.</p><ContactActions item={item} /></div>}
              {!item.stage.delivered && <AssignSelect item={item} onAssigned={replace} />}
            </li>
          ))}
        </ul>
        </div>
      )) : <p className="text-sm text-slate-500">No hay visitas pendientes a cargo de {allMine || !groupId ? 'tus grupos' : 'este grupo'}.</p>}
    </section>
  );
}
