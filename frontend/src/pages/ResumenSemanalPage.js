import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Loader2, Printer } from 'lucide-react';

import { useAuth } from '../context/AuthContext';

const fmt = (d) => (d ? d.split('-').reverse().join('/') : '');

function Summary({ s, title }) {
  return (
    <section className="rounded-2xl bg-white p-4 shadow-sm">
      <h2 className="text-lg font-bold text-[#101D36]">{title}</h2>
      <p className="text-sm text-slate-500">Del {fmt(s.start)} al {fmt(s.end)}</p>
      <p className="mt-2 rounded-xl bg-[#F8F6F0] p-3 font-semibold text-[#101D36]">{s.headline}.</p>
      <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
        {s.lines.map((l) => (
          <li key={l.key} className={`rounded-xl border p-3 ${l.bad && l.value > 0 ? 'border-[#f5c2c2] bg-[#fdeaea]' : 'border-[#E8E5DE]'}`}>
            <p className={`text-3xl font-bold ${l.bad && l.value > 0 ? 'text-[#b42324]' : 'text-[#101D36]'}`}>{l.value}</p>
            <p className="text-sm font-semibold text-[#101D36]">{l.label}</p>
            {l.detail && <p className="text-xs text-slate-500">{l.detail}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Resumen de la semana: solo la pastora. Le llega cada lunes; aquí lo ve completo.
export default function ResumenSemanalPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(`${API}/api/weekly-summary`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setError('Solo la pastora ve el resumen de la semana.'));
  }, [API, getAuthHeaders]);
  if (error) return <p className="p-6 text-slate-600">{error}</p>;
  if (!data) return <Loader2 className="mx-auto mt-10 h-7 w-7 animate-spin text-[#9A7A2F]" />;
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="weekly-summary-page">
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-5">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-['Spectral'] text-3xl font-bold text-[#101D36]">Resumen de la semana</h1>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#101D36] px-4 text-sm font-semibold text-white" data-print-hide><Printer className="h-4 w-4" />Imprimir</button>
        </div>
        <p className="text-sm text-slate-600">Cada lunes a las 8 de la mañana te llega un aviso con este resumen.</p>
        <Summary s={data.current} title="Últimos 7 días (hasta hoy)" />
        {data.past.map((s) => <Summary key={s.start} s={s} title="Resumen enviado" />)}
      </main>
    </div>
  );
}
