import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AlertOctagon, ArrowLeft, CheckCircle2, ChevronRight, CircleDashed, Home, Loader2, Network, TriangleAlert, Users } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { ProgressCard } from '../components/progress/ProgressCard';

// Salud con ícono y texto (nunca solo color).
const HEALTH = {
  green: { label: 'Va bien', icon: CheckCircle2, cls: 'bg-[#e8f8eb] text-[#067a19]', border: 'border-[#0aac23]' },
  yellow: { label: 'Atención', icon: TriangleAlert, cls: 'bg-[#fff6dd] text-[#8a5a00]', border: 'border-[#fbb315]' },
  red: { label: 'Necesita ayuda', icon: AlertOctagon, cls: 'bg-[#fdecec] text-[#b42324]', border: 'border-[#dc3c3d]' },
  none: { label: 'Sin datos', icon: CircleDashed, cls: 'bg-slate-100 text-slate-600', border: 'border-slate-300' },
};
const SEG = { green: '#0aac23', yellow: '#fbb315', red: '#dc3c3d' };

function HealthBadge({ health }) {
  const h = HEALTH[health] || HEALTH.none; const Icon = h.icon;
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${h.cls}`}><Icon className="h-3.5 w-3.5" />{h.label}</span>;
}

// Barra apilada: cuántas personas van bien / atención / necesitan ayuda (con números visibles).
function PeopleBar({ counts, total }) {
  if (!total) return <p className="text-xs text-slate-500">Sin integrantes todavía</p>;
  const parts = ['green', 'yellow', 'red'].filter((k) => counts[k] > 0);
  return (
    <div>
      <div className="flex h-3 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={`${counts.green} van bien, ${counts.yellow} en atención, ${counts.red} necesitan ayuda`}>
        {parts.map((k) => <div key={k} style={{ width: `${(100 * counts[k]) / total}%`, background: SEG[k] }} className="h-3 first:rounded-l-full last:rounded-r-full" />)}
      </div>
      <p className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1"><CheckCircle2 className="h-3 w-3 text-[#067a19]" />{counts.green} bien</span>
        <span className="inline-flex items-center gap-1"><TriangleAlert className="h-3 w-3 text-[#8a5a00]" />{counts.yellow} atención</span>
        <span className="inline-flex items-center gap-1"><AlertOctagon className="h-3 w-3 text-[#b42324]" />{counts.red} necesitan ayuda</span>
      </p>
    </div>
  );
}

function GroupCard({ g }) {
  const h = HEALTH[g.health] || HEALTH.none;
  return (
    <Link to={`/como-van-mis-lideres?grupo=${g.front_group_id}`} className={`block rounded-2xl border-l-4 bg-white p-4 shadow-sm ${h.border}`} data-testid={`tree-group-${g.front_group_id}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold leading-snug text-[#101D36]">{g.name}</p>
          {g.leaders && <p className="text-sm text-slate-600">{g.leaders}</p>}
          <div className="mt-2 flex flex-wrap items-center gap-2"><HealthBadge health={g.health} /><span className="text-2xl font-extrabold text-[#101D36]">{g.overall ?? '—'}{g.overall !== null && g.overall !== undefined ? '%' : ''}</span></div>
          <div className="mt-2"><PeopleBar counts={g.counts} total={g.total} /></div>
          <p className="mt-1 text-xs text-slate-500">{g.total} integrantes · {g.children} {g.children === 1 ? 'rama' : 'ramas'} · {g.cells} {g.cells === 1 ? 'célula' : 'células'}</p>
        </div>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-slate-400" />
      </div>
    </Link>
  );
}

