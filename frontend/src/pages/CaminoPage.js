import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';

import { useAuth } from '../context/AuthContext';

// Camino del nuevo creyente: quién va en cada paso y quién se quedó trabado.
export default function CaminoPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(null);
  const [onlyStuck, setOnlyStuck] = useState(false);
  useEffect(() => {
    axios.get(`${API}/api/journey/board`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setError('No tienes acceso a esta página.'));
  }, [API, getAuthHeaders]);
  if (error) return <p className="p-6 text-slate-600">{error}</p>;
  if (!data) return <Loader2 className="mx-auto mt-10 h-7 w-7 animate-spin text-[#9A7A2F]" />;
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="journey-page">
      <main className="mx-auto max-w-4xl space-y-4 px-4 py-5">
        <h1 className="font-['Spectral'] text-3xl font-bold text-[#101D36]">Camino del nuevo creyente</h1>
        <p className="text-sm text-slate-600">Visita → llamada → consolidación → discipulado → bautismo → célula o grupo → miembro. Cada lunes se le avisa a quien acompaña a una persona trabada.</p>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl bg-white p-3 shadow-sm"><p className="text-3xl font-bold text-[#101D36]">{data.total}</p><p className="text-sm text-slate-600">personas en camino</p></div>
          <button type="button" onClick={() => setOnlyStuck(!onlyStuck)} className={`rounded-2xl p-3 text-left shadow-sm ${onlyStuck ? 'bg-[#b42324] text-white' : 'bg-white'}`}><p className={`text-3xl font-bold ${onlyStuck ? '' : 'text-[#b42324]'}`}>{data.stuck}</p><p className="text-sm">{onlyStuck ? 'mostrando solo trabadas (toca para ver todas)' : 'trabadas (toca para ver solo esas)'}</p></button>
        </div>
        {data.columns.map((c) => {
          const people = onlyStuck ? c.people.filter((p) => p.stuck) : c.people;
          const isOpen = open === c.key;
          return (
            <section key={c.key} className="rounded-2xl bg-white shadow-sm">
              <button type="button" onClick={() => setOpen(isOpen ? null : c.key)} className="flex min-h-14 w-full items-center justify-between px-4 text-left">
                <span className="font-bold text-[#101D36]">{c.label}</span>
                <span className="text-sm"><b>{people.length}</b>{c.stuck > 0 && <span className="ml-2 rounded-full bg-[#fdeaea] px-2 py-0.5 text-xs font-bold text-[#b42324]">{c.stuck} trabada{c.stuck === 1 ? '' : 's'}</span>}</span>
              </button>
              {isOpen && <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {people.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">Nadie en este paso.</li>}
                {people.map((p) => (
                  <li key={p.person_id} className="flex items-center justify-between gap-2 px-4 py-3">
                    <span><Link to={`/personas/${p.person_id}`} className="font-semibold text-[#101D36] underline-offset-2 hover:underline">{p.name}</Link>
                      <span className="block text-xs text-slate-500">{p.helper ? `La acompaña: ${p.helper}` : 'Nadie la acompaña todavía'}</span></span>
                    <span className={`shrink-0 rounded-full px-2 py-1 text-xs font-bold ${p.stuck ? 'bg-[#fdeaea] text-[#b42324]' : 'bg-slate-100 text-slate-600'}`}>{p.days_here != null ? `${p.days_here} día${p.days_here === 1 ? '' : 's'}` : '—'}</span>
                  </li>
                ))}
              </ul>}
            </section>
          );
        })}
      </main>
    </div>
  );
}
