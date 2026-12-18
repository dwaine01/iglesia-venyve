import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Loader2, Send, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { PersonSearch } from '../components/cells/PersonSearch';

const STATUS_CLS = { open: 'bg-[#fff6dd] text-[#8a5a00]', in_progress: 'bg-slate-100 text-slate-700', done: 'bg-[#e8f8eb] text-[#067a19]', declined: 'bg-[#fdecec] text-[#b42324]' };

// Pedirle algo a la pastora o a la coordinación general (o asignarle una tarea) y ver la respuesta.
const WHO = { pastora: 'la pastora', coordinacion: 'el coordinador/a general' };

// `fixedTarget`: desde el menú hay dos botones separados (pastora / coordinador/a general) para que no haya equivocación.
export default function SolicitudesPage({ fixedTarget = null }) {
  const { API, getAuthHeaders } = useAuth();
  const [items, setItems] = useState(null);
  const [form, setForm] = useState({ target: fixedTarget || 'coordinacion', title: '', detail: '', priority: 'normal', due_date: '' });
  const [sending, setSending] = useState(false);
  const [person, setPerson] = useState(null);
  const load = useCallback(async () => {
    try { setItems((await axios.get(`${API}/api/leadership-requests/mine`, getAuthHeaders())).data.items); } catch { setItems([]); }
  }, [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    setSending(true);
    try {
      await axios.post(`${API}/api/leadership-requests`, { ...form, detail: form.detail || null, due_date: form.due_date || null, person_id: person?.person_id || null }, getAuthHeaders());
      toast.success('Solicitud enviada'); setForm({ ...form, title: '', detail: '', due_date: '', priority: 'normal' }); setPerson(null); load();
    } catch (err) { toast.error(apiErrorMessage(err, 'No se pudo enviar')); } finally { setSending(false); }
  };
  const field = 'mt-1 block min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base';
  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="requests-page">
      <main className="mx-auto max-w-2xl lg:max-w-5xl space-y-4 px-4 py-5">
        <h1 className="font-['Spectral'] text-3xl font-bold text-[#101D36]">{fixedTarget ? `Pedirle algo a ${WHO[fixedTarget]}` : 'Solicitudes'}</h1>
        <form onSubmit={submit} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-sm text-slate-600">{fixedTarget ? <>Esto le llega solo a <b>{WHO[fixedTarget]}</b>. Te avisamos cuando responda.</> : 'Pídele algo o asígnale una tarea a la pastora o al coordinador/a general. Te avisamos cuando respondan.'}</p>
          {fixedTarget && <p className="text-xs text-slate-500">¿Es para {fixedTarget === 'pastora' ? 'el coordinador/a general' : 'la pastora'}? <Link to={fixedTarget === 'pastora' ? '/pedir-a-coordinacion' : '/pedir-a-la-pastora'} className="font-semibold text-[#0879BE] underline">Pídeselo aquí</Link>.</p>}
          {!fixedTarget && <div className="grid grid-cols-2 gap-1 rounded-xl bg-[#F8F6F0] p-1" role="radiogroup">
            {[['coordinacion', 'Coordinador/a general'], ['pastora', 'Pastora']].map(([k, label]) => <button type="button" role="radio" aria-checked={form.target === k} key={k} onClick={() => set('target', k)} className={`min-h-11 rounded-lg text-sm font-semibold ${form.target === k ? 'bg-[#101D36] text-white' : 'text-slate-700'}`}>{label}</button>)}
          </div>}
          <label className="block text-sm font-semibold">¿Qué necesitas?<input required minLength={3} maxLength={160} value={form.title} onChange={(e) => set('title', e.target.value)} placeholder="Ej.: Llamar a un miembro de mi célula" className={field} /></label>
          <label className="block text-sm font-semibold">Justificación o detalle (opcional)<textarea rows={3} maxLength={2000} value={form.detail} onChange={(e) => set('detail', e.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-base" /></label>
          <div>
            <p className="text-sm font-semibold">Persona relacionada (opcional)</p>
            <p className="text-xs text-slate-500">Por ejemplo, a quién necesitas que llame o visite.</p>
            {person ? <p className="mt-1 flex items-center gap-2 text-sm"><b>{person.name}</b><button type="button" onClick={() => setPerson(null)} className="text-[#0879BE] underline">Quitar</button></p> : <div className="mt-1"><PersonSearch onPick={setPerson} /></div>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-sm font-semibold">¿Para cuándo?<input type="date" value={form.due_date} onChange={(e) => set('due_date', e.target.value)} className={field} /></label>
            <label className="block text-sm font-semibold">Prioridad<select value={form.priority} onChange={(e) => set('priority', e.target.value)} className={field}><option value="normal">Normal</option><option value="alta">Urgente</option></select></label>
          </div>
          <button type="submit" disabled={sending} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] font-bold text-white disabled:opacity-60" data-testid="request-send">{sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Enviar solicitud</button>
        </form>
        <section className="space-y-2">
          <h2 className="text-lg font-bold text-[#101D36]">{fixedTarget ? `Lo que le he pedido a ${WHO[fixedTarget]}` : 'Mis solicitudes'}</h2>
          {items === null ? <Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /> : (fixedTarget ? items.filter((r) => r.target === fixedTarget) : items).length ? (fixedTarget ? items.filter((r) => r.target === fixedTarget) : items).map((r) => (
            <div key={r.request_id} className="rounded-2xl bg-white p-4 shadow-sm">
              <div className="flex flex-wrap items-center gap-2"><b className="text-[#101D36]">{r.title}</b><span className={`rounded-full px-2 py-0.5 text-xs font-bold ${STATUS_CLS[r.status]}`}>{r.status_label}</span>{r.overdue && <span className="inline-flex items-center gap-1 text-xs font-bold text-[#b42324]"><TriangleAlert className="h-3.5 w-3.5" />Vencida</span>}</div>
              <p className="text-xs text-slate-500">Para {r.target_label}{r.due_date ? ` · para el ${r.due_date}` : ''}</p>
              {r.answer && <p className="mt-2 rounded-lg bg-[#F8F6F0] p-2 text-sm">Respuesta{r.answered_by_name ? ` de ${r.answered_by_name}` : ''}: {r.answer}</p>}
            </div>
          )) : <p className="rounded-2xl bg-white p-4 text-slate-600">Todavía no has enviado solicitudes.</p>}
        </section>
      </main>
    </div>
  );
}
