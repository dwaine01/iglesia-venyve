import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { Download, Loader2, Printer, Search } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

// Tres listas de la iglesia, aparte de Persona 360: visitas de la tableta, los que asisten sin ser miembros, y los miembros.
const TABS = [
  ['visitas_tableta', 'Visitas', 'Llenaron la tableta y todavía no son miembros.'],
  ['en_camino', 'Asistiendo', 'Van a la iglesia (consolidación, discipulado, célula o grupo) pero todavía no son miembros.'],
  ['miembros_lista', 'Miembros', 'Miembros activos de la iglesia.'],
];

export default function ListadosPage() {
  const { API, getAuthHeaders } = useAuth();
  const [kind, setKind] = useState('visitas_tableta');
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const load = useCallback(async () => {
    setData(null);
    try { setData((await axios.get(`${API}/api/reports/table`, { ...getAuthHeaders(), params: { kind } })).data); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo cargar la lista')); setData({ columns: [], rows: [] }); }
  }, [API, getAuthHeaders, kind]);
  useEffect(() => { load(); }, [load]);
  const csv = async () => {
    try { const r = await axios.get(`${API}/api/reports/table`, { ...getAuthHeaders(), params: { kind, format: 'csv' }, responseType: 'blob' }); const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = `${kind}.csv`; a.click(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo descargar')); }
  };
  const tab = TABS.find((t) => t[0] === kind);
  const rows = (data?.rows || []).filter((r) => !q || String(r.nombre || '').toLowerCase().includes(q.toLowerCase()) || String(r.telefono || '').includes(q));
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="church-lists-page">
      <style>{'@media print { @page { size: landscape; margin: 10mm; } }'}</style>
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        <h1 className="font-['Spectral'] text-3xl font-bold text-[#101D36]">Listados de la iglesia</h1>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-white p-1 shadow-sm" role="tablist" data-print-hide>
          {TABS.map(([k, label]) => <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`min-h-12 rounded-lg text-sm font-bold ${kind === k ? 'bg-[#101D36] text-white' : 'text-slate-700'}`}>{label}{kind === k && data ? ` (${data.rows.length})` : ''}</button>)}
        </div>
        <div>
          <h2 className="text-xl font-bold text-[#101D36]">{tab[1]} {data && <span className="text-base font-semibold text-slate-500">· {data.rows.length} personas</span>}</h2>
          <p className="text-sm text-slate-600">{tab[2]}</p>
        </div>
        <div className="flex flex-wrap gap-2" data-print-hide>
          <label className="flex min-h-11 flex-1 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3"><Search className="h-4 w-4 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o teléfono" className="w-full text-base outline-none" /></label>
          <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#101D36] px-4 text-sm font-semibold text-white"><Printer className="h-4 w-4" />Imprimir</button>
          <button type="button" onClick={csv} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-slate-300 bg-white px-4 text-sm font-semibold"><Download className="h-4 w-4" />Excel</button>
        </div>
        {!data ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" /> : rows.length === 0 ? <p className="rounded-2xl bg-white p-4 text-slate-600">No hay personas en esta lista.</p> : (
          <div className="overflow-x-auto rounded-2xl bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#101D36] text-white"><tr><th className="px-3 py-2">#</th>{data.columns.map((c) => <th key={c.key} className="px-3 py-2">{c.label}</th>)}</tr></thead>
              <tbody>{rows.map((r, i) => (
                <tr key={r.person_id || i} className="border-t border-slate-100 even:bg-[#FBF9F4]">
                  <td className="px-3 py-2 text-slate-400">{i + 1}</td>
                  {data.columns.map((c) => <td key={c.key} className="px-3 py-2">{c.key === 'nombre' && r.person_id ? <Link to={`/personas/${r.person_id}`} className="font-semibold text-[#101D36] underline-offset-2 hover:underline">{r.nombre}</Link> : (r[c.key] === '' || r[c.key] == null ? <span className="text-[#dc3c3d]">—</span> : String(r[c.key]))}</td>)}
                </tr>))}</tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
