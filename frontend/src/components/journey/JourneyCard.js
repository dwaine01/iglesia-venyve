import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Check } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';

// Camino del nuevo creyente en la ficha: visita → llamada → consolidación → discipulado → bautismo → célula → miembro.
export default function JourneyCard({ personId }) {
  const { API, getAuthHeaders } = useAuth();
  const [j, setJ] = useState(null);
  useEffect(() => {
    let alive = true;
    axios.get(`${API}/api/journey/person/${personId}`, getAuthHeaders()).then((r) => { if (alive) setJ(r.data.journey); }).catch(() => {});
    return () => { alive = false; };
  }, [API, getAuthHeaders, personId]);
  if (!j) return null;
  const fmt = (d) => (d ? d.split('-').reverse().join('/') : '');
  return (
    <section className={`rounded-xl border-2 bg-white p-4 shadow-sm ${j.stuck ? 'border-[#dc3c3d]' : 'border-[#E8E5DE]'}`} data-testid="journey-card">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold text-[#101D36]">Su camino en la iglesia</h2>
        <p className={`text-sm font-semibold ${j.stuck ? 'text-[#b42324]' : 'text-[#067a19]'}`}>
          {j.current ? `Va en: ${j.current_label}${j.days_here != null ? ` · ${j.days_here} día${j.days_here === 1 ? '' : 's'}` : ''}${j.stuck ? ' · se quedó trabada' : ''}` : 'Camino completo'}
        </p>
      </div>
      <ol className="mt-3 grid grid-cols-7 gap-1">
        {j.steps.map((s) => {
          const here = s.key === j.current;
          return (
            <li key={s.key} className="flex flex-col items-center text-center">
              <span className={`flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold ${s.done ? 'bg-[#0aac23] text-white' : here ? (j.stuck ? 'bg-[#dc3c3d] text-white' : 'bg-[#fbb315] text-[#101D36]') : 'bg-slate-200 text-slate-500'}`}>
                {s.done ? <Check className="h-4 w-4" /> : j.steps.indexOf(s) + 1}
              </span>
              <span className={`mt-1 text-[11px] leading-tight ${here ? 'font-bold text-[#101D36]' : 'text-slate-600'}`}>{s.label}</span>
              {s.date && <span className="text-[10px] text-slate-400">{fmt(s.date)}</span>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