function CellCard({ c }) {
  const h = HEALTH[c.health] || HEALTH.none;
  return (
    <Link to={`/mis-celulas/${c.cell_id}`} className={`block rounded-2xl border-l-4 bg-white p-4 shadow-sm ${h.border}`} data-testid={`tree-cell-${c.cell_id}`}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1 text-[16px] font-bold text-[#101D36]"><Home className="h-4 w-4 text-[#9A7A2F]" />{c.name}</p>
          <p className="text-sm text-slate-600">{c.meeting}{c.leader ? ` · ${c.leader}` : ''} · {c.total}/{c.capacity} integrantes</p>
          <div className="mt-1 flex flex-wrap items-center gap-2"><HealthBadge health={c.health} />
            <span className="text-xs text-slate-600">{c.days_since_report === null ? 'Sin reporte B-02' : c.days_since_report === 0 ? 'Reportó hoy' : `Último B-02 hace ${c.days_since_report} días`}</span></div>
        </div>
        <ChevronRight className="mt-1 h-5 w-5 shrink-0 text-slate-400" />
      </div>
    </Link>
  );
}

export function PersonAvancePage() {
  const { personId } = useParams();
  return (
    <div className="min-h-screen bg-[#F8F6F0]"><main className="mx-auto max-w-2xl lg:max-w-5xl space-y-3 px-4 py-4">
      <button type="button" onClick={() => window.history.back()} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600"><ArrowLeft className="h-4 w-4" />Volver</button>
      <ProgressCard personId={personId} title="Avance de la persona" />
    </main></div>
  );
}

export default function LideresPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params] = useSearchParams();
  const groupId = params.get('grupo');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setData(null); setError('');
    axios.get(`${API}/api/accountability/tree`, { ...getAuthHeaders(), params: groupId ? { group_id: groupId } : {} })
      .then((res) => setData(res.data)).catch((e) => setError(apiErrorMessage(e, 'No se pudo cargar')));
  }, [API, getAuthHeaders, groupId]);

  const title = data?.whole_church ? '¿Cómo van mis líderes?' : '¿Cómo va mi equipo?';
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="leaders-tree-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white">
        <div className="mx-auto max-w-2xl lg:max-w-5xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><Network className="h-4 w-4" />Grupos frontales</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">{data?.group ? data.group.name : title}</h1>
          <p className="mt-1 text-sm text-white/70">{data?.group ? (data.group.leaders || '') : 'Si un equipo está en verde, va bien. Entra a los que estén en amarillo o rojo para ver qué lo afecta.'}</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl lg:max-w-5xl space-y-4 px-4 py-4">
        {groupId && <Link to={data?.parent_group_id ? `/como-van-mis-lideres?grupo=${data.parent_group_id}` : '/como-van-mis-lideres'} className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600"><ArrowLeft className="h-4 w-4" />Subir un nivel</Link>}
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        {data && !data.group && data.church && <section className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-sm font-semibold text-slate-600">Toda la iglesia</p>
          <div className="mt-1 flex items-center gap-2"><span className="text-3xl font-extrabold text-[#101D36]">{data.church.overall ?? '—'}{data.church.overall !== null ? '%' : ''}</span><HealthBadge health={data.church.health} /></div>
          <div className="mt-2"><PeopleBar counts={data.church.counts} total={data.church.total} /></div>
        </section>}
        {data?.group && <section className="rounded-2xl bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2"><span className="text-3xl font-extrabold text-[#101D36]">{data.group.overall ?? '—'}{data.group.overall !== null ? '%' : ''}</span><HealthBadge health={data.group.health} /></div>
          <div className="mt-2"><PeopleBar counts={data.group.counts} total={data.group.total} /></div>
        </section>}
        {data && data.groups.length > 0 && <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#101D36]">{data.group ? 'Ramas de este grupo' : 'Equipos frontales'}</h2>
          <div className="grid gap-2 lg:grid-cols-2">{data.groups.map((g) => <GroupCard key={g.front_group_id} g={g} />)}</div>
        </section>}
        {data?.cells?.length > 0 && <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#101D36]">Células</h2>
          <div className="grid gap-2 lg:grid-cols-2">{data.cells.map((c) => <CellCard key={c.cell_id} c={c} />)}</div>
        </section>}
        {data?.members?.length > 0 && <section className="space-y-2">
          <h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><Users className="h-5 w-5 text-[#9A7A2F]" />Integrantes</h2>
          <ul className="divide-y rounded-2xl bg-white shadow-sm">{data.members.map((m) => (
            <li key={m.person_id}><Link to={`/avance/${m.person_id}`} className="flex min-h-14 items-center gap-2 px-4 py-2">
              <span className="min-w-0 flex-1 text-[15px] font-semibold text-[#101D36]">{m.name}</span>
              <span className="text-sm font-bold text-[#101D36]">{m.overall ?? '—'}{m.overall !== null && m.overall !== undefined ? '%' : ''}</span>
              <HealthBadge health={m.color} /><ChevronRight className="h-4 w-4 text-slate-400" />
            </Link></li>
          ))}</ul>
        </section>}
        {data && !data.groups.length && !data.members.length && !(data.cells || []).length && <p className="rounded-2xl bg-white p-4 text-slate-600">No hay equipos para mostrar.</p>}
        <p className="text-xs text-slate-500">La salud sale del avance de cada persona (exámenes, formularios, seguimiento, Consolidación y trabajos). Rojo: promedio menor de 70% o un tercio del equipo necesita ayuda. Amarillo: menor de 80% o alguien necesita ayuda. Una célula activa sin reporte B-02 en 14 días sale en rojo.</p>
      </main>
    </div>
  );
}
