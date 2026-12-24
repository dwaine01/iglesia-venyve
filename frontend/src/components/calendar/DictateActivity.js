import React, { useRef, useState } from 'react';
import axios from 'axios';
import { Loader2, Mic, MicOff, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

// El micrófono lo trae el teléfono o la computadora: no cuesta nada aparte.
const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

const nul = (v) => (v === '' || v === undefined ? null : v);
const toBody = (d) => ({ ...d, start_date: d.recurrence ? null : nul(d.start_date), end_date: d.recurrence ? null : nul(d.end_date), month_hint: null,
  start_time: nul(d.start_time), end_time: nul(d.end_time), location: nul(d.location), responsible_name: nul(d.responsible_name), description: nul(d.description) });
const fmt = (d) => { if (!d.start_date) return d.recurrence ? 'cada semana' : ''; const [y, m, day] = d.start_date.split('-').map(Number); return new Date(y, m - 1, day).toLocaleDateString('es-US', { weekday: 'long', day: 'numeric', month: 'long' }); };
const SILENCE_MS = 2200; // al callarse este tiempo, se entiende que terminó

/** Botón «Dictar actividad»: se dice la actividad y, si está todo claro, se guarda sola. Si falta algo o choca con otra, se abre el formulario lleno. */
export default function DictateActivity({ onDraft, onSaved }) {
  const { API, getAuthHeaders } = useAuth();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState(null); // { draft, summary, said }
  const recRef = useRef(null);
  const timerRef = useRef(null);
  const textRef = useRef('');
  const doneRef = useRef(false);

  const stop = () => { clearTimeout(timerRef.current); try { recRef.current?.stop(); } catch { /* ya paró */ } setListening(false); };

  const process = async (raw) => {
    const said = (raw || '').trim();
    if (said.length < 3) return;
    stop();
    setBusy('Entendiendo…');
    try {
      const { data } = await axios.post(`${API}/api/calendar/from-text`, { text: said }, getAuthHeaders());
      const draft = data.draft;
      if ((data.warnings || []).length) { setOpen(false); onDraft(draft, data.warnings, said); return; }
      const check = await axios.post(`${API}/api/calendar/check`, { ...toBody(draft), title: draft.title || 'Actividad', event_id: null }, getAuthHeaders()).then((r) => r.data).catch(() => null);
      if (check?.conflicts?.length) {
        setOpen(false);
        onDraft(draft, [`Choca con: ${check.conflicts.map((c) => `${c.title} (${c.when})`).join(', ')}.`], said);
        return;
      }
      askConfirm({ draft, summary: data.summary || draft.title, said });
    } catch (error) {
      const d = error?.response?.data?.detail;
      toast.error(typeof d === 'object' && d?.message ? d.message : apiErrorMessage(error, 'No se pudo guardar. Inténtalo otra vez.'));
    } finally { setBusy(''); }
  };

  const save = async (draft) => {
    setBusy('Guardando…');
    try {
      const { data: saved } = await axios.post(`${API}/api/calendar`, toBody(draft), getAuthHeaders());
      setConfirm(null); setOpen(false); onSaved?.();
      const id = saved?.event_id;
      toast.success(`Guardada: ${draft.title}${fmt(draft) ? ` · ${fmt(draft)}` : ''}${draft.start_time ? ` · ${draft.start_time}` : ''}`, {
        duration: 12000,
        action: id ? { label: 'Deshacer', onClick: () => axios.delete(`${API}/api/calendar/${id}`, getAuthHeaders()).then(() => { toast('Se quitó'); onSaved?.(); }).catch(() => toast.error('No se pudo quitar')) } : undefined,
      });
    } catch (error) {
      const d = error?.response?.data?.detail;
      toast.error(typeof d === 'object' && d?.message ? d.message : apiErrorMessage(error, 'No se pudo guardar. Inténtalo otra vez.'));
    } finally { setBusy(''); }
  };

  const fix = (c) => { stopAll(); setConfirm(null); setOpen(false); onDraft(c.draft, [], c.said); };

  // Escucha un «sí» o un «no» después de leer la actividad en voz alta.
  const hearAnswer = (c) => {
    if (!Recognition) return;
    const rec = new Recognition();
    rec.lang = 'es-US'; rec.interimResults = false; rec.continuous = false; rec.maxAlternatives = 3;
    rec.onresult = (event) => {
      const heard = Array.from(event.results).map((r) => r[0].transcript).join(' ').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      if (/\b(no|corregir|corrige|cambiar|cambia|espera|mal)\b/.test(heard)) fix(c);
      else if (/\b(si|dale|correcto|confirmo|confirmado|guardala|guardalo|guarda|ok|okay|claro|perfecto|exacto|esta bien|aprobado|apruebo)\b/.test(heard)) save(c.draft);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec; setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const askConfirm = (c) => {
    setConfirm(c);
    const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (!synth) { hearAnswer(c); return; }
    synth.cancel();
    const u = new window.SpeechSynthesisUtterance(`Tengo: ${c.summary} ¿La guardo?`);
    u.lang = 'es-US';
    const voice = synth.getVoices().find((v) => v.lang?.toLowerCase().startsWith('es'));
    if (voice) u.voice = voice;
    u.onend = () => hearAnswer(c); u.onerror = () => hearAnswer(c);
    synth.speak(u);
  };

  const stopAll = () => { stop(); try { window.speechSynthesis?.cancel(); } catch { /* sin voz */ } };

  const listen = () => {
    if (!Recognition) return;
    if (listening) { process(textRef.current); return; }
    const rec = new Recognition();
    rec.lang = 'es-US'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
    const before = textRef.current ? `${textRef.current.trim()} ` : '';
    doneRef.current = false;
    rec.onresult = (event) => {
      const now = before + Array.from(event.results).map((r) => r[0].transcript).join(' ');
      textRef.current = now; setText(now);
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => { if (!doneRef.current) { doneRef.current = true; process(textRef.current); } }, SILENCE_MS);
    };
    rec.onend = () => {
      setListening(false);
      if (!doneRef.current && textRef.current.trim()) { doneRef.current = true; process(textRef.current); }
    };
    rec.onerror = (event) => {
      setListening(false);
      const code = event?.error;
      if (code === 'no-speech' || code === 'aborted') return;
      toast.error(code === 'not-allowed' || code === 'service-not-allowed'
        ? 'No se pudo usar el micrófono aquí. Revisa el permiso del micrófono, o dicta con el micrófono del teclado.'
        : 'El micrófono no respondió. Puedes dictar con el micrófono del teclado.');
    };
    recRef.current = rec; setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const start = () => { textRef.current = ''; setText(''); setOpen(true); setTimeout(listen, 50); };
  const close = () => { doneRef.current = true; stopAll(); setConfirm(null); setOpen(false); };

  return <>
    <button type="button" onClick={start} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[#C8A951] bg-white px-4 font-semibold text-[#101D36] hover:bg-[#FBF7EC]" data-testid="calendar-dictate"><Mic className="h-4 w-4" />Dictar actividad</button>
    {open && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg space-y-3 rounded-t-2xl bg-white p-4 sm:rounded-2xl">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#101D36]">Dictar actividad</h2><button type="button" onClick={close} aria-label="Cerrar" className="p-2"><X className="h-5 w-5" /></button></div>
        <p className="text-sm text-slate-600">Di el nombre, el día, la hora, el lugar y para quién. Cuando te calles, te la repito para que digas «sí». Ejemplo: «Culto especial de amor y amistad, domingo 14 de febrero a las 11 de la mañana, para toda la iglesia».</p>
        <textarea value={text} onChange={(e) => { textRef.current = e.target.value; setText(e.target.value); }} rows={4} placeholder={Recognition ? 'Te estoy escuchando…' : 'Escribe o dicta con el micrófono del teclado'} className="w-full rounded-xl border border-slate-300 p-3 text-base" data-testid="calendar-dictate-text" />
        {confirm && !busy ? <div className="space-y-3 rounded-xl border-2 border-[#C8A951] bg-[#FBF7EC] p-3" data-testid="calendar-dictate-confirm">
          <p className="text-sm font-semibold uppercase text-[#9A7A2F]">¿Está bien así?</p>
          <p className="text-[17px] leading-7 text-[#101D36]">{confirm.summary}</p>
          <p className="text-xs text-slate-600">{listening ? 'Te escucho: di «sí» para guardarla o «no» para corregirla.' : 'Di «sí» o toca un botón.'}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => { stopAll(); save(confirm.draft); }} className="inline-flex min-h-12 items-center gap-1 rounded-xl bg-[#067a19] px-5 font-semibold text-white" data-testid="calendar-dictate-yes">Sí, guardar</button>
            <button type="button" onClick={() => fix(confirm)} className="min-h-12 rounded-xl border border-slate-300 bg-white px-4 font-semibold text-[#101D36]">Corregir</button>
            {Recognition && !listening && <button type="button" onClick={() => hearAnswer(confirm)} className="inline-flex min-h-12 items-center gap-1 rounded-xl border px-3" aria-label="Responder hablando"><Mic className="h-5 w-5" /></button>}
          </div>
        </div>
        : busy ? <p className="flex items-center gap-2 text-base font-semibold text-[#101D36]"><Loader2 className="h-5 w-5 animate-spin" />{busy}</p>
          : <div className="flex flex-wrap gap-2">
            {Recognition && <button type="button" onClick={listen} className={`inline-flex min-h-12 items-center gap-1 rounded-xl px-4 font-semibold text-white ${listening ? 'animate-pulse bg-[#b42324]' : 'bg-[#101D36]'}`} aria-label={listening ? 'Escuchando' : 'Hablar'}>{listening ? <><MicOff className="h-5 w-5" />Escuchando…</> : <><Mic className="h-5 w-5" />Hablar</>}</button>}
            {!listening && <button type="button" onClick={() => process(text)} disabled={text.trim().length < 3} className="inline-flex min-h-12 items-center gap-1 rounded-xl bg-[#C8A951] px-4 font-semibold text-[#101D36] disabled:opacity-40" data-testid="calendar-dictate-fill"><Sparkles className="h-5 w-5" />Guardar</button>}
          </div>}
        <p className="text-xs text-slate-500">Si falta la fecha o la hora, o choca con otra actividad, se abre el formulario para que lo completes.</p>
      </div>
    </div>}
  </>;
}
