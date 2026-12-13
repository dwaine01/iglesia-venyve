import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { CalendarDays, ChevronRight } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useAuth } from '../../context/AuthContext';

const MONTHS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** «Mis próximas actividades» del Calendario 360 (las aprobadas que me tocan). */
export function UpcomingActivitiesCard() {
  const { API, getAuthHeaders } = useAuth();
  const [items, setItems] = useState(null);
  useEffect(() => { axios.get(`${API}/api/calendar/mine`, getAuthHeaders()).then((res) => setItems(res.data.items || [])).catch(() => setItems([])); }, [API, getAuthHeaders]);
  if (!items || !items.length) return null;
  return (
    <section className="space-y-2 rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="upcoming-activities">
      <div className="flex items-center justify-between"><h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><CalendarDays className="h-5 w-5 text-[#9A7A2F]" />Mis próximas actividades</h2>
        <Link to="/calendario" className="inline-flex items-center text-sm font-semibold text-[#101D36]">Calendario<ChevronRight className="h-4 w-4" /></Link></div>
      <ul className="divide-y">{items.slice(0, 5).map((ev, i) => (
        <li key={`${ev.event_id}-${i}`} className="flex items-center gap-3 py-2">
          <span className="w-12 shrink-0 text-center"><b className="block text-lg leading-5 text-[#101D36]">{Number(ev.start_date.slice(8))}</b><span className="text-[11px] uppercase text-slate-500">{MONTHS[Number(ev.start_date.slice(5, 7)) - 1]}</span></span>
          <span className="min-w-0"><span className="block truncate font-semibold text-slate-900">{ev.title}</span><span className="block truncate text-xs text-slate-500">{[ev.start_time, ev.location].filter(Boolean).join(' · ') || ev.audience_text}</span></span>
        </li>))}</ul>
    </section>
  );
}
