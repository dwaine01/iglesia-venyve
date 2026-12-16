import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { FileDown, Loader2, Printer, Share2, Users } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';

/* Reportes: visitas del mes (o de un rango) para imprimir, guardar en PDF, descargar en Excel o compartir. */
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const thisMonth = () => new Date().toISOString().slice(0, 7);
const label = (m) => { const [y, mo] = m.split('-').map(Number); return `${MONTHS[mo - 1]} ${y}`; };
const fmt = (d) => (d ? d.split('-').reverse().join('/') : '');

function Bars({ title, items }) {
  const max = Math.max(1, ...items.map((i) => i.total));
  return <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4 print-break-avoid">
    <p className="mb-2 font-semibold text-[#101D36]">{title}</p>
    <div className="space-y-1.5">{items.map((i) => <div key={i.nombre} className="flex items-center gap-2 text-sm"><span className="w-44 shrink-0 truncate">{i.nombre}</span><div className="h-3 flex-1 rounded-full bg-slate-100"><div className="h-3 rounded-full bg-[#C8A951]" style={{ width: `${(i.total / max) * 100}%` }} /></div><span className="w-8 shrink-0 text-right font-semibold">{i.total}</span></div>)}</div>
  </section>;
}

const COLS = { numero: 'N.º', nombre: 'Nombre', fecha_nacimiento: 'Nacimiento', edad: 'Edad', telefono: 'Teléfono', direccion: 'Dirección', miembro: 'Miembro', estado_civil: 'Estado civil', celula_o_grupo: 'Célula / grupo', detalle: 'Estado' };

