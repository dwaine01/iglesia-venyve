import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { BookOpen, CalendarDays, Clock, Flag, Footprints, GraduationCap, Heart, Maximize, MapPin, Megaphone, Mountain, PartyPopper, Star, Users } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { VERSES } from '../components/common/VerseCard';

/* Pantalla de la iglesia (TV o proyector): solo actividades aprobadas y públicas.
 * Se actualiza sola cada 5 minutos y va pasando sola entre «Lo que viene», el mes y un versículo. */
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const CAT = {
  retiro: ['#7c3aed', Mountain, 'Retiro'], invasion: ['#dc2626', Footprints, 'Invasión'], congreso: ['#db2777', Megaphone, 'Congreso'], reunion: ['#2563eb', Users, 'Reunión'],
  capacitacion: ['#0d9488', GraduationCap, 'Capacitación'], celebracion: ['#d97706', PartyPopper, 'Celebración'], escuela: ['#4f46e5', BookOpen, 'Escuela'],
  aniversario: ['#b45309', Star, 'Aniversario'], cierre: ['#475569', Flag, 'Cierre'], encuentro: ['#0891b2', Heart, 'Encuentro'], taller: ['#16a34a', GraduationCap, 'Taller'], otro: ['#C8A951', CalendarDays, 'Actividad'],
};
const cat = (e) => CAT[e.category] || CAT.otro;
const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const longDay = (s) => { const d = parse(s); return `${DAYS[d.getDay()]} ${d.getDate()} de ${MONTHS[d.getMonth()]}`; };
const until = (s) => { const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((parse(s) - t) / 86400000); };
const countdown = (n) => (n <= 0 ? '¡Es hoy!' : n === 1 ? 'Mañana' : `Faltan ${n} días`);

function Clock24() {
  const [now, setNow] = useState(new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 1000 * 20); return () => clearInterval(t); }, []);
  return <div className="text-right"><p className="text-5xl font-bold tabular-nums">{now.toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}</p><p className="text-xl capitalize text-white/70">{DAYS[now.getDay()]} {now.getDate()} de {MONTHS[now.getMonth()]}</p></div>;
}

function Hero({ ev }) {
  const [color, Icon, label] = cat(ev);
  return (
    <div className="relative flex h-full flex-col justify-end overflow-hidden rounded-[2rem] p-12 shadow-2xl" style={{ background: `linear-gradient(135deg, ${color}, #0b1426 85%)` }}>
      <Icon className="absolute -right-10 -top-10 h-[28rem] w-[28rem] text-white/10" aria-hidden />
      <p className="relative text-2xl font-semibold uppercase tracking-[0.3em] text-white/75">Lo que viene · {label}</p>
      <h2 className="relative mt-4 text-7xl font-bold leading-[1.05]">{ev.title}</h2>
      <p className="relative mt-6 flex flex-wrap items-center gap-x-8 gap-y-2 text-3xl capitalize text-white/90">
        <span className="flex items-center gap-3"><CalendarDays className="h-8 w-8" />{longDay(ev.start_date)}{ev.end_date && ev.end_date !== ev.start_date ? ` al ${longDay(ev.end_date)}` : ''}</span>
        {ev.start_time && <span className="flex items-center gap-3"><Clock className="h-8 w-8" />{ev.start_time}</span>}
        {ev.location && <span className="flex items-center gap-3 normal-case"><MapPin className="h-8 w-8" />{ev.location}</span>}
      </p>
      <span className="relative mt-8 w-fit rounded-full bg-white/20 px-8 py-3 text-4xl font-bold backdrop-blur">{countdown(until(ev.start_date))}</span>
    </div>
  );
}

function UpcomingList({ items }) {
  return (
    <div className="flex h-full flex-col gap-4">
      <p className="text-2xl font-semibold uppercase tracking-[0.25em] text-[#E9C77B]">Próximas actividades</p>
      {items.map((ev, i) => {
        const [color, Icon] = cat(ev); const d = parse(ev.start_date);
        return (
          <div key={i} className="flex items-center gap-5 rounded-2xl bg-white/[0.06] p-4">
            <div className="w-20 shrink-0 text-center"><p className="text-5xl font-bold leading-none" style={{ color }}>{d.getDate()}</p><p className="text-lg uppercase text-white/60">{MONTHS[d.getMonth()].slice(0, 3)}</p></div>
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl" style={{ background: `${color}33`, color }}><Icon className="h-8 w-8" /></div>
            <div className="min-w-0"><p className="truncate text-3xl font-semibold">{ev.title}</p><p className="truncate text-xl text-white/65">{[ev.start_time, ev.location].filter(Boolean).join(' · ') || ev.audience_text}</p></div>
          </div>
        );
      })}
    </div>
  );
}

