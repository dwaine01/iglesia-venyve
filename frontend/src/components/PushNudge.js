import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { BellRing, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { enablePush, pushSupported } from '../lib/pushNotifications';

/* Barra arriba en todas las pantallas hasta que la persona active los avisos en su celular.
 * En iPhone, si no agregó la app a la pantalla de inicio, le explica que primero tiene que hacerlo. */
export default function PushNudge() {
  const { API, getAuthHeaders } = useAuth();
  const [state, setState] = useState(null); // null | 'ask' | 'ios-install'
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let hiddenUntil = 0;
    try { hiddenUntil = Number(sessionStorage.getItem('venyve.pushNudge.hidden') || 0); } catch { /* sin storage */ }
    if (Date.now() < hiddenUntil) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone;
    if (ios && !standalone) { setState('ios-install'); return; }
    if (!pushSupported() || Notification.permission === 'granted' || Notification.permission === 'denied') return;
    axios.get(`${API}/api/notifications/push/config`, getAuthHeaders()).then((r) => { if (r.data.enabled) setState('ask'); }).catch(() => {});
  }, [API, getAuthHeaders]);
  if (!state) return null;
  const hide = () => { try { sessionStorage.setItem('venyve.pushNudge.hidden', String(Date.now() + 4 * 3600 * 1000)); } catch { /* */ } setState(null); };
  const enable = async () => {
    setBusy(true);
    try {
      const cfg = (await axios.get(`${API}/api/notifications/push/config`, getAuthHeaders())).data;
      await enablePush(cfg.public_key, (sub) => axios.post(`${API}/api/notifications/push/subscribe`, sub, getAuthHeaders()));
      toast.success('¡Listo! Te van a llegar los avisos a este celular');
      setState(null);
    } catch (e) { toast.error(e.message || 'No se pudieron activar los avisos'); } finally { setBusy(false); }
  };
  return <div className="flex items-center gap-2 bg-[#b42324] px-3 py-2 text-sm text-white" data-print-hide data-testid="push-nudge">
    <BellRing className="h-5 w-5 shrink-0 animate-pulse" />
    <span className="min-w-0 flex-1">{state === 'ios-install'
      ? <>Para recibir avisos en el iPhone: toca <b>Compartir</b> y luego <b>«Agregar a pantalla de inicio»</b>, y abre la app desde ese ícono.</>
      : <>Activa los avisos para que no se te pase nada pendiente.</>}</span>
    {state === 'ask' && <button type="button" disabled={busy} onClick={enable} className="min-h-10 shrink-0 rounded-lg bg-white px-3 font-bold text-[#b42324]">Activar</button>}
    <button type="button" onClick={hide} className="grid h-10 w-10 shrink-0 place-items-center" aria-label="Ahora no"><X className="h-4 w-4" /></button>
  </div>;
}
