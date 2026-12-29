import React, { Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { canViewProcesses } from '../lib/accessControl';

/* «Cómo va la iglesia»: los tres paneles de números (general, procesos y estadísticas) en un solo lugar,
 * con botones arriba. Cada panel sigue siendo el mismo de antes. */
const DashboardGeneralPage = React.lazy(() => import('./DashboardGeneralPage'));
const ProcessesDashboardPage = React.lazy(() => import('./processes/ProcessesDashboardPage'));
const GlobalStatsPage = React.lazy(() => import('./GlobalStatsPage'));

const VIEWS = [['general', 'Números de la iglesia', DashboardGeneralPage], ['procesos', 'Procesos', ProcessesDashboardPage], ['tendencias', 'Tendencias', GlobalStatsPage]];

export default function ComoVaLaIglesiaPage() {
  const [params, setParams] = useSearchParams();
  const { user } = useAuth();
  const views = VIEWS.filter(([key]) => key !== 'procesos' || canViewProcesses(user));
  const view = views.find(([key]) => key === params.get('ver')) || views[0];
  const Page = view[2];
  return <div>
    <div className="sticky top-0 z-10 flex gap-1.5 overflow-x-auto bg-[#F8F6F0] px-4 py-2 shadow-sm" data-testid="como-va-tabs">
      {views.map(([key, label]) => <button type="button" key={key} onClick={() => setParams({ ver: key })}
        className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${view[0] === key ? 'bg-[#101D36] text-white' : 'bg-white text-slate-700 shadow-sm'}`}>{label}</button>)}
    </div>
    <Suspense fallback={<div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}><Page /></Suspense>
  </div>;
}
