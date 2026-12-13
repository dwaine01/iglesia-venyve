import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronDown, CircleHelp, Loader2, Mic, MicOff, SendHorizontal, Sparkles, ThumbsDown, ThumbsUp, Volume2, VolumeX } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { LiveVoiceAccess, LiveVoiceButton, useLiveVoiceStatus } from '../components/help/LiveVoice';

const ArticleBody = ({ article, compact = false }) => (
  <div className="space-y-2">
    {article.answer && <p className="whitespace-pre-line text-[15px] leading-6 text-slate-800">{article.answer}</p>}
    {!compact && article.steps?.length > 0 && <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-6 text-slate-800">{article.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
    {!compact && article.notes && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{article.notes}</p>}
    {article.link && <Link to={article.link.to} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#101D36] px-4 text-sm font-semibold text-white" data-testid={`help-go-${article.id}`}>{article.link.label}<ArrowRight className="h-4 w-4" /></Link>}
  </div>
);

// ---------------------------------------------------------------- voz (lo trae el teléfono: no cuesta nada aparte)
const Recognition = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window;

/** Texto que se lee en voz alta para una respuesta. */
export function spokenText(data) {
  if (!data) return '';
  if (data.generated?.answer) return [data.generated.answer, ...(data.generated.steps || [])].join('. ');
  if (data.article) return [data.article.title, data.article.answer, ...(data.article.steps || [])].filter(Boolean).join('. ');
  if (data.manual?.length) return `Según el manual, ${data.manual[0].title}. ${data.manual[0].excerpt}`;
  return data.fallback || '';
}

function speak(text, onEnd) {
  if (!canSpeak || !text) { onEnd?.(); return; }
  window.speechSynthesis.cancel();
  const utterance = new window.SpeechSynthesisUtterance(text.slice(0, 1800));
  utterance.lang = 'es-ES';
  const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('es'));
  if (voice) utterance.voice = voice;
  utterance.rate = 1;
  if (onEnd) { utterance.onend = onEnd; utterance.onerror = onEnd; }
  window.speechSynthesis.speak(utterance);
}

const ManualRefs = ({ manual, primary }) => {
  if (!manual?.length) return null;
  return <div className="space-y-2 border-t pt-3">
    <p className="flex items-center gap-1 text-xs font-semibold uppercase text-[#9A7A2F]"><BookOpen className="h-3.5 w-3.5" />{primary ? 'Según el Manual CAP' : 'En el Manual CAP'}</p>
    {primary && <p className="whitespace-pre-line text-[15px] leading-6 text-slate-800">{manual[0].excerpt}{manual[0].excerpt.length >= 600 ? '…' : ''}</p>}
    <div className="space-y-1.5">{manual.map((m) => <Link key={m.id} to={m.link.to} className="flex min-h-11 items-center justify-between gap-2 rounded-xl bg-[#F8F6F0] px-3 text-left text-sm font-medium text-[#101D36]">{m.title}{m.page ? ` · pág. ${m.page}` : ''}<ArrowRight className="h-4 w-4 shrink-0 text-[#9A7A2F]" /></Link>)}</div>
  </div>;
};

const Feedback = ({ questionId }) => {
  const { API, getAuthHeaders } = useAuth();
  const [sent, setSent] = useState(null);
  const send = async (helpful) => {
    setSent(helpful);
    try { await axios.post(`${API}/api/help/questions/${questionId}/feedback`, { helpful }, getAuthHeaders()); } catch { /* opcional */ }
  };
  if (sent !== null) return <p className="text-xs text-slate-500">{sent ? '¡Gracias!' : 'Gracias. Coordinación verá tu pregunta para mejorar esta ayuda.'}</p>;
  return <div className="flex items-center gap-2 text-xs text-slate-500">¿Te sirvió?
    <button type="button" onClick={() => send(true)} className="flex min-h-9 items-center gap-1 rounded-lg border px-2" aria-label="Sí me sirvió"><ThumbsUp className="h-4 w-4" />Sí</button>
    <button type="button" onClick={() => send(false)} className="flex min-h-9 items-center gap-1 rounded-lg border px-2" aria-label="No me sirvió"><ThumbsDown className="h-4 w-4" />No</button>
  </div>;
};

const Answer = ({ item, onOpen }) => {
  const { data } = item;
  return <div className="space-y-3 rounded-2xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="help-answer">
    {data.generated && <div className="space-y-2">
      <p className="flex items-center gap-1 text-xs font-semibold uppercase text-[#9A7A2F]"><Sparkles className="h-3.5 w-3.5" />Respuesta</p>
      <p className="whitespace-pre-line text-[15px] leading-6 text-slate-800">{data.generated.answer}</p>
      {data.generated.steps?.length > 0 && <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-6 text-slate-800">{data.generated.steps.map((step, i) => <li key={i}>{step}</li>)}</ol>}
      {!data.article && data.related?.[0]?.link && <ArticleBody article={{ ...data.related[0], answer: '', steps: [], notes: '' }} compact />}
    </div>}
    {data.article && <div className="space-y-2">
      <h3 className="text-[17px] font-semibold text-[#101D36]">{data.article.title}</h3>
      <ArticleBody article={data.generated ? { ...data.article, answer: '', steps: data.generated.steps?.length ? [] : data.article.steps } : data.article} />
    </div>}
    {data.fallback && <p className="text-[15px] text-slate-700">{data.fallback}</p>}
    <ManualRefs manual={data.manual} primary={!data.generated && !data.article} />
    {canSpeak && spokenText(data) && <button type="button" onClick={() => speak(spokenText(data))} className="inline-flex min-h-10 items-center gap-1 rounded-lg border px-3 text-sm font-semibold text-[#101D36]" data-testid="help-speak"><Volume2 className="h-4 w-4" />Escuchar la respuesta</button>}
    {data.related?.length > 0 && <div className="border-t pt-3">
      <p className="text-xs font-semibold uppercase text-slate-500">{data.article ? 'También te puede servir' : '¿Era alguna de estas?'}</p>
      <div className="mt-2 space-y-1.5">{data.related.map((rel) => <button type="button" key={rel.id} onClick={() => onOpen(rel.id)} className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl bg-[#F8F6F0] px-3 text-left text-sm font-medium text-[#101D36]">{rel.title}<ArrowRight className="h-4 w-4 shrink-0 text-[#9A7A2F]" /></button>)}</div>
    </div>}
    <Feedback questionId={data.question_id} />
  </div>;
};

export default function AyudaPage() {
  const { API, getAuthHeaders } = useAuth();
  const [params] = useSearchParams();
  const fromPath = params.get('desde') || '';
  const [topics, setTopics] = useState(null);
  const [question, setQuestion] = useState(params.get('q') || '');
  const [thread, setThread] = useState([]);
  const [asking, setAsking] = useState(false);
  const [voiceOn, setVoiceOn] = useState(() => { try { return localStorage.getItem('venyve.help.voice') !== 'off'; } catch { return true; } });
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef(null);
  const [talking, setTalking] = useState(false); // modo conversación (manos libres)
  const talkRef = useRef(false);
  const startRef = useRef(null);
  const silentRounds = useRef(0);
  const [voiceNotice, setVoiceNotice] = useState('');
  const live = useLiveVoiceStatus();
  const liveOn = Boolean(live?.configured && live?.allowed && window.RTCPeerConnection);
  const toggleVoice = () => { const next = !voiceOn; setVoiceOn(next); if (!next && canSpeak) window.speechSynthesis.cancel(); try { localStorage.setItem('venyve.help.voice', next ? 'on' : 'off'); } catch { /* sin almacenamiento */ } };
  const [openGroup, setOpenGroup] = useState(null);
  const [unanswered, setUnanswered] = useState([]);
  const bottomRef = useRef(null);

  useEffect(() => {
    axios.get(`${API}/api/help/topics`, getAuthHeaders()).then((res) => {
      setTopics(res.data);
      if (res.data.is_coordinator) axios.get(`${API}/api/help/unanswered`, getAuthHeaders()).then((r) => setUnanswered(r.data.items || [])).catch(() => {});
    }).catch(() => setTopics({ groups: [], suggestions: [] }));
  }, [API, getAuthHeaders]);

  useEffect(() => { if (thread.length) bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [thread.length]);

  const ask = useCallback(async (text) => {
    const value = (text || '').trim();
    if (value.length < 2 || asking) return;
    setAsking(true);
    setQuestion('');
    try {
      const res = await axios.post(`${API}/api/help/ask`, { question: value, context_path: fromPath || null }, getAuthHeaders());
      setThread((current) => [...current, { q: value, data: res.data }]);
      // Modo conversación: contesta en voz alta y vuelve a escuchar solo, como una llamada.
      if (talkRef.current) speak(spokenText(res.data), () => { if (talkRef.current) startRef.current?.(); });
      else if (voiceOn) speak(spokenText(res.data)); // contesta en voz alta
    } catch {
      setThread((current) => [...current, { q: value, data: { question_id: '', fallback: 'No pude buscar ahora. Revisa tu conexión e intenta otra vez.', related: [] } }]);
    } finally { setAsking(false); }
  }, [API, asking, fromPath, getAuthHeaders, voiceOn]);

  // Hablarle: el teléfono escucha y pregunta solo al terminar de hablar.
  const startListening = () => {
    if (!Recognition) return;
    if (canSpeak) window.speechSynthesis.cancel();
    const rec = new Recognition();
    rec.lang = 'es-ES'; rec.interimResults = true; rec.maxAlternatives = 1;
    let finalText = '';
    rec.onresult = (event) => {
      const text = Array.from(event.results).map((r) => r[0].transcript).join(' ');
      setQuestion(text);
      finalText = text; // el iPhone a veces termina sin marcar «final»: se usa lo último que oyó
    };
    let failed = false;
    rec.onend = () => {
      setListening(false);
      if (finalText.trim()) { silentRounds.current = 0; ask(finalText); return; }
      if (failed || !talkRef.current) return;
      // Silencio: vuelve a escuchar unas pocas veces; después se detiene (nunca queda parpadeando).
      silentRounds.current += 1;
      if (silentRounds.current > 3) { stopTalk('No te escuché. Si estás en una llamada, termínala (la llamada ocupa el micrófono) y toca «Conversar en vivo» otra vez.'); return; }
      setTimeout(() => { if (talkRef.current) startListening(); }, 600);
    };
    rec.onerror = (event) => {
      setListening(false);
      const code = event?.error;
      if (code === 'no-speech' || code === 'aborted') return; // lo maneja onend
      failed = true;
      stopTalk(code === 'not-allowed' || code === 'service-not-allowed'
        ? 'El teléfono no dejó usar el micrófono aquí. Revisa el permiso del micrófono para esta app, o dicta con el micrófono del teclado.'
        : code === 'audio-capture'
          ? 'El micrófono está ocupado (por ejemplo, si estás en una llamada). Termina la llamada e intenta otra vez.'
          : 'El micrófono no respondió en este teléfono. Puedes dictar con el micrófono del teclado.');
    };
    recognitionRef.current = rec; setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };
  startRef.current = startListening;
  // Al salir de la página se corta la conversación.
  useEffect(() => () => { talkRef.current = false; recognitionRef.current?.stop?.(); if (canSpeak) window.speechSynthesis.cancel(); }, []);
  const listen = () => { if (listening) { recognitionRef.current?.stop(); return; } startListening(); };
  function stopTalk(message) {
    talkRef.current = false; setTalking(false); silentRounds.current = 0;
    try { recognitionRef.current?.stop(); } catch { /* ya estaba detenido */ }
    if (message) { setVoiceNotice(message); if (canSpeak) speak(message); } else if (canSpeak) window.speechSynthesis.cancel();
  }
  const toggleTalk = () => {
    if (talkRef.current) { stopTalk(); return; }
    setVoiceNotice(''); silentRounds.current = 0;
    talkRef.current = true; setTalking(true);
    speak('Hola, te escucho. ¿Qué quieres saber?', () => { if (talkRef.current) startListening(); });
  };

  const openArticle = async (id) => {
    try {
      const res = await axios.get(`${API}/api/help/articles/${id}`, getAuthHeaders());
      setThread((current) => [...current, { q: res.data.title, data: { question_id: '', article: res.data, related: [] } }]);
    } catch { /* ignorar */ }
  };

  useEffect(() => { const q = params.get('q'); if (q) ask(q); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <div className="min-h-screen bg-[#F8F6F0] pb-40" data-testid="help-page">
    <header className="bg-[#101D36] px-4 pb-6 pt-7 text-white">
      <div className="mx-auto max-w-xl lg:max-w-5xl">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase text-[#D4B871]"><CircleHelp className="h-4 w-4" />Manual de instrucciones</p>
        <h1 className="mt-1 font-['Spectral'] text-3xl font-bold">Cómo usar la plataforma</h1>
        <p className="mt-2 text-sm text-white/70">Escribe tu duda con tus palabras. Te respondo con los pasos para lo que te toca a ti.</p>
      </div>
    </header>

    <main className="mx-auto max-w-xl lg:max-w-5xl space-y-4 px-4 py-4">
      {thread.length === 0 && topics?.suggestions?.length > 0 && <div className="space-y-2" data-testid="help-suggestions">
        <p className="text-sm font-semibold text-[#101D36]">Preguntas frecuentes</p>
        <div className="flex flex-wrap gap-2">{topics.suggestions.map((s) => <button type="button" key={s} onClick={() => ask(s)} className="min-h-10 rounded-full border border-[#C8A951]/60 bg-white px-3 text-left text-sm text-[#101D36]">{s}</button>)}</div>
      </div>}

      {thread.map((item, i) => <div key={i} className="space-y-2">
        <p className="ml-auto w-fit max-w-[85%] rounded-2xl rounded-br-sm bg-[#101D36] px-4 py-2 text-[15px] text-white">{item.q}</p>
        <Answer item={item} onOpen={openArticle} />
      </div>)}
      {asking && <div className="flex justify-center py-4"><Loader2 className="h-6 w-6 animate-spin text-[#9A7A2F]" /></div>}
      <div ref={bottomRef} />

      {topics?.groups?.length > 0 && <section className="space-y-2 pt-2" data-testid="help-topics">
        <h2 className="text-lg font-semibold text-[#101D36]">Todos los temas</h2>
        {topics.groups.map((group) => <div key={group.key} className="overflow-hidden rounded-2xl border border-[#E8E5DE] bg-white">
          <button type="button" onClick={() => setOpenGroup(openGroup === group.key ? null : group.key)} className="flex min-h-12 w-full items-center justify-between px-4 text-left font-semibold text-[#101D36]" aria-expanded={openGroup === group.key}>
            {group.label} <span className="flex items-center gap-2 text-xs font-normal text-slate-500">{group.items.length}<ChevronDown className={`h-4 w-4 transition-transform ${openGroup === group.key ? 'rotate-180' : ''}`} /></span>
          </button>
          {openGroup === group.key && <div className="divide-y border-t">{group.items.map((a) => <button type="button" key={a.id} onClick={() => openArticle(a.id)} className="flex min-h-11 w-full items-center justify-between gap-2 px-4 text-left text-sm text-slate-800">{a.title}<ArrowRight className="h-4 w-4 shrink-0 text-[#9A7A2F]" /></button>)}</div>}
        </div>)}
      </section>}

      {live?.can_manage && <LiveVoiceAccess />}

      {unanswered.length > 0 && <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4" data-testid="help-unanswered">
        <h2 className="font-semibold text-amber-900">Preguntas que no encontraron respuesta</h2>
        <p className="text-xs text-amber-800">Solo coordinación ve esta lista. Úsala para saber qué explicar o agregar.</p>
        <ul className="mt-2 space-y-1.5 text-sm">{unanswered.map((u, i) => <li key={i} className="rounded-lg bg-white px-3 py-2">«{u.question}»<span className="block text-xs text-slate-500">{u.user_name || 'Alguien'}{u.helpful === false ? ' · dijo que no le sirvió' : ''}{u.created_at ? ` · ${new Date(u.created_at).toLocaleDateString('es')}` : ''}</span></li>)}</ul>
      </section>}
    </main>

    <form onSubmit={(e) => { e.preventDefault(); ask(question); }} className="fixed inset-x-0 bottom-[calc(64px+env(safe-area-inset-bottom))] z-30 border-t border-[#E8E5DE] bg-white/95 px-3 py-3 backdrop-blur lg:bottom-0" data-testid="help-ask-form">
      {voiceNotice && <p className="mx-auto mb-2 max-w-xl rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900" role="status" data-testid="help-voice-notice">{voiceNotice}</p>}
      {liveOn && <div className="mx-auto mb-2 max-w-xl"><LiveVoiceButton status={live} onNotice={setVoiceNotice} /></div>}
      {!liveOn && Recognition && canSpeak && <div className="mx-auto mb-2 max-w-xl">
        <button type="button" onClick={toggleTalk} className={`flex min-h-12 w-full items-center justify-center gap-2 rounded-xl font-semibold ${talking ? 'bg-[#b42324] text-white' : 'bg-[#C8A951] text-[#101D36]'}`} data-testid="help-talk">
          {talking ? <><MicOff className="h-5 w-5" />{listening ? 'Te escucho… (toca para terminar)' : 'Hablando… (toca para terminar)'}</> : <><Mic className="h-5 w-5" />Conversar en vivo (manos libres)</>}
        </button>
      </div>}
      <div className="mx-auto flex max-w-xl gap-2">
        <input value={question} onChange={(e) => setQuestion(e.target.value)} placeholder={listening ? "Te escucho…" : "Escribe o toca el micrófono y pregunta"} className="min-h-12 flex-1 rounded-xl border border-slate-300 px-3 text-base outline-none focus:border-[#C8A951]" aria-label="Escribe tu pregunta" data-testid="help-question-input" />
        {canSpeak && <button type="button" onClick={toggleVoice} className="flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-slate-300 text-[#101D36]" aria-label={voiceOn ? 'No leer las respuestas en voz alta' : 'Leer las respuestas en voz alta'} title={voiceOn ? 'Respuestas en voz alta: sí' : 'Respuestas en voz alta: no'} data-testid="help-voice-toggle">{voiceOn ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5" />}</button>}
        {Recognition && <button type="button" onClick={listen} className={`flex min-h-12 min-w-12 items-center justify-center rounded-xl ${listening ? 'animate-pulse bg-[#b42324] text-white' : 'bg-[#101D36] text-white'}`} aria-label={listening ? 'Dejar de escuchar' : 'Preguntar hablando'} data-testid="help-mic">{listening ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}</button>}
        <button type="submit" disabled={asking || question.trim().length < 2} className="flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-[#C8A951] px-3 font-semibold text-[#101D36] disabled:opacity-50" aria-label="Preguntar" data-testid="help-ask-button"><SendHorizontal className="h-5 w-5" /></button>
      </div>
    </form>
  </div>;
}
