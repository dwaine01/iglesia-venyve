import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import {
  Bell, BookMarked, Check, ChevronDown, ChevronRight, CircleHelp, DoorOpen, GraduationCap, ClipboardList, Home as HomeIcon, Footprints, Gauge, Loader2, MessageCircle, Network, PartyPopper, Phone, PhoneMissed, PhoneCall, Send, Share, Smartphone, TriangleAlert, Users, X,
} from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { canPromptInstall, isInstalled, isIOS, onInstallAvailability, promptInstall } from '../lib/installPrompt';
import { enablePush, pushSupported } from '../lib/pushNotifications';
import { MyFrontGroupsCard } from '../components/front-groups/MyFrontGroupsCard';
import { VisitDutyPanel } from '../components/front-groups/VisitDutyPanel';
import { ProgressCard } from '../components/progress/ProgressCard';
import { isGeneralCoordinator, isPastoralAuthority } from '../lib/accessControl';
import { FollowupHealthPanel } from '../components/front-groups/FollowupHealthPanel';
import { ReportBox, ReportLine } from '../components/front-groups/ReportBox';
import { CompliancePanel } from '../components/cap-forms/CompliancePanel';

/* «Mi inicio»: la pantalla del celular para cada integrante de un Grupo Frontal.
 * Arriba lo que hay que hacer (visitas asignadas con su recuadro de seguimiento),
 * luego los mensajes del líder, el grupo que lidera (repartir visitas, mandar
 * mensaje) y los grupos a los que pertenece. Todo con botones grandes. */

