import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, Clock, Loader2, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

// Eliminar una célula: la pastora la elimina de una vez; la coordinación general solo la pide
// y queda «por eliminar» hasta que la pastora apruebe. Nadie más ve este botón.
export function CellDeleteControl({ cellId, cellName, afterDeletePath = '/celulas/lista' }) {
  const { API, getAuthHeaders } = useAuth();
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(() => {
    axios.get(`${API}/api/cell-deletion/${cellId}`, getAuthHeaders()).then((r) => setState(r.data)).catch(() => setState(null));
  }, [API, getAuthHeaders, cellId]);
  useEffect(() => { load(); }, [load]);

  if (!state || state.deleted || !(state.can_delete || state.can_request)) return null;

  const send = async () => {
    if (reason.trim().length < 3) { toast.error('Escribe por qué se elimina'); return; }
    setBusy('delete');
    try {
      const r = await axios.post(`${API}/api/cell-deletion/${cellId}`, { reason: reason.trim() }, getAuthHeaders());
      toast.success(r.data.message);
      if (r.data.status === 'deleted') navigate(afterDeletePath); else { setOpen(false); load(); }
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo')); } finally { setBusy(''); }
  };
  const decide = async (approve) => {
    setBusy(approve ? 'yes' : 'no');
    try {
      const r = await axios.post(`${API}/api/cell-deletion/${cellId}/decision`, { approve }, getAuthHeaders());
      toast.success(r.data.message);
      if (r.data.status === 'deleted') navigate(afterDeletePath); else load();
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo')); } finally { setBusy(''); }
  };

  const req = state.request;
  if (!req && !open) {
    // Cerrado: solo un botón pequeño a la derecha, visible arriba sin tener que bajar.
    return (
      <div className="flex justify-end" data-testid="cell-delete-control">
        <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-red-300 bg-white px-3 text-sm font-semibold text-[#b42324]" data-testid="cell-delete-open">
          <Trash2 className="h-4 w-4" />{state.can_delete ? 'Eliminar célula' : 'Pedir eliminar esta célula'}
        </button>
      </div>
    );
  }
  return (
    <section className="rounded-2xl border border-red-200 bg-white p-4" data-testid="cell-delete-control">
      {req && (
        <div className="mb-3 rounded-xl bg-[#fff6dd] p-3 text-sm text-[#5c3d00]">
          <p className="flex items-center gap-1.5 font-bold"><Clock className="h-4 w-4" />Por eliminar: lo pidió {req.by_name || 'la coordinación'}</p>
          <p className="mt-1">Motivo: {req.reason}</p>
          {state.can_decide ? (
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" disabled={Boolean(busy)} onClick={() => decide(true)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#b42324] px-3 font-semibold text-white">{busy === 'yes' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}Sí, eliminarla</button>
              <button type="button" disabled={Boolean(busy)} onClick={() => decide(false)} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 px-3 font-semibold">{busy === 'no' ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}No, que se quede</button>
            </div>
          ) : <p className="mt-1 text-xs">Esperando la aprobación de la pastora.</p>}
        </div>
      )}
      {!req && open && (
        <div className="space-y-2">
          <div className="flex items-start justify-between gap-2">
            <p className="font-bold text-[#101D36]">{state.can_delete ? `¿Eliminar «${cellName || 'esta célula'}»?` : `Pedir a la pastora eliminar «${cellName || 'esta célula'}»`}</p>
            <button type="button" onClick={() => setOpen(false)} className="flex h-9 w-9 items-center justify-center rounded-lg border" aria-label="Cancelar"><X className="h-4 w-4" /></button>
          </div>
          <p className="text-sm text-slate-600">{state.can_delete
            ? 'Desaparece de las listas, del árbol y de Mi iglesia. Sus integrantes quedan libres para entrar a otra célula. El historial se guarda.'
            : 'La célula queda «por eliminar» y le llega un aviso a la pastora. Solo se elimina cuando ella lo apruebe.'}</p>
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="¿Por qué se elimina? (obligatorio)" className="w-full rounded-xl border border-slate-300 p-2 text-[15px]" />
          <button type="button" disabled={Boolean(busy)} onClick={send} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-[#b42324] px-4 font-semibold text-white" data-testid="cell-delete-confirm">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}{state.can_delete ? 'Eliminar' : 'Enviar a la pastora'}
          </button>
        </div>
      )}
    </section>
  );
}
