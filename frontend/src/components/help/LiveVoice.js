import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Loader2, Mic, MicOff, PhoneOff, Search, Sparkles, UserX, X } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { useRadio } from '../../context/RadioContext';

/* Voz en vivo: el teléfono conversa directo con el servicio de voz (WebRTC) con una clave temporal
 * que da nuestro servidor. Cuando el asistente necesita un dato, lo pide a /api/voice-live/tool,
 * que responde con los permisos de quien habla. Solo lee; no cambia nada. */
export function useLiveVoiceStatus() {
  const { API, getAuthHeaders } = useAuth();
  const [status, setStatus] = useState(null);
  useEffect(() => { axios.get(`${API}/api/voice-live/status`, getAuthHeaders()).then((r) => setStatus(r.data)).catch(() => setStatus(null)); }, [API, getAuthHeaders]);
  return status;
}

const LABEL = { connecting: 'Conectando…', listening: 'Te escucho', thinking: 'Consultando…', speaking: 'Hablando… (puedes interrumpir)' };
const LiveVoiceContext = createContext(null);
export const useLiveVoice = () => useContext(LiveVoiceContext);

/* Va en AppLayout: la llamada sigue viva mientras la persona navega, y el asistente sabe en qué pantalla está. */
/* Lo que se ve en pantalla AHORA (títulos, botones, pestañas, campos), para que el asistente guíe
 * sin preguntar «¿qué ves?». Solo textos de la interfaz visibles; nunca lo escrito en los campos. */
function visible(el) {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const st = window.getComputedStyle(el);
  return st.visibility !== 'hidden' && st.display !== 'none' && Number(st.opacity) > 0.05;
}
const clean = (t) => (t || '').replace(/\s+/g, ' ').trim().slice(0, 90);
function readScreen() {
  const vh = window.innerHeight;
  const out = { titulos: [], botones: [], pestanas: [], campos: [], mas_abajo: [], barra_de_abajo: [], arriba: [] };
  const seen = new Set();
  const skip = (el) => el.closest('[data-testid="live-voice-floating"]');
  const where = (el) => { const r = el.getBoundingClientRect(); return r.top > vh ? 'abajo' : r.bottom < 0 ? 'arriba' : 'visible'; };
  document.querySelectorAll('h1, h2, h3').forEach((el) => { if (skip(el) || !visible(el)) return; const t = clean(el.innerText); if (t && !seen.has(`h${t}`)) { seen.add(`h${t}`); out.titulos.push(where(el) === 'visible' ? t : `${t} (hay que bajar)`); } });
  document.querySelectorAll('button, a[href], [role="tab"], [role="button"], summary').forEach((el) => {
    if (skip(el) || !visible(el)) return;
    const t = clean(el.innerText || el.getAttribute('aria-label') || el.getAttribute('title'));
    if (!t || t.length < 2 || seen.has(`b${t}`)) return;
    seen.add(`b${t}`);
    if (el.closest('[data-testid="mobile-bottom-nav"]')) { out.barra_de_abajo.push(t); return; }
    if (el.closest('header')) { out.arriba.push(t); return; }
    if (el.getAttribute('role') === 'tab') { out.pestanas.push(t); return; }
    const w = where(el);
    if (w === 'visible') out.botones.push(t); else out.mas_abajo.push(w === 'abajo' ? t : `${t} (arriba)`);
  });
  document.querySelectorAll('input, select, textarea').forEach((el) => {
    if (skip(el) || !visible(el) || el.type === 'hidden' || el.type === 'password') return;
    const label = clean((el.id && document.querySelector(`label[for="${el.id}"]`)?.innerText) || el.closest('label')?.innerText || el.getAttribute('aria-label') || el.placeholder);
    if (label && !seen.has(`c${label}`)) { seen.add(`c${label}`); out.campos.push(label); }
  });
  const menuOpen = document.querySelector('[data-testid="mobile-navigation-sheet"]');
  return { pantalla: document.title.split('|').pop().trim(), menu_lateral_abierto: Boolean(menuOpen),
    titulos: out.titulos.slice(0, 15), botones_visibles: out.botones.slice(0, 45), pestanas: out.pestanas.slice(0, 12), campos: out.campos.slice(0, 20),
    botones_mas_abajo: out.mas_abajo.slice(0, 30), barra_de_abajo: out.barra_de_abajo, barra_de_arriba: out.arriba.slice(0, 10) };
}

