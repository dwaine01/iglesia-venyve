import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { BadgeCheck, Loader2, Plus, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { isGeneralCoordinator, isPastoralAuthority } from '../lib/accessControl';

/** «Funciones y liderazgos» en la ficha: la pastora o la coordinadora dice qué hace la persona
 * (líder de Ujieres, supervisor de una Puerta…). Al guardar, a esa persona se le abre lo suyo y le llega un aviso. */
export function PersonFunctionsCard({ personId, personName }) {
  const { API, getAuthHeaders, user } = useAuth();
  const allowed = isPastoralAuthority(user) || isGeneralCoordinator(user);
  const [data, setData] = useState(null);
  const [form, setForm] = useState(null); // { kind, target_id, role }
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    if (!allowed) return;
    axios.get(`${API}/api/person-functions/${personId}`, getAuthHeaders()).then((res) => setData(res.data)).catch(() => setData(null));
  }, [API, getAuthHeaders, personId, allowed]);
  useEffect(() => { load(); }, [load]);
  if (!allowed || !data) return null;

  const options = data.options;
  const targets = form?.kind === 'door' ? options.doors : options.ministries;
  const roles = form?.kind === 'door' ? options.door_roles : options.ministry_roles;
  const save = async () => {
    setBusy(true);
    try {
      const res = await axios.post(`${API}/api/person-functions/${personId}`, form, getAuthHeaders());
      toast.success(`${personName || 'La persona'} ahora es ${res.data.label}. Le llegó un aviso.`); setForm(null); load();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar la función')); } finally { setBusy(false); }
  };
  const remove = async (item) => {
    if (!window.confirm(`¿Quitar «${item.label}»? Queda en el historial.`)) return;
    try { await axios.post(`${API}/api/person-functions/${personId}/remove`, { kind: item.kind, id: item.id }, getAuthHeaders()); toast.success('Función quitada'); load(); }
    catch (error) { toast.error(apiErrorMessage(error, 'No se pudo quitar')); }
  };
  const select = 'min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';

  return (
    <section className="space-y-3 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="person-functions">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-[#101D36]"><BadgeCheck className="h-5 w-5 text-[#9A7A2F]" />Funciones y liderazgos</h2>
        {!form && <button type="button" onClick={() => setForm({ kind: 'ministry', target_id: '', role: 'leader' })} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#101D36] px-3 text-sm font-semibold text-white" data-testid="person-functions-add"><Plus className="h-4 w-4" />Agregar función</button>}
      </div>
      {data.items.length === 0 ? <p className="text-sm text-slate-500">Todavía no tiene funciones asignadas.</p> : (
        <ul className="flex flex-wrap gap-2">{data.items.map((item) => (
          <li key={`${item.kind}-${item.id}`} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm ${item.lead ? 'border-[#C8A951] bg-[#FBF5E6] font-semibold text-[#6b5216]' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
            {item.label}<button type="button" onClick={() => remove(item)} aria-label={`Quitar ${item.label}`} className="ml-1 text-slate-400 hover:text-red-600"><X className="h-4 w-4" /></button>
          </li>))}</ul>
      )}
      {form && (
        <div className="space-y-2 rounded-xl border bg-[#F8F6F0] p-3">
          <div className="grid gap-2 sm:grid-cols-3">
            <select value={form.kind} onChange={(e) => setForm({ kind: e.target.value, target_id: '', role: e.target.value === 'door' ? 'door_leader' : 'leader' })} className={select} aria-label="Tipo">
              <option value="ministry">Ministerio</option><option value="door">Puerta</option>
            </select>
            <select value={form.target_id} onChange={(e) => setForm({ ...form, target_id: e.target.value })} className={select} aria-label={form.kind === 'door' ? 'Puerta' : 'Ministerio'}>
              <option value="">{form.kind === 'door' ? 'Escoge la Puerta' : 'Escoge el ministerio'}</option>
              {targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={select} aria-label="Función">
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div className="flex gap-2">
            <button type="button" disabled={!form.target_id || busy} onClick={save} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#101D36] px-4 text-sm font-semibold text-white disabled:opacity-40" data-testid="person-functions-save">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar y avisarle</button>
            <button type="button" onClick={() => setForm(null)} className="min-h-11 rounded-lg border px-4 text-sm">Cancelar</button>
          </div>
        </div>
      )}
    </section>
  );
}
