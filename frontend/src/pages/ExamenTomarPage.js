import React, { useEffect, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Loader2, Send, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { LOGO_IGLESIA } from '../data/presentationData';

// Se ve como el examen de papel: encabezado del Grupo Frontal, nombre, fecha, instrucciones
// y las mismas preguntas numeradas; cada una con opciones para escoger.
export default function ExamenTomarPage() {
  const { examId } = useParams();
  const navigate = useNavigate();
  const { API, getAuthHeaders, user } = useAuth();
  const [exam, setExam] = useState(null);
  const [answers, setAnswers] = useState({});
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    axios.get(`${API}/api/exams/${examId}/take`, getAuthHeaders()).then((res) => setExam(res.data)).catch((e) => setError(apiErrorMessage(e, 'No se pudo abrir el examen')));
  }, [API, examId, getAuthHeaders]);

  const answered = Object.keys(answers).length;
  const total = exam?.questions.length || 0;

  const submit = async () => {
    if (answered < total) { toast.error(`Te faltan ${total - answered} preguntas`); return; }
    if (!window.confirm('¿Entregar el examen? Cuenta el primer intento.')) return;
    setSending(true);
    try {
      const res = await axios.post(`${API}/api/exams/${examId}/submit`, { answers }, getAuthHeaders());
      navigate(`/examenes/resultado/${res.data.result_id}`, { replace: true });
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo entregar')); } finally { setSending(false); }
  };

  if (error) return <div className="mx-auto max-w-2xl p-4"><div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{error}</div><Link to="/examenes" className="mt-3 inline-block font-semibold text-[#0879BE]">Volver a Exámenes</Link></div>;
  if (!exam) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;

  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-36" data-testid="exam-take-page">
      <main className="mx-auto max-w-2xl space-y-3 px-4 py-4">
        <Link to="/examenes" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600"><ArrowLeft className="h-4 w-4" />Exámenes</Link>
        <section className="rounded-2xl bg-white p-4 text-center shadow-sm">
          <img src={LOGO_IGLESIA} alt="Casa de Oración Ven y Ve" className="mx-auto h-16 w-16 object-contain" />
          <p className="mt-1 text-xl font-extrabold tracking-wide text-[#101D36]">{(exam.group || '').toUpperCase()}</p>
          <p className="mt-2 rounded-lg bg-[#101D36] px-3 py-2 text-sm font-bold uppercase text-white">{exam.title}</p>
          <div className="mt-3 grid grid-cols-1 gap-1 rounded-lg border border-slate-300 p-2 text-left text-sm sm:grid-cols-2">
            <p><b>Nombre:</b> {user?.nombre}</p>
            <p><b>Fecha:</b> {new Date().toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' })}</p>
          </div>
          {exam.instructions && <p className="mt-2 text-sm text-slate-700"><b>Instrucciones:</b> {exam.instructions} Escoja la respuesta que mejor aplica lo estudiado.</p>}
        </section>
        {exam.questions.map((q) => (
          <fieldset key={q.n} className="rounded-2xl bg-white p-4 shadow-sm" data-testid={`exam-q-${q.n}`}>
            <legend className="sr-only">Pregunta {q.n}</legend>
            <p className="text-[16px] font-semibold leading-snug text-[#101D36]"><span className="mr-1 font-extrabold">{q.n}.</span>{q.text}</p>
            <div className="mt-3 space-y-2">
              {q.options.map((o, i) => {
                const checked = answers[q.n] === o.k;
                return (
                  <label key={o.k} className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-[15px] leading-snug ${checked ? 'border-[#101D36] bg-[#eef1f7]' : 'border-[#E8E5DE]'}`}>
                    <input type="radio" name={`q${q.n}`} value={o.k} checked={checked} onChange={() => setAnswers((a) => ({ ...a, [q.n]: o.k }))} className="mt-1 h-5 w-5 shrink-0 accent-[#101D36]" />
                    <span><b className="mr-1">{String.fromCharCode(97 + i)})</b>{o.text}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        ))}
      </main>
      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-[#E8E5DE] bg-white/95 px-4 py-3 backdrop-blur lg:bottom-0">
        <div className="mx-auto max-w-2xl">
          <p className="mb-2 text-xs text-slate-500">Contestadas {answered} de {total}</p>
          <button type="button" onClick={submit} disabled={sending} className="inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-700 text-[17px] font-bold text-white disabled:opacity-60" data-testid="exam-submit">{sending ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}Entregar examen</button>
        </div>
      </div>
    </div>
  );
}
