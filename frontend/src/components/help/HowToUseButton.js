import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { CircleHelp } from 'lucide-react';

// Botón fijo arriba en todas las pantallas: abre «Cómo usar la plataforma»
// recordando desde qué pantalla se preguntó (ayuda a dar la respuesta exacta).
export function HowToUseButton() {
  const { pathname } = useLocation();
  if (pathname === '/ayuda') return null;
  return (
    <Link
      to={`/ayuda?desde=${encodeURIComponent(pathname)}`}
      className="flex min-h-10 items-center gap-1.5 rounded-full border border-[#C8A951]/70 bg-white px-2.5 text-sm font-semibold text-[#101D36] shadow-sm hover:bg-[#FFFDF7]"
      aria-label="Cómo usar la plataforma"
      data-testid="how-to-use-button"
    >
      <CircleHelp className="h-5 w-5 text-[#9A7A2F]" />
      <span className="hidden sm:inline">Cómo usar</span>
    </Link>
  );
}
