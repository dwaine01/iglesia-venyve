import React, { useCallback, useEffect, useState } from 'react';
import axios from 'axios';
import { Radio } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import { useAuth } from '../../context/AuthContext';
import { useRadio } from '../../context/RadioContext';
import { apiErrorMessage } from '../../lib/apiErrors';
import { PersonSearch } from '../cells/PersonSearch';

/** Radio del ministerio: solo lo escuchan sus integrantes; el líder decide si hablan todos o solo algunos. */
export function MinistryRadioCard({ ministryId }) {
  const { API, getAuthHeaders } = useAuth();
  const radio = useRadio();
  const navigate = useNavigate();
  const [info, setInfo] = useState(null);
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => {
    axios.get(`${API}/api/radio/ministry/${ministryId}`, getAuthHeaders()).then((res) => setInfo(res.data)).catch(() => setInfo(null));
  }, [API, getAuthHeaders, ministryId]);
  useEffect(() => { load(); }, [load]);
  if (!info) return null;
  const openRadio = () => { radio?.reloadChannels?.(); radio?.selectChannel?.(info.channel_id); navigate(`/radio/${info.channel_id}`); };
  const save = async () => {
    try {
      await axios.put(`${API}/api/radio/ministry/${ministryId}`, { everyone_talks: editing.everyone_talks, speaker_ids: editing.speakers.map((p) => p.person_id) }, getAuthHeaders());
      toast.success('Radio del ministerio guardado'); setEditing(null); load(); radio?.reloadChannels?.();
    } catch (error) { toast.error(apiErrorMessage(error, 'No se pudo guardar')); }
  };
  return (
    <section className="space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-4" data-testid="ministry-radio">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-slate-950"><Radio className="h-5 w-5 text-amber-700" />{info.name}</h2>
          <p className="text-sm text-slate-600">Solo lo escuchan los {info.members} integrantes del ministerio. {info.everyone_talks ? 'Todos pueden hablar.' : 'Hablan el líder y los que él elija.'}{info.online ? ` · ${info.online} conectado(s) ahora` : ''}</p>
        </div>
        <button type="button" onClick={openRadio} className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-[#132443] px-4 text-sm font-semibold text-white" data-testid="ministry-radio-open"><Radio className="h-4 w-4" />Abrir el radio</button>
      </div>
      {info.can_manage && !editing && <button type="button" onClick={() => setEditing({ everyone_talks: info.everyone_talks, speakers: info.speaker_ids || [] })} className="text-sm font-semibold text-[#132443] underline">Quién puede hablar</button>}
      {editing && (
        <div className="space-y-2 rounded-xl border bg-[#F8F6F0] p-3">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={editing.everyone_talks} onChange={(e) => setEditing({ ...editing, everyone_talks: e.target.checked })} className="h-5 w-5" />Todos los del ministerio pueden hablar</label>
          {!editing.everyone_talks && (
            <div className="space-y-1">
              <p className="text-sm font-semibold">Además del líder, pueden hablar:</p>
              <div className="flex flex-wrap gap-1">{editing.speakers.map((p) => <span key={p.person_id} className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-sm">{p.name}<button type="button" onClick={() => setEditing({ ...editing, speakers: editing.speakers.filter((x) => x.person_id !== p.person_id) })} aria-label={`Quitar a ${p.name}`} className="font-bold">×</button></span>)}</div>
              <PersonSearch onPick={(p) => setEditing({ ...editing, speakers: [...editing.speakers, p] })} exclude={editing.speakers.map((p) => p.person_id)} placeholder="Buscar integrante" />
            </div>
          )}
          <div className="flex gap-2"><button type="button" onClick={save} className="min-h-11 rounded-lg bg-[#132443] px-4 text-sm font-semibold text-white">Guardar</button><button type="button" onClick={() => setEditing(null)} className="min-h-11 rounded-lg border px-4 text-sm">Cancelar</button></div>
        </div>
      )}
    </section>
  );
}
