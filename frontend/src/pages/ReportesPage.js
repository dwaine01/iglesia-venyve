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

const hora = (iso) => { if (!iso) return ''; const d = new Date(iso); const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'de la mañana' : h < 19 ? 'de la tarde' : 'de la noche'}`; };
const dur = (sec) => { if (sec < 60) return `${Math.max(sec, 1)} seg`; const m = Math.round(sec / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`; };
const mins = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

function ConnectionReport() {
  const { API, getAuthHeaders } = useAuth();
  const iso = (d) => d.toISOString().slice(0, 10);
  const [start, setStart] = useState(iso(new Date(Date.now() - 6 * 86400000)));
  const [end, setEnd] = useState(iso(new Date()));
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    axios.get(`${API}/api/activity/report`, { ...getAuthHeaders(), params: { start, end } }).then((r) => setData(r.data)).catch((e) => { toast.error(apiErrorMessage(e, 'No se pudo cargar')); setData({ error: true }); });
  }, [API, getAuthHeaders, start, end]);
  const excel = async () => {
    try { const r = await axios.get(`${API}/api/activity/report`, { ...getAuthHeaders(), params: { start, end, format: 'csv' }, responseType: 'blob' }); const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = `conexion_${start}_${end}.csv`; a.click(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo descargar')); }
  };
  return <div className="space-y-3">
    <style>{'@media print { @page { size: landscape; margin: 10mm; } }'}</style>
    <div className="flex flex-wrap items-end gap-2" data-print-hide>
      <label className="text-xs font-semibold">Desde<input type="date" value={start} max={end} onChange={(e) => e.target.value && setStart(e.target.value)} className="mt-1 block min-h-11 rounded-lg border border-slate-300 px-2" /></label>
      <label className="text-xs font-semibold">Hasta<input type="date" value={end} min={start} onChange={(e) => e.target.value && setEnd(e.target.value)} className="mt-1 block min-h-11 rounded-lg border border-slate-300 px-2" /></label>
      <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#101D36] px-3 text-sm font-bold text-white"><Printer className="h-4 w-4" />Imprimir / PDF</button>
      <button type="button" onClick={excel} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"><FileDown className="h-4 w-4" />Excel (cada entrada)</button>
    </div>
    {!data ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" /> : data.error ? null : <>
      <section className="rounded-2xl border border-[#E8E5DE] bg-white p-4 print-break-avoid">
        <p className="text-lg font-bold text-[#101D36]">Conexión a la plataforma</p>
        <p className="text-sm text-slate-500">Del {fmt(data.start)} al {fmt(data.end)} · {data.totals.conectados} se conectaron · {data.totals.sin_entrar} no entraron · {mins(data.totals.minutos)} en total</p>
      </section>
      <section className="overflow-x-auto rounded-2xl border border-[#E8E5DE] bg-white" data-testid="report-tables">
        <p className="px-4 py-3 font-semibold text-[#101D36]">Resumen por persona</p>
        <table className="w-full min-w-[820px] text-left text-[13px]">
          <thead className="bg-[#F3F1EC] text-[11px] uppercase text-slate-600"><tr><th className="px-2 py-2">Persona</th><th className="px-2 py-2">Días</th><th className="px-2 py-2">Veces</th><th className="px-2 py-2">Tiempo</th><th className="px-2 py-2">Sin tocar</th><th className="px-2 py-2">Guardó</th><th className="px-2 py-2">Última vez</th><th className="px-2 py-2">Calificación</th></tr></thead>
          <tbody>{data.people.map((r) => <tr key={r.persona + r.rol} className="border-t border-slate-100"><td className="px-2 py-1.5 font-semibold">{r.persona}<span className="block text-[11px] font-normal text-slate-500">{r.rol}</span></td><td className="px-2 py-1.5">{r.dias}</td><td className="px-2 py-1.5">{r.veces}</td><td className="px-2 py-1.5">{mins(r.minutos)}</td><td className="px-2 py-1.5">{mins(r.minutos_sin_tocar)}</td><td className="px-2 py-1.5">{r.cosas_guardadas}</td><td className="px-2 py-1.5">{r.ultima_vez ? `${fmt(r.ultima_vez.slice(0, 10))} ${hora(r.ultima_vez)}` : '—'}</td><td className="px-2 py-1.5">{r.calificacion}</td></tr>)}</tbody>
        </table>
      </section>
      <section className="overflow-x-auto rounded-2xl border border-[#E8E5DE] bg-white">
        <p className="px-4 py-3 font-semibold text-[#101D36]">Detalle de cada entrada ({data.entries.length})</p>
        <table className="w-full min-w-[900px] text-left text-[12px]">
          <thead className="bg-[#F3F1EC] text-[11px] uppercase text-slate-600"><tr><th className="px-2 py-2">Persona</th><th className="px-2 py-2">Día</th><th className="px-2 py-2">Desde</th><th className="px-2 py-2">Entró</th><th className="px-2 py-2">Salió</th><th className="px-2 py-2">Duró</th><th className="px-2 py-2">Trabajando / sin tocar</th><th className="px-2 py-2">Guardó</th><th className="px-2 py-2">Recorrido</th></tr></thead>
          <tbody>{data.entries.map((e, i) => <tr key={i} className="border-t border-slate-100"><td className="px-2 py-1">{e.persona}</td><td className="px-2 py-1">{fmt(e.dia)}</td><td className="px-2 py-1">{e.dispositivo || '—'}</td><td className="px-2 py-1">{hora(e.entro)}</td><td className="px-2 py-1">{hora(e.salio)}</td><td className="px-2 py-1">{dur(e.segundos)}</td><td className="px-2 py-1">{e.minutos_trabajando} / {e.minutos_sin_tocar} min</td><td className="px-2 py-1">{e.cosas_guardadas}</td><td className="px-2 py-1">{e.secciones}</td></tr>)}
            {!data.entries.length && <tr><td colSpan={9} className="px-3 py-4 text-slate-500">Nadie se conectó en esas fechas.</td></tr>}</tbody>
        </table>
      </section>
    </>}
  </div>;
}

function TableReport() {
  const { API, getAuthHeaders } = useAuth();
  const [kind, setKind] = useState('cumplimiento');
  const [data, setData] = useState(null);
  useEffect(() => {
    setData(null);
    axios.get(`${API}/api/reports/table`, { ...getAuthHeaders(), params: { kind } }).then((r) => setData(r.data)).catch((e) => { toast.error(apiErrorMessage(e, 'No se pudo cargar')); setData({ error: true }); });
  }, [API, getAuthHeaders, kind]);
  const excel = async () => {
    try { const r = await axios.get(`${API}/api/reports/table`, { ...getAuthHeaders(), params: { kind, format: 'csv' }, responseType: 'blob' }); const a = document.createElement('a'); a.href = URL.createObjectURL(r.data); a.download = `${kind}.csv`; a.click(); }
    catch (e) { toast.error(apiErrorMessage(e, 'No se pudo descargar')); }
  };
  return <div className="space-y-3">
    <style>{'@media print { @page { size: landscape; margin: 10mm; } }'}</style>
    <div className="flex flex-wrap items-center gap-2" data-print-hide>
      <select value={kind} onChange={(e) => setKind(e.target.value)} className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 text-[15px] font-semibold">
        {Object.entries(data?.kinds || { cumplimiento: 'Cumplimiento por persona', celulas: 'Células', ministerios: 'Ministerios y sus integrantes' }).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-1 rounded-lg bg-[#101D36] px-3 text-sm font-bold text-white"><Printer className="h-4 w-4" />Imprimir / PDF</button>
      <button type="button" onClick={excel} className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-sm font-semibold"><FileDown className="h-4 w-4" />Excel</button>
    </div>
    {!data ? <Loader2 className="mx-auto h-7 w-7 animate-spin text-[#9A7A2F]" /> : data.error ? null : <section className="overflow-x-auto rounded-2xl border border-[#E8E5DE] bg-white" data-testid="report-tables">
      <div className="px-4 py-3"><p className="text-lg font-bold text-[#101D36]">{data.title}</p><p className="text-sm text-slate-500">{data.rows.length} renglones</p></div>
      <table className="w-full min-w-[820px] text-left text-[13px]">
        <thead className="bg-[#F3F1EC] text-[11px] uppercase text-slate-600"><tr>{data.columns.map((c) => <th key={c.key} className="px-2 py-2">{c.label}</th>)}</tr></thead>
        <tbody>{data.rows.map((r, i) => <tr key={i} className="border-t border-slate-100">{data.columns.map((c, j) => <td key={c.key} className={`px-2 py-1.5 ${j === 0 ? 'font-semibold' : ''} ${r[c.key] === 'Atrasado' ? 'font-bold text-[#b42324]' : r[c.key] === 'Cumplió' ? 'font-semibold text-[#067a19]' : ''}`}>{r[c.key] === '' || r[c.key] == null ? <span className="font-bold text-[#b42324]">—</span> : r[c.key]}</td>)}</tr>)}
          {!data.rows.length && <tr><td colSpan={data.columns.length} className="px-3 py-4 text-slate-500">No hay datos.</td></tr>}</tbody>
      </table>
    </section>}
  </div>;
}

export default function ReportesPage() {
  const [kind, setKind] = useState('people');
  const { user } = useAuth();
  const isPastora = ['pastor', 'pastora'].includes(String(user?.rol || '').toLowerCase()) || String(user?.access_level || '').toLowerCase() === 'pastor';
  return <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 pb-24" data-testid="reports-page">
    <div className="grid grid-cols-2 gap-2 md:flex" data-print-hide>
      <button type="button" onClick={() => setKind('people')} className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${kind === 'people' ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Listas de personas</button>
      <button type="button" onClick={() => setKind('visits')} className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${kind === 'visits' ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Visitas del mes</button>
      <button type="button" onClick={() => setKind('table')} className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${kind === 'table' ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Cumplimiento, células, ministerios</button>
      {isPastora && <button type="button" onClick={() => setKind('conn')} className={`min-h-11 flex-1 rounded-xl text-sm font-bold ${kind === 'conn' ? 'bg-[#101D36] text-white' : 'border border-slate-300 bg-white'}`}>Conexión (solo pastora)</button>}
    </div>
    {kind === 'people' ? <PeopleReport /> : kind === 'conn' && isPastora ? <ConnectionReport /> : kind === 'table' ? <TableReport /> : <VisitsReport />}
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
