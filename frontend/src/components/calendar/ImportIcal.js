import React, { useState } from 'react';
import axios from 'axios';
import { CheckSquare, Loader2, Square, Upload, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const fmtDay = (d) => { const [y, m, dd] = d.split('-').map(Number); const w = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(y, m - 1, dd).getDay()]; return `${w} ${dd} de ${MONTHS[m - 1]}`; };

/* Pasa al Calendario 360 lo que se escribió en el calendario del celular (Google o iPhone). Copia de una vez, por mes. */
export default function ImportIcal({ onClose, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const next = new Date(); next.setMonth(next.getMonth() + 1);
  const [month, setMonth] = useState(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`);
  const [url, setUrl] = useState('');
  const [icsText, setIcsText] = useState('');
  const [fileName, setFileName] = useState('');
  const [items, setItems] = useState(null);
  const [picked, setPicked] = useState({});
  const [status, setStatus] = useState('approved');
  const [busy, setBusy] = useState(false);
  const readFile = (f) => { if (!f) return; setFileName(f.name); const r = new window.FileReader(); r.onload = () => setIcsText(String(r.result || '')); r.readAsText(f); };
  const preview = async () => {
    setBusy(true);
    try {
      const res = await axios.post(`${API}/api/calendar-import/preview`, { url: icsText ? null : url, ics_text: icsText || null, month }, getAuthHeaders());
      setItems(res.data.items);
      setPicked(Object.fromEntries(res.data.items.map((i) => [i.key, !i.exists])));
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo leer el calendario')); }
    setBusy(false);
  };
  const commit = async () => {
    const chosen = items.filter((i) => picked[i.key]);
    if (!chosen.length) return toast.error('Marque al menos una actividad');
    setBusy(true);
    try {
      const res = await axios.post(`${API}/api/calendar-import/commit`, { items: chosen, status }, getAuthHeaders());
      toast.success(`Listo: ${res.data.imported} actividades pasadas al Calendario 360`);
      onDone(); onClose();
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudieron pasar')); }
    setBusy(false);
  };
  const [y, m] = month.split('-').map(Number);
  const nPicked = items ? items.filter((i) => picked[i.key]).length : 0;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" role="dialog" aria-modal="true" data-testid="calendar-import">
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-white p-5 sm:rounded-2xl">
        <div className="flex items-start justify-between gap-2">
          <div><h2 className="text-xl font-bold text-[#101D36]">Pasar desde el calendario del celular</h2>
            <p className="text-sm text-slate-600">Copia al Calendario 360 lo que escribieron en Google o en el iPhone. Se copia una sola vez y queda solo en la plataforma.</p></div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 hover:bg-slate-100"><X className="h-5 w-5" /></button>
        </div>
        {!items ? <div className="mt-4 space-y-3">
          <label className="block text-sm font-semibold text-[#101D36]">¿Qué mes?
            <div className="mt-1 flex gap-2">
              <select value={m} onChange={(e) => setMonth(`${y}-${String(e.target.value).padStart(2, '0')}`)} className="min-h-11 flex-1 rounded-xl border border-slate-300 px-3">{MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
              <select value={y} onChange={(e) => setMonth(`${e.target.value}-${String(m).padStart(2, '0')}`)} className="min-h-11 rounded-xl border border-slate-300 px-3">{[y - 1, y, y + 1].map((v) => <option key={v}>{v}</option>)}</select>
            </div></label>
          <label className="block text-sm font-semibold text-[#101D36]">Enlace del calendario (iCal, termina en .ics)
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" className="mt-1 min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base" />
            <span className="mt-1 block text-xs font-normal text-slate-500">En Google Calendar (computadora): Configuración → el calendario de la iglesia → «Dirección secreta en formato iCal». Es privada: no la comparta.</span></label>
          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 text-sm text-slate-600"><Upload className="h-4 w-4" />{fileName || 'O suba el archivo .ics'}<input type="file" accept=".ics,text/calendar" className="hidden" onChange={(e) => readFile(e.target.files?.[0])} /></label>
          <button type="button" disabled={busy || (!url && !icsText)} onClick={preview} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Ver las actividades de {MONTHS[m - 1]}</button>
        </div> : <div className="mt-4 space-y-3">
          <p className="text-sm text-[#101D36]"><b>{items.length}</b> actividades en {MONTHS[m - 1]} de {y}. Las que ya estaban en la plataforma salen desmarcadas.</p>
          <ul className="divide-y divide-slate-100 rounded-xl border">
            {items.length === 0 && <li className="p-3 text-sm text-slate-500">No hay actividades en ese mes.</li>}
            {items.map((i) => <li key={i.key}><button type="button" onClick={() => setPicked({ ...picked, [i.key]: !picked[i.key] })} className="flex w-full items-start gap-3 p-3 text-left hover:bg-slate-50">
              {picked[i.key] ? <CheckSquare className="mt-0.5 h-5 w-5 shrink-0 text-[#067a19]" /> : <Square className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />}
              <span className="min-w-0"><span className="block font-semibold text-[#101D36]">{i.title}</span>
                <span className="block text-xs text-slate-600">{fmtDay(i.start_date)}{i.end_date && i.end_date !== i.start_date ? ` al ${fmtDay(i.end_date)}` : ''}{i.start_time ? ` · ${i.start_time}${i.end_time ? `–${i.end_time}` : ''}` : ' · todo el día'}{i.location ? ` · ${i.location}` : ''}</span>
                {i.exists && <span className="text-xs font-semibold text-[#9A7A2F]">Ya está en el Calendario 360</span>}</span>
            </button></li>)}
          </ul>
          <div className="flex flex-wrap gap-2 text-sm">{[['approved', 'Aprobadas (se ven en la pantalla de la iglesia)'], ['proposed', 'Como propuesta (borrador)']].map(([k, l]) => <button key={k} type="button" onClick={() => setStatus(k)} className={`min-h-10 rounded-full px-3 font-semibold ${status === k ? 'bg-[#101D36] text-white' : 'border border-slate-300'}`}>{l}</button>)}</div>
          <p className="text-xs text-slate-500">No se le envían avisos a nadie al pasarlas.</p>
          <div className="flex gap-2"><button type="button" onClick={() => setItems(null)} className="min-h-12 flex-1 rounded-xl border border-slate-300 font-semibold">Atrás</button>
            <button type="button" disabled={busy || !nPicked} onClick={commit} className="inline-flex min-h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-[#067a19] font-semibold text-white disabled:opacity-50">{busy && <Loader2 className="h-4 w-4 animate-spin" />}Pasar {nPicked} al Calendario 360</button></div>
        </div>}
      </div>
    </div>
  );
}
