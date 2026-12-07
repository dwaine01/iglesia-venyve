import React, { useState } from 'react';
import axios from 'axios';
import { CheckCircle2, CircleSlash, Loader2, MessageSquareText, ShieldQuestion } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../lib/apiErrors';

/* «¿Lo hiciste?»: en todo trabajo asignado (tareas del grupo frontal, visitas, formularios
 * pedidos) la persona dice Lo hice / No lo hice / Justificado y deja una nota. Queda en el
 * historial y le llega a su líder o a la coordinación. */

export const OUTCOME = {
  done: { label: 'Lo hice', Icon: CheckCircle2, on: 'border-emerald-700 bg-emerald-700 text-white', text: 'text-emerald-800' },
  not_done: { label: 'No lo hice', Icon: CircleSlash, on: 'border-rose-700 bg-rose-700 text-white', text: 'text-rose-800' },
  excused: { label: 'Justificado', Icon: ShieldQuestion, on: 'border-amber-600 bg-amber-500 text-white', text: 'text-amber-900' },
};
const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

export function ReportLine({ report, prefix = '' }) {
  if (!report?.outcome) return null;
  const meta = OUTCOME[report.outcome] || OUTCOME.done;
  const { Icon } = meta;
  return (
    <p className={`flex items-start gap-1.5 text-sm ${meta.text}`} data-testid="report-line">
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <span><b>{prefix}{meta.label}</b>{report.by_name ? ` · ${report.by_name}` : ''}{report.at ? ` · ${fmtWhen(report.at)}` : ''}{report.note ? <span className="block text-slate-700">«{report.note}»</span> : null}</span>
    </p>
  );
}

export function ReportBox({ kind, itemId, current, onSaved, title = '¿Lo hiciste?', startOpen = false }) {
  const { API, getAuthHeaders } = useAuth();
  const [open, setOpen] = useState(startOpen || !current);
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const needsNote = outcome === 'not_done' || outcome === 'excused';

  const save = async () => {
    setBusy(true);
    try {
      const response = await axios.post(`${API}/api/front-group-home/report`, { kind, item_id: itemId, outcome, note: note.trim() || null }, getAuthHeaders());
      toast.success('Guardado. Tu líder ya lo puede ver');
      setOutcome(''); setNote(''); setOpen(false);
      onSaved?.(response.data.report);
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar')); } finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 rounded-xl border border-[#E8E5DE] bg-[#FBFAF7] p-3" data-testid={`report-box-${kind}-${itemId}`}>
      {current && <ReportLine report={current} prefix="Tu último reporte: " />}
      {!open ? (
        <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-[#0879BE]"><MessageSquareText className="h-4 w-4" />Reportar otra vez o agregar una nota</button>
      ) : (
        <>
          <p className="text-[15px] font-semibold text-[#101D36]">{title}</p>
          <div className="grid grid-cols-3 gap-1.5">
            {Object.entries(OUTCOME).map(([key, meta]) => {
              const { Icon } = meta;
              return (
                <button type="button" key={key} onClick={() => setOutcome(key)} aria-pressed={outcome === key}
                  className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-lg border text-sm font-semibold ${outcome === key ? meta.on : 'border-[#D9D4C7] bg-white text-slate-700'}`} data-testid={`report-${key}`}>
                  <Icon className="h-4 w-4" />{meta.label}
                </button>
              );
            })}
          </div>
          {outcome && (
            <>
              <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={1500}
                placeholder={needsNote ? 'Escribe el motivo (obligatorio): qué pasó, por qué no se pudo…' : 'Nota (opcional): qué hiciste, cómo te fue, a dónde fuiste…'}
                className="w-full rounded-lg border border-[#D9D4C7] bg-white p-3 text-base" data-testid="report-note" />
              <button type="button" onClick={save} disabled={busy || (needsNote && !note.trim())} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white disabled:opacity-50" data-testid="report-save">
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar reporte
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
