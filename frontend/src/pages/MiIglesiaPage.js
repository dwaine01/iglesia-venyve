import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertOctagon, CheckCircle2, ChevronDown, ChevronRight, Church, CircleDashed, Info, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';

import { VerseCard } from '../components/common/VerseCard';
import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

// El estado siempre lleva ícono + palabra, nunca solo color.
const LEVEL = {
  red: { label: 'Necesita atención', Icon: AlertOctagon, bar: '#dc3c3d', ink: 'text-[#b42324]', pill: 'bg-[#fdecec] text-[#b42324]', ring: 'border-[#dc3c3d]' },
  yellow: { label: 'Vigilar', Icon: TriangleAlert, bar: '#fbb315', ink: 'text-[#8a5a00]', pill: 'bg-[#fff6dd] text-[#8a5a00]', ring: 'border-[#fbb315]' },
  green: { label: 'Va bien', Icon: CheckCircle2, bar: '#0aac23', ink: 'text-[#067a19]', pill: 'bg-[#e8f7ea] text-[#067a19]', ring: 'border-[#0aac23]' },
  none: { label: 'Sin datos aún', Icon: CircleDashed, bar: '#cbd5e1', ink: 'text-slate-600', pill: 'bg-slate-100 text-slate-600', ring: 'border-[#D9D4C7]' },
  info: { label: 'Información', Icon: Info, bar: '#cbd5e1', ink: 'text-slate-600', pill: 'bg-slate-100 text-slate-600', ring: 'border-[#D9D4C7]' },
};
const SEG = { green: '#0aac23', yellow: '#fbb315', red: '#dc3c3d' };
const pct = (v) => (v == null ? '—' : `${Math.round(v)}%`);

