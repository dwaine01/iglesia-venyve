import React, { Suspense, useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, Outlet, NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { prefetchPages } from '../lib/lazyPage';
import PageSkeleton from './PageSkeleton';
import { Button } from './ui/button';
import { activeSection, groupNav, matchesQuery } from './navSections';
import { HUBS, inHub } from './hubs';
import {
  FlaskConical, GitMerge, LayoutDashboard, BookOpen, Map, Calendar, Users, BarChart3, LogOut, Menu, ChevronRight,
  ArrowLeft, Crown, Star, Trophy, Presentation, NotebookPen, KeyRound, IdCard, Church, Search, DatabaseZap,
  Activity, Award, BookHeart, CalendarDays, Heart, Compass, GraduationCap, HeartHandshake, Network, RadioTower, DoorOpen, Gavel, Landmark, MapPinned,
  PanelLeftClose, PanelLeftOpen, ShieldCheck, Droplets, Baby, Bus, Footprints, ClipboardCheck, Trash2, DatabaseBackup, UserCircle, UserPlus,
  Home as HomeIcon, Gauge, BookMarked, ClipboardList, CircleHelp, ChevronDown, X as XIcon, CalendarCheck, Send,
} from 'lucide-react';

import { LOGO_IGLESIA } from '../data/presentationData';
import PortalNotificationsBell from './PortalNotificationsBell';
import MobileBottomBar from './mobile/MobileBottomNav';
import { HelpButton } from './invasions/HelpButton';
import { HowToUseButton } from './help/HowToUseButton';
import { RadioButton } from './invasions/RadioButton';
import { InvasionTodayProvider } from '../context/InvasionTodayContext';
import { RadioProvider } from '../context/RadioContext';
import { RadioBanner, RadioPTT } from './invasions/RadioDock';
import { LiveVoiceFloating, LiveVoiceProvider } from './help/LiveVoice';
import { installActivityTracker, takeActivity } from '../lib/activityTracker';
import PushNudge from './PushNudge';
import ReportButton from './ReportButton';
import { ContextGuideButton } from './guides/ContextGuideButton';
import { FloatingLibraryScanButton } from './library/FloatingLibraryScanButton';
import { resolveRouteGuide } from './guides/guideRouteMap';
import { BRAND } from '../config/brand';
import { canManageBaptismEvents, canManageDedicationEvents, canViewCare, canViewFinanceModule, canViewFormation, canViewFrontGroups, canViewGeo, canViewLeadership, canViewLibraryModule, canViewOperations, canAccessCampaignOperator, canAccessOutreach, canCreateOutreachCampaign, canViewPastoralFrontGroup, canViewProcesses, canViewCellular, canViewDoors, canViewDirectory, canWriteEvangelismLog, canViewPresentationManual, hasAnyCapability, hasCapability, isGeneralCoordinator, isPastoralAuthority } from '../lib/accessControl';
import { useBoardAccess } from '../hooks/useBoardAccess';
import { useMentorAccess } from '../hooks/useMentorAccess';
const LOGO_URL = LOGO_IGLESIA;

// Menu items by role
const consolidationDetailMatch = (pathname) => /^\/procesos\/consolidacion\/(?!mi-panel$)[^/]+$/.test(pathname);


// ¿Puede abrir esta ruta? (misma regla para el menú y para los centros). Los permisos los vuelve a validar el servidor.
export function navAllowed(user, to, boardAllowed = false, isActiveMentor = false) {
  const item = { to: (to || '').split('?')[0] };
  if (item.to === '/finanzas' && !canViewFinanceModule(user)) return false;
  if (item.to === '/nucleo' && !(isPastoralAuthority(user) || hasAnyCapability(user, ['core.access.manage']))) return false;
  if (item.to.startsWith('/admin/') && !(isPastoralAuthority(user) || isGeneralCoordinator(user) || canCreateOutreachCampaign(user))) return false;
  if (item.to === '/actividad' && !(['pastor', 'pastora'].includes(String(user?.rol || '').toLowerCase()) || String(user?.access_level || '').toLowerCase() === 'pastor')) return false;
  if (item.to === '/reportes' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/resumen-semanal' && !(['pastor', 'pastora'].includes(String(user?.rol || '').toLowerCase()) || String(user?.access_level || '').toLowerCase() === 'pastor')) return false;
  if (item.to === '/camino' && !(isPastoralAuthority(user) || isGeneralCoordinator(user) || hasAnyCapability(user, ['visitors.followup.manage']))) return false;
  if (item.to === '/listados' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/traduccion' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/resolver-hoy' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/mentores' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/parejas' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/activar-lideres' && !(isPastoralAuthority(user) || isGeneralCoordinator(user) || hasAnyCapability(user, ['core.access.manage']))) return false;
  if (['/dashboard-general', '/mi-iglesia', '/cumplimiento', '/seguimiento-visitas', '/visitantes-por-dia'].includes(item.to) && !(isPastoralAuthority(user) || isGeneralCoordinator(user) || hasCapability(user, 'consolidation.assign'))) return false;
  if (item.to === '/invasiones/reporte-pastora' && !(isPastoralAuthority(user) || isGeneralCoordinator(user))) return false;
  if (item.to === '/visitantes' && !(isPastoralAuthority(user) || ['visitors.devices.manage', 'visitors.read', 'visitors.followup.manage', 'visitors.welcome.operate', 'visitors.texts.manage'].some((c) => hasCapability(user, c)))) return false;
  return (
    (item.to !== '/grupo-frontal' || isPastoralAuthority(user) || canViewFrontGroups(user) || canViewPastoralFrontGroup(user))
  ) && (
    item.to !== '/libreria' || canViewLibraryModule(user)
  ) && (
    item.to !== '/liderazgo' || canViewLeadership(user)
  ) && (
    item.to !== '/mapas' || canViewGeo(user)
  ) && (
    item.to !== '/operaciones' || canViewOperations(user)
  ) && (
    item.to !== '/cuidado-pastoral' || canViewCare(user)
  ) && (
    item.to !== '/junta/dashboard' || boardAllowed
  ) && (
    item.to !== '/formacion' || canViewFormation(user)
  ) && (
    item.to !== '/bautismos' || canManageBaptismEvents(user)
  ) && (
    item.to !== '/presentaciones' || canManageDedicationEvents(user)
  ) && (
    item.to !== '/campanas/ven-y-come/control' || canAccessCampaignOperator(user)
  ) && (
    item.to !== '/mentoria/visitas' || canAccessOutreach(user, isActiveMentor)
  ) && (
    item.to !== '/mentoria/supervision' || canAccessOutreach(user, isActiveMentor) || canViewFrontGroups(user)
  ) && (
    !['/procesos/dashboard', '/procesos/consolidacion', '/procesos/discipulado', '/procesos/mentoria', '/procesos/cap'].includes(item.to) || canViewProcesses(user)
  ) && (
    item.to !== '/celulas/dashboard' || canViewCellular(user)
  ) && (
    item.to !== '/puertas/dashboard' || canViewDoors(user)
  ) && (
    !['/personas', '/directorio', '/ministerios'].includes(item.to) || canViewDirectory(user)
  ) && (
    item.to !== '/codigos' // los códigos de invitación ya no se usan: las cuentas las crea la administración
  ) && (
    item.to !== '/bitacora' || canWriteEvangelismLog(user)
  ) && (
    item.to !== '/presentacion' || canViewPresentationManual(user)
  ) && (
    item.to !== '/estadisticas' || isPastoralAuthority(user) || isGeneralCoordinator(user) || hasCapability(user, 'consolidation.assign')
  ) && (
    item.to !== '/' || canViewProcesses(user)
  );
}

const getNavItems = (user, boardAllowed = false, isActiveMentor = false, hasVisitorAssignments = false, myMinistries = [], leadsDoor = false) => {
  if (isPastoralAuthority(user)) {
    // La pastora: 8 centros en vez de 47 botones. Cada centro abre todos los módulos de su tema
    // (no se pierde ningún dato) y resalta lo que necesita atención.
    const hub = (key, icon, label) => ({ to: `/centro/${key}`, icon, label, testId: `nav-hub-${key}`, extraActiveMatch: (pathname) => inHub(key, pathname) });
    return [
      { to: '/mi-iglesia', icon: Church, label: 'Mi iglesia', testId: 'nav-mi-iglesia' },
      { to: '/mi-inicio', icon: CalendarCheck, label: 'Mi día', testId: 'nav-mi-inicio' },
      { to: '/resolver-hoy', icon: ClipboardCheck, label: '¿Cómo va la coordinación general?', testId: 'nav-resolve-today' },
      { to: '/calendario', icon: CalendarDays, label: 'Calendario 360', testId: 'nav-calendar' },
      hub('supervision', Gauge, 'Supervisión'),
      hub('estructura', IdCard, 'Personas y estructura'),
      hub('ruta', BookHeart, 'Ruta del discípulo'),
      hub('evangelismo', Footprints, 'Evangelismo'),
      hub('cuidado', ShieldCheck, 'Cuidado y operaciones'),
      hub('reportes', ClipboardList, 'Reportes y manuales'),
      hub('gobierno', Gavel, 'Gobierno y administración'),
      { to: '/mi-perfil', icon: UserCircle, label: 'Mi perfil', testId: 'nav-mi-perfil' },
    ];
  }
  
  const hub = (key, icon, label) => ({ to: `/centro/${key}`, icon, label, testId: `nav-hub-${key}`, extraActiveMatch: (pathname) => inHub(key, pathname) });
  if (isGeneralCoordinator(user)) {
    // Coordinación general: es líder (entrega sus reportes) y supervisa. Su día, la iglesia, lo suyo y
    // los mismos centros de la pastora (cada centro solo muestra lo que ella puede abrir).
    const hubs = [['supervision', Gauge, 'Supervisión'], ['estructura', IdCard, 'Personas y estructura'], ['ruta', BookHeart, 'Ruta del discípulo'],
      ['evangelismo', Footprints, 'Evangelismo'], ['cuidado', ShieldCheck, 'Cuidado y operaciones'], ['reportes', ClipboardList, 'Reportes y manuales'], ['gobierno', Gavel, 'Gobierno y administración']]
      .filter(([key]) => (HUBS[key]?.items || []).some(([to]) => navAllowed(user, to, boardAllowed, isActiveMentor)))
      .map(([key, icon, label]) => ({ ...hub(key, icon, label), section: 'Centros' }));
    return [
      { to: '/resolver-hoy', icon: ClipboardCheck, label: 'Asuntos para resolver hoy', testId: 'nav-resolve-today', section: 'Mi día a día' },
      { to: '/mi-dia', icon: CalendarCheck, label: 'Mi día', testId: 'nav-my-day', section: 'Mi día a día' },
      { to: '/mi-iglesia', icon: Church, label: 'Mi iglesia', testId: 'nav-mi-iglesia', section: 'Mi día a día' },
      { to: '/calendario', icon: CalendarDays, label: 'Calendario 360', testId: 'nav-calendar', section: 'Mi día a día' },
      { to: '/mi-inicio', icon: HomeIcon, label: 'Mis tareas como líder', testId: 'nav-mi-inicio', section: 'Mi día a día' },
      ...(isActiveMentor ? [{ to: '/mi-trabajo', icon: ClipboardCheck, label: 'Mi Trabajo', testId: 'nav-my-work', section: 'Mi día a día' }] : []),
      { to: '/formularios', icon: ClipboardList, label: 'Formularios recibidos', testId: 'nav-cap-forms', section: 'Mi día a día' },
      ...(myMinistries.length ? [{ to: '/mis-ministerios', icon: Church, label: 'Mis ministerios', testId: 'nav-my-ministries', section: 'Mi día a día', extraActiveMatch: (path) => path.startsWith('/mi-ministerio/') }] : []),
      ...hubs,
      { to: '/mi-perfil', icon: UserCircle, label: 'Mi perfil', testId: 'nav-mi-perfil', section: 'Mi cuenta' },
      { to: '/ayuda', icon: CircleHelp, label: 'Cómo usar la plataforma', testId: 'nav-help', section: 'Mi cuenta' },
    ];
  }
  {
    // Líderes e integrantes: primero lo suyo (su equipo y sus tareas); las áreas de otros departamentos
    // solo salen si se las asignaron (permiso uno por uno), en «Otras áreas a tu cargo».
    const leadsGroup = canViewFrontGroups(user) || canViewPastoralFrontGroup(user);
    const outreach = canAccessOutreach(user, isActiveMentor);
    const core = [
      { to: '/mi-inicio', icon: HomeIcon, label: 'Mi inicio', testId: 'nav-mi-inicio', section: 'Mi día a día' },
      { to: '/calendario', icon: CalendarDays, label: 'Calendario 360', testId: 'nav-calendar', section: 'Mi día a día' },
      ...(isActiveMentor ? [{ to: '/mi-trabajo', icon: ClipboardCheck, label: 'Mi Trabajo', testId: 'nav-my-work', section: 'Mi día a día' }] : []),
      ...(leadsGroup ? [{ to: '/grupo-frontal', icon: Network, label: 'Mi grupo frontal', testId: 'nav-front-group', section: 'Mi equipo' },
        { to: '/como-van-mis-lideres', icon: Gauge, label: '¿Cómo va mi equipo?', testId: 'nav-leaders-tree', section: 'Mi equipo' }] : []),
      { to: '/mis-celulas', icon: HomeIcon, label: 'Mis células', testId: 'nav-my-cells', section: 'Mi equipo' },
      ...(outreach ? [{ to: '/mentoria/visitas', icon: Footprints, label: 'Mis visitas', testId: 'nav-outreach', section: 'Mi equipo' }] : []),
      ...(hasVisitorAssignments ? [{ to: '/visitantes?tab=seguimiento', icon: UserPlus, label: 'Mis visitantes asignados', testId: 'nav-visitors', section: 'Mi equipo' }] : []),
      ...(myMinistries.length ? [{ to: '/mis-ministerios', icon: Church, label: 'Mis ministerios', testId: 'nav-my-ministries', section: 'Mi equipo', extraActiveMatch: (path) => path.startsWith('/mi-ministerio/') }] : []),
      ...(myMinistries.some((m) => m.is_leader && /pareja|matrimon/i.test(m.nombre || '')) ? [{ to: '/parejas', icon: Heart, label: 'Todas las parejas', testId: 'nav-couples', section: 'Mi equipo' }] : []),
      ...(isActiveMentor ? [{ to: '/procesos/consolidacion/mi-panel', icon: Activity, label: 'Mis personas en Consolidación', testId: 'nav-mentor-panel', section: 'Mi equipo' }] : []),
      { to: '/formularios', icon: ClipboardList, label: 'Formularios', testId: 'nav-cap-forms', section: 'Mis tareas' },
      { to: '/examenes', icon: GraduationCap, label: 'Exámenes', testId: 'nav-exams', section: 'Mis tareas' },
      { to: '/pedir-a-la-pastora', icon: Send, label: 'Decirle algo a la pastora', testId: 'nav-requests', section: 'Mis tareas' },
      { to: '/pedir-a-coordinacion', icon: Send, label: 'Decirle algo al coordinador/a', testId: 'nav-requests-coordination', section: 'Mis tareas' },
    ];
    // Lo que NO es de un líder (paneles generales y herramientas de otras áreas) no sale aunque su cuenta vieja lo tenga.
    const notForLeaders = new Set(['/', '/procesos/dashboard', '/procesos/cap', '/presentacion', '/mis-estadisticas', '/estadisticas', '/codigos', '/mentoria/supervision',
      '/procesos/discipulado', '/procesos/mentoria', '/mapas', '/bitacora', '/admin/historial-borrados', '/admin/migracion-c11', '/admin/datos-de-prueba', '/admin/duplicados']);
    const taken = new Set(core.map((i) => i.to));
    const extras = legacyNavItems(user, boardAllowed, isActiveMentor, hasVisitorAssignments)
      .filter((i) => i.type !== 'separator' && i.to && !taken.has(i.to) && !notForLeaders.has(i.to.split('?')[0])
        && !['/mi-inicio', '/manual-cap', '/formularios', '/examenes', '/mis-celulas', '/solicitudes', '/pedir-a-la-pastora', '/pedir-a-coordinacion', '/mi-perfil', '/ayuda', '/mi-trabajo', '/procesos/consolidacion/mi-panel', '/grupo-frontal', '/mentoria/visitas', '/como-van-mis-lideres', '/cumplimiento', '/seguimiento-visitas'].includes(i.to.split('?')[0]))
      // «9 Puertas» solo para el supervisor o el líder de una Puerta (o quien administra las Puertas).
      .filter((i) => i.to !== '/puertas/dashboard' || leadsDoor || hasCapability(user, 'doors.manage'))
      .map((i) => ({ ...i, section: 'Otras áreas a tu cargo' }));
    return [
      ...core,
      ...extras,
      { to: '/manual-cap', icon: BookMarked, label: 'Manual CAP', testId: 'nav-manual-cap', section: 'Ayuda y cuenta' },
      { to: '/ayuda', icon: CircleHelp, label: 'Cómo usar la plataforma', testId: 'nav-help', section: 'Ayuda y cuenta' },
      { to: '/mi-perfil', icon: UserCircle, label: 'Mi perfil', testId: 'nav-mi-perfil', section: 'Ayuda y cuenta' },
    ];
  }
};

// Lista completa anterior (por permisos); de aquí salen las «otras áreas» que un líder tenga asignadas.
const legacyNavItems = (user, boardAllowed = false, isActiveMentor = false, hasVisitorAssignments = false) => {
  const rol = user?.rol;
  const supervision = isPastoralAuthority(user) || isGeneralCoordinator(user) || hasCapability(user, 'consolidation.assign')
    ? [{ to: '/como-van-mis-lideres', icon: Network, label: '¿Cómo van mis líderes?', testId: 'nav-leaders-tree' },
      { to: '/cumplimiento', icon: ClipboardCheck, label: '¿Quién está al día?', testId: 'nav-accountability' },
      { to: '/seguimiento-visitas', icon: Gauge, label: 'Semáforo de visitas', testId: 'nav-followup-health' }] : [];
  const visitors = isPastoralAuthority(user) || ['visitors.devices.manage', 'visitors.read', 'visitors.followup.manage', 'visitors.welcome.operate', 'visitors.texts.manage'].some((item) => hasCapability(user, item))
    ? [{ to: '/visitantes', icon: UserPlus, label: 'Registro de visitantes', testId: 'nav-visitors' }]
    : hasVisitorAssignments ? [{ to: '/visitantes?tab=seguimiento', icon: UserPlus, label: 'Mis visitantes asignados', testId: 'nav-visitors' }] : [];
  const presentReport = { to: '/invasiones/reporte-pastora', icon: Presentation, label: 'Invasiones · Reporte para la pastora', testId: 'nav-present-report' };
  const BASE_PORTAL_ITEMS = [];
  if (rol === 'persona') {
    const processesVisible = canViewProcesses(user);
    const personaItems = [
      ...BASE_PORTAL_ITEMS,
      ...(processesVisible ? [
        { to: '/procesos/dashboard', icon: Trophy, label: 'Mi Progreso', end: true },
        // Encargados de Consolidación (C1): el mismo módulo, con alcance completo según sus capacidades.
        { to: '/procesos/consolidacion', icon: Activity, label: hasCapability(user, 'consolidation.assign') ? 'Consolidación' : 'Mi Consolidación', end: true, extraActiveMatch: consolidationDetailMatch },
        { to: '/procesos/discipulado', icon: BookHeart, label: 'Mi Discipulado' },
        { to: '/procesos/mentoria', icon: HeartHandshake, label: 'Mi Mentoría' },
        { to: '/procesos/cap', icon: Compass, label: 'Mi lugar para servir' },
      ] : []),
    ];
    if (canViewFormation(user)) personaItems.push({ to: '/formacion', icon: GraduationCap, label: 'Mi Formación', testId: 'nav-formation' });
    if (canViewCellular(user)) personaItems.push({ to: '/celulas/dashboard', icon: RadioTower, label: 'Mi Célula', testId: 'nav-cellular' });
    personaItems.push({ to: '/mapas', icon: MapPinned, label: 'Casas por visitar', testId: 'nav-geo-maps' });
    if (canViewOperations(user)) personaItems.push({ to: '/operaciones', icon: Calendar, label: 'Eventos y turnos', testId: 'nav-operations' });
    if (canAccessCampaignOperator(user)) {
      personaItems.push({ to: '/campanas/ven-y-come/control', icon: Bus, label: 'Campaña Ven y Come', testId: 'nav-campaign-venycome' });
    }
    if (canAccessOutreach(user, isActiveMentor)) {
      personaItems.push({ to: '/mentoria/visitas', icon: Footprints, label: 'Mis Visitas', testId: 'nav-outreach' });
      personaItems.push({ to: '/mentoria/supervision', icon: BarChart3, label: 'Mi Progreso en Invasión', testId: 'nav-supervision' });
    }
    if (isActiveMentor) {
      personaItems.push({ to: '/procesos/consolidacion/mi-panel', icon: ClipboardCheck, label: 'Mi Panel de Mentor', testId: 'nav-mentor-panel' });
      personaItems.splice(1, 0, { to: '/mi-trabajo', icon: ClipboardCheck, label: 'Mi Trabajo', testId: 'nav-my-work' });
    }
    if (canViewFrontGroups(user)) {
      personaItems.push({ to: '/grupo-frontal', icon: Network, label: 'Grupo Frontal', testId: 'nav-front-group' });
      if (!canAccessOutreach(user, isActiveMentor)) {
        personaItems.push({ to: '/mentoria/supervision', icon: BarChart3, label: 'Supervisión de mi Rama', testId: 'nav-supervision' });
      }
    }
    return [...personaItems, ...supervision, ...visitors];
  }
  
  // Default: lider
  const items = [
    ...BASE_PORTAL_ITEMS,
    ...((canViewPastoralFrontGroup(user) || canViewFrontGroups(user)) ? [{ to: '/grupo-frontal', icon: Network, label: 'Grupo Frontal', testId: 'nav-front-group' }] : []),
    { to: '/', icon: LayoutDashboard, label: 'Panel principal', end: true },
    { to: '/procesos/dashboard', icon: Activity, label: 'Panel de Procesos', testId: 'nav-process-dashboard' },
    { to: '/procesos/consolidacion', icon: Activity, label: 'Consolidación', testId: 'nav-consolidation', end: true, extraActiveMatch: consolidationDetailMatch },
    { to: '/procesos/discipulado', icon: BookHeart, label: 'Educación / Discipulado', testId: 'nav-discipleship' },
    { to: '/bautismos', icon: Droplets, label: 'Bautismos', testId: 'nav-baptism' },
    { to: '/presentaciones', icon: Baby, label: 'Presentación de Niños', testId: 'nav-dedication' },
    { to: '/formacion', icon: GraduationCap, label: 'Formación', testId: 'nav-formation' },
    { to: '/libreria', icon: BookOpen, label: 'Librería 360', testId: 'nav-library' },
    { to: '/campanas/ven-y-come/control', icon: Bus, label: 'Campaña Ven y Come', testId: 'nav-campaign-venycome' },
    { to: '/mentoria/visitas', icon: Footprints, label: 'Visitas e Invasiones', testId: 'nav-outreach' },
    { to: '/mentoria/supervision', icon: BarChart3, label: 'Supervisión de Invasiones', testId: 'nav-supervision' },
    ...(isGeneralCoordinator(user) ? [presentReport] : []),
    { to: '/liderazgo', icon: Award, label: 'Liderazgo', testId: 'nav-leadership' },
    { to: '/mapas', icon: MapPinned, label: 'Mapa 360', testId: 'nav-geo-maps' },
    { to: '/operaciones', icon: Calendar, label: 'Operaciones', testId: 'nav-operations' },
    { to: '/cuidado-pastoral', icon: ShieldCheck, label: 'Cuidado Pastoral', testId: 'nav-pastoral-care' },
    { to: '/procesos/mentoria', icon: HeartHandshake, label: 'Mentoría', testId: 'nav-mentorship' },
    { to: '/procesos/cap', icon: Compass, label: 'Encuentra tu lugar para servir', testId: 'nav-cap' },
    { to: '/celulas/dashboard', icon: RadioTower, label: 'Sistema Celular', testId: 'nav-cellular' },
    { to: '/puertas/dashboard', icon: DoorOpen, label: '9 Puertas', testId: 'nav-doors' },
    { to: '/junta/dashboard', icon: Gavel, label: 'Junta Directiva', testId: 'nav-board' },
    { to: '/personas', icon: IdCard, label: 'Personas', testId: 'nav-personas' },
    { to: '/directorio', icon: Search, label: 'Directorio de Talentos', testId: 'nav-directorio-talentos' },
    { to: '/ministerios', icon: Church, label: 'Ministerios', testId: 'nav-ministerios' },
    { type: 'separator', label: 'Herramientas' },
    { to: '/codigos', icon: KeyRound, label: 'Códigos de Invitación' },
    { to: '/bitacora', icon: NotebookPen, label: 'Bitácora Evangelística' },
    { to: '/presentacion', icon: Presentation, label: 'Manual de 7 Semanas' },
    ...(isGeneralCoordinator(user) || hasCapability(user, 'consolidation.assign') ? [{ to: '/estadisticas', icon: BarChart3, label: 'Estadísticas Globales' }] : []),
    ...(isGeneralCoordinator(user) ? [{ to: '/admin/datos-de-prueba', icon: FlaskConical, label: 'Datos de prueba', testId: 'nav-test-data' }, { to: '/admin/duplicados', icon: GitMerge, label: 'Personas duplicadas', testId: 'nav-person-merge' }] : []),
    ...visitors,
  ];
  if (isGeneralCoordinator(user)) {
    items.splice(1, 0, { to: '/mi-dia', icon: CalendarCheck, label: 'Mi día', testId: 'nav-my-day' }, { to: '/mi-iglesia', icon: Church, label: 'Mi iglesia', testId: 'nav-mi-iglesia' }, { to: '/activar-lideres', icon: UserPlus, label: 'Activar líderes', testId: 'nav-activate-leaders' });
  }
  if (hasAnyCapability(user, ['core.access.manage'])) {
    items.splice(1, 0, { to: '/nucleo', icon: DatabaseZap, label: 'Gestión de accesos', testId: 'nav-core-governance' });
  }
  if (canViewFinanceModule(user) && !items.some((item) => item.to === '/finanzas')) {
    items.splice(1, 0, { to: '/finanzas', icon: Landmark, label: 'Contabilidad y Finanzas', testId: 'nav-finance' });
  }
  if (isActiveMentor) {
    items.push({ to: '/procesos/consolidacion/mi-panel', icon: ClipboardCheck, label: 'Mi Panel de Mentor', testId: 'nav-mentor-panel' });
    // MT2: «Mi Trabajo» primero (inicio del mentor); Mi perfil y los demás módulos siguen igual.
    items.unshift({ to: '/mi-trabajo', icon: ClipboardCheck, label: 'Mi Trabajo', testId: 'nav-my-work' });
  }
  if (canCreateOutreachCampaign(user)) {
    items.push({ to: '/admin/historial-borrados', icon: Trash2, label: 'Historial de Borrados', testId: 'nav-admin-deletions' });
    items.push({ to: '/admin/migracion-c11', icon: DatabaseBackup, label: 'Migración de Datos (C11)', testId: 'nav-migration-c11' });
  }
  items.push(...supervision);
  return items.filter((item) => navAllowed(user, item.to, boardAllowed, isActiveMentor)).filter((item, index, all) => item.type !== 'separator' || all.slice(index + 1).some((next) => next.type !== 'separator'));
};

const breadcrumbMap = {
  '/': 'Panel principal',
  '/dashboard': 'Panel principal',
  '/dashboard-general': 'Panel General',
  '/mi-inicio': 'Mi inicio',
  '/manual-cap': 'Manual CAP',
  '/formularios': 'Formularios y reportes',
  '/seguimiento-visitas': 'Seguimiento de visitas',
  '/mi-perfil': 'Mi perfil',
  '/mi-trabajo': 'Mi Trabajo',
  '/mi-trabajo/supervision': 'Supervisar Mi Trabajo',
  '/invasiones/reporte-pastora': 'Reporte para la pastora',
  '/grupo-frontal': 'Grupo Frontal',
  '/mis-estadisticas': 'Mis estadísticas',
  '/mi-progreso': 'Mi Progreso',
  '/presentacion': 'Manual de 7 Semanas',
  '/introduccion': 'Introducción del Manual',
  '/mapa': 'Mapa de las 7 Semanas',
  '/registro': 'Registro de Contactos',
  '/bitacora': 'Bitácora Evangelística',
  '/codigos': 'Códigos de Invitación',
  '/estadisticas': 'Estadísticas Globales',
  '/admin/datos-de-prueba': 'Datos de prueba',
  '/admin/duplicados': 'Personas duplicadas',
  '/visitantes': 'Registro de visitantes',
  '/mis-estadisticas/manual': 'Mi progreso del Manual de 7 Semanas',
  '/directorio': 'Directorio de Talentos',
  '/ministerios': 'Ministerios',
  '/personas': 'Personas',
  '/personas/nueva': 'Nueva Persona',
  '/personas/importar': 'Importar membresía',
  '/bautismos': 'Bautismos',
  '/presentaciones': 'Presentación de Niños',
  '/operaciones': 'Operaciones',
  '/operaciones/eventos': 'Eventos',
  '/cuidado-pastoral': 'Cuidado Pastoral',
  '/cuidado-pastoral/casos': 'Casos pastorales',
  '/cuidado-pastoral/operacion-72': 'Operación 72',
  '/cuidado-pastoral/visitas': 'Visitas pastorales',
  '/nucleo': 'Gobierno del Núcleo',
  '/procesos/dashboard': 'Panel de Procesos',
  '/procesos/7-semanas': 'Ley de las 7 Semanas',
  '/procesos/consolidacion': 'Consolidación',
  '/procesos/consolidacion/mi-panel': 'Mi Panel de Mentor',
  '/procesos/discipulado': 'Educación / Discipulado',
  '/grupos-frontales': 'Grupos Frontales',
  '/liderazgo': 'Liderazgo',
  '/mapas': 'Mapa 360',
  '/ayuda': 'Cómo usar la plataforma',
  '/cumplimiento': '¿Quién está al día?',
  '/examenes': 'Exámenes',
  '/mis-celulas': 'Mis células',
  '/mi-dia': 'Mi día',
  '/mi-iglesia': 'Mi iglesia',
  '/activar-lideres': 'Activar líderes',
  '/calendario': 'Calendario 360',
  '/actividad': '¿Quién usa la plataforma?',
  '/mentores': 'Mentores de la iglesia',
  '/resolver-hoy': 'Asuntos para resolver hoy',
  '/reportes': 'Reportes para imprimir',
  '/listados': 'Listados de la iglesia',
  '/traduccion': 'Traducción en vivo',
  '/puerta-2': 'Puerta 2 · Bienvenida',
  '/camino': 'Camino del nuevo creyente',
  '/resumen-semanal': 'Resumen de la semana',
  '/parejas': 'Ministerio de Parejas',
  '/mi-ministerio': 'Mi ministerio',
  '/mis-ministerios': 'Mis ministerios',
  '/centro/supervision': 'Supervisión',
  '/visitantes-por-dia': 'Visitantes por día',
  '/centro/estructura': 'Personas y estructura',
  '/centro/ruta': 'Ruta del discípulo',
  '/centro/evangelismo': 'Evangelismo',
  '/centro/cuidado': 'Cuidado y operaciones',
  '/centro/reportes': 'Reportes y manuales',
  '/centro/gobierno': 'Gobierno y administración',
  '/solicitudes': 'Solicitudes',
  '/pedir-a-la-pastora': 'Decirle algo a la pastora',
  '/pedir-a-coordinacion': 'Decirle algo al coordinador/a',
  '/como-van-mis-lideres': '¿Cómo van mis líderes?',
  '/procesos/mentoria': 'Mentoría',
  '/mentoria/visitas': 'Visitas e Invasiones',
  '/mentoria/puerta-a-puerta': 'Puerta a puerta',
  '/procesos/cap': 'Encuentra tu lugar para servir',
  '/celulas/dashboard': 'Panel del Sistema Celular',
  '/celulas/redes': 'Redes Celulares',
  '/celulas/lista': 'Lista de Células',
  '/celulas/bandeja-ready': 'Bandeja Celular',
  '/celulas/necesidades': 'Necesidades Celulares',
  '/celulas/salud': 'Salud Celular',
  '/celulas/multiplicacion': 'Multiplicación Celular',
  '/celulas/genealogia': 'Genealogía Celular',
  '/puertas/dashboard': 'Sistema de las 9 Puertas',
  '/puertas/casos': 'Casos de Puertas',
  '/junta/dashboard': 'Junta Directiva',
  '/junta/miembros': 'Miembros de Junta',
  '/junta/reuniones': 'Reuniones de Junta',
  '/junta/minutas': 'Libro de Minutas',
};

// Ministerios que dirige (una sola consulta por sesión): «Mi ministerio» en su menú.
let ministriesCache = { userId: null, promise: null };
function useMyMinistries(user) {
  const { API, getAuthHeaders } = useAuth();
  const location = useLocation();
  const [value, setValue] = useState([]);
  useEffect(() => {
    if (!user?.id && !user?.user_id) return undefined;
    const userId = user.id || user.user_id;
    // Se vuelve a preguntar cada minuto: si hoy lo nombran en un ministerio, le aparece sin cerrar sesión.
    if (ministriesCache.userId !== userId || Date.now() - (ministriesCache.at || 0) > 60000) {
      ministriesCache = { userId, at: Date.now(), promise: axios.get(`${API}/api/ministries/mine`, getAuthHeaders()).then((response) => response.data.items || []).catch(() => { ministriesCache.at = 0; return null; }) };  // si falla (p. ej. durante una publicación), se reintenta
    }
    let alive = true;
    ministriesCache.promise.then((result) => { if (alive && result) setValue(result); });  // un fallo no borra lo que ya se veía
    return () => { alive = false; };
  }, [API, getAuthHeaders, user?.id, user?.user_id, location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

// ¿Es supervisor o líder de alguna Puerta? (para el botón «9 Puertas»)
let doorsCache = { userId: null, promise: null };
function useLeadsDoor(user) {
  const { API, getAuthHeaders } = useAuth();
  const location = useLocation();
  const [value, setValue] = useState(false);
  useEffect(() => {
    if (!user?.id && !user?.user_id) return undefined;
    const userId = user.id || user.user_id;
    if (doorsCache.userId !== userId || Date.now() - (doorsCache.at || 0) > 60000) {
      doorsCache = { userId, at: Date.now(), promise: axios.get(`${API}/api/front-group-home/my-doors`, getAuthHeaders()).then((response) => Boolean(response.data.leads_door)).catch(() => { doorsCache.userId = null; return false; }) };
    }
    let alive = true;
    doorsCache.promise.then((result) => { if (alive) setValue(result); });
    return () => { alive = false; };
  }, [API, getAuthHeaders, user?.id, user?.user_id, location.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

// ¿Tiene visitantes asignados para seguimiento? (una sola consulta por sesión)
let visitorAssignmentsCache = { userId: null, promise: null };
function useVisitorAssignments(user) {
  const { API, getAuthHeaders } = useAuth();
  const [value, setValue] = useState(false);
  useEffect(() => {
    if (!user?.id && !user?.user_id) return undefined;
    const userId = user.id || user.user_id;
    if (visitorAssignmentsCache.userId !== userId) {
      visitorAssignmentsCache = { userId, promise: axios.get(`${API}/api/visitors/followup/mine-count`, getAuthHeaders()).then((response) => response.data.count > 0).catch(() => false) };
    }
    let alive = true;
    visitorAssignmentsCache.promise.then((result) => { if (alive) setValue(result); });
    return () => { alive = false; };
  }, [API, getAuthHeaders, user?.id, user?.user_id]); // eslint-disable-line react-hooks/exhaustive-deps
  return value;
}

function NavItemLink({ item, location, onClose, testIdPrefix }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onClose}
      data-testid={`${testIdPrefix}${item.testId || `nav-${item.to.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '')}`}`}
      className={({ isActive }) => {
        // Entró desde «Mi iglesia»: el menú sigue marcando «Mi iglesia» (no salta a otro centro).
        const fromChurch = location.state?.fromChurch;
        const active = fromChurch ? item.to === '/mi-iglesia' : (isActive || (item.extraActiveMatch && item.extraActiveMatch(location.pathname)));
        return `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all ${
          active ? 'bg-[#1B2A4A] text-white shadow-md' : 'text-muted-foreground hover:bg-[#F5F0E8] hover:text-foreground'
        }`;
      }}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <span className="min-w-0 whitespace-normal leading-5">{item.label}</span>
    </NavLink>
  );
}

const OPEN_KEY = 'venyve-nav-open-sections';
const readOpen = () => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) || '[]'); } catch { return []; } };

// Menú por secciones plegables (solo cuando la lista es larga). Con buscador para ir directo.
function BlocksNav({ navItems, location, onClose, testIdPrefix }) {
  const flat = navItems.filter((item) => item.type !== 'separator');
  // Menú por bloques con título (líderes y coordinación): corto, ordenado y siempre a la vista.
  const blocks = [];
  flat.forEach((item) => {
    const last = blocks[blocks.length - 1];
    if (last && last.label === item.section) last.items.push(item); else blocks.push({ label: item.section, items: [item] });
  });
  return (
    <nav className="flex-1 overflow-y-auto p-3" data-testid={`${testIdPrefix}blocks-nav`}>
      {blocks.map((block, index) => (
        <div key={block.label || index} className={index ? 'mt-3 border-t border-border/70 pt-3' : ''}>
          {block.label && index > 0 && <p className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{block.label}</p>}
          <div className="space-y-1">{block.items.map((item) => <NavItemLink key={item.to} item={item} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />)}</div>
        </div>
      ))}
    </nav>
  );
}

function SectionedNav({ navItems, location, onClose, testIdPrefix }) {
  const flat = navItems.filter((item) => item.type !== 'separator');
  const long = flat.length > 12;
  const groups = groupNav(flat);
  const current = activeSection(groups, location.pathname);
  const [open, setOpen] = useState(() => new Set(readOpen()));
  const [query, setQuery] = useState('');
  const toggle = (key) => setOpen((prev) => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    try { localStorage.setItem(OPEN_KEY, JSON.stringify([...next])); } catch { /* sin almacenamiento */ }
    return next;
  });

  if (!long) {
    return <nav className="flex-1 overflow-y-auto p-3 space-y-1">{flat.map((item) => <NavItemLink key={item.to} item={item} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />)}</nav>;
  }
  const found = query.trim() ? flat.filter((item) => matchesQuery(item, query)) : null;
  return (
    <nav className="flex-1 overflow-y-auto p-3" data-testid={`${testIdPrefix}sectioned-nav`}>
      <div className="relative mb-2">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar en el menú" aria-label="Buscar en el menú"
          className="h-10 w-full rounded-lg border border-border bg-white pl-9 pr-9 text-sm" data-testid={`${testIdPrefix}nav-search`} />
        {query && <button type="button" onClick={() => setQuery('')} className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center" aria-label="Borrar búsqueda"><XIcon className="h-4 w-4" /></button>}
      </div>
      {found ? (
        <div className="space-y-1">{found.length ? found.map((item) => <NavItemLink key={item.to} item={item} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />) : <p className="px-3 py-2 text-sm text-muted-foreground">No hay opciones con ese nombre.</p>}</div>
      ) : groups.map((group) => {
        if (group.fixed) return <div key={group.key} className="space-y-1 pb-2">{group.items.map((item) => <NavItemLink key={item.to} item={item} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />)}</div>;
        const isOpen = open.has(group.key) || group.key === current;
        return (
          <div key={group.key} className="border-t border-border/70 py-1">
            <button type="button" onClick={() => toggle(group.key)} aria-expanded={isOpen} className="flex min-h-10 w-full items-center justify-between rounded-lg px-3 text-left text-xs font-semibold uppercase tracking-wider text-muted-foreground hover:bg-[#F5F0E8]" data-testid={`${testIdPrefix}nav-section-${group.key}`}>
              <span>{group.label} <span className="font-normal normal-case tracking-normal">({group.items.length})</span></span>
              <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && <div className="mt-1 space-y-1">{group.items.map((item) => <NavItemLink key={item.to} item={item} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />)}</div>}
          </div>
        );
      })}
    </nav>
  );
}

function SidebarContent({ onClose, testIdPrefix = '', boardAllowed = false, isActiveMentor = false }) {
  const { user, logout } = useAuth();
  const location = useLocation();
  const hasVisitorAssignments = useVisitorAssignments(user);
  const myMinistries = useMyMinistries(user);
  const leadsDoor = useLeadsDoor(user);
  const navItems = getNavItems(user, boardAllowed, isActiveMentor, hasVisitorAssignments, myMinistries, leadsDoor);

  const getRolLabel = () => {
    if (isPastoralAuthority(user)) return 'Pastor (Acceso Maestro)';
    if (user?.access_level === 'coordinador_general') return 'Coordinador general';
    if (user?.rol === 'persona') return canViewProcesses(user) ? 'Consolidado' : 'Miembro';
    return 'Líder';
  };

  const getRolIcon = () => {
    if (isPastoralAuthority(user)) return <Crown className="w-4 h-4 text-yellow-500" />;
    if (user?.rol === 'persona') return <Star className="w-4 h-4 text-[#C8A951]" />;
    return <Users className="w-4 h-4 text-[#1B2A4A]" />;
  };

  return (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className="p-4 flex items-center gap-3 border-b border-border bg-gradient-to-br from-[#0F1A33] to-[#1B2A4A]">
        <img src={LOGO_URL} alt="Casa de Oración Ven y Ve"
             className="w-11 h-11 object-contain logo-transparent" />
        <div className="flex-1 min-w-0">
          <p className="font-['Spectral'] text-base font-semibold text-white" data-testid={`${testIdPrefix}sidebar-brand-name`}>{BRAND.name}</p>
          <p className="mt-0.5 text-[9px] leading-3 text-[#D8BC61]">{BRAND.subtitle}</p>
          <p className="mt-1 text-[9px] uppercase tracking-wider text-white/50">{BRAND.church}</p>
        </div>
      </div>

      {/* User Info */}
      <div className="p-4 border-b border-border bg-gradient-to-r from-[#F5F0E8] to-[#FAFAF8]">
        <div className="flex items-center gap-2 mb-1">
          {getRolIcon()}
          <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider" data-testid={`${testIdPrefix}current-user-role`}>
            {getRolLabel()}
          </span>
        </div>
        <p className="text-sm font-semibold text-foreground truncate" data-testid={`${testIdPrefix}current-user-name`}>{user?.nombre || 'Usuario'}</p>
      </div>

      {/* Navigation */}
      {navItems.some((item) => item.section)
        ? <BlocksNav navItems={navItems} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />
        : <SectionedNav navItems={navItems} location={location} onClose={onClose} testIdPrefix={testIdPrefix} />}

      {/* Logout */}
      <div className="p-3 border-t border-border">
        <Button
          variant="ghost"
          onClick={() => {
            logout();
            onClose?.();
          }}
          className="w-full justify-start text-destructive hover:text-destructive hover:bg-red-50"
          data-testid={`${testIdPrefix}sidebar-logout-button`}
        >
          <LogOut className="w-4 h-4 mr-3" />
          Cerrar Sesión
        </Button>
      </div>
    </div>
  );
}

export default function AppLayout() {
  const { user, API, getAuthHeaders } = useAuth();
  const boardAccess = useBoardAccess();
  const mentorAccess = useMentorAccess();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mapSidebarOpen, setMapSidebarOpen] = useState(false);
  const location = useLocation();
  // Con la sesión abierta, precarga en segundo plano el código de los módulos.
  useEffect(() => { if (user) prefetchPages(); }, [user]);
  const isMapRoute = location.pathname === '/mapas';
  const routeGuideKey = resolveRouteGuide(location.pathname, user?.rol);
  // Mapa del menú de ESTA persona para el asistente de voz (sabe qué botones tiene y adónde llevan).
  const voiceVisitors = useVisitorAssignments(user);
  const voiceMinistries = useMyMinistries(user);
  const voiceLeadsDoor = useLeadsDoor(user);
  const voiceMenu = useMemo(() => {
    try {
      const items = getNavItems(user, boardAccess.allowed, mentorAccess.isActiveMentor, voiceVisitors, voiceMinistries, voiceLeadsDoor);
      return items.map((item) => {
        const key = item.to?.startsWith('/centro/') ? item.to.split('/')[2] : null;
        const inside = key ? (HUBS[key]?.items || []).filter(([to]) => navAllowed(user, to, boardAccess.allowed, mentorAccess.isActiveMentor)).map(([to, , label, desc]) => ({ boton: label, que_es: desc, ruta: to })) : undefined;
        return { boton: item.label, seccion: item.section || null, ruta: item.to, ...(inside ? { adentro: inside } : {}) };
      });
    } catch { return []; }
  }, [user, boardAccess.allowed, mentorAccess.isActiveMentor, voiceVisitors, voiceMinistries, voiceLeadsDoor]);

  const getBreadcrumb = () => {
    const path = location.pathname;
    if (breadcrumbMap[path]) return breadcrumbMap[path];
    if (path.startsWith('/semana/')) return `Semana ${path.split('/')[2]}`;
    if (path.startsWith('/mi-semana/')) return `Mi Semana ${path.split('/')[2]}`;
    if (path.startsWith('/persona/')) return 'Gestión de Persona';
    if (path.startsWith('/personas/')) return 'Perfil 360';
    if (path.startsWith('/ministerios/')) return 'Detalle de Ministerio';
    if (path.startsWith('/procesos/7-semanas/')) return 'Inscripción de 7 Semanas';
    if (path.startsWith('/lider/')) return 'Panel del Líder';
    if (path.startsWith('/celulas/')) return 'Sistema Celular';
    if (path.startsWith('/puertas/')) return 'Sistema de las 9 Puertas';
    if (path.startsWith('/cuidado-pastoral/casos/')) return 'Expediente pastoral';
    if (path.startsWith('/junta/reuniones/')) return 'Reunión de Junta';
    if (path.startsWith('/invasiones/') && path.endsWith('/reporte')) return 'Reporte de invasión';
    if (path.startsWith('/invasiones/') && path.endsWith('/asistencia')) return 'Asistencia de invasión';
    if (path.startsWith('/invasiones/') && path.endsWith('/programa')) return 'Programa de invasión';
    if (path.startsWith('/invasiones/') && path.endsWith('/ayuda')) return 'Alertas de ayuda';
    if ((path.startsWith('/invasiones/') && path.endsWith('/radio')) || path.startsWith('/radio/')) return 'Radio';
    return 'Página';
  };
  const currentBreadcrumb = getBreadcrumb();

  useEffect(() => {
    document.title = `${BRAND.name} | ${currentBreadcrumb}`;
  }, [currentBreadcrumb]);
  const navSendRef = React.useRef(null);
  // Al cambiar de pantalla se anota en el recorrido (con la hora exacta).
  useEffect(() => { const t = setTimeout(() => navSendRef.current?.(), 400); return () => clearTimeout(t); }, [currentBreadcrumb]);
  // Actividad: cada vez que se abre la aplicación (o se vuelve a ella tras 1 minuto o más afuera) es una «entrada»
  // con su hora exacta de inicio; mientras está en pantalla avisa cada minuto; al salir marca la hora de cierre.
  const pingTitle = React.useRef(currentBreadcrumb);
  pingTitle.current = currentBreadcrumb;
  useEffect(() => {
    if (!user) return undefined;
    installActivityTracker(() => pingTitle.current);
    const newId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    let sid = newId();
    let hiddenAt = null;
    const send = (event) => {
      const act = takeActivity();
      const body = { path: window.location.pathname, title: pingTitle.current || '', session_id: sid, event, active: event === 'open' ? true : act.active, actions: act.actions };
      // Al cerrar se usa fetch con keepalive para que el aviso salga aunque el teléfono mande la app al fondo.
      if (event === 'close') { try { fetch(`${API}/api/activity/ping`, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', ...(getAuthHeaders().headers || {}) }, body: JSON.stringify(body) }).catch(() => {}); } catch { /* sin fetch */ } return; }
      axios.post(`${API}/api/activity/ping`, body, getAuthHeaders()).catch(() => {});
    };
    if (document.visibilityState === 'visible') send('open');
    const t = setInterval(() => { if (document.visibilityState === 'visible') send('ping'); }, 60000);
    const onVis = () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); send('close'); return; }
      if (!hiddenAt || Date.now() - hiddenAt >= 60000) sid = newId(); // estuvo afuera 1 minuto o más: nueva entrada
      hiddenAt = null;
      send('open');
    };
    const onHide = () => send('close');
    navSendRef.current = () => { if (document.visibilityState === 'visible') send('nav'); };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('pagehide', onHide); };
  }, [user?.id, user?.user_id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (isMapRoute) setMapSidebarOpen(false);
  }, [isMapRoute]);

  return (
    <InvasionTodayProvider>
    <RadioProvider>
    <LiveVoiceProvider screen={{ title: currentBreadcrumb, path: location.pathname }} menu={voiceMenu}>
    <div className="app-shell-height flex overflow-hidden bg-background print:block print:h-auto print:overflow-visible">
      {/* Desktop Sidebar */}
      {(!isMapRoute || mapSidebarOpen) && <aside className="hidden lg:flex lg:w-64 lg:flex-col border-r border-border bg-card" data-testid="desktop-sidebar" data-print-hide>
        <SidebarContent boardAllowed={boardAccess.allowed} isActiveMentor={mentorAccess.isActiveMentor} />
      </aside>}

      {mobileOpen && <div className="fixed inset-0 z-50 lg:hidden" data-testid="mobile-navigation-overlay"><button type="button" className="absolute inset-0 bg-black/45" onClick={() => setMobileOpen(false)} aria-label="Cerrar menú" data-testid="close-mobile-navigation-backdrop" /><aside id="mobile-navigation-sheet" className="relative h-full w-[85vw] max-w-xs bg-white shadow-2xl" data-testid="mobile-navigation-sheet" aria-label="Menú de navegación"><SidebarContent onClose={() => setMobileOpen(false)} testIdPrefix="mobile-" boardAllowed={boardAccess.allowed} isActiveMentor={mentorAccess.isActiveMentor} /></aside></div>}

      {/* Main Content */}
      <main className="flex min-w-0 flex-1 flex-col overflow-hidden" data-print-main>
        {/* Top Bar: hamburger + breadcrumb + logo (mobile) */}
        <div className="z-20 shrink-0 border-b border-border bg-card/95 backdrop-blur-md" data-print-hide>
          <div className="flex items-center gap-2 px-3 py-2.5 lg:px-6 lg:py-3">
            {isMapRoute && <Button type="button" variant="ghost" size="icon" className="hidden h-9 w-9 shrink-0 lg:inline-flex" onClick={() => setMapSidebarOpen((value) => !value)} data-testid="toggle-map-sidebar-button" aria-label={mapSidebarOpen ? 'Ocultar menú lateral' : 'Mostrar menú lateral'}>{mapSidebarOpen ? <PanelLeftClose className="h-5 w-5" /> : <PanelLeftOpen className="h-5 w-5" />}</Button>}
            {/* Hamburger - solo mobile */}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="lg:hidden shrink-0 h-11 w-11"
              onClick={() => setMobileOpen(true)}
              data-testid="btn-menu-mobile"
              aria-label="Abrir menú"
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation-sheet"
            >
              <Menu className="w-5 h-5" />
            </Button>

            {/* Logo mini - solo mobile */}
            <div className="flex min-w-0 items-center gap-2 lg:hidden">
              <div className="w-9 h-9 shrink-0 rounded-md bg-[#0F1A33] flex items-center justify-center p-0.5">
                <img
                  src={LOGO_URL}
                  alt={BRAND.name}
                  className="w-full h-full object-contain logo-transparent"
                />
              </div>
              {/* Se acorta (o se oculta en pantallas muy angostas) para dejar lugar a Radio y Ayuda. */}
              <span className="min-w-0 truncate font-semibold text-sm text-foreground max-[359px]:hidden" style={{ fontFamily: 'Spectral, serif' }}>
                {BRAND.name}
              </span>
            </div>

            {/* Breadcrumb - desktop ve completo, mobile oculto hasta sm */}
            <div className="hidden sm:flex items-center gap-2 text-sm text-muted-foreground min-w-0 flex-1 lg:flex-initial">
              <span className="hidden lg:inline">{BRAND.name}</span>
              <ChevronRight className="w-4 h-4 hidden lg:inline" />
              <span className="text-foreground font-medium truncate" data-testid="current-breadcrumb">{currentBreadcrumb}</span>
            </div>

            {/* Spacer + acciones a la derecha */}
            <div className="flex-1 sm:flex-initial sm:ml-auto flex items-center justify-end gap-1">
              {routeGuideKey && <ContextGuideButton moduleKey={routeGuideKey} compact />}
              {/* Botón rojo de ayuda: solo para participantes de una invasión activa hoy. */}
              <RadioButton />
              <HelpButton />
              <HowToUseButton />
              <ReportButton title={currentBreadcrumb} />
              <PortalNotificationsBell />
            </div>
          </div>
        </div>

        {/* Radio global: quién habla / activar audio, en cualquier pantalla. */}
        <PushNudge />
        <RadioBanner />
        <div className={`min-h-0 flex-1 ${isMapRoute ? 'overflow-hidden' : 'overflow-y-auto'}`} data-testid="app-page-scroll-container">
          <div className="hidden border-b border-slate-300 px-2 pb-2 print:block" data-testid="print-header">
            <p className="text-xs uppercase tracking-wider text-slate-500">Casa de Oración Ven y Ve · VEN Y VE 360</p>
            <p className="text-lg font-bold text-[#101D36]">{currentBreadcrumb}</p>
            <p className="text-xs text-slate-500">Reporte del {new Date().toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}{user?.nombre ? ` · por ${user.nombre}` : ''}</p>
          </div>
          {location.state?.fromChurch && location.pathname !== '/mi-iglesia' && (
            <div className="border-b border-[#E8E5DE] bg-white px-4 py-2" data-print-hide>
              <Link to="/mi-iglesia" className="inline-flex min-h-9 items-center gap-1.5 text-sm font-semibold text-[#101D36]" data-testid="back-to-church"><ArrowLeft className="h-4 w-4" />Volver a Mi iglesia</Link>
            </div>
          )}
          <Suspense fallback={<PageSkeleton />}><Outlet /></Suspense>
        </div>
        {/* Barra inferior tipo app (solo < 1024 px): ocupa su propio espacio, no tapa el contenido. */}
        <MobileBottomBar isActiveMentor={mentorAccess.isActiveMentor} menuOpen={mobileOpen} onOpenMenu={() => setMobileOpen(true)} />
        <div data-print-hide><FloatingLibraryScanButton /></div>
        <RadioPTT />
        <LiveVoiceFloating />
      </main>
    </div>
    </LiveVoiceProvider>
    </RadioProvider>
    </InvasionTodayProvider>
  );
}