function MonthBoard({ items, month }) {
  const list = items.filter((e) => e.start_date.slice(0, 7) === month);
  const d = parse(`${month}-01`);
  return (
    <div className="flex h-full flex-col">
      <p className="text-2xl font-semibold uppercase tracking-[0.25em] text-[#E9C77B]">Este mes</p>
      <h2 className="mb-6 text-7xl font-bold capitalize">{MONTHS[d.getMonth()]} {d.getFullYear()}</h2>
      <div className="grid flex-1 auto-rows-min grid-cols-2 gap-5">{list.length ? list.slice(0, 10).map((ev, i) => {
        const [color, Icon, label] = cat(ev);
        return <div key={i} className="flex items-center gap-5 rounded-2xl border-l-8 bg-white/[0.06] p-5" style={{ borderColor: color }}>
          <Icon className="h-10 w-10 shrink-0" style={{ color }} />
          <div className="min-w-0"><p className="truncate text-3xl font-semibold">{ev.title}</p><p className="text-xl capitalize text-white/65">{longDay(ev.start_date)}{ev.start_time ? ` · ${ev.start_time}` : ''} · {label}</p></div>
        </div>;
      }) : <p className="text-3xl text-white/60">No hay más actividades este mes.</p>}</div>
    </div>
  );
}

function VerseSlide({ verse }) {
  return (
    <div className="flex h-full flex-col items-center justify-center px-24 text-center">
      <BookOpen className="mb-8 h-16 w-16 text-[#E9C77B]" />
      <p className="font-['Spectral'] text-6xl leading-tight">«{verse.text}»</p>
      <p className="mt-10 text-4xl font-semibold text-[#E9C77B]">{verse.ref}</p>
      <p className="mt-2 text-xl text-white/40">Reina-Valera 1909</p>
    </div>
  );
}

export default function CalendarioPantallaPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [slide, setSlide] = useState(0);
  const load = useCallback(() => { axios.get(`${API}/api/calendar/display`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData((d) => d || { items: [] })); }, [API, getAuthHeaders]);
  useEffect(() => { load(); const t = setInterval(load, 5 * 60 * 1000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setSlide((s) => s + 1), 15000); return () => clearInterval(t); }, []);
  const verse = useMemo(() => VERSES[Math.floor(slide / 3) % VERSES.length], [slide]);
  const items = data?.items || [];
  const next = items[0];
  const month = (data?.today || new Date().toISOString()).slice(0, 7);
  const which = slide % 3; // 0: lo que viene, 1: el mes, 2: versículo
  const full = () => { try { document.documentElement.requestFullscreen?.(); } catch { /* el navegador no lo permite */ } };

  return (
    <div className="flex h-screen w-screen cursor-none flex-col overflow-hidden bg-[#0b1426] p-10 text-white" data-testid="calendar-screen" onMouseMove={(e) => { e.currentTarget.style.cursor = 'default'; }}>
      <header className="mb-8 flex items-center justify-between">
        <div className="flex items-center gap-5">
          <img src="/logo-iglesia.png" alt="" className="h-16 w-auto rounded-2xl bg-white/90 p-1" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
          <div><p className="text-2xl font-semibold uppercase tracking-[0.3em] text-[#E9C77B]">Casa de Oración Ven y Ve</p><h1 className="text-4xl font-bold">Calendario 360</h1></div>
        </div>
        <div className="flex items-center gap-6">
          <button type="button" onClick={full} className="rounded-xl bg-white/10 p-3 hover:bg-white/20" aria-label="Pantalla completa"><Maximize className="h-7 w-7" /></button>
          <Clock24 />
        </div>
      </header>
      <main className="min-h-0 flex-1">
        {!data ? <p className="text-3xl text-white/60">Cargando…</p> : !items.length ? <VerseSlide verse={verse} /> : (
          which === 0 ? <div className="grid h-full grid-cols-[1.4fr_1fr] gap-10"><Hero ev={next} /><UpcomingList items={items.slice(1, 6)} /></div>
            : which === 1 ? <MonthBoard items={items} month={month} />
              : <VerseSlide verse={verse} />
        )}
      </main>
      <footer className="mt-6 flex items-center justify-center gap-3">{[0, 1, 2].map((i) => <span key={i} className={`h-2.5 rounded-full transition-all ${which === i ? 'w-10 bg-[#E9C77B]' : 'w-2.5 bg-white/30'}`} />)}</footer>
    </div>
  );
}
