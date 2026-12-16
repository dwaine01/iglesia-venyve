import axios from 'axios';

/* Qué hace la persona en cada minuto (sin guardar contenido):
 * - si tocó, escribió o se movió en la pantalla (activo) o la dejó abierta sin tocar nada;
 * - las acciones que guardó (enviar, crear, actualizar, borrar), por área, sin los datos. */
const AREAS = [
  [/\/api\/cap-forms/, 'Formularios'], [/\/api\/(consolidation|consolidacion|followup)/, 'Consolidación'], [/\/api\/visitors/, 'Visitas'],
  [/\/api\/(front-group-cells|cellular|cells|precell)/, 'Células'], [/\/api\/(front-group|front-groups|pastoral-front-group)/, 'Grupo frontal'],
  [/\/api\/(core\/persons|persons|person-)/, 'Personas'], [/\/api\/calendar/, 'Calendario'], [/\/api\/exams?/, 'Exámenes'],
  [/\/api\/(mentorship|mentoria)/, 'Mentoría'], [/\/api\/(invasions|outreach|campaign)/, 'Invasiones'], [/\/api\/ministries/, 'Ministerios'],
  [/\/api\/couples/, 'Parejas'], [/\/api\/radio\/(channels|ministry)/, 'Radio'], [/\/api\/(care|pastoral)/, 'Cuidado pastoral'],
  [/\/api\/(board|junta)/, 'Junta'], [/\/api\/(finance|zelle)/, 'Finanzas'], [/\/api\/(formation|courses)/, 'Formación'],
  [/\/api\/(core\/access|access)/, 'Accesos'], [/\/api\/requests?/, 'Solicitudes'],
];
const SKIP = /\/api\/(activity|notifications|auth|push|voice-live|radio\/ticket|platform-help|help)/;
const VERB = { post: 'Creó o envió', put: 'Actualizó', patch: 'Actualizó', delete: 'Borró' };

let installed = false;
let touched = false;
let actions = [];

export function installActivityTracker(getSection) {
  if (installed) return;
  installed = true;
  const mark = () => { touched = true; };
  ['pointerdown', 'keydown', 'touchstart', 'wheel', 'scroll', 'input'].forEach((ev) => window.addEventListener(ev, mark, { passive: true, capture: true }));
  axios.interceptors.response.use((res) => {
    try {
      const method = String(res.config?.method || '').toLowerCase();
      const url = String(res.config?.url || '');
      if (VERB[method] && !SKIP.test(url)) {
        const area = (AREAS.find(([re]) => re.test(url)) || [null, getSection?.() || 'la plataforma'])[1];
        actions.push({ label: `${VERB[method]} en ${area}`, at: new Date().toISOString() });
        if (actions.length > 30) actions = actions.slice(-30);
      }
    } catch { /* nunca molesta a la app */ }
    return res;
  });
}

/* Lo que pasó desde el último aviso; lo deja en cero para el siguiente minuto. */
export function takeActivity() {
  const out = { active: touched, actions };
  touched = false;
  actions = [];
  return out;
}