export function LiveVoiceProvider({ screen, menu, children }) {
  const menuRef = useRef(menu);
  menuRef.current = menu;
  const { API, getAuthHeaders } = useAuth();
  const status = useLiveVoiceStatus();
  const radio = useRadio();
  const radioRef = useRef(radio);
  radioRef.current = radio;
  const [state, setState] = useState(null); // null | connecting | listening | thinking | speaking
  const [muted, setMuted] = useState(false);
  const [notice, setNotice] = useState(null);
  const ref = useRef({});
  const screenRef = useRef(screen);
  screenRef.current = screen;

  const hangUp = useCallback((msg) => {
    const s = ref.current;
    clearTimeout(s.timer);
    try { s.dc?.close(); } catch { /* ya cerrado */ }
    try { s.pc?.close(); } catch { /* ya cerrado */ }
    s.stream?.getTracks().forEach((t) => t.stop());
    if (s.audio) s.audio.srcObject = null;
    ref.current = {};
    setState(null); setMuted(false);
    setNotice(msg || null);
    if (s.radioPaused) setTimeout(() => { try { radioRef.current?.resumeMic?.(); } catch { /* sin radio */ } }, 500);
  }, []);

  useEffect(() => () => hangUp(), [hangUp]);

  const tellScreen = useCallback((dc) => {
    const sc = screenRef.current;
    if (!sc || dc?.readyState !== 'open') return;
    dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'message', role: 'system', content: [{ type: 'input_text', text: `Aviso automático (no lo menciones ni respondas a esto): la persona ahora está en la pantalla «${sc.title}» (dirección ${sc.path}).` }] } }));
  }, []);

  useEffect(() => { if (ref.current.dc) tellScreen(ref.current.dc); }, [screen?.path, tellScreen]);

  const runTool = useCallback(async (dc, item) => {
    if (!item?.call_id || ref.current.done?.has(item.call_id)) return;
    ref.current.done?.add(item.call_id);
    setState('thinking');
    let output;
    if (item.name === 'ver_pantalla') {
      try { output = readScreen(); } catch { output = { error: 'No pude leer la pantalla.' }; }
    } else if (item.name === 'menu_de_la_app') {
      output = { como_se_abre: 'En el celular: barra de abajo (sus botones) y el botón «Más» abre el menú completo. En computadora: el menú está a la izquierda.', menu: menuRef.current || [] };
    } else {
      try { output = (await axios.post(`${API}/api/voice-live/tool`, { name: item.name, arguments: item.arguments }, getAuthHeaders())).data.output; }
      catch (e) { output = { error: e.response?.data?.detail || 'No pude consultar ese dato.' }; }
    }
    if (dc.readyState !== 'open') return;
    dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify(output) } }));
    dc.send(JSON.stringify({ type: 'response.create' }));
  }, [API, getAuthHeaders]);

  const start = useCallback(async () => {
    if (ref.current.pc) return;
    setNotice(null);
    setState('connecting');
    let step = 'mic';
    let stream;
    // Si el radio tiene el micrófono abierto, lo suelta durante la llamada (en iPhone no se comparte).
    try { radioRef.current?.releaseMic?.(); ref.current.radioPaused = true; } catch { /* sin radio */ }
    await new Promise((ok) => setTimeout(ok, 350)); // el teléfono termina de soltarlo
    // iPhone: si la sesión de audio quedó en «solo reproducir» (la deja así el radio), pedir el micrófono
    // falla con InvalidStateError. Se pone en «reproducir y grabar» antes de pedirlo.
    try { if (navigator.audioSession) navigator.audioSession.type = 'play-and-record'; } catch { /* navegador sin audioSession */ }
    try {
      // Primero el micrófono (si está ocupado por una llamada, no gastamos una sesión).
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
      step = 'session';
      const { data } = await axios.post(`${API}/api/voice-live/session`, {}, getAuthHeaders());
      step = 'connect';
      const pc = new window.RTCPeerConnection();
      const audio = document.createElement('audio');
      audio.autoplay = true; audio.playsInline = true;
      pc.ontrack = (e) => { audio.srcObject = e.streams[0]; };
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const dc = pc.createDataChannel('oai-events');
      ref.current = { pc, dc, stream, audio, done: new Set(), radioPaused: true };
      dc.onopen = () => { setState('listening'); tellScreen(dc); };
      dc.onmessage = (msg) => {
        let ev; try { ev = JSON.parse(msg.data); } catch { return; }
        if (ev.type === 'response.function_call_arguments.done') runTool(dc, ev);
        else if (ev.type === 'response.done') (ev.response?.output || []).filter((o) => o.type === 'function_call').forEach((o) => runTool(dc, o));
        else if (ev.type === 'input_audio_buffer.speech_started') setState('listening');
        else if (ev.type === 'output_audio_buffer.started' || ev.type === 'response.output_audio.delta') setState('speaking');
        else if (ev.type === 'output_audio_buffer.stopped') setState('listening');
        else if (ev.type === 'error' && ev.error?.message) setNotice(`El servicio de voz dijo: ${ev.error.message}`);
      };
      pc.onconnectionstatechange = () => { if (['failed', 'disconnected'].includes(pc.connectionState)) hangUp('Se cortó la conexión. Toca el botón del asistente otra vez.'); };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      const res = await fetch('https://api.openai.com/v1/realtime/calls', { method: 'POST', body: offer.sdp, headers: { Authorization: `Bearer ${data.client_secret}`, 'Content-Type': 'application/sdp' } });
      if (!res.ok) { const t = await res.text().catch(() => ''); throw new Error(`sdp ${res.status} ${t.slice(0, 160)}`); }
      await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
      ref.current.timer = setTimeout(() => hangUp(`La llamada se cerró a los ${data.max_minutes} minutos para cuidar el gasto. Puedes empezar otra.`), (data.max_minutes || 10) * 60 * 1000);
    } catch (e) {
      if (!ref.current.stream) stream?.getTracks().forEach((t) => t.stop());
      const detail = e.response?.data?.detail;
      if (detail) hangUp(detail);
      else if (step === 'mic') hangUp(e.name === 'NotAllowedError' ? 'El micrófono no tiene permiso. Actívalo en los ajustes del navegador o del teléfono para esta página.' : `El micrófono no respondió (${e.name || 'error'}). Termina cualquier llamada (teléfono, WhatsApp o Claude), espera unos segundos y toca el botón otra vez.`);
      else hangUp(`No se pudo conectar la voz en vivo (${step === 'session' ? 'servidor' : 'conexión de voz'}: ${String(e.message || e.name || 'error').slice(0, 140)}). Intenta otra vez.`);
    }
  }, [API, getAuthHeaders, hangUp, runTool, tellScreen]);

  const toggleMute = useCallback(() => {
    setMuted((m) => { ref.current.stream?.getAudioTracks().forEach((t) => { t.enabled = m; }); return !m; });
  }, []);

  const available = Boolean(status?.configured && status?.allowed && typeof window !== 'undefined' && window.RTCPeerConnection);
  const value = { status, available, state, muted, notice, setNotice, start, hangUp, toggleMute };
  return <LiveVoiceContext.Provider value={value}>{children}</LiveVoiceContext.Provider>;
}

