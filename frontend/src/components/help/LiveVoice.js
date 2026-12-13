import React, { useCallback, useEffect, useRef, useState } from 'react';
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

const LABEL = { connecting: 'Conectando…', listening: 'Te escucho. Habla cuando quieras.', thinking: 'Consultando la plataforma…', speaking: 'Hablando… (puedes interrumpir)' };

export function LiveVoiceButton({ status, onNotice }) {
  const { API, getAuthHeaders } = useAuth();
  const [state, setState] = useState(null); // null | connecting | listening | thinking | speaking
  const [muted, setMuted] = useState(false);
  const ref = useRef({});

  const hangUp = useCallback((notice) => {
    const s = ref.current;
    clearTimeout(s.timer);
    try { s.dc?.close(); } catch { /* ya cerrado */ }
    try { s.pc?.close(); } catch { /* ya cerrado */ }
    s.stream?.getTracks().forEach((t) => t.stop());
    if (s.audio) s.audio.srcObject = null;
    ref.current = {};
    setState(null); setMuted(false);
    if (notice) onNotice?.(notice);
  }, [onNotice]);

  useEffect(() => () => hangUp(), [hangUp]);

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

  const start = async () => {
    onNotice?.(null);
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
      dc.onopen = () => setState('listening');
      dc.onmessage = (msg) => {
        let ev; try { ev = JSON.parse(msg.data); } catch { return; }
        if (ev.type === 'response.function_call_arguments.done') runTool(dc, ev);
        else if (ev.type === 'response.done') (ev.response?.output || []).filter((o) => o.type === 'function_call').forEach((o) => runTool(dc, o));
        else if (ev.type === 'input_audio_buffer.speech_started') setState('listening');
        else if (ev.type === 'output_audio_buffer.started' || ev.type === 'response.output_audio.delta') setState('speaking');
        else if (ev.type === 'output_audio_buffer.stopped') setState('listening');
        else if (ev.type === 'error') onNotice?.(ev.error?.message ? `El servicio de voz dijo: ${ev.error.message}` : null);
      };
      pc.onconnectionstatechange = () => { if (['failed', 'disconnected'].includes(pc.connectionState)) hangUp('Se cortó la conexión. Toca «Hablar en vivo» otra vez.'); };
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
  };

  const toggleMute = () => {
    const next = !muted;
    ref.current.stream?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    setMuted(next);
  };

  if (!status?.configured || !status?.allowed || !window.RTCPeerConnection) return null;
  if (!state) {
    return <button type="button" onClick={start} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#101D36] to-[#24365c] font-semibold text-white shadow" data-testid="live-voice-start">
      <Sparkles className="h-5 w-5 text-[#E9C77B]" />Hablar en vivo con el asistente
    </button>;
  }
  return <div className="flex items-center gap-2" data-testid="live-voice-active">
    <div className="flex min-h-12 flex-1 items-center gap-2 rounded-xl bg-[#101D36] px-3 text-sm font-semibold text-white">
      {state === 'connecting' || state === 'thinking' ? <Loader2 className="h-5 w-5 animate-spin text-[#E9C77B]" /> : <span className={`h-3 w-3 rounded-full ${state === 'speaking' ? 'animate-pulse bg-[#E9C77B]' : 'bg-[#0aac23]'}`} />}
      {muted ? 'Micrófono apagado' : LABEL[state]}
    </div>
    <button type="button" onClick={toggleMute} disabled={state === 'connecting'} className="flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-300 text-[#101D36]" aria-label={muted ? 'Encender micrófono' : 'Apagar micrófono'}>{muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>
    <button type="button" onClick={() => hangUp()} className="flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-[#b42324] text-white" aria-label="Colgar" data-testid="live-voice-stop"><PhoneOff className="h-5 w-5" /></button>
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
