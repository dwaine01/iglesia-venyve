import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { UserCheck, Users } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

let cache = null; // una sola consulta por visita de página
const norm = (t) => (t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** «Asignar mentor o grupo frontal»: para la pastora, la coordinación y la Puerta 2.
 *  A una persona (mentor o integrante de cualquier grupo) o a un grupo frontal entero, que la reparte su líder. */
export function AssignVisitorPanel({ registrationId, onDone, compact = false, assignedName = null }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState('person');
  const [q, setQ] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!cache) cache = axios.get(`${API}/api/front-group-duty/pickable`, getAuthHeaders()).then((r) => r.data).catch(() => { cache = null; return false; });
    let alive = true;
    cache.then((d) => { if (alive) setData(d); });
    return () => { alive = false; };
  }, [API, getAuthHeaders]);
  if (!data) return null; // sin permiso o cargando: no se muestra
  const assign = async (body, label) => {
    setSaving(true);
    try {
      await axios.post(`${API}/api/front-group-duty/registrations/${registrationId}/assign`, body, getAuthHeaders());
      toast.success(`Visita entregada a ${label}`); setOpen(false); cache = null; onDone?.();
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo asignar')); } finally { setSaving(false); }
  };
  if (!open) return <button type="button" onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(true); }} className={`inline-flex items-center justify-center gap-1 rounded-lg border-2 border-[#C8A951] bg-[#FFFDF7] font-semibold text-[#7A5F22] ${compact ? 'mt-2 min-h-9 w-full text-xs' : 'mt-3 min-h-12 w-full text-[15px]'}`} data-testid={`assign-visitor-${registrationId}`}><UserCheck className="h-4 w-4" />{assignedName ? 'Cambiar mentor o grupo frontal' : 'Asignar mentor o grupo frontal'}</button>;
  const people = data.people.filter((p) => !q || norm(p.name).includes(norm(q)) || norm(p.group_name).includes(norm(q)));
  const groups = data.groups.filter((g) => !q || norm(g.name).includes(norm(q)));
  return <div className="mt-3 space-y-2 rounded-xl border border-[#E8D9A8] bg-[#FFFDF7] p-2" onClick={(e) => e.preventDefault()} role="presentation">
    <div className="grid grid-cols-2 gap-1 rounded-lg bg-white p-1">
      <button type="button" onClick={() => setMode('person')} className={`min-h-10 rounded-md text-sm font-semibold ${mode === 'person' ? 'bg-[#101D36] text-white' : 'text-slate-600'}`}><UserCheck className="mr-1 inline h-4 w-4" />{assignedName ? 'Otro mentor' : 'A una persona'}</button>
      <button type="button" onClick={() => setMode('group')} className={`min-h-10 rounded-md text-sm font-semibold ${mode === 'group' ? 'bg-[#101D36] text-white' : 'text-slate-600'}`}><Users className="mr-1 inline h-4 w-4" />{assignedName ? 'Otro grupo frontal' : 'A un grupo frontal'}</button>
    </div>
    <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === 'person' ? 'Buscar por nombre o grupo' : 'Buscar grupo frontal'} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base" />
    <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border bg-white">
      {mode === 'person' ? people.map((p) => <li key={p.person_id}><button type="button" disabled={saving || !p.has_account} onClick={() => assign({ person_id: p.person_id }, p.name)} className="flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2 text-left disabled:opacity-50">
        <span className="min-w-0"><span className="block text-[15px] font-semibold text-[#101D36]">{p.name}</span><span className="block text-xs text-slate-500">{[p.is_mentor ? 'Mentor' : null, p.group_name ? `Grupo ${p.group_name}` : null].filter(Boolean).join(' · ')}</span></span>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold ${!p.has_account ? 'bg-slate-100 text-slate-500' : !p.open_visits ? 'bg-emerald-100 text-emerald-800' : p.open_visits >= 3 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'}`}>{!p.has_account ? 'sin cuenta' : p.open_visits ? `acompaña ${p.open_visits}` : 'libre'}</span>
      </button></li>)
        : groups.map((g) => <li key={g.id}><button type="button" disabled={saving} onClick={() => assign({ group_id: g.id }, `el grupo ${g.name}`)} className="flex min-h-12 w-full items-center px-3 py-2 text-left text-[15px] font-semibold text-[#101D36] disabled:opacity-50">{g.name}</button></li>)}
      {mode === 'person' && !people.length && <li className="p-3 text-sm text-slate-500">Nadie con ese nombre.</li>}
    </ul>
    {mode === 'group' && <p className="text-xs text-slate-600">Al grupo le llega la visita y su líder la reparte a alguien del grupo.</p>}
    <button type="button" onClick={() => setOpen(false)} className="min-h-10 w-full rounded-lg border border-slate-300 bg-white text-sm font-semibold">Cerrar</button>
  </div>;
}