const Card = ({ children, className = '', testId }) => <section className={`rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm ${className}`} data-testid={testId}>{children}</section>;
const fmtWhen = (iso) => (iso ? new Date(iso).toLocaleString('es', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
const fmtDay = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' }) : '');
const digits = (value) => (value || '').replace(/\D/g, '');
const whatsappNumber = (value) => { const raw = digits(value); return raw.length === 10 ? `1${raw}` : raw; };
const fmtPhone = (value) => { const raw = digits(value); return raw.length === 10 ? `${raw.slice(0, 3)}-${raw.slice(3, 6)}-${raw.slice(6)}` : value; };
const newKey = () => `home-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
const DISMISS_KEY = 'vv-install-dismissed';

// ------------------------------------------------------------------ instalar y avisos
function InstallCard() {
  const [available, setAvailable] = useState(canPromptInstall());
  const [dismissed, setDismissed] = useState(() => { try { return localStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  useEffect(() => onInstallAvailability(setAvailable), []);
  if (isInstalled() || dismissed) return null;
  const close = () => { setDismissed(true); try { localStorage.setItem(DISMISS_KEY, '1'); } catch { /* sin almacenamiento */ } };
  const install = async () => { if (await promptInstall()) toast.success('¡Listo! Ya tienes Ven y Ve en tu pantalla de inicio'); };
  return (
    <Card className="border-[#D9CFB4] bg-[#FBF6EA]" testId="home-install">
      <div className="flex items-start gap-3">
        <Smartphone className="mt-0.5 h-6 w-6 shrink-0 text-[#9A7A2F]" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-[#101D36]">Pon Ven y Ve en tu pantalla de inicio</p>
          {available ? (
            <button type="button" onClick={install} className="mt-2 inline-flex min-h-12 w-full items-center justify-center rounded-xl bg-[#101D36] text-base font-semibold text-white" data-testid="home-install-button">Agregar a mi pantalla de inicio</button>
          ) : isIOS() ? (
            <p className="mt-1 text-[15px] text-slate-700">En Safari toca <Share className="inline h-4 w-4" /> <b>Compartir</b> y luego <b>«Agregar a inicio»</b>. Así entras con un toque, como una app.</p>
          ) : (
            <p className="mt-1 text-[15px] text-slate-700">En Chrome toca el menú <b>⋮</b> y luego <b>«Agregar a la pantalla principal»</b> o <b>«Instalar app»</b>.</p>
          )}
        </div>
        <button type="button" onClick={close} className="-mr-1 -mt-1 h-10 w-10 shrink-0 rounded-full text-slate-500" aria-label="Ocultar"><X className="mx-auto h-5 w-5" /></button>
      </div>
    </Card>
  );
}

function PushCard() {
  const { API, getAuthHeaders } = useAuth();
  const [config, setConfig] = useState(null);
  const [busy, setBusy] = useState(false);
  const [granted, setGranted] = useState(() => typeof Notification !== 'undefined' && Notification.permission === 'granted');
  useEffect(() => {
    if (!pushSupported()) return;
    axios.get(`${API}/api/notifications/push/config`, getAuthHeaders()).then((response) => setConfig(response.data)).catch(() => setConfig(null));
  }, [API, getAuthHeaders]);
  if (!config?.enabled || granted) return null;
  const enable = async () => {
    setBusy(true);
    try {
      await enablePush(config.public_key, (subscription) => axios.post(`${API}/api/notifications/push/subscribe`, subscription, getAuthHeaders()));
      setGranted(true); toast.success('Te avisaremos en este celular');
    } catch (error) { toast.error(error?.message || 'No se pudieron activar los avisos'); } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={enable} disabled={busy} className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-[#E8E5DE] bg-white px-4 text-left shadow-sm" data-testid="home-push">
      {busy ? <Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /> : <Bell className="h-6 w-6 text-[#9A7A2F]" />}
      <span><b className="block text-base text-[#101D36]">Activar avisos en este celular</b><span className="text-sm text-slate-600">Para saber al momento cuando te asignen una visita o tu líder te escriba.</span></span>
    </button>
  );
}

// ------------------------------------------------------------------ visita asignada
function StepButton({ step, busy, onToggle }) {
  return (
    <button type="button" onClick={onToggle} disabled={busy} aria-pressed={step.done}
      className={`flex min-h-14 w-full items-center gap-3 rounded-xl border-2 px-3 text-left text-[15px] font-semibold transition ${step.done ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-[#D9D4C7] bg-white text-[#101D36]'}`}
      data-testid={`home-step-${step.key}`}>
      <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${step.done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-[#C9C2B0]'}`}>{step.done && <Check className="h-4 w-4" />}</span>
      <span className="min-w-0">{step.label}{step.done && step.done_at && <span className="block text-xs font-normal text-emerald-800">{fmtWhen(step.done_at)}</span>}</span>
    </button>
  );
}

function CallToday({ item, onSaved }) {
  const { API, getAuthHeaders } = useAuth();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const save = async (outcome) => {
    setBusy(outcome);
    try {
      await axios.post(`${API}/api/visitors/registrations/${item.registration_id}/attempts`, { kind: 'call', outcome, note: note.trim() || null, complete: false, idempotency_key: newKey() }, getAuthHeaders());
      if (outcome === 'reached' && !item.steps.find((step) => step.key === 'called')?.done) {
        await axios.post(`${API}/api/front-group-home/visits/${item.registration_id}/steps/called`, { done: true }, getAuthHeaders());
      }
      setNote(''); toast.success(outcome === 'reached' ? 'Llamada guardada' : 'Guardado: no contestó');
      await onSaved();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar la llamada')); } finally { setBusy(''); }
  };
  return (
    <div className="space-y-2 rounded-xl bg-[#F8F6F0] p-3" data-testid="home-call-today">
      <p className="text-[15px] font-semibold text-[#101D36]">¿Lo llamaste hoy?</p>
      <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={1000} placeholder="Nota (opcional): qué te dijo, cuándo volver a llamar…"
        className="w-full rounded-lg border border-[#D9D4C7] bg-white p-3 text-base" data-testid="home-call-note" />
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => save('reached')} disabled={Boolean(busy)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-emerald-700 text-[15px] font-semibold text-white disabled:opacity-60" data-testid="home-call-reached">
          {busy === 'reached' ? <Loader2 className="h-5 w-5 animate-spin" /> : <PhoneCall className="h-5 w-5" />}Contestó
        </button>
        <button type="button" onClick={() => save('no_answer')} disabled={Boolean(busy)} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#D9D4C7] bg-white text-[15px] font-semibold text-slate-800 disabled:opacity-60" data-testid="home-call-no-answer">
          {busy === 'no_answer' ? <Loader2 className="h-5 w-5 animate-spin" /> : <PhoneMissed className="h-5 w-5" />}No contestó
        </button>
      </div>
    </div>
  );
}

function VisitCard({ item: initial, onChanged }) {
  const { API, getAuthHeaders } = useAuth();
  const [item, setItem] = useState(initial);
  const [busyStep, setBusyStep] = useState('');
  const [open, setOpen] = useState(!initial.steps.some((step) => step.done));
  useEffect(() => setItem(initial), [initial]);
  const done = item.steps.filter((step) => step.done).length;
  const urgent = (item.tasks || []).some((task) => task.urgent && !task.done);

  const toggle = async (step) => {
    setBusyStep(step.key);
    try {
      const response = await axios.post(`${API}/api/front-group-home/visits/${item.registration_id}/steps/${step.key}`, { done: !step.done }, getAuthHeaders());
      setItem(response.data);
      if (step.key === 'welcome_party' && !step.done) { toast.success(`¡Gloria a Dios! ${item.preferred_name || item.name} fue entregado en la Fiesta de Bienvenida`); await onChanged(); }
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar')); } finally { setBusyStep(''); }
  };

  return (
    <Card className={urgent ? 'border-rose-300' : ''} testId={`home-visit-${item.registration_id}`}>
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} className="w-full text-left">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">Te asignaron darle seguimiento a</p>
        <div className="mt-0.5 flex items-start justify-between gap-2">
          <p className="text-xl font-bold text-[#101D36]">{item.name}</p>
          <ChevronDown className={`mt-1 h-5 w-5 shrink-0 text-slate-400 transition ${open ? 'rotate-180' : ''}`} />
        </div>
        <p className="text-sm text-slate-600">{item.service?.label}{item.service?.date ? ` · ${fmtDay(item.service.date)}` : ''}{item.language === 'en' ? ' · Contactar en inglés' : ''}</p>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#EEECE6]" aria-hidden="true"><div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${(done / item.steps.length) * 100}%` }} /></div>
        <p className="mt-1 text-xs text-slate-600">{done} de {item.steps.length} pasos{item.last_attempt ? ` · Último contacto: ${fmtWhen(item.last_attempt.at)} (${item.last_attempt.outcome_label || ''})` : ' · Aún no hay llamadas'}</p>
        {urgent && <p className="mt-1 text-[15px] font-bold text-rose-700">Llamar hoy</p>}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          {item.phone ? (
            <div className="grid grid-cols-2 gap-2">
              <a href={`tel:${digits(item.phone)}`} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white" data-testid="home-visit-call"><Phone className="h-5 w-5" />Llamar</a>
              <a href={`https://wa.me/${whatsappNumber(item.phone)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-emerald-600 bg-white text-[15px] font-semibold text-emerald-800" data-testid="home-visit-whatsapp"><MessageCircle className="h-5 w-5" />WhatsApp</a>
              <p className="col-span-2 text-center text-sm text-slate-600">{fmtPhone(item.phone)}</p>
            </div>
          ) : <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">No dejó teléfono. Pídele a tu líder más datos.</p>}
          {item.requests?.length > 0 && <p className="text-sm text-slate-700"><b>Pidió:</b> {item.requests.join(', ')}</p>}

          <div className="space-y-2" data-testid="home-visit-steps">
            <p className="text-[15px] font-semibold text-[#101D36]">Su seguimiento</p>
            {item.steps.map((step) => <StepButton key={step.key} step={step} busy={busyStep === step.key} onToggle={() => toggle(step)} />)}
          </div>
          <CallToday item={item} onSaved={onChanged} />
          <ReportBox kind="visit" itemId={item.registration_id} current={item.last_report} title="¿Algo que reportar de esta visita? (lo hice, no pude, justificado)" onSaved={(report) => setItem((value) => ({ ...value, last_report: report }))} />
          {item.stage?.stage_key && <p className="text-sm text-slate-600">En Consolidación: <b>{item.stage.stage_label}</b></p>}
          <Link to="/visitantes?tab=seguimiento" className="inline-flex min-h-11 items-center text-[15px] font-semibold text-[#0879BE] underline">Ver todas sus respuestas y su historial</Link>
        </div>
      )}
    </Card>
  );
}

// ------------------------------------------------------------------ líder
function SendNote({ groupId, onSent }) {
  const { API, getAuthHeaders } = useAuth();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true);
    try {
      const response = await axios.post(`${API}/api/front-group-home/groups/${groupId}/notes`, { message: message.trim() }, getAuthHeaders());
      toast.success(`Mensaje enviado a ${response.data.recipients} ${response.data.recipients === 1 ? 'persona' : 'personas'}`);
      setMessage(''); onSent?.();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo enviar el mensaje')); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2" data-testid={`home-note-${groupId}`}>
      <textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={3} maxLength={1000} placeholder="Escribe un mensaje para todo tu grupo…" className="w-full rounded-lg border border-[#D9D4C7] bg-white p-3 text-base" />
      <button type="button" onClick={send} disabled={busy || message.trim().length < 2} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white disabled:opacity-50" data-testid={`home-note-send-${groupId}`}>
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Enviar al grupo
      </button>
    </div>
  );
}

function WorkCard({ item: initial }) {
  const [item, setItem] = useState(initial);
  useEffect(() => setItem(initial), [initial]);
  const due = item.due_at ? new Date(item.due_at) : null;
  const overdue = due && due < new Date();
  return (
    <Card className={item.priority === 'urgent' || overdue ? 'border-rose-300' : ''} testId={`home-work-${item.assignment_id}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">{item.for_group ? `Tarea para todo tu grupo${item.group_name ? ` · ${item.group_name}` : ''}` : 'Tarea para ti'}</p>
      <p className="mt-0.5 text-lg font-bold text-[#101D36]">{item.title}</p>
      {item.description && <p className="mt-1 whitespace-pre-line text-[15px] text-slate-700">{item.description}</p>}
      <p className="mt-1 text-sm text-slate-600">Prioridad {item.priority_label}{due ? ` · ${overdue ? 'venció' : 'para'} el ${due.toLocaleDateString('es', { day: 'numeric', month: 'short' })}` : ''}</p>
      <div className="mt-3"><ReportBox kind="work" itemId={item.assignment_id} current={item.my_report} onSaved={(report) => setItem((value) => ({ ...value, my_report: report }))} /></div>
    </Card>
  );
}

function TeamNews({ items }) {
  if (!items?.length) return null;
  return (
    <Card testId="home-team-news">
      <h2 className="text-lg font-semibold text-[#101D36]">Novedades de tu gente</h2>
      <p className="text-sm text-slate-600">Lo que reportaron en sus tareas y visitas: lo hice, no lo hice o justificado.</p>
      <ul className="mt-2 space-y-2">
        {items.map((news, index) => <li key={index} className="rounded-xl bg-[#F8F6F0] p-3"><p className="text-sm font-semibold text-[#101D36]">{news.about}</p><ReportLine report={news} /></li>)}
      </ul>
    </Card>
  );
}

function LedGroupCard({ group, onChanged }) {
  const [panel, setPanel] = useState(group.on_duty && group.unassigned_visits > 0 ? 'visits' : '');
  const toggle = (name) => setPanel((value) => (value === name ? '' : name));
  const slots = group.target_size ? `${group.member_count} de ${group.target_size} casillas` : `${group.member_count} ${group.member_count === 1 ? 'integrante' : 'integrantes'}`;
  return (
    <Card testId={`home-led-${group.front_group_id}`}>
      <p className="text-xs font-semibold uppercase tracking-wide text-[#9A7A2F]">{group.my_role === 'leader' ? 'Eres líder de' : 'Eres colíder de'}</p>
      <p className="text-xl font-bold text-[#101D36]">{group.name || 'Mi grupo frontal'}</p>
      <p className="text-sm text-slate-600">{slots} · Colíder: {group.co_leader_name || 'por definir'}</p>
      {group.on_duty && <p className="mt-2 rounded-lg bg-amber-100 px-3 py-2 text-[15px] font-semibold text-amber-900" data-testid="home-on-duty">¡Esta semana le toca a tu grupo!{group.unassigned_visits ? ` Tienes ${group.unassigned_visits} ${group.unassigned_visits === 1 ? 'visita' : 'visitas'} por repartir.` : ''}</p>}
      {!group.on_duty && group.unassigned_visits > 0 && <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-[15px] text-amber-900">{group.unassigned_visits} {group.unassigned_visits === 1 ? 'visita' : 'visitas'} de tu grupo sin repartir.</p>}
      <div className="mt-3 grid grid-cols-1 gap-2">
        <button type="button" onClick={() => toggle('visits')} aria-expanded={panel === 'visits'} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold ${panel === 'visits' ? 'bg-[#101D36] text-white' : 'border-2 border-[#101D36] text-[#101D36]'}`} data-testid={`home-led-visits-${group.front_group_id}`}><Users className="h-5 w-5" />Repartir visitas a mis mentores</button>
        <button type="button" onClick={() => toggle('note')} aria-expanded={panel === 'note'} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold ${panel === 'note' ? 'bg-[#101D36] text-white' : 'border-2 border-[#D9CFB4] text-[#7A5F22]'}`} data-testid={`home-led-note-${group.front_group_id}`}><MessageCircle className="h-5 w-5" />Mandar mensaje al grupo</button>
        <button type="button" onClick={() => toggle('reports')} aria-expanded={panel === 'reports'} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold ${panel === 'reports' ? 'bg-[#101D36] text-white' : 'border-2 border-[#D9CFB4] text-[#7A5F22]'}`} data-testid={`home-led-reports-${group.front_group_id}`}><ClipboardList className="h-5 w-5" />¿Quién entregó sus reportes?</button>
        <button type="button" onClick={() => toggle('health')} aria-expanded={panel === 'health'} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl text-[15px] font-semibold ${panel === 'health' ? 'bg-[#101D36] text-white' : 'border-2 border-[#D9CFB4] text-[#7A5F22]'}`} data-testid={`home-led-health-${group.front_group_id}`}><Gauge className="h-5 w-5" />¿Cómo va el seguimiento de mis mentores?</button>
        <Link to={`/como-van-mis-lideres?grupo=${group.front_group_id}`} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#101D36] text-[15px] font-semibold text-[#101D36]" data-testid="home-team-tree"><Network className="h-5 w-5" />¿Cómo va mi equipo?</Link>
        <Link to="/mis-celulas" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#101D36] text-[15px] font-semibold text-[#101D36]" data-testid="home-cells"><HomeIcon className="h-5 w-5" />Mis células · Crear célula</Link>
        <Link to="/cumplimiento" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#D9CFB4] text-[15px] font-semibold text-[#7A5F22]" data-testid="home-accountability"><Users className="h-5 w-5" />¿Quién de mi gente está al día?</Link>
        <Link to={`/mi-grupo-frontal/${group.front_group_id}`} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border-2 border-[#D9CFB4] text-[15px] font-semibold text-[#7A5F22]" data-testid={`home-led-manage-${group.front_group_id}`}><Network className="h-5 w-5" />Mi grupo: integrantes y casillas</Link>
      </div>
      {panel === 'visits' && <div className="mt-3"><VisitDutyPanel groupId={group.front_group_id} /></div>}
      {panel === 'reports' && <div className="mt-3"><CompliancePanel /></div>}
      {panel === 'health' && <div className="mt-3"><FollowupHealthPanel groupId={group.front_group_id} /></div>}
      {panel === 'note' && <div className="mt-3"><SendNote groupId={group.front_group_id} onSent={() => { setPanel(''); onChanged(); }} /></div>}
    </Card>
  );
}

// ------------------------------------------------------------------ inicio de la pastora
// La pastora no entrega reportes ni tiene célula: su inicio es «lo que tengo que resolver hoy»
// y la salud de la iglesia. Desde aquí entra a todo.
function PastoraHome({ user }) {
  const { API, getAuthHeaders } = useAuth();
  const [day, setDay] = useState(null);
  useEffect(() => {
    axios.get(`${API}/api/leadership-requests/my-day`, getAuthHeaders()).then((res) => setDay(res.data)).catch(() => setDay({ total: 0, blocks: [], requests: [] }));
  }, [API, getAuthHeaders]);
  const firstName = (user?.nombre || '').split(' ')[0];
  const quick = [
    ['/como-van-mis-lideres', Network, '¿Cómo van mis líderes?', 'Salud de cada equipo frontal, sus ramas y células'],
    ['/dashboard-general', Gauge, 'Panel General', 'Cómo va toda la iglesia'],
    ['/personas', Users, 'Personas', 'La membresía, una por una'],
    ['/formularios', ClipboardList, 'Formularios recibidos', 'Lo que te reportan los líderes'],
    ['/examenes?tab=resultados', GraduationCap, 'Resultados de exámenes', 'Cómo van aprendiendo'],
    ['/manual-cap', BookMarked, 'Manual CAP', 'Consultar el modelo'],
  ];
  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-16" data-testid="mi-inicio-pastora">
      <header className="bg-[#101D36] px-4 pb-6 pt-5 text-white">
        <div className="mx-auto max-w-xl">
          <p className="text-sm text-[#D4B871]">Casa de Oración Ven y Ve</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Bendiciones{firstName ? `, ${firstName}` : ''}</h1>
          <p className="mt-1 text-[15px] text-white/80">{day ? (day.total ? `Hoy tienes ${day.total} ${day.total === 1 ? 'cosa' : 'cosas'} por resolver.` : 'Hoy no tienes nada pendiente.') : 'Preparando tu día…'}</p>
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        <InstallCard />
        <PushCard />
        <Link to="/mi-dia" className="block rounded-2xl border-2 border-[#101D36] bg-white p-4 shadow-sm" data-testid="pastora-my-day">
          <div className="flex items-center gap-3"><Bell className="h-7 w-7 shrink-0 text-[#9A7A2F]" /><span className="min-w-0 flex-1"><b className="block text-[18px] text-[#101D36]">Mi día</b><span className="text-sm text-slate-600">Solicitudes de líderes, lo atrasado y lo que espera tu decisión, por orden de prioridad.</span></span><ChevronRight className="h-5 w-5 text-slate-400" /></div>
          {day?.blocks?.filter((b) => b.count).length > 0 && <ul className="mt-3 space-y-1 text-[15px]">{day.blocks.filter((b) => b.count).map((b) => <li key={b.key} className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5">{b.urgent ? <TriangleAlert className="h-4 w-4 text-[#b42324]" /> : <span className="h-2 w-2 rounded-full bg-[#9A7A2F]" />}{b.label}</span><b className="text-[#101D36]">{b.count}</b></li>)}</ul>}
          {day?.requests?.slice(0, 3).map((r) => <p key={r.request_id} className="mt-2 rounded-lg bg-[#F8F6F0] px-3 py-2 text-sm"><b>{r.from_name}:</b> {r.title}{r.priority === 'alta' ? ' · urgente' : ''}{r.overdue ? ' · vencida' : ''}</p>)}
        </Link>
        <div className="grid grid-cols-1 gap-2">
          {quick.map(([to, Icon, title, sub]) => <Link key={to} to={to} className="flex min-h-16 items-center gap-3 rounded-2xl bg-white px-4 shadow-sm"><Icon className="h-6 w-6 shrink-0 text-[#9A7A2F]" /><span className="min-w-0 flex-1"><b className="block text-[16px] text-[#101D36]">{title}</b><span className="text-sm text-slate-600">{sub}</span></span><ChevronRight className="h-5 w-5 text-slate-400" /></Link>)}
        </div>
      </main>
    </div>
  );
}

// ------------------------------------------------------------------ página
export default function MiInicioPage() {
  const { API, getAuthHeaders, user } = useAuth();
  const isLeadershipTop = isPastoralAuthority(user) || isGeneralCoordinator(user);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const first = useRef(true);

  const load = useCallback(async () => {
    try {
      const response = await axios.get(`${API}/api/front-group-home`, getAuthHeaders());
      setData(response.data); setError('');
    } catch (requestError) {
      if (first.current) setError(apiErrorMessage(requestError, 'No se pudo cargar tu inicio'));
    } finally { first.current = false; }
  }, [API, getAuthHeaders]);

  useEffect(() => { load(); }, [load]);
  // Al volver a la app (desde una llamada o WhatsApp) se actualiza sola.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load]);

  const firstName = (data?.name || user?.nombre || '').split(' ')[0];
  if (isPastoralAuthority(user)) return <PastoraHome user={user} />;
  const nothingToDo = data && !data.visits.length && !data.led_groups.length && !data.notes.length;

  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-16" data-testid="mi-inicio-page">
      <header className="bg-[#101D36] px-4 pb-6 pt-5 text-white">
        <div className="mx-auto max-w-xl">
          <p className="text-sm text-[#D4B871]">Casa de Oración Ven y Ve</p>
          <h1 className="mt-1 font-['Spectral'] text-3xl font-bold" data-testid="mi-inicio-saludo">Hola{firstName ? `, ${firstName}` : ''}</h1>
          {data && <p className="mt-1 text-[15px] text-white/80">{data.visits.length ? `Tienes ${data.visits.length} ${data.visits.length === 1 ? 'persona' : 'personas'} a tu cargo.` : 'No tienes visitas pendientes.'}</p>}
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        {error && <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
        {!data && !error && <div className="flex justify-center py-16"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>}
        <InstallCard />
        <PushCard />

        {data && <>
          {(data.due_reports?.overdue > 0 || data.due_reports?.pending > 0) && <Link to="/formularios?tab=mios" className={`flex min-h-16 items-center gap-3 rounded-2xl border-2 px-4 text-left shadow-sm ${data.due_reports.overdue ? 'border-rose-400 bg-rose-50' : 'border-amber-300 bg-amber-50'}`} data-testid="home-due-reports"><ClipboardList className={`h-7 w-7 shrink-0 ${data.due_reports.overdue ? 'text-rose-700' : 'text-amber-800'}`} /><span><b className="block text-[17px] text-[#101D36]">{data.due_reports.overdue ? `Tienes ${data.due_reports.overdue} ${data.due_reports.overdue === 1 ? 'reporte atrasado' : 'reportes atrasados'}` : `Te toca entregar ${data.due_reports.pending} ${data.due_reports.pending === 1 ? 'reporte' : 'reportes'}`}</b><span className="text-sm text-slate-700">{data.due_reports.overdue && data.due_reports.pending ? `Y ${data.due_reports.pending} más por entregar. ` : ''}Tócalo para llenarlos y enviarlos.</span></span></Link>}
          {isLeadershipTop ? (
            <>
            <Link to="/mi-dia" className="flex min-h-16 items-center gap-3 rounded-2xl border-2 border-[#C8A951] bg-white px-4 text-left shadow-sm" data-testid="home-my-day"><Bell className="h-7 w-7 shrink-0 text-[#9A7A2F]" /><span className="min-w-0 flex-1"><b className="block text-[17px] text-[#101D36]">Mi día</b><span className="text-sm text-slate-600">Solicitudes de líderes y lo que espera tu decisión.</span></span><ChevronRight className="h-5 w-5 shrink-0 text-slate-400" /></Link>
            <Link to="/como-van-mis-lideres" className="flex min-h-16 items-center gap-3 rounded-2xl border-2 border-[#101D36] bg-white px-4 text-left shadow-sm" data-testid="home-leaders-tree"><Network className="h-7 w-7 shrink-0 text-[#9A7A2F]" /><span className="min-w-0 flex-1"><b className="block text-[17px] text-[#101D36]">¿Cómo van mis líderes?</b><span className="text-sm text-slate-600">Salud de cada equipo frontal, sus ramas y sus células.</span></span><ChevronRight className="h-5 w-5 shrink-0 text-slate-400" /></Link>
            </>
          ) : user?.person_id && <ProgressCard personId={user.person_id} />}
          {data.welcome_team && <section className="rounded-2xl border-2 border-[#C8A951] bg-white p-4 shadow-sm" data-testid="home-welcome-team">
            <h2 className="flex items-center gap-2 text-[18px] font-bold text-[#101D36]"><DoorOpen className="h-6 w-6 text-[#9A7A2F]" />Puerta 2 · Bienvenida: visitas para entregar</h2>
            <p className="mt-1 text-sm text-slate-600">Los visitantes del domingo y del miércoles llegan aquí. Entrégale cada uno a un integrante del grupo frontal de turno o a un mentor. Si lo dejas sin entregar, lo reparte el líder del grupo de turno.</p>
            <div className="mt-3"><VisitDutyPanel /></div>
          </section>}
          {data.exams_pending?.map((exam) => <Link key={exam.exam_id} to={`/examenes/${exam.exam_id}/tomar`} className="flex min-h-16 items-center gap-3 rounded-2xl border-2 border-[#101D36] bg-white px-4 text-left shadow-sm" data-testid={`home-exam-${exam.exam_id}`}><GraduationCap className="h-7 w-7 shrink-0 text-[#9A7A2F]" /><span className="min-w-0 flex-1"><b className="block text-[17px] text-[#101D36]">Tienes un examen por hacer</b><span className="text-sm text-slate-600">{exam.title}{exam.due_date ? ` · antes del ${exam.due_date}` : ''}. Se califica solo.</span></span><ChevronRight className="h-5 w-5 shrink-0 text-slate-400" /></Link>)}
          {data.doors?.length > 0 && <div className="space-y-2" data-testid="home-doors">{data.doors.map((door) => <Link key={door.door_key} to={`/puertas/${door.door_key}`} className="flex min-h-16 items-center gap-3 rounded-2xl border border-[#E8E5DE] bg-white px-4 text-left shadow-sm" data-testid={`home-door-${door.door_key}`}><DoorOpen className="h-7 w-7 shrink-0 text-[#9A7A2F]" /><span className="min-w-0 flex-1"><b className="block text-[17px] text-[#101D36]">Mi Puerta{door.number ? ` ${door.number}` : ''}: {door.name}</b><span className="text-sm text-slate-600">{door.roles.join(' · ')} · {door.open_cases === 1 ? '1 caso abierto' : `${door.open_cases} casos abiertos`}</span></span><ChevronRight className="h-5 w-5 shrink-0 text-slate-400" /></Link>)}</div>}
          {data.work?.length > 0 && <div className="space-y-3" data-testid="home-work"><h2 className="text-lg font-semibold text-[#101D36]">Tus tareas</h2>{data.work.map((item) => <WorkCard key={item.assignment_id} item={item} />)}</div>}
          {!data.pending_forms && data.can_fill_forms && <Link to="/formularios?tab=mios" className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#E8E5DE] bg-white px-4 text-base font-semibold text-[#101D36] shadow-sm" data-testid="home-forms"><ClipboardList className="h-6 w-6 text-[#9A7A2F]" /><span>Formularios CAP<span className="block text-sm font-normal text-slate-600">Llena aquí el formulario que te toque y envíalo a la coordinación.</span></span></Link>}
          {data.pending_forms > 0 && <Link to="/formularios" className="flex min-h-16 items-center gap-3 rounded-2xl border-2 border-amber-400 bg-amber-50 px-4 text-left shadow-sm" data-testid="home-pending-forms"><ClipboardList className="h-7 w-7 shrink-0 text-amber-800" /><span><b className="block text-[17px] text-[#101D36]">Tienes {data.pending_forms} {data.pending_forms === 1 ? 'formulario' : 'formularios'} por llenar</b><span className="text-sm text-amber-900">Te los pidió la coordinación general. Tócalo para llenarlos.</span></span></Link>}
          {data.visits.length > 0 && <div className="space-y-3" data-testid="home-visits">
            <h2 className="text-lg font-semibold text-[#101D36]">Te asignaron</h2>
            {data.visits.map((item) => <VisitCard key={item.registration_id} item={item} onChanged={load} />)}
          </div>}
          {data.delivered_count > 0 && <p className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-[15px] text-emerald-900"><PartyPopper className="h-5 w-5" />Ya entregaste {data.delivered_count} {data.delivered_count === 1 ? 'persona' : 'personas'} en la Fiesta de Bienvenida.</p>}

          {data.notes.length > 0 && <Card testId="home-notes">
            <h2 className="flex items-center gap-2 text-lg font-semibold text-[#101D36]"><MessageCircle className="h-5 w-5 text-[#9A7A2F]" />Mensajes de tu líder</h2>
            <ul className="mt-2 space-y-2">
              {data.notes.map((note) => (
                <li key={note.note_id} className="rounded-xl bg-[#F8F6F0] p-3">
                  <p className="whitespace-pre-line text-[15px] text-slate-800">{note.message}</p>
                  <p className="mt-1 text-xs text-slate-500">{note.author_name}{note.group_name ? ` · ${note.group_name}` : ''} · {fmtWhen(note.created_at)}</p>
                </li>
              ))}
            </ul>
          </Card>}

          {data.led_groups.map((group) => <LedGroupCard key={group.front_group_id} group={group} onChanged={load} />)}
          <TeamNews items={data.team_reports} />

          {data.duty?.configured && data.duty.group && !data.led_groups.some((group) => group.on_duty) && (
            <p className="rounded-xl bg-white px-4 py-3 text-sm text-slate-600 shadow-sm" data-testid="home-duty">Esta semana está de turno el grupo de <b>{data.duty.group.leader_name || data.duty.group.name}</b>.</p>
          )}

          <MyFrontGroupsCard />

          <Link to="/manual-cap" className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#E8E5DE] bg-white px-4 text-base font-semibold text-[#101D36] shadow-sm" data-testid="home-manual-cap"><BookMarked className="h-6 w-6 text-[#9A7A2F]" /><span>Manual CAP<span className="block text-sm font-normal text-slate-600">Consulta cualquier tema: célula, grupo frontal, consolidación…</span></span></Link>
          {!isLeadershipTop && <Link to="/solicitudes" className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#E8E5DE] bg-white px-4 text-base font-semibold text-[#101D36] shadow-sm" data-testid="home-requests"><Send className="h-6 w-6 text-[#9A7A2F]" /><span>Pedirle algo a la pastora o a la coordinación<span className="block text-sm font-normal text-slate-600">Una solicitud, una tarea o algo urgente. Te avisan cuando respondan.</span></span></Link>}
          <Link to="/ayuda" className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#C8A951]/60 bg-white px-4 text-base font-semibold text-[#101D36] shadow-sm" data-testid="home-help"><CircleHelp className="h-6 w-6 text-[#9A7A2F]" /><span>Cómo usar la plataforma<span className="block text-sm font-normal text-slate-600">¿No sabes cómo hacer algo? Escribe tu pregunta y te digo los pasos.</span></span></Link>
          {data.is_mentor && <Link to="/mi-trabajo" className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#E8E5DE] bg-white px-4 text-base font-semibold text-[#101D36] shadow-sm" data-testid="home-my-work"><Footprints className="h-6 w-6 text-[#9A7A2F]" />Mi trabajo de invasiones y consolidación</Link>}
          {nothingToDo && !data.groups.length && <p className="rounded-xl bg-white p-4 text-[15px] text-slate-600 shadow-sm">Cuando un líder te agregue a su grupo frontal o te asigne una visita, aparecerá aquí.</p>}
        </>}
      </main>
    </div>
  );
}
