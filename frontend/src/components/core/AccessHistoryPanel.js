import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { History } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { translateTechnicalText } from '../../lib/displayLabels';

/* Historial de permisos: cada cambio guarda lo que la cuenta tenía antes y lo que quedó,
 * para poder ver (y devolver a mano) los permisos que se quitaron. */
export function AccessHistoryPanel({ users }) {
  const { API, getAuthHeaders } = useAuth();
  const [userId, setUserId] = useState('');
  const [items, setItems] = useState(null);
  useEffect(() => {
    if (!userId) { setItems(null); return; }
    axios.get(`${API}/api/core/governance/users/${userId}/access-history`, getAuthHeaders()).then((r) => setItems(r.data.items || [])).catch(() => setItems([]));
  }, [API, getAuthHeaders, userId]);
  const label = (key) => translateTechnicalText(key) || key;
  return <section className="mx-4 mt-6 rounded-md border border-[#E8E5DE] bg-white p-4 sm:mx-6 lg:mx-8" data-testid="access-history">
    <h2 className="flex items-center gap-2 font-semibold text-[#101D36]"><History className="h-4 w-4" />Historial de permisos</h2>
    <p className="mt-1 text-xs text-slate-600">Escoge una cuenta para ver qué permisos tenía antes de cada cambio y cuáles se le quitaron o pusieron.</p>
    <select value={userId} onChange={(e) => setUserId(e.target.value)} className="mt-2 min-h-11 w-full rounded-md border border-slate-300 px-3">
      <option value="">— Escoge una cuenta —</option>
      {(users || []).slice().sort((a, b) => (a.nombre || '').localeCompare(b.nombre || '')).map((u) => <option key={u.user_id} value={u.user_id}>{u.nombre} · {u.email}</option>)}
    </select>
    {items && !items.length && <p className="mt-3 text-sm text-slate-500">Todavía no hay cambios guardados para esta cuenta.</p>}
    {items && items.length > 0 && <ul className="mt-3 space-y-3">{items.map((h) => <li key={h.at} className="rounded-md border p-3 text-sm">
      <p className="font-semibold text-[#101D36]">{h.at ? new Date(h.at).toLocaleString('es') : ''}{h.by ? ` · lo hizo ${h.by}` : ''}</p>
      <p className="text-slate-600">Nivel: {h.level_before || '—'} → {h.level_after || '—'} · permisos: {h.before_count} → {h.after_count}</p>
      {h.removed.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-[#b42324]">Se quitaron {h.removed.length}</summary><ul className="mt-1 list-disc pl-5 text-xs">{h.removed.map((k) => <li key={k}>{label(k)}</li>)}</ul></details>}
      {h.added.length > 0 && <details className="mt-1"><summary className="cursor-pointer text-[#067a19]">Se pusieron {h.added.length}</summary><ul className="mt-1 list-disc pl-5 text-xs">{h.added.map((k) => <li key={k}>{label(k)}</li>)}</ul></details>}
    </li>)}</ul>}
  </section>;
}
