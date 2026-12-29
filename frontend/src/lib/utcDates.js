import axios from 'axios';

/*
 * Fechas del servidor: la base de datos guarda la hora en UTC, pero muchas respuestas la mandan sin la zona
 * («2026-12-29T03:41:39»). El navegador la leía como hora local y salía 5 horas adelantada (un examen de las
 * 10:41 p. m. del 28 aparecía el 29 a las 3:41). Aquí, a toda respuesta del servidor, se le marca esa hora
 * como UTC (se le agrega «Z»); así cada pantalla la muestra en la hora de Nueva York. Las fechas sin hora
 * («2026-12-28») y las que ya traen zona no se tocan.
 */
const NAIVE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?$/;

export function markUtc(value, depth = 0) {
  if (depth > 12 || value == null) return value;
  if (typeof value === 'string') return NAIVE.test(value) ? `${value}Z` : value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) value[i] = markUtc(value[i], depth + 1);
    return value;
  }
  if (typeof value === 'object' && !(value instanceof Blob) && !(value instanceof ArrayBuffer)) {
    Object.keys(value).forEach((key) => { value[key] = markUtc(value[key], depth + 1); });
  }
  return value;
}

let installed = false;
export function installUtcDates() {
  if (installed) return;
  installed = true;
  axios.interceptors.response.use((res) => {
    try { if (res && res.data && typeof res.data === 'object') res.data = markUtc(res.data); } catch { /* nunca rompe la respuesta */ }
    return res;
  });
}
