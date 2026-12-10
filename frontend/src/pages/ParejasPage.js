import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Heart, Loader2, Phone, Search, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { isGeneralCoordinator, isPastoralAuthority } from '../lib/accessControl';
import { PersonSearch } from '../components/cells/PersonSearch';

const plain = (text) => (text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function PersonLine({ person }) {
  return (
    <div className="min-w-0">
      <Link to={`/personas/${person.person_id}`} className="font-semibold text-[#101D36] underline-offset-2 hover:underline">{person.name}</Link>
      <p className="text-xs text-slate-500">
        {person.phone ? <a href={`tel:${person.phone}`} className="inline-flex items-center gap-1"><Phone className="h-3 w-3" />{person.phone}</a> : 'Sin teléfono'}
        {person.cell ? ` · Célula ${person.cell}` : ''}
      </p>
    </div>
  );
}

/** La pastora elige la pareja líder (1 o 2 personas). Les llega un aviso. */
function LeadersPanel() {
  const { API, getAuthHeaders } = useAuth();
  const [info, setInfo] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    axios.get(`${API}/api/couples/leaders`, getAuthHeaders()).then((res) => { setInfo(res.data); setChosen(res.data.leaders.map((p) => ({ person_id: p.person_id, name: p.name }))); }).catch(() => setInfo({ leaders: [] }));
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  const save = async () => {
    setBusy(true);
    try {
      const res = await axios.put(`${API}/api/couples/leaders`, { person_ids: chosen.map((p) => p.person_id) }, getAuthHeaders());
      toast.success(res.data.notified ? 'Listo. Les llegó un aviso y ya tienen el ministerio en su menú.' : 'Pareja líder guardada');
      setEditing(false); load();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar la pareja líder')); } finally { setBusy(false); }
  };
  if (!info) return null;
  return (
    <section className="space-y-3 rounded-xl border border-[#E8E5DE] bg-white p-4" data-testid="couples-leaders">
      <h2 className="text-lg font-semibold text-[#101D36]">Pareja líder del ministerio</h2>
      {!editing ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">{info.leaders.length ? info.leaders.map((p) => p.name).join(' y ') : <span className="font-semibold text-[#b42324]">Todavía no tiene líder</span>}</p>
          <button type="button" onClick={() => setEditing(true)} className="min-h-11 rounded-lg bg-[#101D36] px-4 text-sm font-semibold text-white" data-testid="couples-leaders-edit">{info.leaders.length ? 'Cambiar' : 'Elegir pareja líder'}</button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-slate-600">Escoge a una o dos personas (por ejemplo, el esposo y la esposa). Les llega un aviso y el botón «Ministerio de Parejas» en su menú.</p>
          {chosen.map((p) => <p key={p.person_id} className="flex items-center justify-between rounded-xl border bg-[#F5F0E8] p-3 text-sm"><b>{p.name}</b><button type="button" className="underline" onClick={() => setChosen((c) => c.filter((x) => x.person_id !== p.person_id))}>Quitar</button></p>)}
          {chosen.length < 2 && <PersonSearch onPick={(p) => setChosen((c) => [...c, { person_id: p.person_id, name: p.name }])} exclude={chosen.map((p) => p.person_id)} placeholder="Buscar al líder o a la líder" testId="couples-leader-pick" />}
          <div className="flex gap-2">
            <button type="button" disabled={!chosen.length || busy} onClick={save} className="min-h-11 rounded-lg bg-[#101D36] px-4 text-sm font-semibold text-white disabled:opacity-40" data-testid="couples-leaders-save">Guardar y avisarles</button>
            <button type="button" onClick={() => { setEditing(false); load(); }} className="min-h-11 rounded-lg border px-4 text-sm">Cancelar</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** Ministerio de Parejas: lista de todas las parejas, «Por unir» y «Unir pareja». */
export default function ParejasPage() {
  const { API, getAuthHeaders, user } = useAuth();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState({ a: null, b: null });
  const [busy, setBusy] = useState(false);
  const canUnlink = isPastoralAuthority(user) || isGeneralCoordinator(user);

  const load = useCallback(() => {
    axios.get(`${API}/api/couples`, getAuthHeaders()).then((res) => setData(res.data))
      .catch((error) => { toast.error(apiErrorMessage(error, 'No se pudo cargar la lista de parejas')); setData({ couples: [], pending: [], error: true }); });
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const link = async (a, b) => {
    setBusy(true);
    try {
      const res = await axios.post(`${API}/api/couples/link`, { person_a_id: a, person_b_id: b }, getAuthHeaders());
      toast.success(`${res.data.names[0]} y ${res.data.names[1]} quedaron unidos como pareja`);
      setPick({ a: null, b: null }); load();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo unir la pareja')); } finally { setBusy(false); }
  };
  const unlink = async (couple) => {
    if (!window.confirm(`¿Separar a ${couple.people[0].name} y ${couple.people[1].name}? Solo se quita la unión; las fichas no se borran.`)) return;
    try { await axios.delete(`${API}/api/couples/${couple.relationship_id}`, getAuthHeaders()); toast.success('Se quitó la unión'); load(); }
    catch (error) { toast.error(apiErrorMessage(error, 'No se pudo quitar la unión')); }
  };

  const couples = useMemo(() => (data?.couples || []).filter((c) => !q.trim() || c.people.some((p) => plain(p.name).includes(plain(q.trim())))), [data, q]);

  if (!data) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4">
      <header>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[#101D36]"><Heart className="h-6 w-6 text-[#b42324]" />Ministerio de Parejas</h1>
        <p className="text-sm text-slate-600">Aquí salen todas las parejas de la iglesia. Una pareja aparece sola cuando en la ficha se anota «Cónyuge» (Familia), o cuando se une aquí abajo.</p>
      </header>

      {canUnlink && <LeadersPanel />}

      <section className="space-y-3 rounded-xl border border-[#E8E5DE] bg-white p-4">
        <h2 className="text-lg font-semibold text-[#101D36]">Unir pareja</h2>
        <p className="text-sm text-slate-600">Busca al esposo y a la esposa y toca «Unir como pareja». Queda anotado en las dos fichas.</p>
        <div className="grid gap-3 md:grid-cols-2">
          <div>{pick.a ? <p className="rounded-xl border bg-[#F5F0E8] p-3 text-sm">Persona 1: <b>{pick.a.name}</b> <button type="button" className="ml-2 underline" onClick={() => setPick((p) => ({ ...p, a: null }))}>Cambiar</button></p>
            : <PersonSearch onPick={(p) => setPick((s) => ({ ...s, a: p }))} placeholder="Buscar persona 1" exclude={pick.b ? [pick.b.person_id] : []} testId="couple-pick-a" />}</div>
          <div>{pick.b ? <p className="rounded-xl border bg-[#F5F0E8] p-3 text-sm">Persona 2: <b>{pick.b.name}</b> <button type="button" className="ml-2 underline" onClick={() => setPick((p) => ({ ...p, b: null }))}>Cambiar</button></p>
            : <PersonSearch onPick={(p) => setPick((s) => ({ ...s, b: p }))} placeholder="Buscar persona 2" exclude={pick.a ? [pick.a.person_id] : []} testId="couple-pick-b" />}</div>
        </div>
        <button type="button" disabled={!pick.a || !pick.b || busy} onClick={() => link(pick.a.person_id, pick.b.person_id)}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#101D36] px-4 text-sm font-semibold text-white disabled:opacity-40" data-testid="couple-link">
          <Heart className="h-4 w-4" />Unir como pareja</button>
      </section>

      {data.pending?.length > 0 && (
        <section className="space-y-2 rounded-xl border border-[#fbb315] bg-[#FFF8E6] p-4">
          <h2 className="text-lg font-semibold text-[#8a5a00]">Por unir ({data.pending.length})</h2>
          <p className="text-sm text-[#8a5a00]">En su registro dijeron que están casados y dieron el nombre de su cónyuge, pero todavía no están unidos.</p>
          <ul className="divide-y divide-[#f1dca6]">{data.pending.map((item) => (
            <li key={item.person_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div><PersonLine person={item.person} /><p className="text-xs text-slate-600">Dijo que su cónyuge es: <b>{item.spouse_name}</b>{item.suggested ? <> · En el sistema: <Link className="underline" to={`/personas/${item.suggested.person_id}`}>{item.suggested.name}</Link></> : ' · No tiene ficha todavía'}</p></div>
              {item.suggested
                ? <button type="button" disabled={busy} onClick={() => link(item.person_id, item.suggested.person_id)} className="min-h-11 rounded-lg border border-[#8a5a00] px-3 font-semibold text-[#8a5a00]">Unir con {item.suggested.name}</button>
                : <button type="button" onClick={() => { setPick({ a: { person_id: item.person_id, name: item.person.name }, b: null }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="min-h-11 rounded-lg border border-[#8a5a00] px-3 font-semibold text-[#8a5a00]">Buscar su cónyuge</button>}
            </li>
          ))}</ul>
        </section>
      )}

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-lg font-semibold text-[#101D36]"><Users className="h-5 w-5" />Parejas ({data.couples.length})</h2>
          <div className="relative w-full sm:w-72"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre" className="min-h-11 w-full rounded-xl border border-slate-300 pl-9 pr-3" /></div>
        </div>
        {couples.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-slate-500">{data.couples.length ? 'Nadie coincide con la búsqueda.' : 'Todavía no hay parejas unidas.'}</p> : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{couples.map((couple) => (
            <div key={couple.relationship_id} className="space-y-2 rounded-xl border border-[#E8E5DE] bg-white p-3" data-testid="couple-card">
              <PersonLine person={couple.people[0]} />
              <p className="flex items-center gap-1 text-xs text-[#b42324]"><Heart className="h-3 w-3 fill-current" />Pareja</p>
              <PersonLine person={couple.people[1]} />
              {canUnlink && <button type="button" onClick={() => unlink(couple)} className="text-xs text-slate-500 underline">Quitar unión (error)</button>}
            </div>
          ))}</div>
        )}
      </section>
    </div>
  );
}
