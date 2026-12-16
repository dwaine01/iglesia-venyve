import React, { useEffect, useRef, useState } from 'react';
import { FileDown, Printer, Share2 } from 'lucide-react';
import { toast } from 'sonner';

/* En TODAS las pantallas: imprimir, guardar como PDF o compartir lo que se está viendo.
 * Al imprimir sale sin menús, con el título de la pantalla y la fecha arriba. */
export default function ReportButton({ title }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  const print = () => { setOpen(false); setTimeout(() => window.print(), 150); };
  const share = async () => {
    setOpen(false);
    const data = { title: `Ven y Ve 360 · ${title}`, text: `Reporte: ${title}`, url: window.location.href };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(window.location.href); toast.success('Enlace copiado: pégalo donde quieras compartirlo'); }
    } catch { /* la persona canceló */ }
  };
  return <div className="relative" ref={ref} data-print-hide>
    <button type="button" onClick={() => setOpen(!open)} className="grid h-10 w-10 place-items-center rounded-md hover:bg-slate-100" aria-label="Reporte: imprimir, PDF o compartir" title="Reporte: imprimir, PDF o compartir" data-testid="report-button"><FileDown className="h-5 w-5 text-[#101D36]" /></button>
    {open && <div className="absolute right-0 top-11 z-50 w-64 overflow-hidden rounded-xl border border-[#E8E5DE] bg-white shadow-xl">
      <p className="border-b border-slate-100 px-3 py-2 text-xs font-semibold uppercase text-slate-500">Reporte de esta pantalla</p>
      <button type="button" onClick={print} className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-sm font-semibold text-[#101D36] hover:bg-slate-50"><Printer className="h-4 w-4" />Imprimir o guardar en PDF</button>
      <button type="button" onClick={share} className="flex min-h-12 w-full items-center gap-2 px-3 text-left text-sm font-semibold text-[#101D36] hover:bg-slate-50"><Share2 className="h-4 w-4" />Compartir</button>
      <p className="px-3 pb-2 text-[11px] text-slate-500">Para PDF: en la ventana de imprimir escoge «Guardar como PDF».</p>
    </div>}
  </div>;
}