function Pill({ level }) {
  const l = LEVEL[level] || LEVEL.none;
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${l.pill}`}><l.Icon className="h-3 w-3" aria-hidden />{l.label}</span>;
}

// Medidor circular de 0 a 100.
function Gauge({ score, level, size = 132 }) {
  const r = 52; const c = 2 * Math.PI * r; const v = Math.max(0, Math.min(100, score || 0));
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={`Salud general ${pct(score)}`} className="shrink-0">
      <circle cx="60" cy="60" r={r} fill="none" stroke="#EFECE4" strokeWidth="12" />
      {score != null && <circle cx="60" cy="60" r={r} fill="none" stroke={(LEVEL[level] || LEVEL.none).bar} strokeWidth="12" strokeLinecap="round"
        strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 60 60)" />}
      <text x="60" y="60" textAnchor="middle" fontSize="28" fontWeight="800" fill="#101D36">{pct(score)}</text>
      <text x="60" y="80" textAnchor="middle" fontSize="11" fill="#64748b">de 100</text>
    </svg>
  );
}

// Barra apilada verde/amarillo/rojo con números y nombres visibles.
function SegBar({ segments, total, unit }) {
  const parts = segments.filter((s) => s.count > 0);
  if (!total) return <p className="text-xs text-slate-500">Todavía no hay {unit || 'datos'} para medir.</p>;
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full" role="img" aria-label={segments.map((s) => `${s.count} ${s.label}`).join(', ')}>
        {parts.map((s) => <span key={s.color} className="h-3 first:rounded-l-full last:rounded-r-full" style={{ width: `${(100 * s.count) / total}%`, background: SEG[s.color] }} />)}
      </div>
      <ul className="mt-1.5 space-y-0.5 text-[13px] text-slate-700">
        {segments.filter((s) => s.label !== '—').map((s) => {
          const Icon = LEVEL[s.color].Icon;
          return <li key={s.color} className="flex items-center gap-1.5"><Icon className={`h-3.5 w-3.5 ${LEVEL[s.color].ink}`} aria-hidden /><b className="text-[#101D36]">{s.count}</b> {s.label}</li>;
        })}
      </ul>
    </div>
  );
}

function HowItWorks() {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-3 border-t border-[#EFECE4] pt-2">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-[#0879BE]">
        <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />¿Cómo se calcula?
      </button>
      {open && (
        <ul className="mt-1 list-disc space-y-1 pl-5 text-sm text-slate-700">
          <li>Cada área cuenta sus cosas en <b>verde</b> (va bien), <b>amarillo</b> (vigilar) y <b>rojo</b> (atrasado o urgente).</li>
          <li>Puntaje del área: los verdes cuentan completo y los amarillos la mitad, sobre el total. Ejemplo: 8 células reportaron esta semana, 2 tienen reporte viejo y ninguna está sin reporte = 90%.</li>
          <li>80% o más: va bien. De 60% a 79%: vigilar. Menos de 60%: necesita atención.</li>
          <li>La salud general es el promedio de las áreas que se miden, cada hecho una sola vez. Grupos frontales y «Líderes al día» se muestran pero no se suman, porque repiten lo que ya cuentan Consolidación, Visitas, Reportes y Exámenes. Membresía, bautismos, finanzas y otras áreas informativas muestran sus números pero no bajan la salud.</li>
        </ul>
      )}
    </div>
  );
}

// Salud general: medidor + cuántas áreas en cada color + gráfica de áreas de peor a mejor.
function HealthPanel({ health, compact }) {
  if (!health) return null;
  const c = health.counts || {};
  const l = LEVEL[health.level] || LEVEL.none;
  const ranking = health.ranking || [];
  return (
    <section className={`rounded-2xl border-t-4 ${l.ring} bg-white p-4 shadow-sm lg:p-5`} aria-label="Salud general de la iglesia" data-testid="church-health">
      <div className={`grid items-center gap-5 ${compact ? '' : 'lg:grid-cols-[minmax(0,22rem)_1fr]'}`}>
        <div className="flex items-center gap-4">
          <Gauge score={health.score} level={health.level} size={compact ? 108 : 132} />
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Salud general de la iglesia</p>
            <div className="mt-1"><Pill level={health.level} /></div>
            <p className="mt-1 text-sm text-slate-600">Promedio de {health.areas} áreas medidas</p>
            <p className="mt-1 flex flex-wrap gap-x-3 text-sm">
              <span className="inline-flex items-center gap-1 text-[#067a19]"><CheckCircle2 className="h-4 w-4" />{c.green || 0} bien</span>
              <span className="inline-flex items-center gap-1 text-[#8a5a00]"><TriangleAlert className="h-4 w-4" />{c.yellow || 0} vigilar</span>
              <span className="inline-flex items-center gap-1 text-[#b42324]"><AlertOctagon className="h-4 w-4" />{c.red || 0} atención</span>
            </p>
          </div>
        </div>
        {!compact && ranking.length > 0 && (
          <div>
            <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-500">Cada área, de la que más necesita a la que mejor va</p>
            <p className="mb-2 flex flex-wrap gap-x-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: SEG.green }} />va bien</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: SEG.yellow }} />a medias</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm" style={{ background: SEG.red }} />falta o atrasado</span>
            </p>
            <ul className="space-y-1">
              {ranking.map((a) => (
                <li key={a.key}>
                  <Link to={a.link} state={{ fromChurch: true }} className="grid grid-cols-[minmax(6.5rem,11rem)_1fr_2.75rem] items-center gap-2 rounded-lg px-1 py-1 hover:bg-[#F8F6F0]">
                    <span className="truncate text-[13px] font-semibold text-[#101D36]">{a.title}</span>
                    {a.total > 0 && a.segments ? (
                      // Barra por partes: lo verde, lo amarillo y lo rojo de cada área, para que se note la diferencia.
                      <span className="flex h-3 gap-[2px] overflow-hidden rounded-full bg-[#EFECE4]" role="img" aria-label={a.segments.filter((x) => x.label !== '—').map((x) => `${x.count} ${x.label}`).join(', ')}>
                        {a.segments.filter((x) => x.count > 0).map((x) => <span key={x.color} className="block h-3 first:rounded-l-full last:rounded-r-full" style={{ width: `${(100 * x.count) / a.total}%`, background: SEG[x.color] }} />)}
                      </span>
                    ) : (
                      <span className="h-3 overflow-hidden rounded-full bg-[#EFECE4]"><span className="block h-3 rounded-full" style={{ width: `${Math.max(2, a.score)}%`, background: (LEVEL[a.level] || LEVEL.none).bar }} /></span>
                    )}
                    <span className="text-right text-[13px] font-bold text-[#101D36]">{pct(a.score)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {!compact && <HowItWorks />}
    </section>
  );
}

function Alerts({ alerts, pastoral }) {
  const title = pastoral ? 'Asuntos delicados de hoy' : 'Lo que requiere tu atención';
  return (
    <section aria-label={title} data-testid="church-alerts">
      <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h2>
      {alerts.length === 0 ? (
        <div className="flex items-center gap-2 rounded-2xl border border-[#E8E5DE] bg-white p-4 text-[15px] text-[#067a19]"><CheckCircle2 className="h-5 w-5" />{pastoral ? 'No hay asuntos delicados hoy: ninguna necesidad urgente, caso escalado ni solicitud pendiente.' : 'No hay alertas hoy.'}</div>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {alerts.map((a, i) => {
            const l = LEVEL[a.level] || LEVEL.yellow;
            return (
              <li key={i}>
                <Link to={a.link} state={{ fromChurch: true }} className={`flex h-full items-start gap-3 rounded-xl border-l-4 ${l.ring} bg-white p-3 shadow-sm transition hover:shadow-md`}>
                  <l.Icon className={`mt-0.5 h-5 w-5 shrink-0 ${l.ink}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-bold uppercase tracking-wide text-[#9A7A2F]">{a.area}</span>
                    <span className="block text-[15px] leading-snug text-[#101D36]">{a.text}</span>
                  </span>
                  <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ModuleCard({ s }) {
  const l = LEVEL[s.level] || LEVEL.none;
  const isInfo = s.score == null && s.level === 'info';
  return (
    <Link to={s.link} state={{ fromChurch: true }} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white shadow-sm transition hover:border-[#C8A951] hover:shadow-md" data-testid={`church-module-${s.key}`}>
      <span className="h-1.5 w-full" style={{ background: l.bar }} aria-hidden />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-bold text-[#101D36]">{s.title}</h3>
          <Pill level={s.level} />
        </div>
        {isInfo ? (
          <p className="mt-2 text-3xl font-bold text-[#101D36]">{s.main}<span className="ml-2 text-sm font-normal text-slate-500">{s.main_label}</span></p>
        ) : (
          <p className="mt-2 text-3xl font-bold text-[#101D36]">{pct(s.score)}<span className="ml-2 text-sm font-normal text-slate-500">{s.total ? `de ${s.total} ${s.unit}` : ''}</span></p>
        )}
        <p className="mt-1 text-[13px] leading-snug text-slate-500">{s.measure}</p>
        {s.index_note && <p className="mt-1 rounded-lg bg-slate-50 px-2 py-1 text-[12px] leading-snug text-slate-500">{s.index_note}</p>}
        {!isInfo && <div className="mt-2"><SegBar segments={s.segments || []} total={s.total} unit={s.unit} /></div>}
        {(s.facts || []).length > 0 && <ul className="mt-2 space-y-0.5 text-sm text-slate-700">{s.facts.map((f) => <li key={f}>· {f}</li>)}</ul>}
        <span className="mt-auto inline-flex items-center gap-1 pt-3 text-sm font-semibold text-[#0879BE] group-hover:underline">Entrar y ver el detalle <ChevronRight className="h-4 w-4" /></span>
      </div>
    </Link>
  );
}

function Areas({ sections }) {
  const scored = sections.filter((s) => s.level !== 'info');
  const infos = sections.filter((s) => s.level === 'info');
  const grid = 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
  const Card = ModuleCard;
  return (
    <>
      <section aria-label="Cómo va cada área">
        <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">Cómo va cada área</h2>
        <div className={grid}>{scored.map((s) => <Card key={s.key} s={s} />)}</div>
      </section>
      {infos.length > 0 && (
        <section aria-label="Otros números de la iglesia">
          <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">Otros números de la iglesia</h2>
          <div className={grid}>{infos.map((s) => <Card key={s.key} s={s} />)}</div>
        </section>
      )}
    </>
  );
}

// En «Mi día» solo un aviso corto: la salud y los asuntos delicados, con un botón a «Mi iglesia».
export function ChurchSnapshot() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => {
    axios.get(`${API}/api/my-church/overview`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData(false));
  }, [API, getAuthHeaders]);
  if (!data) return null;
  const h = data.health || {};
  const l = LEVEL[h.level] || LEVEL.none;
  const delicate = (data.alerts || []).length;
  return (
    <Link to="/mi-iglesia" className={`flex items-center gap-3 rounded-2xl border-l-4 ${l.ring} bg-white p-3 shadow-sm transition hover:shadow-md`} data-testid="church-snapshot">
      <Gauge score={h.score} level={h.level} size={64} />
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">Mi iglesia hoy</span>
        <span className={`flex items-center gap-1 text-[15px] font-bold ${l.ink}`}><l.Icon className="h-4 w-4" aria-hidden />{l.label}</span>
        <span className="block text-sm text-slate-600">{delicate ? `${delicate} ${delicate === 1 ? 'asunto delicado' : 'asuntos delicados'} · ` : ''}{h.counts ? `${h.counts.red} áreas necesitan atención` : ''}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-[#0879BE]">Ver<ChevronRight className="h-4 w-4" /></span>
    </Link>
  );
}

export default function MiIglesiaPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (force = false) => {
    setLoading(true);
    try { setData((await axios.get(`${API}/api/my-church/overview`, { ...getAuthHeaders(), params: force ? { refresh: 1 } : {} })).data); setError(''); }
    catch (e) { setError(apiErrorMessage(e, 'No se pudo cargar «Mi iglesia»')); }
    finally { setLoading(false); }
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const today = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const h = data?.health;
  const summary = !h || h.score == null ? 'La situación actual de toda la iglesia, en una sola pantalla.'
    : `La iglesia está en ${Math.round(h.score)}%: ${h.counts.green} áreas van bien, ${h.counts.yellow} para vigilar y ${h.counts.red} necesitan atención.`;
  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-16" data-testid="mi-iglesia-page">
      <header className="bg-[#101D36] px-4 pb-6 pt-5 text-white lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm capitalize text-[#D4B871]">{today}</p>
            <h1 className="mt-1 flex items-center gap-2 font-['Spectral'] text-3xl font-bold lg:text-4xl"><Church className="h-7 w-7 text-[#D4B871]" />Mi iglesia</h1>
            <p className="mt-1 text-[15px] text-white/80">{summary}</p>
          </div>
          <button type="button" onClick={() => load(true)} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/30 px-3 text-sm font-semibold">
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Actualizar
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-4 lg:px-8">
        <VerseCard />
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!data && loading && <div className="flex items-center gap-2 p-6 text-slate-600"><Loader2 className="h-5 w-5 animate-spin" />Reuniendo los datos de todos los módulos…</div>}
        {data && (
          <>
            <HealthPanel health={data.health} />
            <Alerts alerts={data.alerts || []} pastoral={data.pastoral_view} />
            <Areas sections={data.sections || []} />
            <p className="px-1 text-xs text-slate-500">Actualizado {new Date(data.generated_at).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}. Toca un área para entrar y ver, rama por rama, dónde está fallando.</p>
          </>
        )}
      </main>
    </div>
  );
}
