import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Church, Crown, Loader2, UsersRound } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useAuth } from '../context/AuthContext';

function Group({ title, hint, items, testId }) {
  if (!items.length) return null;
  return (
    <section className="space-y-2" data-testid={testId}>
      <div><h2 className="text-lg font-semibold text-[#101D36]">{title} ({items.length})</h2><p className="text-xs text-slate-500">{hint}</p></div>
      <div className="grid gap-3 sm:grid-cols-2">{items.map((m) => (
        <Link key={m.ministry_id} to={`/mi-ministerio/${m.ministry_id}`} className="flex items-center gap-3 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm hover:border-amber-600" data-testid={`my-ministry-${m.ministry_id}`}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F5F0E8] text-amber-700">{m.is_leader ? <Crown className="h-5 w-5" /> : <Church className="h-5 w-5" />}</span>
          <span className="min-w-0">
            <span className="block font-semibold text-slate-950">{m.nombre}</span>
            <span className="block text-xs text-slate-600">{m.is_leader ? 'Lo diriges' : (m.roles.join(', ') || 'Integrante')} · <UsersRound className="inline h-3 w-3" /> {m.members} personas</span>
          </span>
        </Link>
      ))}</div>
    </section>
  );
}

/** «Mis ministerios»: todos los ministerios donde la persona está asignada. Si lo dirige, lo administra. */
export default function MisMinisteriosPage() {
  const { API, getAuthHeaders } = useAuth();
  const [items, setItems] = useState(null);
  useEffect(() => {
    axios.get(`${API}/api/ministries/mine`, getAuthHeaders()).then((res) => setItems(res.data.items || [])).catch(() => setItems([]));
  }, [API, getAuthHeaders]);
  if (!items) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  return (
    <div className="mx-auto max-w-4xl space-y-4 p-4">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[#101D36]"><Church className="h-6 w-6 text-amber-700" />Mis ministerios</h1>
        <p className="text-sm text-slate-600">Aquí salen todos los ministerios donde te asignaron. Entra para ver a la gente del ministerio. Si lo diriges, también puedes agregar y sacar integrantes.</p>
      </header>
      {items.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">Todavía no estás asignado a ningún ministerio.</p>}
      <Group title="Ministerios que diriges" hint="Aquí puedes agregar y sacar integrantes, y manejar el radio del ministerio." items={items.filter((m) => m.is_leader)} testId="my-ministries-lead" />
      <Group title="Ministerios a los que perteneces" hint="Aquí ves a tu equipo y entras al radio del ministerio." items={items.filter((m) => !m.is_leader)} testId="my-ministries-member" />
    </div>
  );
}
