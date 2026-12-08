import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Copy, KeyRound, Loader2, MessageCircle, Search, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

const fold = (text) => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Recuperar contraseña: la persona lo pide desde la pantalla de entrada y aquí
// coordinación genera un enlace de un solo uso (72 h) para enviarlo por WhatsApp.
export const PasswordResetPanel = ({ users = [] }) => {
  const { API, getAuthHeaders } = useAuth();
  const [requests, setRequests] = useState([]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);

  const load = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/api/core/access/password-requests`, getAuthHeaders());
      setRequests(response.data.items || []);
    } catch { setRequests([]); }
  }, [API, getAuthHeaders]);

  useEffect(() => { load(); }, [load]);

  const matches = useMemo(() => {
    const q = fold(query.trim());
    if (q.length < 2) return [];
    return users.filter((item) => fold(`${item.nombre || ''} ${item.email || ''}`).includes(q)).slice(0, 8);
  }, [query, users]);

  const issue = async (userId, name) => {
    setBusy(userId);
    try {
      const response = await axios.post(`${API}/api/core/access/password-reset/${userId}`, {}, getAuthHeaders());
      const link = `${window.location.origin}/aceptar-invitacion?token=${response.data.invitation_token}`;
      setResult({ link, name: response.data.name || name, email: response.data.email });
      await load();
    } catch (error) {
      toast.error(apiErrorMessage(error, 'No se pudo generar el enlace.'));
    } finally { setBusy(null); }
  };

  const dismiss = async (requestId) => {
    try {
      await axios.post(`${API}/api/core/access/password-requests/${requestId}/dismiss`, {}, getAuthHeaders());
      await load();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo descartar.')); }
  };

  const message = result ? `Hola ${result.name || ''}. Este es tu enlace para crear tu contraseña de la plataforma Ven y Ve (sirve una sola vez y dura 3 días):\n${result.link}\nTu usuario es: ${result.email || ''}` : '';
  const copy = () => { if (navigator.clipboard) navigator.clipboard.writeText(message); toast.success('Mensaje copiado'); };

  return <section className="mx-4 mt-6 border bg-white p-4 sm:mx-6 lg:mx-8" data-testid="password-reset-panel">
    <div className="flex items-start gap-3">
      <KeyRound className="mt-1 h-5 w-5 shrink-0 text-[#9A7A2F]" />
      <div>
        <h2 className="font-['Spectral'] text-xl font-semibold">Contraseñas olvidadas</h2>
        <p className="mt-1 text-xs text-slate-500">Genere un enlace y envíelo por WhatsApp. La persona lo abre, escribe su nueva contraseña y entra. Su cuenta se desbloquea si estaba bloqueada por intentos fallidos.</p>
      </div>
    </div>

    {requests.length > 0 && <div className="mt-4 space-y-2" data-testid="password-requests-list">
      <p className="text-xs font-bold uppercase text-red-700">Pidieron ayuda ({requests.length})</p>
      {requests.map((item) => <div key={item.request_id} className="flex flex-wrap items-center gap-2 rounded border border-red-200 bg-red-50 p-2 text-sm">
        <div className="min-w-0 flex-1"><b>{item.name}</b><small className="block text-slate-600">{item.email} · {item.created_at ? new Date(item.created_at).toLocaleString('es') : ''}</small></div>
        <Button size="sm" disabled={busy === item.user_id} onClick={() => issue(item.user_id, item.name)} data-testid={`password-request-issue-${item.request_id}`}>{busy === item.user_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}Enviar enlace</Button>
        <Button size="sm" variant="ghost" onClick={() => dismiss(item.request_id)} aria-label="Descartar"><X className="h-4 w-4" /></Button>
      </div>)}
    </div>}

    <div className="mt-4">
      <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar persona por nombre o correo" className="pl-9" data-testid="password-reset-search" /></div>
      {matches.length > 0 && <div className="mt-2 divide-y rounded border">{matches.map((item) => <div key={item.user_id} className="flex items-center gap-2 p-2 text-sm">
        <div className="min-w-0 flex-1"><b>{item.nombre || item.email}</b><small className="block truncate text-slate-500">{item.email}{item.is_active === false ? ' · inactiva' : ''}</small></div>
        <Button size="sm" variant="outline" disabled={busy === item.user_id} onClick={() => issue(item.user_id, item.nombre)} data-testid={`password-reset-issue-${item.user_id}`}>{busy === item.user_id ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}Nueva contraseña</Button>
      </div>)}</div>}
    </div>

    {result && <div className="mt-4 rounded border border-emerald-300 bg-emerald-50 p-3" data-testid="password-reset-result">
      <p className="text-sm font-semibold text-emerald-900">Enlace listo para {result.name || result.email}</p>
      <p className="mt-1 break-all rounded bg-white p-2 text-xs text-slate-700">{result.link}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button size="sm" asChild className="bg-[#128C7E] hover:bg-[#0e7266]"><a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer" data-testid="password-reset-whatsapp"><MessageCircle className="h-4 w-4" />Enviar por WhatsApp</a></Button>
        <Button size="sm" variant="outline" onClick={copy} data-testid="password-reset-copy"><Copy className="h-4 w-4" />Copiar mensaje</Button>
        <Button size="sm" variant="ghost" onClick={() => setResult(null)}>Cerrar</Button>
      </div>
      <p className="mt-2 text-[11px] text-slate-500">Si genera otro enlace, el anterior deja de funcionar.</p>
    </div>}
  </section>;
};
