import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link } from 'react-router-dom';
import { ChevronRight, GraduationCap } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';
import { isGeneralCoordinator, isPastoralAuthority } from '../../lib/accessControl';
import { BandBadge, SOURCE_LABEL, fmtDate } from './examUi';

// Calificaciones de exámenes en el perfil: la propia persona, la pastora y la coordinación.
export function ExamResultsCard({ personId }) {
  const { API, getAuthHeaders, user } = useAuth();
  const [items, setItems] = useState(null);
  const own = user?.person_id === personId;
  const allowed = own || isPastoralAuthority(user) || isGeneralCoordinator(user);
  useEffect(() => {
    if (!allowed || !personId) return;
    axios.get(`${API}/api/exams/person/${personId}`, getAuthHeaders()).then((res) => setItems(res.data.items || [])).catch(() => setItems([]));
  }, [API, allowed, getAuthHeaders, personId]);
  if (!allowed || !items) return null;
  return (
    <section className="rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="profile-exams">
      <div className="flex items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 text-base font-bold text-[#101D36]"><GraduationCap className="h-5 w-5 text-[#9A7A2F]" />Exámenes</h2>
        {own && <Link to="/examenes" className="text-sm font-semibold text-[#0879BE]">Ver mis exámenes</Link>}
      </div>
      {items.length ? (
        <ul className="mt-2 divide-y">
          {items.map((item) => (
            <li key={item.result_id}>
              <Link to={`/examenes/resultado/${item.result_id}`} className="flex min-h-12 items-center gap-2 py-2">
                <span className="min-w-0 flex-1 text-sm"><b className="block truncate text-[#101D36]">{item.exam_title}</b><span className="text-xs text-slate-500">{SOURCE_LABEL[item.source]} · {fmtDate(item.created_at)}</span></span>
                <BandBadge band={item.band} pct={item.pct} /><ChevronRight className="h-4 w-4 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="mt-2 text-sm text-slate-500">Todavía no hay exámenes calificados.</p>}
    </section>
  );
}
