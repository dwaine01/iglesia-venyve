import React, { useCallback, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Copy, KeyRound, Loader2, MessageCircle, Search, TriangleAlert, UserPlus, UserX, Users } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

const fold = (t) => (t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

// Estado con ícono + palabra.
const STATUS = {
  none: { label: 'Sin cuenta', Icon: UserPlus, cls: 'bg-[#fdecec] text-[#b42324]' },
  expired: { label: 'Enlace vencido', Icon: TriangleAlert, cls: 'bg-[#fff6dd] text-[#8a5a00]' },
  inactive: { label: 'Cuenta desactivada', Icon: UserX, cls: 'bg-[#fff6dd] text-[#8a5a00]' },
  invited: { label: 'Invitado, aún no entra', Icon: Clock, cls: 'bg-slate-100 text-slate-700' },
  active: { label: 'Activo', Icon: CheckCircle2, cls: 'bg-[#e8f7ea] text-[#067a19]' },
};
const FILTERS = [
  ['pending', 'Por activar'],
  ['invited', 'Invitados'],
  ['active', 'Activos'],
  ['all', 'Todos'],
];

function waNumber(phone) {
  const d = (phone || '').replace(/\D/g, '');
  if (!d) return '';
  return d.length === 10 ? `1${d}` : d;
}

function LeaderRow({ r, onDone }) {
  const { API, getAuthHeaders } = useAuth();
  const [email, setEmail] = useState(r.account_email || r.email || '');
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(null);
  const s = STATUS[r.status];
  const needsCreate = r.status === 'none' || r.status === 'inactive';
  const canResend = r.status === 'expired' || r.status === 'invited';

  const act = async () => {
    setBusy(true);
    try {
      let token; let user = r.account_email;
      if (needsCreate) {
        if (!/^\S+@\S+\.\S+$/.test(email.trim())) { toast.error('Escribe un correo válido para su usuario'); setBusy(false); return; }
        const res = await axios.post(`${API}/api/core/governance/users`, { person_id: r.person_id, email: email.trim(), access_level: r.suggested_level, mentor_access: r.mentor_access }, getAuthHeaders());
        token = res.data.invitation_token; user = res.data.email || email.trim();
      } else {
        const res = await axios.post(`${API}/api/core/access/password-reset/${r.user_id}`, {}, getAuthHeaders());
        token = res.data.invitation_token; user = res.data.email || user;
      }
      if (!token) { toast.success('Cuenta lista'); onDone(); return; }
      setLink({ url: `${window.location.origin}/aceptar-invitacion?token=${token}`, user });
      toast.success(`Enlace listo para ${r.name}`);
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo activar')); }
    finally { setBusy(false); }
  };

  const message = link ? `Hola ${r.name.split(' ')[0]}. Bienvenido a la plataforma de Casa de Oración Ven y Ve. Abre este enlace para crear tu contraseña (sirve una vez y dura 3 días):\n${link.url}\nTu usuario es: ${link.user}` : '';
  const wa = link ? `https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(message)}` : '';

  return (
    <li className="rounded-2xl border border-[#E8E5DE] bg-white p-3 shadow-sm" data-testid={`activate-${r.person_id}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Link to={`/personas/${r.person_id}`} className="text-[16px] font-bold text-[#101D36] hover:underline">{r.name}</Link>
          <p className="text-xs text-[#9A7A2F]">{r.roles.slice(0, 3).join(' · ')}{r.roles.length > 3 ? ` · y ${r.roles.length - 3} más` : ''}</p>
          {(r.account_email || r.phone) && <p className="text-xs text-slate-500">{r.account_email || ''}{r.account_email && r.phone ? ' · ' : ''}{r.phone || ''}</p>}
        </div>
        <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold ${s.cls}`}><s.Icon className="h-3 w-3" />{s.label}</span>
      </div>
      {r.duplicate_hint && <p className="mt-2 rounded-lg bg-[#fff6dd] p-2 text-sm text-[#5c3d00]" data-testid="duplicate-hint">⚠ {r.duplicate_hint} <a href="/admin/duplicados" className="font-semibold underline">Abrir Duplicados</a></p>}
      {!link && (needsCreate || canResend) && !r.duplicate_hint && (
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {needsCreate && <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Correo para su usuario" className="min-h-10 min-w-0 flex-1 rounded-xl border border-slate-300 px-3 text-[15px]" aria-label={`Correo de ${r.name}`} />}
          <button type="button" onClick={act} disabled={busy} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#101D36] px-3 text-sm font-semibold text-white">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : needsCreate ? <UserPlus className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
            {r.status === 'none' ? 'Crear acceso' : r.status === 'inactive' ? 'Reactivar' : 'Enviar enlace nuevo'}
          </button>
        </div>
      )}
      {link && (
        <div className="mt-2 rounded-xl border border-emerald-300 bg-emerald-50 p-2">
          <p className="text-sm font-semibold text-emerald-900">Enlace listo. Envíaselo:</p>
          <div className="mt-1.5 flex flex-wrap gap-2">
            <a href={wa} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 rounded-xl bg-[#128C7E] px-3 text-sm font-semibold text-white"><MessageCircle className="h-4 w-4" />WhatsApp{r.phone ? '' : ' (elige el contacto)'}</a>
            <button type="button" onClick={() => { navigator.clipboard?.writeText(message); toast.success('Mensaje copiado'); }} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 text-sm font-semibold"><Copy className="h-4 w-4" />Copiar</button>
            <button type="button" onClick={() => { setLink(null); onDone(); }} className="min-h-10 rounded-xl px-3 text-sm text-slate-600">Listo</button>
          </div>
        </div>
      )}
    </li>
  );
}

export default function ActivarLideresPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('pending');
  const [query, setQuery] = useState('');

  const load = useCallback(() => {
    axios.get(`${API}/api/core/access/leaders-activation`, getAuthHeaders()).then((r) => { setData(r.data); setError(''); })
      .catch((e) => setError(apiErrorMessage(e, 'No se pudo cargar la lista de líderes')));
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);

  const items = useMemo(() => {
    const all = data?.items || [];
    const byFilter = filter === 'all' ? all : filter === 'pending' ? all.filter((r) => ['none', 'expired', 'inactive'].includes(r.status)) : all.filter((r) => r.status === filter);
    const q = fold(query.trim());
    return q ? byFilter.filter((r) => fold(`${r.name} ${r.roles.join(' ')}`).includes(q)) : byFilter;
  }, [data, filter, query]);

  const c = data?.counts || {};
  const pending = (c.none || 0) + (c.expired || 0) + (c.inactive || 0);
  const done = data?.total ? Math.round((100 * (c.active || 0)) / data.total) : 0;
  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-16" data-testid="activate-leaders-page">
      <header className="bg-[#101D36] px-4 pb-5 pt-6 text-white lg:px-8">
        <div className="mx-auto max-w-4xl">
          <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><Users className="h-4 w-4" />Accesos</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Activar líderes</h1>
          <p className="mt-1 text-sm text-white/80">Todos los líderes de la iglesia: grupos frontales, células, Puertas, ministerios, departamentos, Consolidación y mentores. Cada cuenta nueva solo ve lo suyo; los privilegios se dan uno por uno en Gestión de accesos.</p>
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-4 px-4 py-4 lg:px-8">
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
        {!data && !error && <div className="flex items-center gap-2 p-6 text-slate-600"><Loader2 className="h-5 w-5 animate-spin" />Buscando a todos los líderes…</div>}
        {data && (
          <>
            <section className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-end justify-between gap-2">
                <p className="text-3xl font-extrabold text-[#101D36]">{c.active || 0}<span className="text-base font-normal text-slate-500"> de {data.total} líderes ya entran</span></p>
                <p className="text-sm font-semibold text-[#b42324]">{pending} por activar</p>
              </div>
              <div className="mt-2 h-3 overflow-hidden rounded-full bg-[#EFECE4]" role="img" aria-label={`${done}% activos`}><div className="h-3 rounded-full bg-[#0aac23]" style={{ width: `${done}%` }} /></div>
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
                <span>{c.none || 0} sin cuenta</span><span>{c.expired || 0} con enlace vencido</span><span>{c.inactive || 0} desactivados</span><span>{c.invited || 0} invitados sin entrar</span>
              </p>
            </section>
            <div className="flex flex-wrap items-center gap-2">
              {FILTERS.map(([k, label]) => (
                <button key={k} type="button" onClick={() => setFilter(k)} className={`min-h-10 rounded-full px-4 text-sm font-semibold ${filter === k ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white text-slate-700'}`}>{label}</button>
              ))}
              <div className="relative ml-auto min-w-[12rem] flex-1 sm:flex-none">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Buscar líder" className="min-h-10 w-full rounded-full border border-slate-300 pl-9 pr-3 text-sm" />
              </div>
            </div>
            {items.length === 0 ? <p className="rounded-2xl bg-white p-4 text-slate-600">{filter === 'pending' ? 'Todos los líderes ya tienen su acceso.' : 'No hay líderes en esta lista.'}</p>
              : <ul className="space-y-2">{items.map((r) => <LeaderRow key={r.person_id} r={r} onDone={load} />)}</ul>}
            <p className="text-xs text-slate-500">El enlace sirve una sola vez y dura 3 días. Si generas otro, el anterior deja de funcionar. Si un líder no aparece, revisa que tenga su función asignada en su grupo, célula, Puerta, ministerio o departamento.</p>
          </>
        )}
      </main>
    </div>
  );
}
