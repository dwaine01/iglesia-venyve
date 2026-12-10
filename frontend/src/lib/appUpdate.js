/* Mantener la app al día: el celular deja la app guardada en memoria y puede seguir mostrando una versión
 * vieja por días (menús y permisos viejos). Cada vez que la app vuelve a primer plano, y cada 5 minutos,
 * se compara el archivo principal publicado con el que está corriendo; si cambió, se recarga sola en ese
 * momento (al volver a abrirla), sin perder la sesión. */
const CHECK_MS = 5 * 60 * 1000;
const RELOADED_KEY = 'venyve.update.reloadedFor';

function currentMain() {
  const script = Array.from(document.scripts).find((s) => /\/static\/js\/main\.[^/]+\.js/.test(s.src || ''));
  return script ? new URL(script.src).pathname : null;
}

async function publishedMain() {
  const res = await fetch(`/asset-manifest.json?t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) return null;
  const body = await res.json();
  return body?.files?.['main.js'] || null;
}

export function startUpdateWatcher() {
  const running = currentMain();
  if (!running || process.env.NODE_ENV !== 'production') return;
  let pending = false;
  let lastCheck = 0;
  const check = async () => {
    if (Date.now() - lastCheck < 30000) return;
    lastCheck = Date.now();
    let published = null;
    try {
      published = await publishedMain();
      if (published && published !== running) pending = true;
    } catch { /* sin red: se intenta luego */ }
    // Seguridad: una sola recarga por versión publicada. Si después de recargar sigue «distinta»
    // (rutas que no coinciden, caché intermedia), no se vuelve a recargar nunca por esa versión.
    let already = null;
    try { already = sessionStorage.getItem(RELOADED_KEY); } catch { /* sin almacenamiento */ }
    if (!pending || already === published) return;
    // Se recarga solo al volver a abrir la app (nunca en medio de algo que la persona está escribiendo).
    if (document.visibilityState === 'visible' && !document.querySelector('input:focus, textarea:focus')) {
      try { sessionStorage.setItem(RELOADED_KEY, published); } catch { return; }
      window.location.reload();
    }
  };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  setInterval(() => { if (document.visibilityState === 'hidden') check(); }, CHECK_MS);
}
