import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useParams } from 'react-router-dom';
import { Shield, UserRoundCog, UsersRound } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { DoorAssignmentDialog } from '../../components/doors/DoorAssignmentDialog';
import { DoorEmpty, DoorError, DoorLoading, DoorShell } from '../../components/doors/DoorShell';
import { displayLabel, priorityLabel, statusLabel } from '../../lib/displayLabels';

const roleLabels = { supervisor: 'Coordinador/a (Junta Directiva)', door_leader: 'Líder operativo', assistant: 'Asistente/sublíder', collaborator: 'Colaborador', server: 'Servidor' };

export default function DoorDetailPage() {
  const { doorKey } = useParams(); const { API, getAuthHeaders } = useAuth(); const [door, setDoor] = useState(null); const [people, setPeople] = useState([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const load = useCallback(async () => { try { const [detail, catalog] = await Promise.all([axios.get(`${API}/api/doors/${doorKey}`, getAuthHeaders()), axios.get(`${API}/api/cellular/catalog`, getAuthHeaders())]); setDoor(detail.data); setPeople(catalog.data.people || []); } catch (requestError) { setError(requestError?.response?.data?.detail || 'No se pudo cargar la Puerta.'); } finally { setLoading(false); } }, [API, doorKey, getAuthHeaders]);
  useEffect(() => { load(); }, [load]);
  if (loading) return <DoorShell title="Perfil de Puerta" description="Cargando estructura..." guideKey="door_profile"><DoorLoading /></DoorShell>;
  return <DoorShell title={door?.name || 'Perfil de Puerta'} description={door?.purpose || ''} guideKey="door_profile" actions={door ? <DoorAssignmentDialog doorKey={doorKey} people={people} onSaved={load} /> : null}>{error ? <DoorError message={error} /> : <>
    <section className="grid gap-4 lg:grid-cols-[.8fr_1.2fr]"><div className="border bg-white p-5"><p className="font-mono text-xs text-[#9E8232]">PUERTA {door.number}</p><h2 className="mt-2 text-lg font-semibold text-[#14213D]">{door.biblical_reference}</h2><p className="mt-3 text-sm leading-6 text-slate-600">{door.summary}</p></div><div className="border bg-white p-5"><h2 className="flex items-center gap-2 text-lg font-semibold"><UsersRound className="h-5 w-5 text-[#9E8232]" />Equipo actual</h2><div className="mt-4 space-y-2">{door.team.filter((item) => item.active).length ? ['supervisor', 'door_leader', 'assistant', 'collaborator', 'server'].map((role) => door.team.filter((item) => item.active && item.role === role).map((item) => <div key={item.assignment_id} className="flex items-center justify-between border-b py-2 text-sm" data-testid={`door-team-${item.assignment_id}`}><span>{item.person?.name}</span><span className="text-[#9E8232]">{roleLabels[role]}</span></div>)) : <DoorEmpty testId="door-team-empty">Aún no hay equipo asignado.</DoorEmpty>}</div></div></section>
    <section><h2 className="flex items-center gap-2 text-lg font-semibold"><Shield className="h-5 w-5" />Casos de esta Puerta</h2><div className="mt-3 space-y-3">{door.cases.length ? door.cases.map((item) => <Link key={item.case_id} to="/puertas/casos" className="flex items-center justify-between border bg-white p-4" data-testid={`door-profile-case-${item.case_id}`}><span><b className="block">{displayLabel(item.need_type, 'Caso ministerial')}</b><span className="text-xs text-slate-500">Prioridad {priorityLabel(item.priority)} · {statusLabel(item.status)}</span></span><UserRoundCog className="h-5 w-5 text-[#9E8232]" /></Link>) : <DoorEmpty testId="door-profile-cases-empty">Sin casos asignados.</DoorEmpty>}</div></section>
  </>}</DoorShell>;
}