function PeopleReport() {
  const { API, getAuthHeaders } = useAuth();
  const [list, setList] = useState('miembros');
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    axios.get(`${API}/api/reports/people`, { ...getAuthHeaders(), params: { list } }).then((r) => setData(r.data)).catch((e) => { toast.error(apiErrorMessage(e, 'No se pudo cargar la lista')); setData({ error: true }); });
  }, [API, getAuthHeaders, list]);
  const excel = async () => {
    try { const r = await axios.get(`${API}/api/reports/people`, { ...getAuthHeaders(), params: { list, format: 'csv' }, responseType: 'blob' }); const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = `${list}.csv`; a.click(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo descargar')); }
  };
  return <div className="space-y-3">
    <style>{'@media print { @page { size: landscape; margin: 10mm; } }'}</style>
    <div className="flex flex-wrap items-center gap-2" data-print-hide>
      <select value={list} onChange={(e) => setList(e.target.value)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-[15px] font-semibold">
        {Object.entries(data?.lists || { miembros: 'Membresía de la iglesia' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#101D36] px-3 text-sm font-bold text-white"><Printer className="h-4 w-4" />Imprimir / PDF</button>
      <button type="button" onClick={excel} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"><FileDown className="h-4 w-4" />Excel</button>
    </div>
    {!data ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" /> : data.error ? null : <section className="overflow-x-auto rounded-2xl border border-[#E8E5DE] bg-white" data-testid="report-tables">
      <div className="px-4 py-3"><p className="text-lg font-bold text-[#101D36]">{data.title}</p><p className="text-sm text-slate-500">{data.total} personas · {data.missing_cells ? <span className="font-semibold text-[#b42324]">{data.missing_cells} datos por llenar (salen con una rayita)</span> : 'todo completo'}</p></div>
      <table className="w-full min-w-[900px] text-left text-[13px]">
        <thead className="bg-[#F3F1EC] text-[11px] uppercase text-slate-600"><tr>{data.columns.map((c) => <th key={c} className="px-2 py-2">{COLS[c] || c}</th>)}</tr></thead>
        <tbody>{data.rows.map((r) => <tr key={r.person_id} className="border-t border-slate-100">{data.columns.map((c) => <td key={c} className={`px-2 py-1.5 ${c === 'nombre' ? 'font-semibold' : ''}`}>{r[c] === '' || r[c] == null ? <span className="font-bold text-[#b42324]">—</span> : c === 'fecha_nacimiento' ? String(r[c]).slice(0, 10).split('-').reverse().join('/') : r[c]}</td>)}</tr>)}
          {!data.rows.length && <tr><td colSpan={data.columns.length} className="px-3 py-4 text-slate-500">No hay personas en esta lista.</td></tr>}</tbody>
      </table>
    </section>}
  </div>;
}

export default function ReportesPage() {
  const [kind, setKind] = useState('people');
  return <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 pb-24" data-testid="reports-page">
    <div className="flex gap-2" data-print-hide>
      <button type="button" onClick={() => setKind('people')} className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${kind === 'people' ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Listas de personas</button>
      <button type="button" onClick={() => setKind('visits')} className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${kind === 'visits' ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Visitas del mes</button>
    </div>
    {kind === 'people' ? <PeopleReport /> : <VisitsReport />}
  </div>;
}

function VisitsReport() {
  const { API, getAuthHeaders } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    setData(null);
    axios.get(`${API}/api/reports/visits`, { ...getAuthHeaders(), params: { month } }).then((r) => setData(r.data)).catch((e) => { toast.error(apiErrorMessage(e, 'No se pudo cargar el reporte')); setData({ error: true }); });
  }, [API, getAuthHeaders, month]);
  useEffect(() => { load(); }, [load]);

  const excel = async () => {
    setBusy(true);
    try {
      const r = await axios.get(`${API}/api/reports/visits`, { ...getAuthHeaders(), params: { month, format: 'csv' }, responseType: 'blob' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = `visitas_${month}.csv`; a.click();
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo descargar')); } finally { setBusy(false); }
  };
  const share = async () => {
    if (!data?.total && data?.total !== 0) return;
    const text = `Visitas de ${label(month)}: ${data.total} personas (${data.primera_vez} por primera vez).\n` + data.por_servicio.map((s) => `• ${s.nombre}: ${s.total}`).join('\n') + '\n\nSeguimiento:\n' + data.por_seguimiento.map((s) => `• ${s.nombre}: ${s.total}`).join('\n');
    try { if (navigator.share) await navigator.share({ title: `Reporte de visitas · ${label(month)}`, text }); else { await navigator.clipboard.writeText(text); toast.success('Reporte copiado: pégalo en WhatsApp o donde quieras'); } } catch { /* canceló */ }
  };

  return <div className="space-y-4">
    <header className="rounded-2xl bg-gradient-to-br from-[#101D36] to-[#24365c] p-5 text-white" data-print-hide>
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#E9C77B]"><FileDown className="h-4 w-4" />Reportes</p>
      <h1 className="mt-1 font-['Spectral'] text-2xl font-bold">Reporte de visitas</h1>
      <p className="mt-1 text-sm text-white/75">Escoge el mes. Puedes imprimirlo, guardarlo en PDF, bajarlo en Excel o compartirlo. Cualquier otra pantalla también se imprime con el botón de reporte de arriba.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="min-h-11 rounded-lg px-3 text-[#101D36]" />
        <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-white px-3 text-sm font-bold text-[#101D36]"><Printer className="h-4 w-4" />Imprimir / PDF</button>
        <button type="button" disabled={busy} onClick={excel} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-white/15 px-3 text-sm font-semibold text-white disabled:opacity-50"><FileDown className="h-4 w-4" />Excel</button>
        <button type="button" onClick={share} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-white/15 px-3 text-sm font-semibold text-white"><Share2 className="h-4 w-4" />Compartir</button>
      </div>
    </header>
    {!data ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" /> : data.error ? null : <>
      <section className="rounded-2xl border border-[#E8E5DE] bg-white p-5 print-break-avoid">
        <p className="text-sm text-slate-500">Visitas de <b className="capitalize">{label(month)}</b> ({fmt(data.desde)} al {fmt(data.hasta)})</p>
        <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          <div><p className="flex items-center gap-1 text-4xl font-bold text-[#101D36]"><Users className="h-7 w-7" />{data.total}</p><p className="text-xs text-slate-500">personas visitaron</p></div>
          <div><p className="text-4xl font-bold text-[#067a19]">{data.primera_vez}</p><p className="text-xs text-slate-500">por primera vez</p></div>
          <div><p className="text-4xl font-bold text-[#8a5a00]">{data.por_seguimiento.find((s) => s.nombre === 'Seguimiento completado')?.total || 0}</p><p className="text-xs text-slate-500">con seguimiento completado</p></div>
        </div>
      </section>
      {data.total > 0 && <div className="grid gap-4 md:grid-cols-2">
        <Bars title="Por servicio" items={data.por_servicio} />
        <Bars title="Cómo va su seguimiento" items={data.por_seguimiento} />
        <Bars title="Por grupo de turno" items={data.por_grupo} />
      </div>}
      <section className="overflow-x-auto rounded-2xl border border-[#E8E5DE] bg-white" data-testid="report-tables">
        <p className="px-4 py-3 font-semibold text-[#101D36]">Lista de visitas ({data.total})</p>
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-[#F3F1EC] text-xs uppercase text-slate-600"><tr><th className="px-3 py-2">Fecha</th><th className="px-3 py-2">Servicio</th><th className="px-3 py-2">Nombre</th><th className="px-3 py-2">1.ª vez</th><th className="px-3 py-2">A cargo de</th><th className="px-3 py-2">Seguimiento</th></tr></thead>
          <tbody>{data.filas.map((r, i) => <tr key={i} className="border-t border-slate-100"><td className="px-3 py-2">{fmt(r.fecha)}</td><td className="px-3 py-2">{r.servicio}</td><td className="px-3 py-2 font-semibold">{r.nombre}</td><td className="px-3 py-2">{r.primera_vez}</td><td className="px-3 py-2">{r.a_cargo_de || r.grupo_de_turno}</td><td className="px-3 py-2">{r.seguimiento}</td></tr>)}
            {!data.filas.length && <tr><td colSpan={6} className="px-3 py-4 text-slate-500">No hubo visitas registradas en este mes.</td></tr>}</tbody>
        </table>
      </section>
    </>}
  </div>;
}
