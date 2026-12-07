import React, { useEffect, useMemo, useState } from 'react';
import axios from 'axios';
import { CheckCircle2, Database, Loader2, RefreshCw, Search, TriangleAlert, X, XCircle } from 'lucide-react';

import { useAuth } from '../../context/AuthContext';

/* Cada tipo de pregunta de los formularios CAP, pensado para el celular:
 * botones grandes, sin menús escondidos. Los recuadros «del sistema» (derived)
 * muestran datos recuperados; no se escriben. */

const inputClass = 'h-12 w-full rounded-xl border border-[#D9D4C7] bg-white px-3 text-base text-[#101D36] disabled:bg-[#F8F6F0]';
const chip = (on) => `min-h-11 rounded-full border px-4 text-[15px] font-semibold ${on ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#D9D4C7] bg-white text-slate-700'}`;

// Cachés por sesión para las listas que no cambian mientras se llena.
const cache = new Map();
function useOptions(url) {
  const { API, getAuthHeaders } = useAuth();
  const [items, setItems] = useState(cache.get(url) || null);
  useEffect(() => {
    if (!url || cache.has(url)) { setItems(cache.get(url) || null); return; }
    axios.get(`${API}${url}`, getAuthHeaders()).then((response) => { cache.set(url, response.data.items || []); setItems(response.data.items || []); }).catch(() => setItems([]));
  }, [API, getAuthHeaders, url]);
  return items;
}

