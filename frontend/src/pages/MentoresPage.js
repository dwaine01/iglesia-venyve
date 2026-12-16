import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { HeartHandshake, Loader2, Printer, UserMinus, UserPlus } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { PersonSearch } from '../components/cells/PersonSearch';

/* Mentores de la iglesia: la pastora y Pamela nombran mentores (aunque no estén en una célula ni en un grupo
 * frontal). Cualquier grupo frontal los puede pedir con «Necesito un mentor» para que le ayuden con las visitas. */
export default function MentoresPage() {
  const { API, getAuthHeaders } = useAuth();
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState('');
  const [picked, setPicked] = useState(null);
  const load = useCallback(() => axios.get(`${API}/api/mentorship/pool`, getAuthHeaders()).then((r) => setItems(r.data.items)).catch((e) => { toast.error(apiErrorMessage(e, 'No se pudo cargar la lista de mentores')); setItems([]); }), [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const setBadge = async (person, active) => {
    setBusy(person.person_id);
    try {
      await axios.put(`${API}/api/mentorship/badge/${person.person_id}`, { active, note: active ? 'Nombrado mentor de la iglesia' : 'Ya no es mentor' }, getAuthHeaders());
      toast.success(active ? `${person.name} ahora es mentor` : `${person.name} ya no es mentor`);
      await load();
    } catch (e) {
      toast.error(apiErrorMessage(e, active ? 'No se pudo nombrar mentor' : 'No se pudo quitar: primero hay que pasar sus visitas o discípulos a otra persona (desde su ficha)'));
    } finally { setBusy(''); }
  };

  return <div className="mx-auto w-full max-w-3xl space-y-4 px-4 py-5 pb-24" data-testid="mentors-page">
    <header className="rounded-2xl bg-gradient-to-br from-[#101D36] to-[#24365c] p-5 text-white">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E9C77B]"><HeartHandshake className="h-4 w-4" />Pastora y coordinación</p>
      <h1 className="mt-1 font-['Spectral'] text-2xl font-bold">Mentores de la iglesia</h1>
      <p className="mt-1 text-sm text-white/75">Quienes nombres aquí aparecen en todos los grupos frontales en «Necesito un mentor», para ayudar con las visitas. No hace falta que estén en una célula ni en un grupo frontal.</p>
    </header>
    <section className="space-y-2 rounded-2xl border border-[#E8E5DE] bg-white p-4 print:hidden" data-print-hide>
      <p className="flex items-center gap-2 font-semibold text-[#101D36]"><UserPlus className="h-4 w-4 text-[#9A7A2F]" />Calificar a alguien como mentor</p>
      {picked ? <div className="flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
        <span className="min-w-0 flex-1 font-semibold text-[#101D36]">{picked.name}</span>
        <button type="button" onClick={() => setPicked(null)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold">Cancelar</button>
        <button type="button" disabled={busy === picked.person_id} onClick={async () => { await setBadge(picked, true); setPicked(null); }} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#067a19] px-4 text-sm font-bold text-white disabled:opacity-60" data-testid="mentor-activate">{busy === picked.person_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}Calificar como mentor</button>
      </div> : <PersonSearch onPick={setPicked} exclude={(items || []).map((x) => x.person_id)} placeholder="Busca en Persona 360 por nombre" testId="mentor-add-search" />}
      <p className="text-xs text-slate-500">Necesita cuenta en la plataforma para ver las visitas que le entreguen.</p>
    </section>
    <section className="overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3"><p className="font-semibold text-[#101D36]">Mentores ({items?.length ?? '…'})</p>
        <button type="button" onClick={() => window.print()} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-slate-300 px-3 text-sm font-semibold print:hidden" data-print-hide><Printer className="h-4 w-4" />Imprimir lista</button></div>
      <p className="hidden px-4 pt-2 text-xs text-slate-500 print:block">Casa de Oración Ven y Ve · Mentores de la iglesia · {new Date().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
      {!items ? <Loader2 className="mx-auto my-6 h-6 w-6 animate-spin text-slate-400" /> : !items.length ? <p className="p-4 text-sm text-slate-500">Todavía no hay mentores nombrados.</p>
        : <ul>{items.map((m) => <li key={m.person_id} className="flex min-h-14 items-center gap-3 border-b border-slate-100 px-4 py-2 last:border-0">
          <span className="min-w-0 flex-1"><span className="block truncate font-semibold text-[#101D36]">{m.name}</span>
            <span className="block text-xs text-slate-500">{m.open_visits ? `${m.open_visits} ${m.open_visits === 1 ? 'visita' : 'visitas'} a su cargo ahora` : 'Libre'}{m.has_account ? '' : ' · sin cuenta en la plataforma'}</span></span>
          <button type="button" disabled={busy === m.person_id} onClick={() => setBadge(m, false)} className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-red-200 px-3 text-sm font-semibold text-[#b42324] disabled:opacity-50 print:hidden" data-print-hide>{busy === m.person_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserMinus className="h-4 w-4" />}Quitar</button>
        </li>)}</ul>}
    </section>
  </div>;
}
