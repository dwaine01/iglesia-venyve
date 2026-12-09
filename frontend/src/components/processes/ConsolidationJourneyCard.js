import React from 'react';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

const entryLabels = { complete_cycle: 'Ciclo completo', direct_church: 'Iglesia', cell: 'Célula', visitor_followup: 'Seguimiento' };

// Recuadro compacto de un expediente: todo el recuadro abre el expediente.
export const ConsolidationJourneyCard = ({ item }) => {
  const done = item.status === 'completed';
  const status = done ? 'Completado' : item.consolidation_status === 'followup_pending' ? 'Seguimiento' : item.consolidation_status === 'graduation_pending' ? 'Por graduar' : 'En progreso';
  const noMentor = !item.responsible?.name;
  return (
    <Link to={`/procesos/consolidacion/${item.enrollment_id}`} className="group flex h-full flex-col rounded-2xl border border-[#E8E5DE] bg-white p-3 shadow-sm transition hover:border-[#C8A951] hover:shadow-md" data-testid={`consolidation-card-${item.enrollment_id}`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[10px] font-bold uppercase tracking-wide text-[#9A7A2F]">{entryLabels[item.entry_mode] || 'Histórico'}</p>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${done ? 'bg-[#e8f7ea] text-[#067a19]' : 'bg-[#eef3fb] text-[#1d4f91]'}`}>{status}</span>
      </div>
      <h3 className="mt-1 line-clamp-2 text-[15px] font-bold leading-snug text-[#101D36]">{item.person?.name}</h3>
      <p className="text-[11px] text-slate-500">{item.person?.person_number}{item.history_count ? <span data-testid="journey-history-count"> · {item.history_count} anteriores</span> : null}</p>
      <dl className="mt-2 space-y-0.5 text-xs">
        <div className="flex gap-1"><dt className="text-slate-500">Etapa:</dt><dd className="truncate font-semibold text-slate-800">{item.current_stage?.stage_name || item.current_stage_key}</dd></div>
        <div className="flex gap-1"><dt className="text-slate-500">Mentor:</dt><dd className={`truncate font-semibold ${noMentor ? 'text-[#b42324]' : 'text-slate-800'}`}>{item.responsible?.name || 'Sin mentor'}</dd></div>
      </dl>
      <div className="mt-auto flex items-center gap-2 pt-2">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#C8A951]" style={{ width: `${item.progress_pct || 0}%` }} /></div>
        <span className="text-[11px] font-semibold text-slate-600">{item.progress_pct || 0}%</span>
        <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-[#101D36]" aria-hidden />
      </div>
    </Link>
  );
};
