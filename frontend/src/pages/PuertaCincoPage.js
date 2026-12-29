import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { toast } from 'sonner';
import { GraduationCap, Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { PersonSearch } from '../components/cells/PersonSearch';

/* Puerta 5 · Formación de mentores: quien termina el seminario de mentoría queda como mentor y pasa
 * a la Puerta 2 «por repartir»; la Puerta 2 lo asigna a un grupo frontal. */
export default function PuertaCincoPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [picked, setPicked] = useState(null);
  const [saving, setSaving] = useState(false);
  const load = useCallback(() => axios.get(`${API}/api/front-group-mentors/graduates`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData(false)), [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  const graduate = async () => {
    setSaving(true);
    try {
      const { data: d } = await axios.post(`${API}/api/front-group-mentors/graduates`, { person_id: picked.person_id }, getAuthHeaders());
      setData(d); toast.success(`${picked.name} ya es mentor y pasó a la Puerta 2`); setPicked(null);
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); } finally { setSaving(false); }
  };
  return <div className="min-h-screen bg-[#F8F6F0]">
    <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white"><div className="mx-auto max-w-2xl">
      <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><GraduationCap className="h-4 w-4" />Puerta 5 · Discipulado y mentoría</p>
      <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Formación de mentores</h1>
      <p className="mt-1 text-sm text-white/70">Quien termina el seminario de mentoría queda como mentor y pasa a la Puerta 2, que lo asigna a un grupo frontal.</p>
    </div></header>
    <main className="mx-auto max-w-2xl space-y-3 px-4 py-4">
      {data === null && <Loader2 className="h-6 w-6 animate-spin text-slate-400" />}
      {data === false && <p className="rounded-xl bg-white p-4 text-sm text-slate-600 shadow-sm">Esto lo usa la Puerta 5, la Puerta 2 o la pastora.</p>}
      {data && <>
        <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
          <p className="font-semibold text-[#101D36]">Se graduó del seminario de mentoría</p>
          {!picked ? <PersonSearch onPick={setPicked} placeholder="Buscar a la persona que se graduó" />
            : <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F8F6F0] p-3">
              <span className="font-semibold text-[#101D36]">{picked.name}</span>
              <span className="flex gap-2"><button type="button" onClick={() => setPicked(null)} className="min-h-11 rounded-lg border px-3 text-sm">Cambiar</button>
                <button type="button" disabled={saving} onClick={graduate} className="min-h-11 rounded-lg bg-[#067a19] px-3 text-sm font-semibold text-white disabled:opacity-50">Graduar y pasar a la Puerta 2</button></span>
            </div>}
        </section>
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="font-semibold text-[#101D36]">Mentores graduados · {data.items.length}</p>
          <ul className="divide-y">{data.items.map((g) => <li key={g.person_id} className="flex items-center justify-between gap-2 py-2">
            <span><span className="block text-[15px] text-[#101D36]">{g.name}</span><span className="text-xs text-slate-500">{g.at ? new Date(g.at).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' }) : ''}{g.by ? ` · ${g.by}` : ''}</span></span>
            <span className={`text-xs font-semibold ${g.group_name ? 'text-[#067a19]' : 'text-[#b42324]'}`}>{g.group_name || 'La Puerta 2 todavía no lo asigna'}</span>
          </li>)}{!data.items.length && <li className="py-2 text-sm text-slate-500">Todavía no hay graduados.</li>}</ul>
        </section>
      </>}
    </main>
  </div>;
}
