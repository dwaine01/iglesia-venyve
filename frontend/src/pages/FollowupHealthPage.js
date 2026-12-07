import React from 'react';
import { Gauge } from 'lucide-react';

import { FollowupHealthPanel } from '../components/front-groups/FollowupHealthPanel';

// Seguimiento de visitas (semáforo) para la pastora, la coordinación general y Consolidación:
// toda la iglesia, y con un toque se entra a cada grupo frontal y sus ramas.
export default function FollowupHealthPage() {
  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-12" data-testid="followup-health-page">
      <header className="bg-[#101D36] px-4 py-6 text-white sm:px-6 lg:px-8">
        <div className="mx-auto max-w-4xl">
          <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-[#D4B871]"><Gauge className="h-3.5 w-3.5" />Grupos frontales</p>
          <h1 className="mt-1 font-['Spectral'] text-2xl font-bold">Seguimiento de visitas</h1>
          <p className="mt-1 text-[15px] text-white/80">¿Qué pasó con cada persona nueva que llegó a la iglesia? Toca un grupo para ver dónde está el estancamiento.</p>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-4 py-5 sm:px-6 lg:px-8"><FollowupHealthPanel /></main>
    </div>
  );
}
