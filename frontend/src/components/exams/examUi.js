import React from 'react';
import { AlertOctagon, Award, CheckCircle2, TriangleAlert } from 'lucide-react';

// Escala de calificación: siempre con ícono y texto, nunca solo color.
export const BAND_STYLE = {
  excelente: { icon: Award, cls: 'bg-[#e8f8eb] text-[#067a19]' },
  muy_bien: { icon: CheckCircle2, cls: 'bg-[#e8f8eb] text-[#067a19]' },
  aprobado: { icon: CheckCircle2, cls: 'bg-[#eef6ff] text-[#0b5cad]' },
  reforzar: { icon: TriangleAlert, cls: 'bg-[#fff6dd] text-[#8a5a00]' },
};

export function BandBadge({ band, pct, big = false }) {
  if (!band) return null;
  const style = BAND_STYLE[band.key] || BAND_STYLE.reforzar;
  const Icon = style.icon;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full font-bold ${style.cls} ${big ? 'px-4 py-2 text-base' : 'px-2.5 py-1 text-xs'}`}>
      <Icon className={big ? 'h-5 w-5' : 'h-3.5 w-3.5'} />{pct !== undefined && pct !== null ? `${pct}% · ` : ''}{band.label}
    </span>
  );
}

export function PendingBadge({ label = 'Pendiente' }) {
  return <span className="inline-flex items-center gap-1 rounded-full bg-[#fdecec] px-2.5 py-1 text-xs font-bold text-[#b42324]"><AlertOctagon className="h-3.5 w-3.5" />{label}</span>;
}

export const SOURCE_LABEL = { online: 'En línea', paper: 'En papel' };

export const fmtDate = (value) => (value ? new Date(value).toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export const SCALE_TEXT = '90 o más: Excelente · 80 a 89: Muy bien · 70 a 79: Aprobado · menos de 70: Necesita reforzar';

// Reduce la foto en el celular antes de subirla (máx. 1600 px, JPG).
export function shrinkImage(file, max = 1600, quality = 0.78) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer la foto'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('No se pudo abrir la foto'));
      img.onload = () => {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
