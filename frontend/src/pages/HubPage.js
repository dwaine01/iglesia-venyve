import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, Navigate, useParams } from 'react-router-dom';
import { AlertOctagon, CheckCircle2, ChevronRight, TriangleAlert } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { HUBS } from '../components/hubs';
import { navAllowed } from '../components/AppLayout';
import { useBoardAccess } from '../hooks/useBoardAccess';
import { isPastoralAuthority } from '../lib/accessControl';

export default function HubPage() {
  const { hubKey } = useParams();
  const { API, getAuthHeaders, user } = useAuth();
  const board = useBoardAccess();
  const [signals, setSignals] = useState({});
  const [church, setChurch] = useState(null);
  const hub = HUBS[hubKey];

  useEffect(() => {
    if (!hub) return;
    axios.get(`${API}/api/leadership-requests/my-day`, getAuthHeaders())
      .then((res) => setSignals(Object.fromEntries(res.data.blocks.map((b) => [b.key, b])))).catch(() => {});
    if (hubKey === 'supervision') axios.get(`${API}/api/accountability/tree`, getAuthHeaders()).then((res) => setChurch(res.data.church)).catch(() => {});
  }, [API, getAuthHeaders, hub, hubKey]);

  if (!hub) return <Navigate to="/mi-inicio" replace />;
  const Icon = hub.icon;
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid={`hub-${hubKey}`}>
      <header className="bg-[#101D36] px-4 pb-5 pt-7 text-white lg:px-8">
        <div className="mx-auto max-w-2xl lg:max-w-6xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><Icon className="h-4 w-4" />Centro</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">{hub.title}</h1>
          <p className="mt-1 text-sm text-white/70">{hub.subtitle}</p>
        </div>
      </header>
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-4 lg:max-w-6xl lg:px-8">
        {church && <Link to="/como-van-mis-lideres" className="flex flex-wrap items-center gap-4 rounded-2xl bg-white p-4 shadow-sm" data-testid="hub-church-health">
          <div><p className="text-xs font-semibold uppercase text-slate-500">Responsables al día</p><p className="text-4xl font-extrabold text-[#101D36]">{church.overall ?? '—'}{church.overall !== null && church.overall !== undefined ? '%' : ''}</p></div>
          <div className="flex flex-wrap gap-3 text-sm">
            <span className="inline-flex items-center gap-1 text-[#067a19]"><CheckCircle2 className="h-4 w-4" />{church.counts.green} van bien</span>
            <span className="inline-flex items-center gap-1 text-[#8a5a00]"><TriangleAlert className="h-4 w-4" />{church.counts.yellow} en atención</span>
            <span className="inline-flex items-center gap-1 text-[#b42324]"><AlertOctagon className="h-4 w-4" />{church.counts.red} necesitan ayuda</span>
            {church.counts.none > 0 && <span className="inline-flex items-center gap-1 text-slate-500">{church.counts.none} sin tareas aún</span>}
          </div>
          <ChevronRight className="ml-auto h-5 w-5 text-slate-400" />
        </Link>}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {hub.items.filter(([to]) => isPastoralAuthority(user) || navAllowed(user, to, board.allowed, true)).map(([to, ItemIcon, title, sub, signalKey]) => {
            const sig = signalKey && signals[signalKey];
            const count = sig?.count || 0;
            return (
              <Link key={to} to={to} className={`flex min-h-20 items-center gap-3 rounded-2xl border-2 bg-white px-4 py-3 shadow-sm transition hover:shadow-md ${sig?.urgent ? 'border-[#dc3c3d]' : count ? 'border-[#fbb315]' : 'border-transparent'}`} data-testid={`hub-item-${to.replace(/[^a-z0-9]+/gi, '-')}`}>
                <ItemIcon className="h-7 w-7 shrink-0 text-[#9A7A2F]" />
                <span className="min-w-0 flex-1">
                  <b className="block text-[16px] leading-snug text-[#101D36]">{title}</b>
                  <span className="text-sm text-slate-600">{sub}</span>
                  {count > 0 && <span className={`mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold ${sig.urgent ? 'bg-[#fdecec] text-[#b42324]' : 'bg-[#fff6dd] text-[#8a5a00]'}`}>{sig.urgent ? <AlertOctagon className="h-3.5 w-3.5" /> : <TriangleAlert className="h-3.5 w-3.5" />}{count} {sig.urgent ? 'urgentes' : 'pendientes'}</span>}
                </span>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
              </Link>
            );
          })}
        </div>
      </main>
    </div>
  );
}
