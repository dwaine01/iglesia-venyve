import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, BookMarked, CheckCircle2, Loader2, TriangleAlert, XCircle } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { BandBadge, SCALE_TEXT, SOURCE_LABEL, fmtDate } from '../components/exams/examUi';

const SCORE_LABEL = { 2: 'Completa', 1: 'Parcial', 0: 'Sin responder o no corresponde' };

export default function ExamenResultadoPage() {
  const { resultId } = useParams();
  const { API, getAuthHeaders } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    axios.get(`${API}/api/exams/results/${resultId}`, getAuthHeaders()).then((res) => setData(res.data)).catch((e) => setError(apiErrorMessage(e, 'No se pudo abrir el resultado')));
  }, [API, resultId, getAuthHeaders]);

  if (error) return <div className="mx-auto max-w-2xl lg:max-w-5xl p-4"><div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div></div>;
  if (!data) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;
  const paper = data.source === 'paper';

  return (
    <div className="min-h-screen bg-[#F8F6F0]" data-testid="exam-result-page">
      <main className="mx-auto max-w-2xl lg:max-w-5xl space-y-3 px-4 py-4">
        <Link to="/examenes" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600 print:hidden"><ArrowLeft className="h-4 w-4" />Exámenes</Link>
        <section className="rounded-2xl bg-white p-5 text-center shadow-sm">
          <p className="text-xs font-semibold uppercase text-[#9A7A2F]">{data.exam_code} · {SOURCE_LABEL[data.source]}</p>
          <h1 className="mt-1 text-lg font-bold text-[#101D36]">{data.exam_title}</h1>
          <p className="text-sm text-slate-600">{data.person_name} · {fmtDate(data.created_at)}{data.graded_by_name ? ` · calificó ${data.graded_by_name}` : ''}{data.ai_used ? ' (con ayuda de IA)' : ''}</p>
          <p className="mt-3 text-5xl font-extrabold text-[#101D36]">{data.pct}%</p>
          <p className="text-sm text-slate-600">{data.points} de {data.max_points} puntos</p>
          <div className="mt-2"><BandBadge band={data.band} big /></div>
          <p className="mt-2 text-xs text-slate-500">{SCALE_TEXT}</p>
        </section>
        {data.to_reinforce?.length > 0 && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="flex items-center gap-1 font-semibold"><BookMarked className="h-4 w-4" />Para reforzar en el Manual CAP</p>
          <ul className="mt-1 list-disc pl-5">{data.to_reinforce.map((m) => <li key={m}>{m}</li>)}</ul>
          <Link to="/manual-cap" className="mt-1 inline-block font-semibold underline">Abrir el Manual CAP</Link>
        </section>}
        {data.review.map((r) => {
          const ok = paper ? r.score === 2 : r.ok;
          return (
            <section key={r.n} className="rounded-2xl bg-white p-4 shadow-sm" data-testid={`exam-review-${r.n}`}>
              <p className="text-[15px] font-semibold text-[#101D36]"><span className="mr-1 font-extrabold">{r.n}.</span>{r.text}</p>
              {paper ? (
                <div className="mt-2 space-y-1.5 text-[14px]">
                  <p className={`inline-flex items-center gap-1 font-semibold ${ok ? 'text-[#067a19]' : r.score === 1 ? 'text-[#8a5a00]' : 'text-[#b42324]'}`}>{ok ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}{r.score} de 2 · {SCORE_LABEL[r.score]}</p>
                  {r.transcription && <p className="rounded-lg bg-[#F8F6F0] p-2 text-slate-800">«{r.transcription}»</p>}
                  {r.reason && <p className="text-slate-600">{r.reason}</p>}
                  {r.rubric && <p className="text-xs text-slate-500">Se esperaba: {r.rubric.join(' · ')}</p>}
                </div>
              ) : (
                <div className="mt-2 space-y-1 text-[14px]">
                  <p className={`flex items-start gap-1 ${ok ? 'text-[#067a19]' : 'text-[#b42324]'}`}>{ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}<span><b>Tu respuesta:</b> {r.given_text}</span></p>
                  {!ok && <p className="flex items-start gap-1 text-[#067a19]"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span><b>Correcta:</b> {r.correct_text}</span></p>}
                </div>
              )}
              {r.explanation && <p className="mt-2 text-sm text-slate-600">{r.explanation}</p>}
              {r.manual && <p className="mt-1 text-xs text-[#9A7A2F]">Manual CAP: {r.manual}</p>}
            </section>
          );
        })}
        {data.images?.length > 0 && <section className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="font-semibold text-[#101D36]">Fotos del examen en papel</p>
          <div className="mt-2 grid grid-cols-2 gap-2">{data.images.map((src, i) => <img key={i} src={src} alt={`Página ${i + 1} del examen`} className="w-full rounded-lg border" />)}</div>
        </section>}
      </main>
    </div>
  );
}
