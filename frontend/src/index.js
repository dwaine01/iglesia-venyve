// Primero: funciones que faltan en navegadores viejos (tabletas Amazon Fire con Fire OS 5).
import "@/lib/legacyPolyfills";
import React from "react";
import ReactDOM from "react-dom/client";
import "@/index.css";
import App from "@/App";
import { installViewportVars } from "@/lib/visualViewport";
import { captureInstallPrompt } from "@/lib/installPrompt";
import { installSafeToast } from "@/lib/safeToast";
import { AppErrorBoundary } from "@/components/AppErrorBoundary";
import { startUpdateWatcher } from "@/lib/appUpdate";
import { installUtcDates } from "@/lib/utcDates";

// Teclado del celular: diálogos y hojas se ajustan al área visible real.
installViewportVars();
// «Instalar en la pantalla de inicio» (Mi inicio): guardar el aviso de Android desde el arranque.
captureInstallPrompt();
// Un error del servidor en forma de lista ya no puede dejar la app en blanco al mostrarse en un aviso.
installSafeToast();
// Horas del servidor (UTC) mostradas en la hora local correcta, en todas las pantallas.
installUtcDates();

const isResizeObserverNotice = (message) => typeof message === 'string' && message.includes('ResizeObserver loop');

window.addEventListener('error', (event) => {
  if (isResizeObserverNotice(event.message)) {
    event.preventDefault();
    event.stopImmediatePropagation();
  }
}, true);

if (window.ResizeObserver) {
  const NativeResizeObserver = window.ResizeObserver;
  window.ResizeObserver = class DeferredResizeObserver extends NativeResizeObserver {
    constructor(callback) {
      super((entries, observer) => window.requestAnimationFrame(() => callback(entries, observer)));
    }
  };
}

// Se quitó el "Modo Pantalla Gigante" del panel (tamaño normal fijo). Quien lo
// dejó en 135% o 170% tenía el valor guardado en este dispositivo: se borra y
// se quita el zoom del <html> para que nadie quede atrapado. (El zoom de las
// pantallas de Presentación vive en su propio contenedor y no se toca.)
try { window.localStorage.removeItem('venyve_display_scale'); } catch (storageError) { /* sin almacenamiento */ }
document.documentElement.style.removeProperty('zoom');
delete document.documentElement.dataset.displayScale;

startUpdateWatcher();
const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <React.StrictMode>
    <AppErrorBoundary>
      <App />
    </AppErrorBoundary>
  </React.StrictMode>,
);
