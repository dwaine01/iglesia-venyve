import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Footprints, UserCheck, UserPlus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Link } from 'react-router-dom';

import { useAuth } from '../../context/AuthContext';

/** Trabajo de precélula de esta semana: quién salió a evangelizar (su B-002 con esta célula) y quién no.
 * Solo lo ven el líder, el colíder y la supervisión de la célula (y pastora/coordinación). */
export function PrecellWeekCard({ cellId }) {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [asking, setAsking] = useState(null); // integrante al que se va a hacer obrero
  const [agreed, setAgreed] = useState(false);
  const load = useCallback(() => {
    if (!cellId) return;
    axios.get(`${API}/api/precell/cell/${cellId}`, getAuthHeaders()).then((res) => setData(res.data)).catch(() => setData(null));
  }, [API, getAuthHeaders, cellId]);
  useEffect(() => { load(); }, [load]);
  const mark = (person, worker) => axios.put(`${API}/api/precell/cell/${cellId}/worker`, { person_id: person.person_id, worker, agreed: worker }, getAuthHeaders())
    .then(() => { setAsking(null); setAgreed(false); toast.success(worker ? `${person.name} ahora es obrero de la célula` : `${person.name} ya no es obrero`); load(); })
    .catch(() => toast.error('No se pudo cambiar'));
  if (!data) return null;
  const { totals } = data;
  return (
    <section className="space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="precell-week">
      <div>
        <h2 className="flex items-center gap-2 text-lg font-bold text-[#101D36]"><Footprints className="h-5 w-5 text-[#9A7A2F]" />Trabajo de precélula · esta semana</h2>
        <p className="text-sm text-slate-600">Solo se le pide al líder, al colíder y a los obreros de la célula: los integrantes que el líder marcó porque tienen el deseo y la capacidad de trabajar, y se van formando para líder. Cada uno reporta su salida en el B-002. A los demás integrantes no se les pide nada.</p>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-xl bg-[#F5F0E8] p-2"><b className="block text-2xl text-[#101D36]">{totals.reported}<span className="text-base text-slate-500">/{totals.members}</span></b><span className="text-xs text-slate-600">de los que trabajan reportaron</span></div>
        <div className="rounded-xl bg-[#F5F0E8] p-2"><b className="block text-2xl text-[#101D36]">{totals.houses}</b><span className="text-xs text-slate-600">casas tocadas</span></div>
        <div className="rounded-xl bg-[#F5F0E8] p-2"><b className="block text-2xl text-[#101D36]">{totals.contacts}</b><span className="text-xs text-slate-600">contactos</span></div>
      </div>
      {data.rows.length > 0 && <ul className="divide-y">{data.rows.map((row) => (
        <li key={row.person_id} className="flex items-center justify-between gap-2 py-2 text-sm">
          <span className="min-w-0"><b className="text-slate-900">{row.name}</b>{row.staff && <span className="ml-1 text-xs text-[#9A7A2F]">· líder</span>}
            <span className="block text-xs text-slate-600">{row.reported ? [row.days?.length ? `${row.days.join(', ')}` : null, row.houses ? `${row.houses} casas` : null, row.contacts ? `${row.contacts} contactos` : null].filter(Boolean).join(' · ') || 'Reportó' : 'Todavía no ha reportado esta semana'}</span></span>
          {row.reported
            ? <Link to={`/formularios/ver/${row.submission_id}`} className="shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold text-[#101D36]">Ver</Link>
            : <span className="shrink-0 rounded-full bg-amber-50 px-2 py-1 text-xs font-semibold text-[#8a5a00]">Pendiente</span>}
        </li>))}</ul>}
      {!data.rows.length && <p className="text-sm text-slate-600">Todavía no hay obreros en esta célula.</p>}
      <button type="button" onClick={() => setChoosing(!choosing)} className="inline-flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-[#C8A951] text-sm font-semibold text-[#7A5F22]" data-testid="precell-choose"><UserCheck className="h-4 w-4" />Obreros de la célula ({(data.workers || []).length})</button>
      {choosing && <div className="space-y-2 rounded-xl bg-[#FBF9F4] p-3">
        <p className="text-sm text-slate-700">Marca como obrero al integrante que tiene el deseo y la capacidad de ayudar en la célula, para calificarlo en el futuro como líder. Antes, habla con él y asegúrate de que acepta. Desde ahí se le pide su B-002 y lo que hace cuenta para él y para la célula. A los demás no se les pide nada.</p>
        {(data.workers || []).map((p) => <div key={p.person_id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm"><span><b>{p.name}</b> · obrero</span><button type="button" onClick={() => mark(p, false)} className="inline-flex min-h-9 items-center gap-1 rounded-lg border px-2 text-xs"><X className="h-3 w-3" />Quitar</button></div>)}
        {(data.others || []).map((p) => <div key={p.person_id} className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-sm"><span>{p.name}</span><button type="button" onClick={() => { setAsking(p); setAgreed(false); }} className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#101D36] px-2 text-xs font-semibold text-white"><UserPlus className="h-3 w-3" />Hacerlo obrero</button></div>)}
        {asking && <div className="space-y-2 rounded-xl border-2 border-[#C8A951] bg-white p-3" data-testid="precell-agree">
          <p className="font-semibold text-[#101D36]">Antes de hacer obrero a {asking.name}</p>
          <p className="text-sm text-slate-700">Ser obrero es una responsabilidad: salir a trabajar cada semana y llenar su B-002. Habla primero con {asking.name}, pregúntale si se atreve y si quiere hacerlo, y explícale lo que le toca. No lo marques sin que haya aceptado.</p>
          <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 h-5 w-5" />Ya hablé con {asking.name} y aceptó ser obrero de la célula.</label>
          <div className="flex gap-2"><button type="button" onClick={() => setAsking(null)} className="min-h-11 flex-1 rounded-xl border font-semibold">Todavía no</button><button type="button" disabled={!agreed} onClick={() => mark(asking, true)} className="min-h-11 flex-[2] rounded-xl bg-[#067a19] font-semibold text-white disabled:opacity-40">Hacerlo obrero</button></div>
        </div>}
        {!(data.others || []).length && !(data.workers || []).length && <p className="text-sm text-slate-500">No hay más integrantes en la célula.</p>}
      </div>}
    </section>
  );
}
