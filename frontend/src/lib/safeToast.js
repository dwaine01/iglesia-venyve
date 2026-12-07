// Los avisos (sonner) solo pueden mostrar texto. Muchas pantallas pasan directo
// `error.response.data.detail`, que en un error de validación del servidor (422) es una
// LISTA de objetos: React no puede dibujarla, se cae el árbol completo y la app queda
// en blanco (pasó al guardar permisos en Núcleo). Aquí se convierte todo a texto una sola
// vez para toda la app, antes de que cualquier pantalla llame a `toast`.
import { isValidElement } from 'react';
import { toast } from 'sonner';

const FALLBACK = 'No se pudo completar. Revise los datos e intente de nuevo.';

export function toToastText(value) {
  if (value == null || typeof value === 'string' || typeof value === 'number' || typeof value === 'function' || isValidElement(value)) return value;
  if (Array.isArray(value)) {
    const parts = value.map((item) => (typeof item === 'string' ? item : item?.msg || item?.message)).filter((item) => typeof item === 'string' && item);
    return parts.join(' · ') || FALLBACK;
  }
  if (typeof value === 'object') {
    if (typeof value.message === 'string') return value.message;
    if (typeof value.msg === 'string') return value.msg;
    if (typeof value.detail === 'string') return value.detail;
  }
  return FALLBACK;
}

let installed = false;
export function installSafeToast() {
  if (installed) return;
  installed = true;
  ['error', 'success', 'warning', 'info', 'message', 'loading'].forEach((kind) => {
    const original = toast[kind];
    if (typeof original !== 'function') return;
    toast[kind] = (message, options) => {
      const safeOptions = options && typeof options === 'object' && options.description !== undefined
        ? { ...options, description: toToastText(options.description) } : options;
      return original(toToastText(message), safeOptions);
    };
  });
}
