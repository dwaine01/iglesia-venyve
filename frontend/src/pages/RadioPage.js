import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { useNavigate, useParams } from 'react-router-dom';
import { Loader2, Mic, MicOff, Pause, Speaker, Play, Radio as RadioIcon, Send, Square, Trash2, Users, Volume2, VolumeX } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { useRadio } from '../context/RadioContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { encodeWav } from '../lib/radioAudio';
import { LevelBar, MicStatus, useLiveLevel } from '../components/invasions/RadioDock';
import { PersonSearch } from '../components/cells/PersonSearch';

const VOICE_MAX_SECONDS = 60;
const fmtTime = (iso) => (iso ? new Date(iso).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' }) : '');
const newId = () => (window.crypto?.randomUUID ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);

function Toggle({ label, hint, checked, onChange, testId }) {
  return (
    <label className="flex min-h-12 items-center justify-between gap-3 py-1">
      <span className="min-w-0"><span className="block text-[15px] font-semibold text-[#101D36]">{label}</span>{hint && <span className="block text-xs text-slate-500">{hint}</span>}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-6 w-6 shrink-0 accent-[#132443]" data-testid={testId} />
    </label>
  );
}

/** Radio de la invasión. La conexión en vivo es GLOBAL (RadioContext): se
 * escucha en cualquier pantalla; aquí están el botón grande, los ajustes,
 * los mensajes de voz (30 días) y el registro de quién habló. */
export default function RadioPage() {
  const { campaignId } = useParams();
  const { API, getAuthHeaders } = useAuth();
  const radio = useRadio();
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const [recording, setRecording] = useState(null); // { started } | { blob, duration, key }
  const [recSeconds, setRecSeconds] = useState(0);
  const [busy, setBusy] = useState('');
  const [playing, setPlaying] = useState(null);
  const [audio, setAudio] = useState(null);

  const loadState = useCallback(() => {
    axios.get(`${API}/api/radio/${campaignId}`, getAuthHeaders()).then((response) => { setState(response.data); setError(''); })
      .catch((requestError) => setError(apiErrorMessage(requestError, 'No se pudo abrir el canal de radio')));
  }, [API, getAuthHeaders, campaignId]);
  useEffect(() => { loadState(); }, [loadState, radio?.eventsVersion]);
  useEffect(() => () => audio?.pause(), [audio]);

  const stopRecording = useCallback(() => {
    const chunks = radio.recordStop();
    setRecording((current) => (chunks.length && current?.started ? { blob: encodeWav(chunks), duration: Math.round((Date.now() - current.started) / 100) / 10, key: newId() } : null));
  }, [radio]);
  useEffect(() => {
    if (!recording?.started) return undefined;
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - recording.started) / 1000);
      setRecSeconds(elapsed);
      if (elapsed >= VOICE_MAX_SECONDS) stopRecording();
    }, 500);
    return () => clearInterval(timer);
  }, [recording, stopRecording]);

  if (error) return <div className="mx-auto max-w-xl p-4"><p className="rounded-xl border border-red-200 bg-red-50 p-4 text-base text-red-800" data-testid="radio-error">{error}</p></div>;
  if (!state || !radio) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;

  const sameChannel = radio.channel?.campaign_id === campaignId;
  const live = sameChannel && radio.prefs.enabled;
  const talking = radio.talk === 'talking';
  const othersSpeaking = radio.speaker && !talking;
  const pttDisabled = !live || radio.status !== 'online' || Boolean(recording) || Boolean(othersSpeaking);
  const micReady = radio.micState === 'ready';
  const startPress = (event) => { event.preventDefault(); event.currentTarget.setPointerCapture?.(event.pointerId); radio.pressStart(); };
  const startRecording = async () => { if (await radio.recordStart()) { setRecSeconds(0); setRecording({ started: Date.now() }); } };
  const sendRecording = async () => {
    if (!recording?.blob) return;
    setBusy('voice');
    try {
      const form = new FormData();
      form.append('audio', recording.blob, 'mensaje.wav'); form.append('duration_seconds', String(recording.duration)); form.append('client_request_id', recording.key);
      await axios.post(`${API}/api/radio/${campaignId}/messages`, form, getAuthHeaders());
      toast.success('Mensaje de voz enviado al canal', { id: 'radio-voice' }); setRecording(null); loadState();
    } catch (requestError) { toast.error(apiErrorMessage(requestError, 'No se pudo enviar el mensaje de voz')); } finally { setBusy(''); }
  };
  const playMessage = async (message) => {
    if (playing === message.message_id) { audio?.pause(); setPlaying(null); return; }
    try {
      const response = await axios.get(`${API}/api/radio/${campaignId}/messages/${message.message_id}/audio`, { ...getAuthHeaders(), responseType: 'blob' });
      audio?.pause();
      const element = new Audio(URL.createObjectURL(response.data));
      setAudio(element); setPlaying(message.message_id);
      element.onended = () => setPlaying(null);
      await element.play();
    } catch (playError) { setPlaying(null); toast.error('No se pudo reproducir el mensaje'); }
  };
  const statusLabel = !radio.prefs.enabled ? 'Radio apagado' : radio.status === 'online' ? (radio.audioReady ? 'Escuchando' : 'Conectado · sin audio') : radio.status === 'offline' ? 'Sin red · reintentando' : 'Conectando…';

  return (
    <div className="mx-auto w-full max-w-xl space-y-4 p-4 sm:p-6" data-testid="radio-page">
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0"><p className="flex items-center gap-1 text-xs font-semibold uppercase tracking-[0.2em] text-[#7A5F22]"><RadioIcon className="h-4 w-4" />{state.church_channel ? 'Radio de la iglesia' : 'Radio de la invasión'}</p><h1 className="truncate font-['Spectral'] text-2xl font-semibold text-[#101D36]">{state.name}</h1></div>
        {sameChannel && <span className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold ${radio.status === 'online' && radio.audioReady && radio.prefs.enabled ? 'border-[#bcd8c4] bg-[#eef5f0] text-[#2f6e47]' : 'border-amber-200 bg-amber-50 text-amber-800'}`} data-testid="radio-status">{statusLabel}</span>}
      </header>
      {state.church_channel && <ChannelPicker radio={radio} current={campaignId} />}
      {state.church_channel && !state.can_talk && <p className="rounded-xl border border-[#c9d6ee] bg-[#eef3fb] p-3 text-sm text-[#1d3a6e]" data-testid="radio-listen-only">En este canal <b>escuchas</b>. Hablan la pastora, la coordinación y las personas que ellas elijan. Para hablar con todos, entra al «Canal libre».</p>}
      <div className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900" data-testid="radio-notice">
        <p>Escuchas el radio en <b>cualquier pantalla</b> de la plataforma mientras esté abierta; para responder, mantén presionado el micrófono.</p>
        {radio.ios
          ? <p><b>iPhone:</b> para escuchar, mantén la app abierta y la pantalla encendida. Con la pantalla bloqueada o en otra app, el iPhone corta el audio y el micrófono.</p>
          : <p><b>Android:</b> con «Mantener pantalla encendida» sigue sonando; si cambias de app o se apaga la pantalla, puede seguir sonando mientras el sistema lo permita (ahorro de batería puede cortarlo).</p>}
        <p>El audio en vivo no se guarda; solo quién habló y cuándo.</p>
      </div>

      {!sameChannel && <p className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-600">El radio en vivo está conectado a {radio.channel?.invasion ? 'la invasión de hoy' : 'otro canal'}{radio.channel ? ` («${radio.channel.name}»)` : ''}. Aquí puedes escuchar los mensajes de voz de este canal.</p>}

      {sameChannel && !radio.prefs.enabled && <button type="button" onClick={() => { radio.setPrefs({ enabled: true }); radio.activate({ withMic: state.can_talk !== false }); }} className="inline-flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-[#132443] text-lg font-semibold text-white shadow" data-testid="radio-enable"><Volume2 className="h-6 w-6" />Encender radio</button>}
      {live && radio.needsUnlock && <button type="button" onClick={() => radio.activate({ withMic: state.can_talk !== false })} className="inline-flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-[#132443] text-lg font-semibold text-white shadow" data-testid="radio-join"><Volume2 className="h-6 w-6" />Activar radio</button>}

      {live && <>
        <div className="flex items-center justify-between gap-2 text-sm text-slate-600"><span className="flex items-center gap-1" data-testid="radio-presence"><Users className="h-4 w-4" />{radio.presence.count} conectado(s)</span>
          <button type="button" onClick={() => radio.setPrefs({ muted: !radio.prefs.muted })} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[#D9D4C7] bg-white px-3 font-semibold text-[#101D36]" data-testid="radio-mute">{radio.prefs.muted ? <><VolumeX className="h-4 w-4" />Silenciado</> : <><Volume2 className="h-4 w-4" />Silenciar</>}</button>
        </div>
        <div className={`flex min-h-14 items-center justify-center gap-2 rounded-xl border-2 px-3 text-center text-base font-semibold ${talking ? 'border-[#b91c1c] bg-[#fef2f2] text-[#7f1d1d]' : othersSpeaking ? 'border-[#2563eb] bg-[#e8eefb] text-[#1d4ed8]' : 'border-[#E8E5DE] bg-white text-slate-600'}`} data-testid="radio-speaker" aria-live="polite">
          {talking ? <><Mic className="h-5 w-5" />Estás hablando · {Math.max(0, state.max_talk_seconds - radio.seconds)} s</> : othersSpeaking ? <><Volume2 className="h-5 w-5 animate-pulse" />{radio.speaker} está hablando…</> : 'Canal libre'}
        </div>
        {state.can_talk !== false && <div className="flex justify-center py-2">
          <button type="button" disabled={pttDisabled} onPointerDown={startPress} onPointerUp={radio.pressEnd} onPointerCancel={radio.pressEnd} onLostPointerCapture={radio.pressEnd} onContextMenu={(event) => event.preventDefault()}
            className={`flex h-48 w-48 touch-none select-none flex-col items-center justify-center gap-2 rounded-full text-lg font-bold text-white shadow-xl transition ${talking ? 'scale-105 bg-[#b91c1c]' : radio.talk === 'requesting' ? 'bg-[#7f1d1d]' : 'bg-[#132443]'} disabled:bg-slate-400`} data-testid="radio-ptt" aria-label="Mantén presionado para hablar">
            {!micReady ? <MicOff className="h-12 w-12" /> : <Mic className="h-12 w-12" />}
            <span className="px-6 text-center text-[15px] leading-5">{!micReady && !talking ? 'Toca para activar el micrófono' : talking ? 'Suelta para terminar' : othersSpeaking ? 'Espera tu turno' : 'Mantén presionado para hablar'}</span>
          </button>
        </div>}
        {state.can_talk !== false && <MicStatus />}
        <OutputStatus radio={radio} />

        <section className="space-y-1 rounded-2xl border border-[#E8E5DE] bg-white p-3" data-testid="radio-settings">
          <p className="text-base font-semibold text-[#101D36]">Ajustes</p>
          <label className="flex min-h-12 items-center gap-3"><span className="w-20 shrink-0 text-[15px] font-semibold text-[#101D36]">Volumen</span><input type="range" min="0" max="2" step="0.05" value={radio.prefs.volume} onChange={(event) => radio.setPrefs({ volume: Number(event.target.value), muted: false })} className="h-10 min-w-0 flex-1 accent-[#132443]" data-testid="radio-volume" /><span className="w-12 shrink-0 text-right text-sm tabular-nums text-slate-600">{Math.round(radio.prefs.volume * 100)}%</span></label>
          <Toggle label="Mantener pantalla encendida" hint="Mientras el radio esté activo (usa más batería)." checked={radio.prefs.wakeLock} onChange={(value) => radio.setPrefs({ wakeLock: value })} testId="radio-wakelock" />
          <Toggle label="Vibrar cuando alguien habla" checked={radio.prefs.vibrate} onChange={(value) => radio.setPrefs({ vibrate: value })} testId="radio-vibrate" />
          <Toggle label="Sonido corto de aviso" checked={radio.prefs.sound} onChange={(value) => radio.setPrefs({ sound: value })} testId="radio-sound" />
          <button type="button" onClick={() => radio.setPrefs({ enabled: false })} className="min-h-11 text-[15px] font-semibold text-[#8f382f] underline" data-testid="radio-leave">Apagar radio en este dispositivo</button>
        </section>

        {state.can_talk !== false && <section className="space-y-2 rounded-2xl border border-[#E8E5DE] bg-white p-3" data-testid="radio-voice">
          <p className="text-base font-semibold text-[#101D36]">Mensaje de voz</p>
          <p className="text-sm text-slate-600">Queda en el canal {state.retention_days} días para quien no estaba conectado (máx. {VOICE_MAX_SECONDS} s).</p>
          {!recording && <button type="button" onClick={startRecording} disabled={radio.talk !== 'idle'} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#132443] bg-white text-base font-semibold text-[#132443] disabled:opacity-50" data-testid="radio-record"><Mic className="h-5 w-5" />Grabar mensaje de voz</button>}
          {recording?.started && <button type="button" onClick={stopRecording} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#b91c1c] text-base font-semibold text-white" data-testid="radio-record-stop"><Square className="h-5 w-5" />Detener ({recSeconds} s)</button>}
          {recording?.blob && <div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => setRecording(null)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-[#D9D4C7] text-base font-semibold text-[#101D36]" data-testid="radio-record-discard"><Trash2 className="h-5 w-5" />Descartar</button><button type="button" onClick={sendRecording} disabled={busy === 'voice'} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#132443] text-base font-semibold text-white" data-testid="radio-record-send">{busy === 'voice' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Enviar ({recording.duration} s)</button></div>}
        </section>}
      </>}

      <section className="space-y-2" data-testid="radio-messages">
        <p className="text-base font-semibold text-[#101D36]">Mensajes de voz del canal</p>
        {state.voice_messages.length === 0 ? <p className="text-sm text-slate-500">Aún no hay mensajes de voz.</p> : <ul className="space-y-2">{state.voice_messages.map((message) => (
          <li key={message.message_id} className="flex items-center justify-between gap-2 rounded-xl border border-[#E8E5DE] bg-white p-2">
            <span className="min-w-0"><span className="block truncate text-[15px] font-semibold text-[#101D36]">{message.name}</span><span className="block text-xs text-slate-500">{fmtTime(message.created_at)} · {message.duration_seconds} s</span></span>
            <button type="button" onClick={() => playMessage(message)} className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#132443] text-white" aria-label={playing === message.message_id ? 'Pausar' : 'Escuchar'} data-testid={`radio-play-${message.message_id}`}>{playing === message.message_id ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}</button>
          </li>))}</ul>}
      </section>
      {state.church_channel && state.can_manage && <ChannelManager radio={radio} />}
      {state.talk_log.length > 0 && <details className="text-sm text-slate-600"><summary className="min-h-10 cursor-pointer py-2 font-semibold text-[#101D36]">Quién habló ({state.talk_log.length})</summary><ul className="space-y-1">{state.talk_log.map((item, index) => <li key={`${item.started_at}-${index}`}>{fmtTime(item.started_at)} · {item.name} · {item.seconds} s</li>)}</ul></details>}
    </div>
  );
}

/** Salida (bocina): nivel de lo que suena, «Probar bocina» y el aviso de volumen. */
function OutputStatus({ radio }) {
  const [testing, setTesting] = useState(false);
  const receiving = Boolean(radio.speaker) && radio.talk !== 'talking';
  const level = useLiveLevel(radio.outputLevel, radio.audioReady && (receiving || testing));
  const test = async () => { setTesting(true); await radio.testSpeaker(); setTimeout(() => setTesting(false), 1200); };
  return (
    <div className="space-y-2 rounded-xl border border-[#E8E5DE] bg-white p-3" data-testid="radio-output-status">
      <p className="flex items-center gap-2 text-[15px] font-semibold text-[#101D36]"><Speaker className="h-5 w-5 shrink-0" />{!radio.audioReady ? 'Bocina sin activar' : radio.prefs.muted ? 'Radio silenciado' : receiving ? `Sonando: ${radio.speaker}` : 'Bocina lista'}</p>
      <LevelBar level={level} color="bg-[#1d4ed8]" testId="radio-output-level" />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={test} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#D9D4C7] bg-white px-3 text-[15px] font-semibold text-[#101D36]" data-testid="radio-test-speaker"><Speaker className="h-4 w-4" />Probar bocina</button>
        <span className="text-xs text-slate-500">Sube el volumen de medios del teléfono si suena bajo.{radio.ios ? ' En iPhone (iOS 16.4 o más reciente) suena aunque el interruptor de silencio esté activado.' : ''}</span>
      </div>
    </div>
  );
}


/** Escoger el canal de la iglesia que se escucha en vivo (la invasión de hoy, si hay, tiene prioridad). */
function ChannelPicker({ radio, current }) {
  const navigate = useNavigate();
  const channels = radio.churchChannels || [];
  if (channels.length < 2) return null;
  return (
    <div className="flex gap-2 overflow-x-auto pb-1" data-testid="radio-channels">
      {channels.map((ch) => (
        <button type="button" key={ch.channel_id} onClick={() => { radio.selectChannel(ch.channel_id); navigate(`/radio/${ch.channel_id}`); }}
          className={`shrink-0 rounded-full border-2 px-4 py-2 text-sm font-semibold ${ch.channel_id === current ? 'border-[#132443] bg-[#132443] text-white' : 'border-[#D9D4C7] bg-white text-[#101D36]'}`}>
          {ch.name}{ch.online ? ` · ${ch.online}` : ''}
        </button>
      ))}
    </div>
  );
}

function PeoplePicker({ label, people, onChange, testId }) {
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-[#101D36]">{label}</p>
      <div className="flex flex-wrap gap-1">{people.map((p) => (
        <span key={p.person_id} className="inline-flex items-center gap-1 rounded-full bg-[#F5F0E8] px-3 py-1 text-sm">{p.name}
          <button type="button" aria-label={`Quitar a ${p.name}`} onClick={() => onChange(people.filter((x) => x.person_id !== p.person_id))} className="font-bold">×</button></span>
      ))}</div>
      <PersonSearch onPick={(p) => onChange([...people, p])} exclude={people.map((p) => p.person_id)} placeholder="Buscar persona" testId={testId} />
    </div>
  );
}

/** Pastora y coordinación: crear canales, escoger quién está y quién puede hablar. */
function ChannelManager({ radio }) {
  const { API, getAuthHeaders } = useAuth();
  const [editing, setEditing] = useState(null); // { channel_id?, name, all_church, members, speakers }
  const [busy, setBusy] = useState(false);
  const channels = (radio.churchChannels || []).filter((ch) => !ch.ministry_id); // los de ministerio se administran dentro del ministerio
  const open = (ch) => setEditing(ch ? { channel_id: ch.channel_id, name: ch.name, all_church: ch.all_church, everyone_talks: ch.everyone_talks, members: ch.member_ids || [], speakers: ch.speaker_ids || [] }
    : { name: '', all_church: false, everyone_talks: false, members: [], speakers: [] });
  const save = async () => {
    setBusy(true);
    const body = { name: editing.name, all_church: editing.all_church, everyone_talks: Boolean(editing.everyone_talks), member_ids: editing.members.map((p) => p.person_id), speaker_ids: editing.speakers.map((p) => p.person_id) };
    try {
      if (editing.channel_id) await axios.put(`${API}/api/radio/channels/${editing.channel_id}`, body, getAuthHeaders());
      else await axios.post(`${API}/api/radio/channels`, body, getAuthHeaders());
      toast.success('Canal guardado'); setEditing(null); radio.reloadChannels();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar el canal')); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!window.confirm(`¿Borrar el canal «${editing.name}»?`)) return;
    try { await axios.delete(`${API}/api/radio/channels/${editing.channel_id}`, getAuthHeaders()); toast.success('Canal borrado'); setEditing(null); radio.reloadChannels(); }
    catch (error) { toast.error(apiErrorMessage(error, 'No se pudo borrar el canal')); }
  };
  return (
    <section className="space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-3" data-testid="radio-manage">
      <p className="text-base font-semibold text-[#101D36]">Canales (pastora y coordinación)</p>
      {!editing ? (
        <>
          <ul className="divide-y">{channels.map((ch) => (
            <li key={ch.channel_id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span><b>{ch.name}</b><span className="block text-xs text-slate-500">{ch.all_church ? 'Toda la iglesia escucha' : `${ch.members} personas`} · Hablan: {ch.everyone_talks ? 'todos' : (ch.speaker_ids || []).length ? ch.speaker_ids.map((p) => p.name).join(', ') : 'solo pastora y coordinación'}</span></span>
              <button type="button" onClick={() => open(ch)} className="min-h-11 rounded-lg border px-3 font-semibold">Editar</button>
            </li>))}</ul>
          <button type="button" onClick={() => open(null)} className="min-h-11 w-full rounded-xl bg-[#132443] font-semibold text-white" data-testid="radio-new-channel">Crear canal nuevo</button>
        </>
      ) : (
        <div className="space-y-3">
          <label className="block text-sm font-semibold text-[#101D36]">Nombre del canal
            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} disabled={editing.channel_id === 'ch-iglesia'} className="mt-1 min-h-11 w-full rounded-xl border px-3 font-normal" placeholder="Ej.: Ujieres, Líderes, Alabanza" />
          </label>
          {editing.channel_id !== 'ch-iglesia' && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.all_church} onChange={(e) => setEditing({ ...editing, all_church: e.target.checked })} className="h-5 w-5" />Que toda la iglesia escuche este canal</label>}
          {!editing.all_church && <PeoplePicker label="Quiénes están en el canal (escuchan)" people={editing.members} onChange={(members) => setEditing({ ...editing, members })} testId="radio-members" />}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={Boolean(editing.everyone_talks)} onChange={(e) => setEditing({ ...editing, everyone_talks: e.target.checked })} className="h-5 w-5" />Canal libre: todos los que están en el canal pueden hablar</label>
          {!editing.everyone_talks && <PeoplePicker label="Quiénes pueden hablar (además de la pastora y la coordinación)" people={editing.speakers} onChange={(speakers) => setEditing({ ...editing, speakers })} testId="radio-speakers" />}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || editing.name.trim().length < 2} onClick={save} className="min-h-11 rounded-lg bg-[#132443] px-4 font-semibold text-white disabled:opacity-40">Guardar</button>
            <button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-lg border px-4">Cancelar</button>
            {editing.channel_id && !['ch-iglesia', 'ch-libre'].includes(editing.channel_id) && <button type="button" onClick={remove} className="min-h-11 rounded-lg border border-red-300 px-4 text-red-700">Borrar canal</button>}
          </div>
        </div>
      )}
    </section>
  );
}
