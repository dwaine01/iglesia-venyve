const PASTORAL_ROLES = new Set(['pastor', 'pastora', 'admin', 'superadmin']);

export const isPastoralAuthority = (user) => {
  const role = String(user?.rol || user?.role || '').trim().toLowerCase();
  const accessLevel = String(user?.access_level || '').trim().toLowerCase();
  return PASTORAL_ROLES.has(role) || accessLevel === 'pastor';
};

export const hasCapability = (user, capability) => (
  isPastoralAuthority(user) || (user?.capabilities || []).includes(capability)
);

export const hasAnyCapability = (user, capabilities) => (
  isPastoralAuthority(user) || capabilities.some((capability) => hasCapability(user, capability))
);

export const hasPrivilegeGroup = (user, group) => (
  Array.isArray(user?.privilege_groups) && user.privilege_groups.includes(group)
);

export const mentorAccessDisabled = (item) => item?.has_account === false || item?.account_active === false;
export const mentorAccessSuffix = (item) => (mentorAccessDisabled(item) ? ' (sin acceso)' : '');

export const mentorAccessHint = 'Crea su acceso en su perfil 360 → pestaña Mentor';

// Usados solo en CreateCampaignDialog: ahí un mentor SIN cuenta ya no se deshabilita
// (se le crea la cuenta en el mismo paso); una cuenta inactiva sigue bloqueada.
export const mentorNeedsAccountCreation = (item) => item?.has_account === false;
export const mentorAccountBlocked = (item) => item?.has_account === true && item?.account_active === false;

const COORDINATOR_ACCESS_LEVELS = new Set(['coordinador_general', 'general_coordinator']);

export const isGeneralCoordinator = (user) => COORDINATOR_ACCESS_LEVELS.has(String(user?.access_level || '').trim().toLowerCase());

export const canCreateOutreachCampaign = (user) => isPastoralAuthority(user) || isGeneralCoordinator(user);

// ETAPA 5C: solo pastora/pastor y coordinador general ven el grupo frontal principal completo (el backend lo vuelve a validar).
export const canViewPastoralFrontGroup = (user) => isPastoralAuthority(user) || isGeneralCoordinator(user);

export const canViewOtherMentorDisciples = (user) => isPastoralAuthority(user) || isGeneralCoordinator(user) || hasCapability(user, 'consolidation.assign');

export const canViewFinanceModule = (user) => (
  isPastoralAuthority(user)
  || (
    hasPrivilegeGroup(user, 'finance')
    && (user?.capabilities || []).includes('finance.read')
  )
);

export const canViewPrivatePersonFinance = (user) => isPastoralAuthority(user);

export const canViewFormation = (user) => hasCapability(user, 'formation.read');
/** Ve listados de toda la iglesia (igual que el servidor): pastoral, Coordinación General o alcance «todas». */
export const hasChurchWideReach = (user) => isPastoralAuthority(user) || isGeneralCoordinator(user) || user?.access_scope?.persons === 'all';
export const canViewFormationReports = (user) => hasChurchWideReach(user) || hasCapability(user, 'formation.grades.read') || hasCapability(user, 'formation.progress.manage');
export const canManageFormationPrograms = (user) => hasCapability(user, 'formation.programs.manage');
export const canManageFormationCohorts = (user) => hasCapability(user, 'formation.cohorts.manage');
export const canRegularizeMembership = (user) => hasCapability(user, 'membership.direct_import');
export const canAccreditHistoricalFormation = (user) => hasCapability(user, 'formation.historical_credit.manage');
export const canEnrollFormation = (user) => hasCapability(user, 'formation.enroll');
export const canWriteBaptism = (user) => hasCapability(user, 'baptism.write');

export const canViewFrontGroups = (user) => hasAnyCapability(user, [
  'front_groups.view',
  'front_groups.manage',
  'front_groups.work.assign',
  'front_groups.rotation.manage',
  'consolidation.assign',
  'mentor.qualifications.manage',
]);

export const canViewLeadership = (user) => hasAnyCapability(user, [
  'leadership.view',
  'leadership.promote',
  'leadership.requirements.manage',
]);

export const canViewGeo = (user) => Boolean(user);

export const canUseTerritorialMap = (user) => hasAnyCapability(user, [
  'geo.view_aggregate', 'geo.view_precise', 'geo.manage_locations',
]);

