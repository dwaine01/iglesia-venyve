import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Search } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';

// Buscador de Persona 360 (nombre o número). Llama onPick({ person_id, name }).
// blockOtherCell: no deja escoger a quien ya pertenece a otra célula (muestra a cuál y de quién).
export function PersonSearch({ onPick, placeholder = 'Buscar en Persona 360', exclude = [], testId, blockOtherCell = false, cellId = null }) {
  const { API, getAuthHeaders } = useAuth();
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); return undefined; }
    const timer = setTimeout(() => {
      axios.get(`${API}/api/cap-forms/options/persons`, { ...getAuthHeaders(), params: { q } })
        .then((res) => setItems(res.data.items || [])).catch(() => setItems([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [API, getAuthHeaders, q]);
  const shown = items.filter((p) => !exclude.includes(p.person_id));
  return (
    <div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={placeholder} className="min-h-12 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-3 text-base" data-testid={testId} />
      </div>
      {shown.length > 0 && (
        <div className="mt-1 max-h-64 divide-y overflow-y-auto rounded-xl border bg-white">
          {shown.map((p) => {
            const other = p.cell && p.cell.cell_id !== cellId ? p.cell : null;
            const blocked = blockOtherCell && other;
            return (
              <button type="button" key={p.person_id} disabled={Boolean(blocked)} onClick={() => { onPick({ person_id: p.person_id, name: p.name }); setQ(''); setItems([]); }}
                className={`block min-h-11 w-full px-3 py-1.5 text-left text-[15px] ${blocked ? 'cursor-not-allowed bg-slate-50 text-slate-400' : ''}`}>
                {p.name}{p.person_number ? <span className="text-xs text-slate-500"> · #{p.person_number}</span> : null}
                {other && <span className={`block text-xs ${blocked ? 'font-semibold text-[#b42324]' : 'text-[#8a5a00]'}`}>Pertenece a la célula «{other.name}»{other.leader_name ? ` de ${other.leader_name}` : ''}{blocked ? ' · no se puede agregar' : ''}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
