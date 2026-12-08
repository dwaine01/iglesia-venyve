import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Camera, Loader2, Save, Search, Sparkles, Trash2, TriangleAlert, X } from 'lucide-react';
import { toast } from 'sonner';

import { useAuth } from '../context/AuthContext';
import { apiErrorMessage } from '../lib/apiErrors';
import { BandBadge, SCALE_TEXT, shrinkImage } from '../components/exams/examUi';

const bandOf = (pct) => (pct >= 90 ? { key: 'excelente', label: 'Excelente' } : pct >= 80 ? { key: 'muy_bien', label: 'Muy bien' } : pct >= 70 ? { key: 'aprobado', label: 'Aprobado' } : { key: 'reforzar', label: 'Necesita reforzar' });

function PersonPicker({ value, onChange }) {
  const { API, getAuthHeaders } = useAuth();
  const [q, setQ] = useState('');
  const [items, setItems] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) { setItems([]); return undefined; }
    const t = setTimeout(() => {
      axios.get(`${API}/api/cap-forms/options/persons`, { ...getAuthHeaders(), params: { q } }).then((res) => setItems(res.data.items || [])).catch(() => setItems([]));
    }, 300);
    return () => clearTimeout(t);
  }, [API, getAuthHeaders, q]);
  if (value) return <div className="flex items-center justify-between rounded-xl bg-[#eef1f7] px-3 py-2"><b className="text-[#101D36]">{value.name}</b><button type="button" onClick={() => onChange(null)} className="flex min-h-10 items-center gap-1 text-sm text-slate-600" aria-label="Cambiar persona"><X className="h-4 w-4" />Cambiar</button></div>;
  return (
    <div>
      <div className="relative"><Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en Persona 360 por nombre" className="min-h-12 w-full rounded-xl border border-slate-300 pl-9 pr-3 text-base" data-testid="paper-person-search" /></div>
      {items.length > 0 && <div className="mt-1 divide-y rounded-xl border bg-white">{items.map((p) => <button type="button" key={p.person_id} onClick={() => onChange({ person_id: p.person_id, name: p.name })} className="block min-h-11 w-full px-3 text-left text-[15px]">{p.name}{p.person_number ? <span className="text-xs text-slate-500"> · #{p.person_number}</span> : null}</button>)}</div>}
    </div>
  );
}

export default function ExamenPapelPage() {
  const { examId } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { API, getAuthHeaders } = useAuth();
  const [exam, setExam] = useState(null);
  const [person, setPerson] = useState(params.get('persona') ? { person_id: params.get('persona'), name: params.get('nombre') || 'Persona' } : null);
  const [images, setImages] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [ai, setAi] = useState(null);
  const [scores, setScores] = useState({});
  const [texts, setTexts] = useState({});
  const [reasons, setReasons] = useState({});
  const [examDate, setExamDate] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    axios.get(`${API}/api/exams/${examId}/results`, getAuthHeaders()).then((res) => setExam(res.data.exam)).catch((e) => toast.error(apiErrorMessage(e, 'No se pudo abrir el examen')));
  }, [API, examId, getAuthHeaders]);

  const addPhotos = async (files) => {
    const list = Array.from(files || []).slice(0, 4 - images.length);
    try { const shrunk = await Promise.all(list.map((f) => shrinkImage(f))); setImages((cur) => [...cur, ...shrunk].slice(0, 4)); setAi(null); }
    catch (e) { toast.error(e.message); }
  };

  const analyze = async () => {
    if (!images.length) { toast.error('Primero toma la foto del examen'); return; }
    setAnalyzing(true);
    try {
      const res = await axios.post(`${API}/api/exams/${examId}/paper/analyze`, { images }, getAuthHeaders());
      setAi(res.data);
      if (res.data.available) {
        const s = {}; const t = {}; const r = {};
        res.data.answers.forEach((a) => { s[a.n] = a.score; t[a.n] = a.transcription; r[a.n] = a.reason; });
        setScores(s); setTexts(t); setReasons(r);
        if (res.data.date && /^\d{4}-\d{2}-\d{2}$/.test(res.data.date)) setExamDate(res.data.date);
        toast.success('Listo. Revisa cada pregunta antes de guardar.');
      }
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo corregir la foto')); } finally { setAnalyzing(false); }
  };

  const total = exam?.questions.length || 0;
  const graded = Object.keys(scores).length;
  const points = useMemo(() => Object.values(scores).reduce((a, b) => a + b, 0), [scores]);
  const pct = total ? Math.round((1000 * points) / (2 * total)) / 10 : 0;

  const save = async () => {
    if (!person) { toast.error('Escoge a la persona del examen'); return; }
    if (graded < total) { toast.error(`Faltan ${total - graded} preguntas por calificar`); return; }
    setSaving(true);
    try {
      const res = await axios.post(`${API}/api/exams/${examId}/paper/save`, {
        person_id: person.person_id, scores, transcriptions: texts, reasons, images, exam_date: examDate, note: note.trim() || null, ai_used: Boolean(ai?.available),
      }, getAuthHeaders());
      toast.success(`Guardado: ${res.data.pct}% · ${res.data.band.label}. Ya está en su perfil.`);
      navigate(`/examenes/resultado/${res.data.result_id}`);
    } catch (e) { toast.error(apiErrorMessage(e, 'No se pudo guardar')); } finally { setSaving(false); }
  };

  if (!exam) return <div className="flex justify-center py-20"><Loader2 className="h-8 w-8 animate-spin text-[#9A7A2F]" /></div>;

  return (
    <div className="min-h-screen bg-[#F8F6F0] pb-36" data-testid="exam-paper-page">
      <main className="mx-auto max-w-2xl space-y-3 px-4 py-4">
        <Link to="/examenes?tab=resultados" className="inline-flex min-h-10 items-center gap-1 text-sm font-semibold text-slate-600"><ArrowLeft className="h-4 w-4" />Resultados</Link>
        <section className="rounded-2xl bg-white p-4 shadow-sm">
          <p className="text-xs font-semibold uppercase text-[#9A7A2F]">Corregir examen en papel</p>
          <h1 className="text-lg font-bold text-[#101D36]">{exam.title}</h1>
          <p className="mt-1 text-sm text-slate-600">Cada pregunta vale 2 puntos: 2 completa, 1 parcial, 0 sin responder. {SCALE_TEXT}.</p>
        </section>

        <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
          <p className="font-semibold text-[#101D36]">1. ¿De quién es el examen?</p>
          <PersonPicker value={person} onChange={setPerson} />
          {ai?.name && <p className="text-sm text-slate-600">En la foto dice: <b>{ai.name}</b>{ai.date ? ` · ${ai.date}` : ''}. Confirma que sea la misma persona.</p>}
          <label className="block text-sm">Fecha del examen<input type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} className="mt-1 block min-h-11 rounded-xl border border-slate-300 px-3" /></label>
        </section>

        <section className="space-y-2 rounded-2xl bg-white p-4 shadow-sm">
          <p className="font-semibold text-[#101D36]">2. Foto del examen (hasta 4 páginas)</p>
          <p className="text-sm text-slate-600">Ponlo sobre una mesa con buena luz, que se vea la hoja completa y derecha.</p>
          <div className="grid grid-cols-2 gap-2">
            {images.map((src, i) => <div key={i} className="relative"><img src={src} alt={`Página ${i + 1}`} className="w-full rounded-lg border" /><button type="button" onClick={() => { setImages((cur) => cur.filter((_, j) => j !== i)); setAi(null); }} className="absolute right-1 top-1 flex h-9 w-9 items-center justify-center rounded-full bg-white/90 shadow" aria-label="Quitar foto"><Trash2 className="h-4 w-4 text-red-700" /></button></div>)}
          </div>
          {images.length < 4 && <label className="flex min-h-14 cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-[#101D36] text-[15px] font-semibold text-[#101D36]" data-testid="paper-photo-input">
            <Camera className="h-5 w-5" />{images.length ? 'Agregar otra página' : 'Tomar o subir foto'}
            <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { addPhotos(e.target.files); e.target.value = ''; }} />
          </label>}
          <button type="button" onClick={analyze} disabled={analyzing || !images.length} className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#101D36] text-[15px] font-semibold text-white disabled:opacity-50" data-testid="paper-analyze">{analyzing ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />}{analyzing ? 'Leyendo la letra y corrigiendo…' : 'Corregir con inteligencia artificial'}</button>
          {ai && !ai.available && <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />{ai.message}</p>}
          {ai?.available && ai.legibility && ai.legibility !== 'buena' && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">La letra se ve {ai.legibility}. Revisa con más cuidado las transcripciones.</p>}
        </section>

        <p className="px-1 font-semibold text-[#101D36]">3. Revisa y califica cada pregunta</p>
        {exam.questions.map((q) => (
          <section key={q.n} className="rounded-2xl bg-white p-4 shadow-sm" data-testid={`paper-q-${q.n}`}>
            <p className="text-[15px] font-semibold text-[#101D36]"><span className="mr-1 font-extrabold">{q.n}.</span>{q.text}</p>
            <p className="mt-1 text-xs text-slate-500">Puntos clave: {q.rubric.join(' · ')} <span className="text-[#9A7A2F]">(Manual: {q.manual})</span></p>
            <textarea value={texts[q.n] || ''} onChange={(e) => setTexts((t) => ({ ...t, [q.n]: e.target.value }))} rows={2} placeholder="Lo que escribió (opcional)" className="mt-2 w-full rounded-xl border border-slate-300 p-2 text-[14px]" />
            {reasons[q.n] && <p className="text-xs text-slate-600">IA: {reasons[q.n]}</p>}
            <div className="mt-2 grid grid-cols-3 gap-1.5" role="radiogroup" aria-label={`Calificación pregunta ${q.n}`}>
              {[[2, 'Completa'], [1, 'Parcial'], [0, 'No']].map(([v, label]) => (
                <button type="button" role="radio" aria-checked={scores[q.n] === v} key={v} onClick={() => setScores((s) => ({ ...s, [q.n]: v }))} className={`min-h-11 rounded-xl border-2 text-sm font-semibold ${scores[q.n] === v ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#E8E5DE] text-slate-700'}`}>{v} · {label}</button>
              ))}
            </div>
          </section>
        ))}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Nota para la persona (opcional)" className="w-full rounded-xl border border-slate-300 bg-white p-3 text-[15px]" />
      </main>
      <div className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-[#E8E5DE] bg-white/95 px-4 py-3 backdrop-blur lg:bottom-0">
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="min-w-0 flex-1 text-sm"><b className="text-lg text-[#101D36]">{pct}%</b> · {points}/{2 * total} pts{graded === total && <span className="ml-1"><BandBadge band={bandOf(pct)} /></span>}<span className="block text-xs text-slate-500">Calificadas {graded} de {total}</span></div>
          <button type="button" onClick={save} disabled={saving} className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-emerald-700 px-5 text-[15px] font-bold text-white disabled:opacity-60" data-testid="paper-save">{saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <Save className="h-5 w-5" />}Guardar</button>
        </div>
      </div>
    </div>
  );
}