export const canManageDirectMembership = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || (
    String(user?.rol || user?.role || '').trim().toLowerCase() === 'lider'
    && String(user?.access_level || '').trim().toLowerCase() === 'lider'
    && (user?.capabilities || []).includes('core.access.manage')
  )
  || (user?.capabilities || []).includes('membership.direct_import')
);

export const canManageMembershipDocuments = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || (user?.capabilities || []).includes('membership.documents.manage')
);

export const canManageBaptismEvents = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || (user?.capabilities || []).includes('baptism.events.manage')
);

export const canIssueBaptismCertificates = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || (user?.capabilities || []).includes('baptism.certificates.issue')
);

export const canManageDedicationEvents = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || (user?.capabilities || []).includes('dedication.events.manage')
);

export const canIssueDedicationCertificates = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || (user?.capabilities || []).includes('dedication.certificates.issue')
);

export const canViewOperations = (user) => Boolean(user) && (isPastoralAuthority(user) || hasCapability(user, 'operations.view'));
export const canManageOperations = (user) => isPastoralAuthority(user) || hasCapability(user, 'operations.manage');
export const canCheckInOperations = (user) => canManageOperations(user) || hasCapability(user, 'operations.checkin');
// Cuidado pastoral: solo la pastora (ningún líder ni la coordinación ve el módulo).
export const canViewCare = (user) => Boolean(user) && isPastoralAuthority(user);
export const canManageCare = (user) => isPastoralAuthority(user) || hasCapability(user, 'care.manage');
export const canReadCareVault = (user) => isPastoralAuthority(user) || hasCapability(user, 'care.confidential.read');

export const canManageLibraryInventory = (user) => hasAnyCapability(user, ['library.catalog.manage', 'library.inventory.manage']);
export const canDeliverLibraryBooks = (user) => hasAnyCapability(user, ['library.deliver', 'library.catalog.manage', 'library.inventory.manage']);
export const canViewLibraryModule = (user) => canDeliverLibraryBooks(user);
export const canDecideLibraryPO = (user) => hasCapability(user, 'finance.manage');
export const canViewLibraryPurchaseOrders = (user) => canManageLibraryInventory(user) || canDecideLibraryPO(user);
export const canViewLibraryReports = (user) => canManageLibraryInventory(user) || hasCapability(user, 'library.reports.read') || canDeliverLibraryBooks(user);

export const canAccessCampaignOperator = (user) => (
  isPastoralAuthority(user)
  || ['coordinador_general', 'general_coordinator'].includes(String(user?.access_level || user?.rol || user?.role || '').trim().toLowerCase())
  || hasCapability(user, 'campaign.venycome.manage')
);

export const canLeadOutreach = (user) => isPastoralAuthority(user) || hasCapability(user, 'mentorship.outreach.assign');
export const canAccessOutreach = (user, isActiveMentor = false) => (
  canLeadOutreach(user)
  || hasCapability(user, 'mentorship.outreach.report')
  || Boolean(isActiveMentor)
);

// ETAPA 5A: estos eran visibles para cualquier "lider" solo por el cargo;
// ahora son módulos con su propia capability (igual que los demás).
export const canViewDirectory = (user) => hasCapability(user, 'person.directory.search');
export const canManageInvitationCodes = (user) => hasCapability(user, 'invitations.codes.manage');
export const canWriteEvangelismLog = (user) => hasCapability(user, 'evangelism.log.write');
export const canViewPresentationManual = (user) => hasCapability(user, 'presentation.manual.view');
export const canViewProcesses = (user) => hasAnyCapability(user, ['processes.read', 'processes.participate', 'processes.write']);
export const canViewCellular = (user) => hasAnyCapability(user, ['cellular.read', 'cellular.write', 'cellular.manage']);
export const canViewDoors = (user) => hasAnyCapability(user, ['doors.read', 'doors.write', 'doors.manage']);

/* El coordinador/a general da privilegios desde Gestión de accesos, pero nunca Junta, Finanzas,
   notas pastorales ni el privilegio de dar privilegios (el servidor también lo impide). */
export const canGrantCapabilities = (user) => isPastoralAuthority(user) || isGeneralCoordinator(user);
export const coordinatorCannotGrant = (capability) => capability.startsWith('finance.') || capability.startsWith('board.access') || capability === 'board.confidential.access'
  || ['core.access.manage', 'core.governance.manage', 'person.notes.pastoral.read'].includes(capability);
export const canGrantCapability = (user, capability) => isPastoralAuthority(user) || (isGeneralCoordinator(user) && !coordinatorCannotGrant(capability));
