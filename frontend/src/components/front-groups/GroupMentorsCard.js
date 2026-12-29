import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Award, Loader2 } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

/** «Mentores de mi grupo»: el líder o colíder activa la insignia de Mentor a sus integrantes. */
export function GroupMentorsCard({ groupId }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const load = useCallback(() => axios.get(`${API}/api/front-group-mentors/${groupId}`, getAuthHeaders())
    .then((r) => setData(r.data)).catch(() => setData(false)), [API, getAuthHeaders, groupId]);
  useEffect(() => { load(); }, [load]);
  if (data === false) return null; // sin permiso: no se muestra
  const toggle = async (p) => {
    setBusy(p.person_id);
    try {
      await axios.put(`${API}/api/front-group-mentors/${groupId}/${p.person_id}`, { active: !p.is_mentor }, getAuthHeaders());
      toast.success(p.is_mentor ? `${p.name} ya no es mentor` : `${p.name} ahora es mentor`);
      load();
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo cambiar')); } finally { setBusy(''); }
  };
  return (
    <div className="space-y-3 rounded-xl border border-[#E8E5DE] bg-white p-4" data-testid="group-mentors-card">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-base font-semibold text-[#101D36]"><Award className="h-5 w-5 text-[#C8A951]" />Mentores de mi grupo{data && data !== false && data.mentors ? ` · ${data.mentors}` : ''}</h3>
        {data && <span className="text-sm font-semibold text-[#7A5F22]">{data.mentors} {data.mentors === 1 ? 'mentor' : 'mentores'}</span>}
      </div>
      <p className="text-sm text-slate-600">Los mentores reciben visitas para darles seguimiento hasta la Fiesta de Bienvenida. Activa como mentor a quien de tu grupo esté listo y haya aceptado.</p>
      {!data ? <Loader2 className="h-5 w-5 animate-spin text-slate-400" /> : <>
        <ul className="divide-y rounded-lg border">
          {data.items.filter((p) => open || p.is_mentor).map((p) => <li key={p.person_id} className="flex items-center justify-between gap-2 px-3 py-2">
            <span className="min-w-0"><span className="block text-[15px] font-semibold text-[#101D36]">{p.name}</span>
              <span className="block text-xs text-slate-500">{p.is_mentor ? (p.open_visits ? `Mentor · acompañando ${p.open_visits}` : 'Mentor · libre') : 'Integrante'}{p.has_account ? '' : ' · sin cuenta en la plataforma'}</span></span>
            <button type="button" disabled={busy === p.person_id} onClick={() => toggle(p)} className={`min-h-10 shrink-0 rounded-lg px-3 text-sm font-semibold disabled:opacity-50 ${p.is_mentor ? 'border border-slate-300 bg-white text-slate-700' : 'bg-[#101D36] text-white'}`}>{busy === p.person_id ? '…' : p.is_mentor ? 'Quitar' : 'Hacerlo mentor'}</button>
          </li>)}
          {!open && (data.assigned || []).map((p) => <li key={p.person_id} className="px-3 py-2">
            <span className="block text-[15px] font-semibold text-[#101D36]">{p.name}</span>
            <span className="block text-xs text-slate-500">Mentor asignado a tu grupo · {p.open_visits ? `acompañando ${p.open_visits}` : 'libre'}</span></li>)}
          {!open && !data.mentors && <li className="px-3 py-3 text-sm text-slate-500">Todavía nadie de tu grupo es mentor.</li>}
        </ul>
        <button type="button" onClick={() => setOpen(!open)} className="min-h-11 w-full rounded-lg border border-[#C8A951] text-sm font-semibold text-[#7A5F22]">{open ? 'Ver solo los mentores' : 'Activar un mentor nuevo'}</button>
      </>}
    </div>
  );
}