// ------------------------------------------------------------------ personas
function PersonSearch({ onPick, exclude = [], disabled }) {
  const { API, getAuthHeaders } = useAuth();
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return undefined; }
    setBusy(true);
    const timer = setTimeout(() => {
      axios.get(`${API}/api/cap-forms/options/persons`, { ...getAuthHeaders(), params: { q: q.trim() } })
        .then((response) => setResults(response.data.items || [])).catch(() => setResults([])).finally(() => setBusy(false));
    }, 300);
    return () => clearTimeout(timer);
  }, [API, getAuthHeaders, q]);
  if (disabled) return null;
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Buscar en Persona 360…" className={`${inputClass} pl-9`} />
      {busy && <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-slate-400" />}
      {results.length > 0 && (
        <ul className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-[#E8E5DE] bg-white shadow-lg">
          {results.filter((item) => !exclude.includes(item.person_id)).map((item) => (
            <li key={item.person_id}><button type="button" onClick={() => { onPick(item); setQ(''); setResults([]); }} className="block min-h-11 w-full px-3 py-2 text-left text-[15px] hover:bg-[#FBF6EA]">{item.name} <span className="text-xs text-slate-400">{item.person_number}</span></button></li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PersonField({ value, onChange, names, setName, disabled }) {
  if (value) {
    return (
      <div className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-[#D9D4C7] bg-[#FBFAF7] px-3">
        <span className="text-base font-semibold text-[#101D36]">{names[value] || 'Persona seleccionada'}</span>
        {!disabled && <button type="button" onClick={() => onChange(null)} className="h-10 w-10 rounded-full text-slate-500" aria-label="Quitar"><X className="mx-auto h-5 w-5" /></button>}
      </div>
    );
  }
  return <PersonSearch disabled={disabled} onPick={(item) => { setName(item.person_id, item.name); onChange(item.person_id); }} />;
}

function PeopleField({ value = [], onChange, names, setName, disabled }) {
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {value.map((id) => (
            <span key={id} className="inline-flex min-h-10 items-center gap-1 rounded-full bg-[#F3EFE4] pl-3 pr-1 text-[15px] text-[#5C4A1E]">
              {names[id] || 'Persona'}
              {!disabled && <button type="button" onClick={() => onChange(value.filter((item) => item !== id))} className="h-8 w-8 rounded-full" aria-label="Quitar"><X className="mx-auto h-4 w-4" /></button>}
            </span>
          ))}
        </div>
      )}
      <PersonSearch disabled={disabled} exclude={value} onPick={(item) => { setName(item.person_id, item.name); onChange([...value, item.person_id]); }} />
    </div>
  );
}

// ------------------------------------------------------------------ células, puertas y referencias
function SelectFromOptions({ url, value, onChange, disabled, toOption, placeholder }) {
  const items = useOptions(url);
  if (!items) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  if (!items.length) return <p className="text-sm text-slate-500">No hay opciones disponibles.</p>;
  return (
    <select value={value || ''} onChange={(event) => onChange(event.target.value || null)} disabled={disabled} className={inputClass}>
      <option value="">{placeholder}</option>
      {items.map((item) => { const option = toOption(item); return <option key={option.value} value={option.value}>{option.label}</option>; })}
    </select>
  );
}

function DoorMulti({ value = [], onChange, disabled }) {
  const doors = useOptions('/api/cap-forms/options/doors');
  if (!doors) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  return (
    <div className="flex flex-wrap gap-2">
      {doors.map((door) => {
        const on = value.includes(door.door_key);
        return <button type="button" key={door.door_key} disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? value.filter((item) => item !== door.door_key) : [...value, door.door_key])} className={chip(on)}>{door.number}. {door.name}</button>;
      })}
    </div>
  );
}

// ------------------------------------------------------------------ asistencia (B-02)
const ATT = [['present', 'Presente'], ['absent', 'Ausente'], ['excused', 'Justificado']];
function AttendanceField({ value, onChange, answers, disabled }) {
  const { API, getAuthHeaders } = useAuth();
  const cellId = answers.celula;
  const day = answers.fecha;
  const [roster, setRoster] = useState(null);
  useEffect(() => {
    if (!cellId) { setRoster(null); return; }
    axios.get(`${API}/api/cap-forms/roster`, { ...getAuthHeaders(), params: { cell_id: cellId, day: day || undefined } })
      .then((response) => setRoster(response.data)).catch(() => setRoster({ items: [] }));
  }, [API, getAuthHeaders, cellId, day]);
  const entries = value?.entries || {};
  // Si la reunión ya se registró en Sistema Celular, se toma esa asistencia de una vez.
  useEffect(() => {
    if (disabled || !roster?.from_system || Object.keys(entries).length) return;
    const recorded = Object.fromEntries(roster.items.filter((item) => item.recorded).map((item) => [item.person_id, item.recorded]));
    if (Object.keys(recorded).length) onChange({ entries: recorded });
  }, [roster]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!cellId) return <p className="rounded-xl bg-[#F8F6F0] p-3 text-[15px] text-slate-600">Escoge la célula y aparecerá la lista de sus integrantes.</p>;
  if (!roster) return <Loader2 className="h-5 w-5 animate-spin text-slate-400" />;
  if (!roster.items.length) return <p className="rounded-xl bg-amber-50 p-3 text-[15px] text-amber-900">Esta célula no tiene integrantes en el Sistema Celular. Agrégalos allí para pasar lista.</p>;
  const set = (personId, status) => onChange({ entries: { ...entries, [personId]: status } });
  const counts = ATT.map(([key, label]) => [label, Object.values(entries).filter((item) => item === key).length]);
  return (
    <div className="space-y-2">
      {roster.from_system && <p className="flex items-center gap-1.5 text-sm text-emerald-800"><Database className="h-4 w-4" />Tomada de la reunión registrada en Sistema Celular.</p>}
      {!disabled && <button type="button" onClick={() => onChange({ entries: Object.fromEntries(roster.items.map((item) => [item.person_id, 'present'])) })} className="min-h-10 rounded-full border border-[#D9D4C7] px-4 text-sm font-semibold text-slate-700">Marcar a todos presentes</button>}
      <ul className="divide-y divide-[#EEECE6] rounded-xl border border-[#E8E5DE] bg-white">
        {roster.items.map((person) => (
          <li key={person.person_id} className="p-2.5">
            <p className="text-[15px] font-semibold text-[#101D36]">{person.name}</p>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {ATT.map(([key, label]) => (
                <button type="button" key={key} disabled={disabled} aria-pressed={entries[person.person_id] === key} onClick={() => set(person.person_id, key)}
                  className={`min-h-11 rounded-lg border text-sm font-semibold ${entries[person.person_id] === key ? (key === 'present' ? 'border-emerald-700 bg-emerald-700 text-white' : key === 'absent' ? 'border-rose-700 bg-rose-700 text-white' : 'border-amber-600 bg-amber-500 text-white') : 'border-[#D9D4C7] bg-white text-slate-700'}`}>{label}</button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <p className="text-sm text-slate-700">{counts.map(([label, count]) => `${label}: ${count}`).join(' · ')} · Sin marcar: {roster.items.length - Object.keys(entries).length}</p>
    </div>
  );
}

// ------------------------------------------------------------------ matriz C-001
const BAND = { verde: ['#0aac23', 'Verde'], azul: ['#2a78d6', 'Azul'], amarillo: ['#fbb315', 'Amarillo'], rojo: ['#dc3c3d', 'Rojo'] };
export function matrixScore(matrix, value = {}) {
  let total = 0; let missing = 0;
  matrix.forEach((area) => area.questions.forEach((q) => { const v = value[q.k]; if ([0, 1, 2].includes(v)) total += (q.w * v) / 2; else missing += 1; }));
  const score = Math.round(total);
  const band = score >= 96 ? 'verde' : score >= 80 ? 'azul' : score >= 65 ? 'amarillo' : 'rojo';
  return { score, band, missing };
}
function MatrixField({ matrix, value = {}, onChange, disabled }) {
  const result = matrixScore(matrix, value);
  const [color, label] = BAND[result.band];
  return (
    <div className="space-y-3">
      {matrix.map((area) => (
        <div key={area.area} className="rounded-xl border border-[#E8E5DE] bg-white p-3">
          <p className="text-[15px] font-bold text-[#101D36]">{area.area} <span className="font-normal text-slate-500">({area.points} puntos)</span></p>
          {area.questions.map((q) => (
            <div key={q.k} className="mt-2">
              <p className="text-[15px] text-slate-800">{q.q}</p>
              <div className="mt-1 grid grid-cols-4 gap-1.5">
                {[[0, 'No cumple'], [1, 'Parcial'], [2, 'Cumple'], ['NV', 'No verificado']].map(([option, text]) => (
                  <button type="button" key={option} disabled={disabled} aria-pressed={value[q.k] === option} onClick={() => onChange({ ...value, [q.k]: option })}
                    className={`min-h-11 rounded-lg border px-1 text-xs font-semibold leading-tight ${value[q.k] === option ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#D9D4C7] bg-white text-slate-700'}`}>{text}</button>
                ))}
              </div>
            </div>
          ))}
        </div>
      ))}
      <div className="flex items-center justify-between rounded-xl bg-[#101D36] p-3 text-white" data-testid="cap-matrix-score">
        <span className="text-sm">Puntaje calculado</span>
        <span className="flex items-center gap-2 text-xl font-bold"><span className="h-4 w-4 rounded-full" style={{ background: color }} aria-hidden="true" />{result.score} · {label}</span>
      </div>
      {result.missing > 0 && <p className="text-sm text-amber-800">{result.missing} preguntas sin verificar: la nota no es definitiva.</p>}
    </div>
  );
}

function ScaleField({ criteria, value = {}, onChange, disabled }) {
  return (
    <div className="space-y-2">
      {criteria.map((criterion) => (
        <div key={criterion} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E8E5DE] bg-white p-2.5">
          <span className="text-[15px] font-semibold text-[#101D36]">{criterion}</span>
          <div className="flex gap-1.5">{[1, 2, 3, 4].map((n) => <button type="button" key={n} disabled={disabled} aria-pressed={value[criterion] === n} onClick={() => onChange({ ...value, [criterion]: n })} className={`h-11 w-11 rounded-lg border text-base font-bold ${value[criterion] === n ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#D9D4C7] bg-white text-slate-700'}`}>{n}</button>)}</div>
        </div>
      ))}
      <p className="text-xs text-slate-500">1 = necesita mucho apoyo · 4 = muy desarrollado (escala de desarrollo, no mide espiritualidad).</p>
    </div>
  );
}

// ------------------------------------------------------------------ datos del sistema
export function DerivedBox({ label, result, loading, onRefresh }) {
  return (
    <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-3" data-testid="cap-derived">
      <div className="flex items-start justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[15px] font-semibold text-sky-900"><Database className="h-4 w-4 shrink-0" />{label}</p>
        {onRefresh && <button type="button" onClick={onRefresh} className="h-9 w-9 shrink-0 rounded-full text-sky-800" aria-label="Actualizar datos"><RefreshCw className={`mx-auto h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button>}
      </div>
      {!result && loading && <Loader2 className="mt-2 h-5 w-5 animate-spin text-sky-700" />}
      {result?.note && <p className="mt-1 text-sm text-slate-600">{result.note}</p>}
      {result?.rows?.length > 0 && (
        <dl className="mt-2 divide-y divide-sky-100">
          {result.rows.map(([key, value]) => <div key={key} className="flex flex-wrap justify-between gap-x-3 py-1.5 text-[15px]"><dt className="text-slate-600">{key}</dt><dd className="font-semibold text-[#101D36]">{String(value)}</dd></div>)}
        </dl>
      )}
      <p className="mt-1 text-xs text-sky-800/80">Viene del sistema; no hace falta escribirlo.</p>
    </div>
  );
}

// ------------------------------------------------------------------ campo genérico
export function FieldInput({ field, value, onChange, answers, names, setName, matrix, disabled }) {
  switch (field.t) {
    case 'text': return <input value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} className={inputClass} />;
    case 'textarea': return <textarea value={value || ''} onChange={(e) => onChange(e.target.value)} disabled={disabled} rows={3} className="w-full rounded-xl border border-[#D9D4C7] bg-white p-3 text-base text-[#101D36] disabled:bg-[#F8F6F0]" />;
    case 'date': return <input type="date" value={value || ''} onChange={(e) => onChange(e.target.value || null)} disabled={disabled} className={inputClass} />;
    case 'time': return <input type="time" value={value || ''} onChange={(e) => onChange(e.target.value || null)} disabled={disabled} className={inputClass} />;
    case 'number': return <input type="number" inputMode="decimal" value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? null : Number(e.target.value))} disabled={disabled} className={inputClass} />;
    case 'select': return <div className="flex flex-wrap gap-2">{field.opts.map((opt) => <button type="button" key={opt} disabled={disabled} aria-pressed={value === opt} onClick={() => onChange(value === opt ? null : opt)} className={chip(value === opt)}>{opt}</button>)}</div>;
    case 'multiselect': { const list = value || []; return <div className="flex flex-wrap gap-2">{field.opts.map((opt) => { const on = list.includes(opt); return <button type="button" key={opt} disabled={disabled} aria-pressed={on} onClick={() => onChange(on ? list.filter((i) => i !== opt) : [...list, opt])} className={chip(on)}>{opt}</button>; })}</div>; }
    case 'yesno': return <div className="grid grid-cols-2 gap-2">{[[true, 'Sí', CheckCircle2], [false, 'No', XCircle]].map(([opt, text, Icon]) => <button type="button" key={text} disabled={disabled} aria-pressed={value === opt} onClick={() => onChange(opt)} className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border text-base font-semibold ${value === opt ? 'border-[#101D36] bg-[#101D36] text-white' : 'border-[#D9D4C7] bg-white text-slate-700'}`}><Icon className="h-5 w-5" />{text}</button>)}</div>;
    case 'person': return <PersonField value={value} onChange={onChange} names={names} setName={setName} disabled={disabled} />;
    case 'people': return <PeopleField value={value} onChange={onChange} names={names} setName={setName} disabled={disabled} />;
    case 'cell': return <SelectFromOptions url="/api/cap-forms/options/cells" value={value} onChange={onChange} disabled={disabled} placeholder="Escoge la célula…" toOption={(c) => ({ value: c.cell_id, label: `${c.name} (${c.code})` })} />;
    case 'door': return <SelectFromOptions url="/api/cap-forms/options/doors" value={value} onChange={onChange} disabled={disabled} placeholder="Escoge la puerta…" toOption={(d) => ({ value: d.door_key, label: `Puerta ${d.number} · ${d.name}` })} />;
    case 'door_multi': return <DoorMulti value={value} onChange={onChange} disabled={disabled} />;
    case 'submission_ref': return <SelectFromOptions url={`/api/cap-forms/options/submissions?codes=${field.codes.join(',')}`} value={value} onChange={onChange} disabled={disabled} placeholder="Escoge el envío…" toOption={(o) => o} />;
    case 'finding_ref': return <SelectFromOptions url="/api/cap-forms/options/findings" value={value} onChange={onChange} disabled={disabled} placeholder="Escoge el hallazgo…" toOption={(o) => o} />;
    case 'period': return (
      <div className="grid grid-cols-2 gap-2">
        <label className="text-sm text-slate-600">Desde<input type="date" value={value?.start || ''} onChange={(e) => onChange({ ...(value || {}), start: e.target.value || null })} disabled={disabled} className={inputClass} /></label>
        <label className="text-sm text-slate-600">Hasta<input type="date" value={value?.end || ''} onChange={(e) => onChange({ ...(value || {}), end: e.target.value || null })} disabled={disabled} className={inputClass} /></label>
      </div>
    );
    case 'findings': return <FindingsField value={value} onChange={onChange} disabled={disabled} />;
    case 'attendance': return <AttendanceField value={value} onChange={onChange} answers={answers} disabled={disabled} />;
    case 'matrix': return <MatrixField matrix={matrix} value={value || {}} onChange={onChange} disabled={disabled} />;
    case 'scale': return <ScaleField criteria={field.criteria} value={value || {}} onChange={onChange} disabled={disabled} />;
    default: return <p className="flex items-center gap-1 text-sm text-slate-500"><TriangleAlert className="h-4 w-4" />Tipo de pregunta no disponible</p>;
  }
}

function FindingsField({ value = [], onChange, disabled }) {
  const text = useMemo(() => (value || []).join('\n'), [value]);
  const [draft, setDraft] = useState(text);
  useEffect(() => setDraft(text), [text]);
  return (
    <div>
      <textarea value={draft} disabled={disabled} rows={5} onChange={(e) => { setDraft(e.target.value); onChange(e.target.value.split('\n').map((line) => line.trim()).filter(Boolean)); }}
        placeholder={'Un hallazgo por renglón, por ejemplo:\nCélulas nuevas sin visita del supervisor\nB-02 incompletos en la red de jóvenes'} className="w-full rounded-xl border border-[#D9D4C7] bg-white p-3 text-base disabled:bg-[#F8F6F0]" />
      <p className="text-xs text-slate-500">{(value || []).length} hallazgos. Cada uno se podrá escoger en un D-02.</p>
    </div>
  );
}