function CallBar({ compact = false }) {
  const v = useLiveVoice();
  return <div className="flex items-center gap-2" data-testid="live-voice-active">
    <div className={`flex min-h-12 items-center gap-2 rounded-xl bg-[#101D36] px-3 text-sm font-semibold text-white ${compact ? '' : 'flex-1'}`}>
      {v.state === 'connecting' || v.state === 'thinking' ? <Loader2 className="h-5 w-5 animate-spin text-[#E9C77B]" /> : <span className={`h-3 w-3 rounded-full ${v.state === 'speaking' ? 'animate-pulse bg-[#E9C77B]' : 'bg-[#0aac23]'}`} />}
      {v.muted ? 'Micrófono apagado' : LABEL[v.state]}
    </div>
    <button type="button" onClick={v.toggleMute} disabled={v.state === 'connecting'} className="flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-300 bg-white text-[#101D36]" aria-label={v.muted ? 'Encender micrófono' : 'Apagar micrófono'}>{v.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>
    <button type="button" onClick={() => v.hangUp()} className="flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-[#b42324] text-white" aria-label="Colgar" data-testid="live-voice-stop"><PhoneOff className="h-5 w-5" /></button>
  </div>;
}

/* Botón grande dentro de Ayuda. */
export function LiveVoiceButton() {
  const v = useLiveVoice();
  if (!v?.available) return null;
  if (v.state) return <CallBar />;
  return <button type="button" onClick={v.start} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#101D36] to-[#24365c] font-semibold text-white shadow" data-testid="live-voice-start">
    <Sparkles className="h-5 w-5 text-[#E9C77B]" />Hablar en vivo con el asistente
  </button>;
}

/* Botón flotante en todas las pantallas: pequeño y medio transparente para no tapar nada;
 * durante la llamada es una píldora chiquita (estado, micrófono y colgar). */
export function LiveVoiceFloating() {
  const v = useLiveVoice();
  if (!v?.available) return null;
  const busy = v.state === 'connecting' || v.state === 'thinking';
  return <div className="pointer-events-none fixed bottom-4 left-3 z-30 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:left-[calc(16rem+0.75rem)]" data-print-hide data-testid="live-voice-floating">
    {v.notice && !v.state && <div className="pointer-events-auto mb-2 max-w-[16rem] rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow" role="status">{v.notice}<button type="button" onClick={() => v.setNotice(null)} className="ml-2 font-semibold">OK</button></div>}
    {v.state ? <div className="pointer-events-auto flex items-center gap-1 rounded-full bg-[#101D36]/90 p-1 pl-2.5 text-white shadow-lg backdrop-blur" data-testid="live-voice-active">
      {busy ? <Loader2 className="h-4 w-4 animate-spin text-[#E9C77B]" /> : <span className={`h-2.5 w-2.5 rounded-full ${v.state === 'speaking' ? 'animate-pulse bg-[#E9C77B]' : 'bg-[#0aac23]'}`} />}
      <span className="px-1 text-xs font-semibold">{v.muted ? 'Mic apagado' : v.state === 'speaking' ? 'Hablando' : busy ? 'Un momento' : 'Te escucho'}</span>
      <button type="button" onClick={v.toggleMute} disabled={v.state === 'connecting'} className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/15" aria-label={v.muted ? 'Encender micrófono' : 'Apagar micrófono'}>{v.muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}</button>
      <button type="button" onClick={() => v.hangUp()} className="flex h-9 w-9 items-center justify-center rounded-full bg-[#b42324]" aria-label="Colgar" data-testid="live-voice-stop"><PhoneOff className="h-4 w-4" /></button>
    </div>
      : <button type="button" onClick={v.start} className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#101D36] text-[#E9C77B] opacity-60 shadow-md transition hover:opacity-100 focus:opacity-100 active:opacity-100" aria-label="Hablar en vivo con el asistente" title="Hablar en vivo con el asistente"><Sparkles className="h-5 w-5" /></button>}
  </div>;
}

/* La pastora o la coordinación: a quién se le quitó la voz en vivo (al principio la tiene todo el mundo). */
export function LiveVoiceAccess() {
  const { API, getAuthHeaders } = useAuth();
  const [blocked, setBlocked] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState([]);
  useEffect(() => { axios.get(`${API}/api/voice-live/access`, getAuthHeaders()).then((r) => setBlocked(r.data.blocked)).catch(() => setBlocked(null)); }, [API, getAuthHeaders]);
  useEffect(() => {
    if (q.trim().length < 2) { setFound([]); return undefined; }
    const t = setTimeout(() => axios.get(`${API}/api/cap-forms/options/persons`, { ...getAuthHeaders(), params: { q } }).then((r) => setFound(r.data.items || [])).catch(() => setFound([])), 300);
    return () => clearTimeout(t);
  }, [q, API, getAuthHeaders]);
  const set = (person_id, isBlocked) => axios.put(`${API}/api/voice-live/access`, { person_id, blocked: isBlocked }, getAuthHeaders()).then((r) => { setBlocked(r.data.blocked); setQ(''); });
  if (!blocked) return null;
  return <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4" data-testid="live-voice-access">
    <h2 className="font-semibold text-[#101D36]">Quién usa la voz en vivo</h2>
    <p className="text-xs text-slate-500">Por ahora la tiene todo el mundo. Aquí se la quitas a quien quieras (y se la puedes devolver).</p>
    {blocked.length > 0 && <ul className="mt-2 space-y-1.5">{blocked.map((p) => <li key={p.person_id} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-sm"><span className="flex items-center gap-2"><UserX className="h-4 w-4 text-[#b42324]" />{p.name}</span><button type="button" onClick={() => set(p.person_id, false)} className="min-h-9 rounded-lg px-2 font-semibold text-[#067a19]">Devolver</button></li>)}</ul>}
    <div className="relative mt-3">
      <Search className="absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Quitársela a… (escribe el nombre)" className="min-h-11 w-full rounded-xl border border-slate-300 pl-9 pr-9 text-base outline-none focus:border-[#C8A951]" />
      {q && <button type="button" onClick={() => setQ('')} className="absolute right-2 top-2.5 text-slate-400" aria-label="Borrar"><X className="h-5 w-5" /></button>}
    </div>
    {found.length > 0 && <ul className="mt-1 divide-y rounded-xl border">{found.filter((p) => !blocked.some((b) => b.person_id === p.person_id)).map((p) => <li key={p.person_id} className="flex items-center justify-between px-3 py-2 text-sm"><span>{p.name}</span><button type="button" onClick={() => set(p.person_id, true)} className="min-h-9 rounded-lg px-2 font-semibold text-[#b42324]">Quitar</button></li>)}</ul>}
  </section>;
}
