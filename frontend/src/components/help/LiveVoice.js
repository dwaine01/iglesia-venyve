import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Loader2, Mic, MicOff, PhoneOff, Search, Sparkles, UserX, X } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';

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
export function LiveVoiceProvider({ screen, children }) {
  const { API, getAuthHeaders } = useAuth();
  const status = useLiveVoiceStatus();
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
    try { output = (await axios.post(`${API}/api/voice-live/tool`, { name: item.name, arguments: item.arguments }, getAuthHeaders())).data.output; }
    catch (e) { output = { error: e.response?.data?.detail || 'No pude consultar ese dato.' }; }
    if (dc.readyState !== 'open') return;
    dc.send(JSON.stringify({ type: 'conversation.item.create', item: { type: 'function_call_output', call_id: item.call_id, output: JSON.stringify(output) } }));
    dc.send(JSON.stringify({ type: 'response.create' }));
  }, [API, getAuthHeaders]);

  const start = useCallback(async () => {
    if (ref.current.pc) return;
    setNotice(null);
    setState('connecting');
    try {
      const { data } = await axios.post(`${API}/api/voice-live/session`, {}, getAuthHeaders());
      const pc = new window.RTCPeerConnection();
      const audio = document.createElement('audio');
      audio.autoplay = true; audio.playsInline = true;
      pc.ontrack = (e) => { audio.srcObject = e.streams[0]; };
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => pc.addTrack(t, stream));
      const dc = pc.createDataChannel('oai-events');
      ref.current = { pc, dc, stream, audio, done: new Set() };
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
      if (!res.ok) throw new Error('sdp');
      await pc.setRemoteDescription({ type: 'answer', sdp: await res.text() });
      ref.current.timer = setTimeout(() => hangUp(`La llamada se cerró a los ${data.max_minutes} minutos para cuidar el gasto. Puedes empezar otra.`), (data.max_minutes || 10) * 60 * 1000);
    } catch (e) {
      const detail = e.response?.data?.detail;
      const mic = e.name === 'NotAllowedError' || e.name === 'NotReadableError';
      hangUp(detail || (mic ? 'No pude usar el micrófono. Revisa el permiso del micrófono o termina cualquier llamada que lo esté usando.' : 'No se pudo conectar la voz en vivo. Intenta otra vez.'));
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

/* Botón flotante en todas las pantallas: la llamada sigue mientras se navega. */
export function LiveVoiceFloating() {
  const v = useLiveVoice();
  if (!v?.available) return null;
  return <div className="fixed bottom-6 left-4 z-40 max-lg:bottom-[calc(5.5rem+env(safe-area-inset-bottom))] lg:left-[calc(16rem+1rem)]" data-print-hide data-testid="live-voice-floating">
    {v.notice && !v.state && <div className="mb-2 max-w-xs rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 shadow" role="status">{v.notice}<button type="button" onClick={() => v.setNotice(null)} className="ml-2 font-semibold">OK</button></div>}
    {v.state ? <div className="rounded-2xl bg-white/95 p-1.5 shadow-xl backdrop-blur"><CallBar compact /></div>
      : <button type="button" onClick={v.start} className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-[#101D36] to-[#24365c] text-[#E9C77B] shadow-lg transition-transform hover:scale-105" aria-label="Hablar en vivo con el asistente" title="Hablar en vivo con el asistente"><Sparkles className="h-6 w-6" /></button>}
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
