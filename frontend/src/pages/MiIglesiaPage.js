import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { AlertOctagon, CheckCircle2, ChevronRight, Church, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

// El estado siempre lleva ícono + palabra, nunca solo color.
const LEVEL = {
  red: { label: 'Necesita atención', Icon: AlertOctagon, ring: 'border-[#dc3c3d]', pill: 'bg-[#fdecec] text-[#b42324]' },
  yellow: { label: 'Vigilar', Icon: TriangleAlert, ring: 'border-[#fbb315]', pill: 'bg-[#fff6dd] text-[#8a5a00]' },
  green: { label: 'Va bien', Icon: CheckCircle2, ring: 'border-[#0aac23]', pill: 'bg-[#e8f7ea] text-[#067a19]' },
  none: { label: 'Sin datos aún', Icon: CheckCircle2, ring: 'border-[#D9D4C7]', pill: 'bg-slate-100 text-slate-600' },
};

function Pill({ level }) {
  const l = LEVEL[level] || LEVEL.none;
  return <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${l.pill}`}><l.Icon className="h-3 w-3" aria-hidden />{l.label}</span>;
}

function HealthBanner({ health }) {
  if (!health) return null;
  const c = health.counts || {};
  const total = health.total || 0;
  const share = (n) => (total ? `${(100 * n) / total}%` : '0%');
  return (
    <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm lg:p-5" aria-label="Salud general" data-testid="church-health">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-slate-500">Salud general de la iglesia</p>
          <p className="mt-1 text-4xl font-bold text-[#101D36]">{health.overall != null ? `${health.overall}%` : '—'}<span className="ml-2 align-middle text-sm font-normal text-slate-500">de avance promedio</span></p>
        </div>
        <Pill level={health.health} />
      </div>
      {total > 0 && (
        <>
          <div className="mt-3 flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`${c.green || 0} van bien, ${c.yellow || 0} en atención, ${c.red || 0} necesitan ayuda`}>
            <span className="rounded-l-full bg-[#0aac23]" style={{ width: share(c.green || 0) }} />
            <span className="bg-[#fbb315]" style={{ width: share(c.yellow || 0) }} />
            <span className="rounded-r-full bg-[#dc3c3d]" style={{ width: share(c.red || 0) }} />
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
            <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-4 w-4 text-[#067a19]" />{c.green || 0} van bien</span>
            <span className="inline-flex items-center gap-1"><TriangleAlert className="h-4 w-4 text-[#8a5a00]" />{c.yellow || 0} en atención</span>
            <span className="inline-flex items-center gap-1"><AlertOctagon className="h-4 w-4 text-[#b42324]" />{c.red || 0} necesitan ayuda</span>
            <span className="text-slate-500">de {total} responsables</span>
          </div>
        </>
      )}
    </section>
  );
}

function Alerts({ alerts, pastoral }) {
  const title = pastoral ? 'Asuntos delicados de hoy' : 'Lo que requiere tu atención';
  return (
    <section aria-label={title} data-testid="church-alerts">
      <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">{title}</h2>
      {alerts.length === 0 ? (
        <div className="flex items-center gap-2 rounded-2xl border border-[#E8E5DE] bg-white p-4 text-[15px] text-[#067a19]"><CheckCircle2 className="h-5 w-5" />{pastoral ? 'No hay asuntos delicados hoy: ninguna necesidad urgente, caso escalado ni solicitud vencida.' : 'No hay alertas hoy. Todo lo importante está atendido.'}</div>
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2">
          {alerts.map((a, i) => {
            const l = LEVEL[a.level] || LEVEL.yellow;
            return (
              <li key={i}>
                <Link to={a.link} className={`flex h-full items-start gap-3 rounded-xl border-l-4 ${l.ring} bg-white p-3 shadow-sm transition hover:shadow-md`}>
                  <l.Icon className={`mt-0.5 h-5 w-5 shrink-0 ${a.level === 'red' ? 'text-[#b42324]' : 'text-[#8a5a00]'}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-bold uppercase tracking-wide text-[#9A7A2F]">{a.area} · {l.label}</span>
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

const STRIPE = { red: 'bg-[#dc3c3d]', yellow: 'bg-[#fbb315]', green: 'bg-[#0aac23]', none: 'bg-[#D9D4C7]' };

function ModuleCard({ s }) {
  return (
    <Link to={s.link} className="group flex h-full flex-col overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white shadow-sm transition hover:border-[#C8A951] hover:shadow-md" data-testid={`church-module-${s.key}`}>
      <span className={`h-1.5 w-full ${STRIPE[s.level] || STRIPE.none}`} aria-hidden />
      <div className="flex flex-1 flex-col p-4">
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-base font-bold text-[#101D36]">{s.title}</h3>
          <Pill level={s.level} />
        </div>
        <p className="mt-2 text-3xl font-bold text-[#101D36]">{s.main}<span className="ml-2 text-sm font-normal text-slate-500">{s.main_label}</span></p>
        <ul className="mt-2 flex-1 space-y-0.5 text-sm text-slate-700">
          {(s.facts || []).map((f) => <li key={f}>· {f}</li>)}
        </ul>
        <span className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-[#0879BE] group-hover:underline">Entrar y ver por rama <ChevronRight className="h-4 w-4" /></span>
      </div>
    </Link>
  );
}

// Recuadro pequeño de un área (para el inicio): nombre, número y estado.
function AreaTile({ s }) {
  const l = LEVEL[s.level] || LEVEL.none;
  return (
    <Link to={s.link} className="flex h-full flex-col overflow-hidden rounded-xl border border-[#E8E5DE] bg-white shadow-sm transition hover:border-[#C8A951] hover:shadow-md" data-testid={`church-tile-${s.key}`}>
      <span className={`h-1 w-full ${STRIPE[s.level] || STRIPE.none}`} aria-hidden />
      <span className="flex flex-1 flex-col gap-1 p-3">
        <span className="text-[13px] font-bold leading-tight text-[#101D36]">{s.title}</span>
        <span className="text-xl font-bold text-[#101D36]">{s.main}<span className="ml-1 text-xs font-normal text-slate-500">{s.main_label}</span></span>
        <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${l.pill.split(' ').filter((c) => c.startsWith('text-')).join(' ')}`}><l.Icon className="h-3 w-3" aria-hidden />{l.label}</span>
      </span>
    </Link>
  );
}

function Areas({ sections, small }) {
  return (
    <section aria-label="Cada área de la iglesia">
      <h2 className="mb-2 px-1 text-xs font-bold uppercase tracking-wider text-slate-500">Cada área de la iglesia</h2>
      {small ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">{sections.map((s) => <AreaTile key={s.key} s={s} />)}</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">{sections.map((s) => <ModuleCard key={s.key} s={s} />)}</div>
      )}
    </section>
  );
}

// Resumen corto para el inicio de la pastora: la salud y lo más sensible, antes de «Mi día».
export function ChurchSnapshot() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  useEffect(() => {
    axios.get(`${API}/api/my-church/overview`, getAuthHeaders()).then((r) => setData(r.data)).catch(() => setData(false));
  }, [API, getAuthHeaders]);
  if (data === false) return null;
  if (!data) return <div className="flex items-center gap-2 rounded-2xl border border-[#E8E5DE] bg-white p-4 text-slate-600"><Loader2 className="h-5 w-5 animate-spin" />Revisando cómo está la iglesia…</div>;
  const alerts = data.alerts || [];
  return (
    <section className="space-y-3" aria-label="Mi iglesia" data-testid="church-snapshot">
      <div className="flex items-center justify-between px-1">
        <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-500"><Church className="h-4 w-4" />Mi iglesia hoy</h2>
        <Link to="/mi-iglesia" className="inline-flex items-center gap-1 text-sm font-semibold text-[#0879BE]">Ver todo<ChevronRight className="h-4 w-4" /></Link>
      </div>
      <HealthBanner health={data.health} />
      <Areas sections={data.sections || []} small />
      {(alerts.length > 0 || !data.pastoral_view) && <Alerts alerts={alerts.slice(0, 4)} pastoral={data.pastoral_view} />}
      {alerts.length > 4 && <Link to="/mi-iglesia" className="block px-1 text-sm font-semibold text-[#0879BE]">Ver los otros {alerts.length - 4} asuntos</Link>}
    </section>
  );
}

export default function MiIglesiaPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try { setData((await axios.get(`${API}/api/my-church/overview`, getAuthHeaders())).data); setError(''); }
    catch (e) { setError(apiErrorMessage(e, 'No se pudo cargar «Mi iglesia»')); }
    finally { setLoading(false); }
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const today = new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
  const reds = (data?.alerts || []).filter((a) => a.level === 'red').length;
  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-16" data-testid="mi-iglesia-page">
      <header className="bg-[#101D36] px-4 pb-6 pt-5 text-white lg:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-sm capitalize text-[#D4B871]">{today}</p>
            <h1 className="mt-1 flex items-center gap-2 font-['Spectral'] text-3xl font-bold lg:text-4xl"><Church className="h-7 w-7 text-[#D4B871]" />Mi iglesia</h1>
            <p className="mt-1 text-[15px] text-white/80">{!data ? 'La situación actual de toda la iglesia, en una sola pantalla.' : reds ? `Hoy hay ${reds} ${reds === 1 ? 'asunto sensible' : 'asuntos sensibles'} que merecen tu atención.` : 'Hoy no hay asuntos sensibles. Aquí está cómo va cada área.'}</p>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={load} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/30 px-3 text-sm font-semibold">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}Actualizar
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-4 lg:px-8">
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!data && loading && <div className="flex items-center gap-2 p-6 text-slate-600"><Loader2 className="h-5 w-5 animate-spin" />Reuniendo los datos de todos los módulos…</div>}
        {data && (
          <>
            <HealthBanner health={data.health} />
            <Areas sections={data.sections || []} />
            <Alerts alerts={data.alerts || []} pastoral={data.pastoral_view} />
            <p className="px-1 text-xs text-slate-500">Actualizado {new Date(data.generated_at).toLocaleTimeString('es', { hour: 'numeric', minute: '2-digit' })}. Toca un área para entrar y ver, rama por rama, dónde está fallando.</p>
          </>
        )}
      </main>
    </div>
  );
}
