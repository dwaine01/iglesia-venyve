import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ExamResultsCard } from '../components/exams/ExamResultsCard';
import { ProgressCard } from '../components/progress/ProgressCard';
import axios from 'axios';
import { useAuth } from '../context/AuthContext';
import PersonAddressSection from '../components/PersonAddressSection';
import PersonContactSection from '../components/PersonContactSection';
import PersonProfileHeader from '../components/PersonProfileHeader';
import PersonProfileEditor from '../components/PersonProfileEditor';
import Profile360Summary from '../components/Profile360Summary';
import { PersonFunctionsCard } from '../components/PersonFunctionsCard';
import CanonicalFamilySection from '../components/CanonicalFamilySection';
import MentorBadgeSection from '../components/MentorBadgeSection';
import JourneyCard from '../components/journey/JourneyCard';
import MentorDisciplesSection from '../components/MentorDisciplesSection';
import {
  AttendanceSection,
  HistorySection,
  HouseholdSection,
  ProcessesSection,
} from '../components/ProfileDataSections';
import { Button } from '../components/ui/button';
import { Skeleton } from '../components/ui/skeleton';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import { displayLabel } from '../lib/displayLabels';
import { PersonFinanceSection } from '../components/finance/PersonFinanceSection';
import { BaptismSection, MembershipProfileSection } from '../components/PersonModuleSections';
import { FormationProfileSection } from '../components/formation/FormationProfileSection';
import { PersonArchiveDialog } from '../components/PersonArchiveDialog';
import { PersonJourneyStatusStrip } from '../components/PersonJourneyStatusStrip';
import { PersonStepByStep } from '../components/PersonStepByStep';
import { toast } from 'sonner';
import { canDeliverLibraryBooks, canIssueBaptismCertificates, canManageMembershipDocuments, canRegularizeMembership, canViewDirectory, canViewOtherMentorDisciples, canWriteBaptism, isPastoralAuthority } from '../lib/accessControl';
import { LibraryPersonSection } from '../components/library/LibraryPersonSection';
import { ContactHistory, ContactOriginCard, useContactOrigin } from '../components/PersonContactOrigin';
import { handoverFromError } from '../components/WorkHandoverSection';

// P-001 Slice 2A - Person Profile 360 (shell full-screen).
// Consume unicamente el read-model /api/core/persons/{id}/profile.
// No inventa estados: cada dominio se muestra desde su fuente de verdad y permisos.
const SECTION_LABELS = {
  resumen: 'Resumen',
  paso_a_paso: 'Proceso paso a paso',
  contacto: 'Contacto',
  direcciones: 'Direcciones',
  household: 'Hogar',
  familia: 'Familia',
  procesos: 'Procesos',
  asistencia: 'Asistencia',
  historial: 'Historial',
  finanzas: 'Finanzas',
  membresia: 'Carnet y certificado',
  bautismo: 'Bautismo',
  formacion: 'Formación',
  libreria: 'Libros y Materiales',
  mentor: 'Mentor / Insignia',
};

