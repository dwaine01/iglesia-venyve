import React, { useRef, useState } from 'react';
import axios from 'axios';
import { Loader2, Mic, MicOff, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

// El micrófono lo trae el teléfono o la computadora: no cuesta nada aparte.
const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;

/** Botón «Dictar actividad»: la persona la dice con sus palabras y se abre el formulario ya lleno para revisarlo. */
export default function DictateActivity({ onDraft }) {
  const { API, getAuthHeaders } = useAuth();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const recRef = useRef(null);

  const stop = () => { try { recRef.current?.stop(); } catch { /* ya paró */ } setListening(false); };

  const listen = () => {
    if (!Recognition) return;
    if (listening) { stop(); return; }
    const rec = new Recognition();
    rec.lang = 'es-US'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
    const before = text ? `${text.trim()} ` : '';
    rec.onresult = (event) => setText(before + Array.from(event.results).map((r) => r[0].transcript).join(' '));
    rec.onend = () => setListening(false);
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

  const start = () => { setText(''); setOpen(true); setTimeout(listen, 50); };
  const close = () => { stop(); setOpen(false); };

  const fill = async () => {
    stop();
    if (text.trim().length < 3) return;
    setBusy(true);
    try {
      const { data } = await axios.post(`${API}/api/calendar/from-text`, { text: text.trim() }, getAuthHeaders());
      setOpen(false);
      onDraft(data.draft, data.warnings || [], data.heard);
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo entender. Inténtalo otra vez.')); } finally { setBusy(false); }
  };

  return <>
    <button type="button" onClick={start} className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[#C8A951] bg-white px-4 font-semibold text-[#101D36] hover:bg-[#FBF7EC]" data-testid="calendar-dictate"><Mic className="h-4 w-4" />Dictar actividad</button>
    {open && <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" role="dialog" aria-modal="true">
      <div className="w-full max-w-lg space-y-3 rounded-t-2xl bg-white p-4 sm:rounded-2xl">
        <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-[#101D36]">Dictar actividad</h2><button type="button" onClick={close} aria-label="Cerrar" className="p-2"><X className="h-5 w-5" /></button></div>
        <p className="text-sm text-slate-600">Di qué es, el día, la hora, el lugar y para quién. Por ejemplo: «El jueves 4 de febrero, actividad para los niños en la iglesia de 6 a 8 de la noche».</p>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} placeholder={Recognition ? 'Te estoy escuchando…' : 'Escribe o dicta con el micrófono del teclado'} className="w-full rounded-xl border border-slate-300 p-3 text-base" data-testid="calendar-dictate-text" />
        <div className="flex flex-wrap gap-2">
          {Recognition && <button type="button" onClick={listen} className={`inline-flex min-h-12 items-center gap-1 rounded-xl px-4 font-semibold text-white ${listening ? 'animate-pulse bg-[#b42324]' : 'bg-[#101D36]'}`} aria-label={listening ? 'Dejar de escuchar' : 'Hablar'}>{listening ? <><MicOff className="h-5 w-5" />Ya terminé</> : <><Mic className="h-5 w-5" />Hablar</>}</button>}
          <button type="button" onClick={fill} disabled={busy || text.trim().length < 3} className="inline-flex min-h-12 items-center gap-1 rounded-xl bg-[#C8A951] px-4 font-semibold text-[#101D36] disabled:opacity-40" data-testid="calendar-dictate-fill">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}Llenar el formulario</button>
        </div>
        <p className="text-xs text-slate-500">No se guarda nada todavía: se abre el formulario lleno para que lo revises y toques «Guardar».</p>
      </div>
    </div>}
  </>;
}
