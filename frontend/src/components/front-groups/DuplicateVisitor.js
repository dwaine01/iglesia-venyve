import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Copy } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

/** «Es un registro repetido»: solo la pastora (directo) y Josué (lo pide; la pastora confirma). */
export function DuplicateVisitorButton({ registrationId, serviceDate, name, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const [role, setRole] = useState(null);
  const [open, setOpen] = useState(false);
  const [others, setOthers] = useState([]);
  useEffect(() => { axios.get(`${API}/api/visitors/duplicates/permission`, getAuthHeaders()).then((r) => setRole(r.data.role)).catch(() => setRole(null)); }, [API, getAuthHeaders]);
  useEffect(() => {
    if (!open || !serviceDate) return;
    axios.get(`${API}/api/front-group-health/by-day`, { ...getAuthHeaders(), params: { date_from: serviceDate, date_to: serviceDate } })
      .then((r) => setOthers((r.data.items || []).filter((v) => v.registration_id !== registrationId))).catch(() => setOthers([]));
  }, [API, getAuthHeaders, open, serviceDate, registrationId]);
  if (!role) return null;
  const send = async (keep) => {
    try {
      const { data } = await axios.post(`${API}/api/visitors/registrations/${registrationId}/duplicate`, { keep_registration_id: keep.registration_id }, getAuthHeaders());
      toast.success(data.done ? 'Registro repetido quitado' : 'Enviado a la pastora para que lo confirme');
      setOpen(false); onDone?.(data);
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo')); }
  };
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-2 inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-700"><Copy className="h-4 w-4" />Es un registro repetido</button>;
  return <div className="mt-2 space-y-2 rounded-xl border border-slate-300 bg-[#F8F6F0] p-3">
    <p className="text-sm text-slate-700">Escoge el registro de <b>{name}</b> que se <b>queda</b>. Este se quita de las listas (no se borra: queda anotado).{role === 'request' ? ' La pastora lo tiene que confirmar.' : ''}</p>
    <ul className="max-h-64 divide-y overflow-y-auto rounded-lg border bg-white">{others.map((v) => <li key={v.registration_id}><button type="button" onClick={() => send(v)} className="flex min-h-11 w-full items-center justify-between px-3 text-left text-[15px]"><span>{v.name}</span><span className="text-xs text-slate-500">{v.mentor_name || 'sin mentor'}</span></button></li>)}
      {!others.length && <li className="p-3 text-sm text-slate-500">No hay otras visitas ese día.</li>}</ul>
    <button type="button" onClick={() => setOpen(false)} className="min-h-10 w-full rounded-lg border bg-white text-sm font-semibold">Cerrar</button>
  </div>;
}

/** Solicitudes de Josué que esperan la confirmación de la pastora. */
export function DuplicateRequests({ onChanged }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const load = useCallback(() => axios.get(`${API}/api/visitors/duplicate-requests`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData(null)), [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  if (!data?.items?.length) return null;
  const decide = async (r, confirm) => {
    try { await axios.post(`${API}/api/visitors/duplicate-requests/${r.request_id}`, { confirm }, getAuthHeaders()); toast.success(confirm ? 'Confirmado: se quitó el repetido' : 'Rechazado'); load(); onChanged?.(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo')); }
  };
  return <div className="space-y-2 rounded-2xl border-2 border-amber-300 bg-amber-50 p-3">
    <p className="font-semibold text-amber-900">Registros repetidos por confirmar</p>
    {data.items.map((r) => <div key={r.request_id} className="rounded-xl bg-white p-3 text-sm">
      <p><b>{r.name}</b> está dos veces. {r.requested_by_name || 'Josué'} pide quitar uno y dejar el otro.</p>
      {data.can_confirm ? <div className="mt-2 flex gap-2"><button type="button" onClick={() => decide(r, true)} className="min-h-10 flex-1 rounded-lg bg-[#067a19] font-semibold text-white">Confirmar</button><button type="button" onClick={() => decide(r, false)} className="min-h-10 flex-1 rounded-lg border font-semibold">No</button></div>
        : <p className="mt-1 text-xs text-amber-800">Esperando que la pastora lo confirme.</p>}
    </div>)}
  </div>;
}