export default function PersonaPerfilPage({ personId: personIdProp, ownProfileExtra = null }) {
  const params = useParams();
  const personId = personIdProp || params.personId;
  const { API, getAuthHeaders, user } = useAuth();
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState('resumen');
  const [editorOpen, setEditorOpen] = useState(false);
  const [photoSrc, setPhotoSrc] = useState(null);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [archiveError, setArchiveError] = useState('');
  const [archiveHandover, setArchiveHandover] = useState(null);
  const [archiveHandoverTo, setArchiveHandoverTo] = useState('');
  const [mentorBadgeActive, setMentorBadgeActive] = useState(false);
  // L2: el mentor de esta persona (visita de invasión) también entrega libros desde el perfil (el backend lo valida).
  const [mentorLibraryAccess, setMentorLibraryAccess] = useState(false);
  // «Contactado por»: visita de invasión y libros (lectura; el backend filtra permisos).
  const [origin, refreshOrigin] = useContactOrigin(personId);
  useEffect(() => {
    setMentorLibraryAccess(false);
    if (!personId || canDeliverLibraryBooks(user)) return;
    axios.get(`${API}/api/library/persons/${personId}/materials`, getAuthHeaders()).then(() => setMentorLibraryAccess(true)).catch(() => setMentorLibraryAccess(false));
  }, [API, getAuthHeaders, personId, user]);

  const refreshProfile = async () => {
    const response = await axios.get(
      `${API}/api/core/persons/${personId}/profile`,
      getAuthHeaders()
    );
    setProfile(response.data);
    setPhotoVersion((value) => value + 1);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    axios
      .get(`${API}/api/core/persons/${personId}/profile`, getAuthHeaders())
      .then((res) => {
        if (active) setProfile(res.data);
      })
      .catch((err) => {
        if (active) setError(err?.response?.data?.detail || 'No se pudo cargar el perfil.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [API, getAuthHeaders, personId]);

  useEffect(() => {
    let objectUrl;
    if (!profile?.header?.photo_available) {
      setPhotoSrc(null);
      return undefined;
    }
    axios
      .get(`${API}/api/core/persons/${personId}/photo`, {
        ...getAuthHeaders(),
        responseType: 'blob',
      })
      .then((response) => {
        objectUrl = URL.createObjectURL(response.data);
        setPhotoSrc(objectUrl);
      })
      .catch(() => setPhotoSrc(null));
    return () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [API, getAuthHeaders, personId, photoVersion, profile?.header?.photo_available]);


  const header = profile?.header;
  const sections = profile?.sections || [];
  const available = profile?.sections_available || ['resumen'];
  const planned = profile?.sections_planned || [];
  const canViewFinance = profile?.private_finance_can_read === true;
  const canViewLibrary = canDeliverLibraryBooks(user) || mentorLibraryAccess;
  const canManageMembershipDocs = canManageMembershipDocuments(user);
  const canRegularize = canRegularizeMembership(user);
  const baptismCanWrite = canWriteBaptism(user);
  const baptismCanIssueCertificate = canIssueBaptismCertificates(user);
  const isOwnProfile = Boolean(user?.person_id) && user.person_id === personId;
  const backPath = canViewDirectory(user) ? '/personas' : '/';
  const canArchive = isPastoralAuthority(user) && user?.person_id !== personId && profile?.identity?.account_role !== 'pastor';
  // El mentor que la contactó ve una vista mínima: cómo llegó y sus libros (sin datos sensibles).
  const mentorView = profile?.contact_mentor_view === true;
  // R3 · «Proceso paso a paso»: quien ve el recorrido (procesos) o la propia persona; el servidor decide igual.
  const canViewSteps = available.includes('procesos') || isOwnProfile || isPastoralAuthority(user);
  const hasContactHistory = Boolean(origin?.history?.length);
  const allSections = mentorView ? ['resumen', 'paso_a_paso', 'historial', ...(canViewLibrary ? ['libreria'] : [])] : [
    'resumen', ...(canViewSteps ? ['paso_a_paso'] : []), 'contacto', 'direcciones', 'household',
    'familia', 'procesos', ...(available.includes('formacion') ? ['formacion'] : []), 'asistencia', 'historial', 'mentor', ...(available.includes('membresia') ? ['membresia'] : []), ...(available.includes('bautismo') ? ['bautismo'] : []), ...(canViewFinance ? ['finanzas'] : []), ...(canViewLibrary ? ['libreria'] : []),
  ];

  const archivePerson = async () => {
    setArchiving(true);
    setArchiveError('');
    try {
      await axios.delete(`${API}/api/core/persons/${personId}`, { ...getAuthHeaders(), params: archiveHandoverTo ? { reassign_to_person_id: archiveHandoverTo } : undefined });
      toast.success('Persona eliminada del directorio; su historial quedó conservado');
      setArchiveOpen(false);
      navigate('/personas', { replace: true });
    } catch (requestError) {
      const pending = handoverFromError(requestError);
      if (pending) { setArchiveHandover(pending); setArchiveError(pending.message); return; }
      const detail = requestError?.response?.data?.detail;
      setArchiveError(typeof detail === 'string' ? detail : 'No se pudo eliminar la Persona del directorio.');
    } finally {
      setArchiving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#F5F0E8] via-[#FAFAF8] to-[#EDE8DD] p-4 md:p-8">
        <div className="max-w-5xl mx-auto space-y-4">
          <Skeleton className="h-8 w-48" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      </div>
    );
  }

  if (error || !header) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-[#F5F0E8] via-[#FAFAF8] to-[#EDE8DD] p-4 md:p-8">
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-md p-3">
            {error || 'Persona no encontrada.'}
          </div>
          <Button variant="outline" onClick={() => navigate(backPath)}>
            {canViewDirectory(user) ? 'Volver a Personas' : 'Volver al inicio'}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F7F5EF] px-3 py-4 sm:px-5 lg:px-7 lg:py-6">
      <div className="mx-auto max-w-[1380px] space-y-4">
        <PersonProfileHeader
          header={header}
          photoSrc={photoSrc}
          onEdit={profile.profile_can_write ? () => setEditorOpen(true) : undefined}
          onArchive={canArchive ? () => { setArchiveError(''); setArchiveHandover(null); setArchiveHandoverTo(''); setArchiveOpen(true); } : undefined}
          onSelectTab={setActiveTab}
          onBack={canViewDirectory(user) ? () => navigate('/personas') : undefined}
        />
        <PersonArchiveDialog
          open={archiveOpen}
          onOpenChange={setArchiveOpen}
          personName={header.nombre_completo}
          busy={archiving}
          error={archiveError}
          onConfirm={archivePerson}
          handover={archiveHandover}
          handoverTo={archiveHandoverTo}
          onHandoverTo={setArchiveHandoverTo}
          personId={personId}
        />
        <PersonJourneyStatusStrip status={profile.journey_status} contact={origin} />
        <ContactOriginCard personId={personId} origin={origin} onAssigned={() => { refreshOrigin(); refreshProfile().catch(() => {}); }} />
        {ownProfileExtra}
        <PersonFunctionsCard personId={personId} personName={profile.header?.nombre_completo} />
        <ProgressCard personId={personId} />
        <ExamResultsCard personId={personId} />
        {profile.profile_can_write && (
          <PersonProfileEditor
            open={editorOpen}
            onOpenChange={setEditorOpen}
            personId={personId}
            header={header}
            talents={profile.talentos}
            canEditTalents={profile.permissions?.talentos?.write}
            API={API}
            getAuthHeaders={getAuthHeaders}
            onChanged={refreshProfile}
          />
        )}

        <div className="mb-4"><JourneyCard personId={personId} /></div>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <div className="overflow-hidden rounded-xl border border-[#E8E5DE] bg-[#EEECE6] p-1 shadow-sm">
            <TabsList className="flex h-auto w-full flex-wrap gap-1 bg-transparent p-0">
              {allSections.map((section) => (
                <TabsTrigger
                  key={section}
                  value={section}
                  data-testid={`profile-tab-${section}`}
                  disabled={!available.includes(section) && section !== 'paso_a_paso' && section !== 'finanzas' && section !== 'libreria' && section !== 'mentor' && !(section === 'historial' && hasContactHistory)}
                  className="min-h-9 shrink-0 whitespace-nowrap rounded-lg px-3 text-xs font-medium text-gray-600 data-[state=active]:bg-white data-[state=active]:text-[#101D36] data-[state=active]:shadow-sm sm:text-sm"
                >
                  {SECTION_LABELS[section] || displayLabel(section, 'Sección')}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>

          {(mentorView || canViewSteps) && (
            <TabsContent value="paso_a_paso" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              {activeTab === 'paso_a_paso' && <PersonStepByStep personId={personId} />}
            </TabsContent>
          )}

          <TabsContent value="resumen" className="mt-0">
            {mentorView ? (
              <div className="space-y-3">{<p className="rounded-xl border border-[#E8E5DE] bg-white p-4 text-[15px] text-slate-700" data-testid="profile-mentor-view-note">Ves esta ficha porque contactaste o acompañas a esta persona: cómo llegó, sus libros y su recorrido. Si hoy la acompañas, también ves su teléfono; sus demás datos personales son privados.</p>}
              {profile.leader_info && <div className="rounded-xl border border-[#E8E5DE] bg-white p-4 text-[15px]" data-testid="profile-leader-info">
                <p className="mb-2 text-sm font-semibold uppercase text-[#9A7A2F]">Para el que la tiene a su cargo</p>
                <dl className="grid gap-2 sm:grid-cols-2">
                  {profile.header?.primary_phone && <div><dt className="text-xs text-slate-500">Teléfono</dt><dd><a href={`tel:${profile.header.primary_phone}`} className="font-semibold text-[#101D36] underline">{profile.header.primary_phone}</a></dd></div>}
                  <div><dt className="text-xs text-slate-500">Dirección</dt><dd className="text-[#101D36]">{profile.leader_info.address || 'Sin dirección anotada'}</dd></div>
                  {profile.leader_info.estado_civil && <div><dt className="text-xs text-slate-500">Estado civil</dt><dd className="text-[#101D36]">{displayLabel(profile.leader_info.estado_civil)}</dd></div>}
                  {profile.leader_info.birthday && <div><dt className="text-xs text-slate-500">Cumpleaños</dt><dd className="text-[#101D36]">{profile.leader_info.birthday}</dd></div>}
                  {profile.leader_info.ministries?.length > 0 && <div><dt className="text-xs text-slate-500">Sirve en</dt><dd className="text-[#101D36]">{profile.leader_info.ministries.join(', ')}</dd></div>}
                </dl>
                <p className="mt-3 text-xs text-slate-500">Familia</p>
                {profile.leader_info.family?.length ? <ul className="mt-1 space-y-1">{profile.leader_info.family.map((f, k) => <li key={k} className="text-[#101D36]"><span className="font-semibold">{f.name}</span>{f.relation ? ` · ${f.relation}` : ''}</li>)}</ul>
                  : <p className="text-sm text-slate-500">No tiene familia registrada.</p>}
              </div>}
            </div>
            ) : <Profile360Summary
              sections={sections}
              available={available}
              onSelect={setActiveTab}
            />}
          </TabsContent>

          {profile.contacto && (
            <TabsContent value="contacto" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <PersonContactSection
                personId={personId}
                domain={profile.contacto}
                API={API}
                getAuthHeaders={getAuthHeaders}
                onChanged={refreshProfile}
              />
            </TabsContent>
          )}

          {profile.direcciones && (
            <TabsContent value="direcciones" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <PersonAddressSection
                personId={personId}
                domain={profile.direcciones}
                API={API}
                getAuthHeaders={getAuthHeaders}
                onChanged={refreshProfile}
              />
            </TabsContent>
          )}

          {available.includes('household') && (
            <TabsContent value="household" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <HouseholdSection personId={personId} record={profile.household} canWrite={profile.permissions?.household?.write} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} />
            </TabsContent>
          )}

          {available.includes('familia') && (
            <TabsContent value="familia" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <CanonicalFamilySection personId={personId} items={profile.familia} canWrite={profile.permissions?.familia?.write} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} />
            </TabsContent>
          )}

          {available.includes('procesos') && (
            <TabsContent value="procesos" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <ProcessesSection personId={personId} arrival={profile.llegada_origen} processes={profile.procesos} ministries={profile.ministerios} canWrite={profile.permissions?.procesos?.write} canWriteMinistries={profile.permissions?.ministerios?.write} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} />
            </TabsContent>
          )}

          {available.includes('asistencia') && (
            <TabsContent value="asistencia" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <AttendanceSection personId={personId} items={profile.asistencia} canWrite={profile.permissions?.asistencia?.write} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} />
            </TabsContent>
          )}

          {(available.includes('historial') || hasContactHistory) && (
            <TabsContent value="historial" className="mt-0 space-y-6 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <ContactHistory origin={origin} />
              {available.includes('historial') && <HistorySection personId={personId} notes={profile.notas} activity={profile.historial} canWrite={profile.permissions?.notas?.write} canPastoral={profile.permissions?.notas?.pastoral} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} />}
            </TabsContent>
          )}

          {canViewFinance && (
            <TabsContent value="finanzas" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <PersonFinanceSection personId={personId} />
            </TabsContent>
          )}

          {available.includes('membresia') && (
            <TabsContent value="membresia" className="mt-0">
              <MembershipProfileSection personId={personId} membership={profile.membership} canManage={canManageMembershipDocs} canRegularize={canRegularize} photoSrc={photoSrc} onChanged={refreshProfile} />
            </TabsContent>
          )}

          {available.includes('formacion') && (
            <TabsContent value="formacion" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
              <FormationProfileSection personId={personId} />
            </TabsContent>
          )}

          {available.includes('bautismo') && (
            <TabsContent value="bautismo" className="mt-0">
              <BaptismSection personId={personId} record={profile.bautismo} canWrite={baptismCanWrite} canIssueCertificate={baptismCanIssueCertificate} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} />
            </TabsContent>
          )}

          {canViewLibrary && (
            <TabsContent value="libreria" className="mt-0">
              <LibraryPersonSection personId={personId} user={user} origin={origin} />
            </TabsContent>
          )}

          {!mentorView && <TabsContent value="mentor" className="mt-0 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm sm:p-6">
            <div className="mb-5 space-y-1 rounded-lg bg-[#FBFAF7] p-3 text-[15px] text-slate-700" data-testid="mentor-tab-explainer">
              <p><b className="text-[#101D36]">{isOwnProfile ? 'Mi mentor / quién me acompaña' : 'Quién la acompaña'}:</b> {origin?.current_mentor?.name || (origin?.first_contact?.mentor_name ? `pendiente de asignar · contactada por ${origin.first_contact.mentor_name}` : 'pendiente de asignar')}</p>
              <p className="text-sm text-slate-500">Abajo: la insignia de Mentor de {isOwnProfile ? 'tu cuenta' : 'ESTA persona'} (si sirve como mentora), no su mentor.</p>
            </div>
            <MentorBadgeSection personId={personId} API={API} getAuthHeaders={getAuthHeaders} onChanged={refreshProfile} onBadgeStatusLoaded={setMentorBadgeActive} />
            {mentorBadgeActive && (isOwnProfile || canViewOtherMentorDisciples(user)) && (
              <div className="mt-6 border-t border-[#E8E5DE] pt-6">
                <MentorDisciplesSection personId={personId} isOwnProfile={isOwnProfile} API={API} getAuthHeaders={getAuthHeaders} />
              </div>
            )}
          </TabsContent>}


          {planned.map((section) => (
            <TabsContent key={section} value={section} className="mt-0 rounded-xl border border-[#E8E5DE] bg-white px-6 py-16 text-center shadow-sm">
              <p className="font-medium text-[#101D36]">{SECTION_LABELS[section] || displayLabel(section, 'Sección')}</p>
              <p className="mt-1 text-sm text-gray-500">Módulo aún no disponible.</p>
            </TabsContent>
          ))}
        </Tabs>
      </div>
    </div>
  );
}
