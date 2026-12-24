import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Headphones, Loader2, Radio } from 'lucide-react';

import { API_BASE } from '../lib/apiBase';

// Página pública (sin cuenta) que abre el QR: «Translation in English».
const API = API_BASE;

export default function InglesPage() {
  const [data, setData] = useState(null);
  useEffect(() => {
    const load = () => axios.get(`${API}/api/live-translation/public`).then((r) => setData(r.data)).catch(() => setData((d) => d || { live: false }));
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#101D36] px-6 py-10 text-center text-white">
      <img src="/logo-iglesia.png" alt="" className="mb-6 h-20 w-auto opacity-90" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
      <p className="text-sm uppercase tracking-[0.2em] text-[#C8A951]">Casa de Oración Ven y Ve</p>
      <h1 className="mt-2 text-3xl font-bold">Live translation in English</h1>
      {!data ? <Loader2 className="mt-10 h-8 w-8 animate-spin text-[#C8A951]" />
        : data.live ? <>
          <p className="mt-4 flex items-center gap-2 text-lg text-[#9be3a8]"><Radio className="h-5 w-5 animate-pulse" />Live now</p>
          <a href={data.listen_url} target="_blank" rel="noopener noreferrer" className="mt-8 inline-flex min-h-16 items-center gap-3 rounded-2xl bg-[#C8A951] px-8 text-xl font-bold text-[#101D36] shadow-lg" data-testid="ingles-listen"><Headphones className="h-7 w-7" />Listen now</a>
          <p className="mt-6 max-w-sm text-base text-slate-300">Put on your headphones and choose <b>English</b>. Keep this page open during the service.</p>
        </> : <p className="mt-8 max-w-sm text-lg text-slate-300" data-testid="ingles-off">The translation is not on right now. It starts when the service begins. This page will update by itself.</p>}
      <p className="mt-12 text-sm text-slate-400">Welcome! We are glad you are here.</p>
    </div>
  );
}
