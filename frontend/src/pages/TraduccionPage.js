import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import QRCode from 'qrcode';
import { Headphones, Loader2, Printer, Radio, Save } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

const PUBLIC_URL = `${typeof window !== 'undefined' ? window.location.origin : 'https://panel.iglesiavenyve.org'}/ingles`;
const hours = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

/** Traducción en vivo al inglés: el enlace del servicio, el interruptor y el QR para la gente. */
export default function TraduccionPage() {
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [form, setForm] = useState({ provider: '', listen_url: '', plan_hours: '' });
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState('');

  const load = useCallback(() => axios.get(`${API}/api/live-translation`, getAuthHeaders()).then((r) => {
    setData(r.data);
    setForm({ provider: r.data.provider || '', listen_url: r.data.listen_url || '', plan_hours: r.data.plan_hours ?? '' });
  }).catch((e) => { toast.error(apiErrorMessage(e, 'No se pudo cargar')); setData({}); }), [API, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { QRCode.toDataURL(PUBLIC_URL, { width: 520, margin: 1 }).then(setQr).catch(() => setQr('')); }, []);

  const save = async () => {
    setBusy(true);
    try {
      const { data: d } = await axios.put(`${API}/api/live-translation`, { provider: form.provider || null, listen_url: form.listen_url || null, plan_hours: form.plan_hours === '' ? null : Number(form.plan_hours) }, getAuthHeaders());
      setData(d); toast.success('Guardado');
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); } finally { setBusy(false); }
  };
  const toggle = async (live) => {
    setBusy(true);
    try { const { data: d } = await axios.post(`${API}/api/live-translation/live`, { live }, getAuthHeaders()); setData(d); toast.success(live ? 'Traducción en vivo encendida' : 'Traducción apagada'); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo cambiar')); } finally { setBusy(false); }
  };

  if (!data) return <div className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin text-slate-400" /></div>;
  const input = 'min-h-11 w-full rounded-xl border border-slate-300 px-3 text-base';
  const used = data.month_minutes || 0;
  const over = data.plan_hours && used > data.plan_hours * 60 * 0.8;
  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4" data-testid="traduccion-page">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold text-[#101D36]"><Headphones className="h-6 w-6" />Traducción en vivo al inglés</h1>
        <p className="text-sm text-slate-600">La gente escanea el QR, abre la página en su celular y escucha la traducción con audífonos.</p>
      </div>

      <div className={`space-y-3 rounded-2xl border-2 p-4 ${data.live ? 'border-[#067a19] bg-[#e8f8eb]' : 'border-slate-200 bg-white'}`}>
        <p className={`flex items-center gap-2 text-lg font-bold ${data.live ? 'text-[#067a19]' : 'text-slate-700'}`}>{data.live ? <><Radio className="h-5 w-5 animate-pulse" />En vivo ahora</> : 'Apagada'}</p>
        <p className="text-sm text-slate-700">Este mes: <b>{hours(used)}</b>{data.plan_hours ? ` de ${data.plan_hours} h del plan` : ''}{over ? ' · ya va por más del 80 %' : ''}</p>
        {data.live
          ? <button type="button" disabled={busy} onClick={() => toggle(false)} className="min-h-14 w-full rounded-xl bg-[#b42324] text-lg font-bold text-white disabled:opacity-50">Apagar al terminar el culto</button>
          : <button type="button" disabled={busy || !data.listen_url} onClick={() => toggle(true)} className="min-h-14 w-full rounded-xl bg-[#067a19] text-lg font-bold text-white disabled:opacity-40" data-testid="traduccion-on">Encender la traducción</button>}
        <p className="text-xs text-slate-600">Encenderla aquí hace que el botón «Listen now» aparezca en el celular de la gente. Además hay que empezar la sesión en el servicio ({data.provider || 'Glossa, LiveSunday…'}), que es el que traduce y el que cobra por hora. Al terminar, apágala en los dos lados.</p>
      </div>

      <div className="space-y-2 rounded-2xl border bg-white p-4">
        <p className="font-semibold text-[#101D36]">El servicio contratado</p>
        <label className="block text-xs text-slate-600">Nombre del servicio<input value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })} placeholder="Ej.: Glossa" className={input} /></label>
        <label className="block text-xs text-slate-600">Enlace para escuchar (lo da el servicio)<input value={form.listen_url} onChange={(e) => setForm({ ...form, listen_url: e.target.value })} placeholder="https://…" className={input} inputMode="url" /></label>
        <label className="block text-xs text-slate-600">Horas que trae el plan al mes (opcional)<input value={form.plan_hours} onChange={(e) => setForm({ ...form, plan_hours: e.target.value.replace(/\D/g, '') })} placeholder="Ej.: 10" className={input} inputMode="numeric" /></label>
        <button type="button" disabled={busy} onClick={save} className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-[#101D36] px-5 font-semibold text-white disabled:opacity-40"><Save className="h-4 w-4" />Guardar</button>
      </div>

      <div className="space-y-2 rounded-2xl border bg-white p-4 text-center print:border-0" id="qr-ingles">
        <p className="text-xl font-bold text-[#101D36]">English translation</p>
        <p className="text-sm text-slate-600">Scan with your phone camera · Use headphones</p>
        {qr && <img src={qr} alt="QR para la traducción en inglés" className="mx-auto h-64 w-64" />}
        <p className="break-all text-sm font-semibold text-[#101D36]">{PUBLIC_URL}</p>
        <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-xl border px-4 print:hidden"><Printer className="h-4 w-4" />Imprimir el QR</button>
      </div>
    </div>
  );
}
