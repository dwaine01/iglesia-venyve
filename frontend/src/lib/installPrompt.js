// «Agregar a la pantalla de inicio»: Android/Chrome avisa una sola vez al cargar
// (beforeinstallprompt), así que se guarda desde el arranque de la app para
// poder ofrecer el botón «Instalar» después en «Mi inicio». iPhone no tiene
// ese aviso: ahí se muestran los pasos (Compartir → Agregar a inicio).
let deferredPrompt = null;
const listeners = new Set();

export function captureInstallPrompt() {
  if (typeof window === 'undefined') return;
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    listeners.forEach((listener) => listener(true));
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    listeners.forEach((listener) => listener(false));
  });
}

export const canPromptInstall = () => Boolean(deferredPrompt);

export function onInstallAvailability(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export async function promptInstall() {
  if (!deferredPrompt) return false;
  deferredPrompt.prompt();
  const choice = await deferredPrompt.userChoice.catch(() => null);
  deferredPrompt = null;
  listeners.forEach((listener) => listener(false));
  return choice?.outcome === 'accepted';
}

export const isInstalled = () => typeof window !== 'undefined' && (
  (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true
);

export const isIOS = () => typeof navigator !== 'undefined' && (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
