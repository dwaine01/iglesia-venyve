import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Footprints } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useAuth } from '../../context/AuthContext';

/** Trabajo de precélula de esta semana: quién salió a evangelizar (su B-002 con esta célula) y quién no.
 * Solo lo ven el líder, el colíder y la supervisión de la célula (y pastora/coordinación). */
export function PrecellWeekCard({ cellId }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => {
    if (!cellId) return;
    axios.get(`${API}/api/precell/cell/${cellId}`, getAuthHeaders()).then((res) => setData(res.data)).catch(() => setData(null));
  }, [API, getAuthHeaders, cellId]);
  if (!data) return null;
  const { totals } = data;
  return (
    <section className="space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="precell-week">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><Footprints className="h-5 w-5 text-[#9A7A2F]" />Trabajo de precélula · esta semana</h2>
        <p className="text-sm text-slate-600">Lo que cada uno salió a hacer antes de la reunión (su formulario B-002 con esta célula). Una célula que no se mueve no crece.</p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-[#F5F0E8] p-2"><b className="block text-2xl text-[#101D36]">{totals.reported}<span className="text-base text-slate-500">/{totals.members}</span></b><span className="text-xs text-slate-600">salieron y reportaron</span></div>
        <div className="rounded-xl bg-[#F5F0E8] p-2"><b className="block text-2xl text-[#101D36]">{totals.houses}</b><span className="text-xs text-slate-600">casas tocadas</span></div>
        <div className="rounded-xl bg-[#F5F0E8] p-2"><b className="block text-2xl text-[#101D36]">{totals.contacts}</b><span className="text-xs text-slate-600">contactos</span></div>
      </div>
      {data.rows.length > 0 && <ul className="divide-y">{data.rows.map((row) => (
        <li key={row.person_id} className="flex items-center justify-between gap-2 py-2 text-sm">
          <span className="min-w-0"><b className="text-slate-900">{row.name}</b>
            <span className="block text-xs text-slate-600">{row.reported ? [row.days?.length ? `${row.days.join(', ')}` : null, row.houses ? `${row.houses} casas` : null, row.contacts ? `${row.contacts} contactos` : null].filter(Boolean).join(' · ') || 'Reportó' : 'Todavía no ha reportado esta semana'}</span></span>
          {row.reported
            ? <Link to={`/formularios/ver/${row.submission_id}`} className="shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold text-[#101D36]">Ver</Link>
            : <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-[#8a5a00]">Pendiente</span>}
        </li>))}</ul>}
    </section>
  );
}
