import React, { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Loader2, Search, UserPlus } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

// Buscador de Persona 360 (nombre o número). Llama onPick({ person_id, name }).
// blockOtherCell: no deja escoger a quien ya pertenece a otra célula (muestra a cuál y de quién).
// groupId: si se da, permite registrar a una persona nueva ahí mismo (sin salir del formulario).
export function PersonSearch({ onPick, placeholder = 'Buscar en Persona 360', exclude = [], testId, blockOtherCell = false, cellId = null, groupId = null }) {
  const { API, getAuthHeaders } = useAuth();
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  const [searching, setSearching] = useState(false);
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ nombre: '', apellido: '', telefono: '' });
  const [candidates, setCandidates] = useState(null);
  const [busy, setBusy] = useState(false);
  const idem = useRef(`cell-new-${Date.now()}-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); setSearching(false); return undefined; }
    setSearching(true);
    const timer = setTimeout(() => {
      axios.get(`${API}/api/cap-forms/options/persons`, { ...getAuthHeaders(), params: { q } })
        .then((res) => setItems(res.data.items || [])).catch(() => setItems([])).finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [API, getAuthHeaders, q]);

  const reset = () => { setQ(''); setItems([]); setCreating(false); setCandidates(null); setForm({ nombre: '', apellido: '', telefono: '' }); idem.current = `cell-new-${Date.now()}-${Math.random().toString(36).slice(2)}`; };
  const pick = (person) => { onPick(person); reset(); };

  const openCreate = () => {
    const words = q.trim().split(/\s+/);
    setForm({ nombre: words[0] || '', apellido: words.slice(1).join(' '), telefono: '' });
    setCandidates(null); setCreating(true);
  };

  const register = async (distinct = false) => {
    if (!form.nombre.trim() || !form.apellido.trim()) { toast.error('Escribe nombre y apellido'); return; }
    setBusy(true);
    try {
      const res = await axios.post(`${API}/api/front-groups/${groupId}/quick-person`, {
        nombre: form.nombre.trim(), apellido: form.apellido.trim(), telefono: form.telefono.trim() || null, email: null,
        role: 'member', assign: false, idempotency_key: idem.current,
        confirm_distinct_person: distinct, distinct_reason: distinct ? 'El líder confirmó que es otra persona' : null,
      }, getAuthHeaders());
      const p = res.data.person;
      toast.success('Persona registrada en Persona 360');
      pick({ person_id: p.person_id, name: [p.nombre, p.apellido].filter(Boolean).join(' ') });
    } catch (error) {
      const detail = error.response?.data?.detail;
      if (error.response?.status === 409 && detail?.candidates) setCandidates({ items: detail.candidates, canConfirm: Boolean(detail.requires_confirmation) });
      else toast.error(apiErrorMessage(error, 'No se pudo registrar a la persona'));
    } finally { setBusy(false); }
  };

  const shown = items.filter((p) => !exclude.includes(p.person_id));
  const field = 'mt-1 block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';
  return (
    <div>
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input value={q} onChange={(e) => { setQ(e.target.value); setCreating(false); }} placeholder={placeholder} className="min-h-12 w-full rounded-xl border border-slate-300 bg-white pl-9 pr-9 text-base" data-testid={testId} autoComplete="off" />
        {searching && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" />}
      </div>
      {shown.length > 0 && !creating && (
        <div className="mt-1 max-h-64 divide-y overflow-y-auto rounded-xl border bg-white">
          {shown.map((p) => {
            const other = p.cell && p.cell.cell_id !== cellId ? p.cell : null;
            const blocked = blockOtherCell && other;
            return (
              <button type="button" key={p.person_id} disabled={Boolean(blocked)} onClick={() => pick({ person_id: p.person_id, name: p.name })}
                className={`block min-h-12 w-full px-3 py-2 text-left text-[15px] ${blocked ? 'cursor-not-allowed bg-slate-50 text-slate-400' : 'active:bg-[#FBF6EA]'}`}>
                {p.name}{p.person_number ? <span className="text-xs text-slate-500"> · #{p.person_number}</span> : null}
                {other && <span className={`block text-xs ${blocked ? 'font-semibold text-[#b42324]' : 'text-[#8a5a00]'}`}>Pertenece a la célula «{other.name}»{other.leader_name ? ` de ${other.leader_name}` : ''}{blocked ? ' · no se puede agregar' : ''}</span>}
              </button>
            );
          })}
        </div>
      )}
      {q.trim().length >= 2 && !searching && !creating && shown.length === 0 && <p className="mt-1 px-1 text-sm text-slate-500">No encontré a nadie con «{q.trim()}».</p>}
      {groupId && q.trim().length >= 2 && !searching && !creating && (
        <button type="button" onClick={openCreate} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#C8A951] bg-[#FFFDF7] px-3 text-[15px] font-semibold text-[#7A5F22]" data-testid={testId ? `${testId}-new` : undefined}>
          <UserPlus className="h-4 w-4" />{shown.length ? 'No es ninguno: registrar persona nueva' : 'Registrar persona nueva'}
        </button>
      )}
      {creating && (
        <div className="mt-2 space-y-2 rounded-xl border border-[#E8D9A8] bg-[#FFFDF7] p-3">
          <p className="text-sm font-semibold text-[#101D36]">Persona nueva</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs font-semibold">Nombre<input value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} className={field} autoComplete="given-name" /></label>
            <label className="text-xs font-semibold">Apellido<input value={form.apellido} onChange={(e) => setForm({ ...form, apellido: e.target.value })} className={field} autoComplete="family-name" /></label>
          </div>
          <label className="block text-xs font-semibold">Teléfono (opcional)<input type="tel" inputMode="tel" value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} className={field} autoComplete="tel" /></label>
          {candidates && <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm">
            <p className="text-amber-900">Ya hay alguien parecido. Si es la misma persona, tócala:</p>
            {candidates.items.map((c) => <button type="button" key={c.person_id} onClick={() => pick({ person_id: c.person_id, name: [c.nombre, c.apellido].filter(Boolean).join(' ') })} className="block min-h-11 w-full rounded-lg border border-amber-200 bg-white px-3 text-left font-semibold text-[#101D36]">{c.nombre} {c.apellido}{c.person_number ? <span className="text-xs font-normal text-slate-500"> · #{c.person_number}</span> : null}</button>)}
            {candidates.canConfirm && <button type="button" disabled={busy} onClick={() => register(true)} className="min-h-11 w-full rounded-lg bg-amber-700 px-3 font-semibold text-white">No, es otra persona: registrarla</button>}
          </div>}
          <div className="flex gap-2">
            <button type="button" onClick={() => { setCreating(false); setCandidates(null); }} className="min-h-11 flex-1 rounded-xl border border-slate-300 bg-white font-semibold">Cancelar</button>
            {!candidates && <button type="button" disabled={busy} onClick={() => register(false)} className="inline-flex min-h-11 flex-[2] items-center justify-center gap-2 rounded-xl bg-[#101D36] font-semibold text-white disabled:opacity-60">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}Registrar y agregar</button>}
          </div>
        </div>
      )}
    </div>
  );
}
