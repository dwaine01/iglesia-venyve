import React, { useState } from 'react';
import { CheckCircle2, Link2, Loader2, Unlink, UserMinus } from 'lucide-react';

import { Button } from '../ui/button';
import { PersonQuickPicker } from './PersonQuickPicker';

const personName = (person) => person.name || [person.nombre, person.apellido].filter(Boolean).join(' ') || 'Persona';
let keySeed = 0;
const nextKey = () => { keySeed += 1; return `entry-${keySeed}`; };

export const rosterToEntries = (roster) => (roster?.entries || []).map((entry) => ({
  key: nextKey(),
  people: entry.people.map((person) => ({ person_id: person.person_id, name: person.name })),
}));

// ETAPA 5C: arma la lista del grupo con personas existentes de Persona 360,
// como individuos o equipos de servicio, y obliga a REVISAR y confirmar antes de guardar.
const SIZE_CHOICES = [6, 8, 10, 12];
const SIZE_MIN = 2;
const SIZE_MAX = 50;

// Casillas: el líder escoge cuántas personas tendrá su grupo y las casillas salen solas.
function SlotGrid({ targetSize, entries, onTargetSize }) {
  const filled = entries.flatMap((entry) => entry.people.map((person) => ({ person, pair: entry.people.length === 2 })));
  const [custom, setCustom] = useState('');
  const applyCustom = () => {
    const value = Number.parseInt(custom, 10);
    if (Number.isFinite(value) && value >= SIZE_MIN && value <= SIZE_MAX) { onTargetSize(value); setCustom(''); }
  };
  return (
    <div className="space-y-3 rounded-lg border border-[#EEECE6] bg-[#FBFAF7] p-3" data-testid="roster-slots">
      <div>
        <p className="text-sm font-semibold text-[#101D36]">¿Cuántas personas tendrá el grupo?</p>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {SIZE_CHOICES.map((size) => (
            <button type="button" key={size} onClick={() => onTargetSize(size)} aria-pressed={targetSize === size}
              className={`h-10 min-w-12 rounded-md border px-3 text-sm font-semibold ${targetSize === size ? 'border-amber-700 bg-amber-700 text-white' : 'border-[#D9CFB4] bg-white text-[#7A5F22]'}`} data-testid={`roster-size-${size}`}>{size}</button>
          ))}
          <input type="number" inputMode="numeric" min={SIZE_MIN} max={SIZE_MAX} value={custom} onChange={(event) => setCustom(event.target.value)} onBlur={applyCustom}
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyCustom(); } }}
            placeholder="Otro" aria-label="Otra cantidad de casillas" className="h-10 w-20 rounded-md border border-[#D9CFB4] bg-white px-2 text-sm" data-testid="roster-size-custom" />
        </div>
      </div>
      {targetSize ? (
        <>
          <p className="text-xs text-slate-600" data-testid="roster-slots-count"><b>{filled.length}</b> de <b>{targetSize}</b> casillas llenas</p>
          <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {Array.from({ length: Math.max(targetSize, filled.length) }, (_, index) => {
              const item = filled[index];
              const over = index >= targetSize;
              return (
                <li key={index} className={`flex min-h-11 items-center gap-2 rounded-md px-2 text-xs ${item ? (over ? 'border border-red-300 bg-red-50 text-red-800' : 'border border-[#D9CFB4] bg-white text-slate-800') : 'border border-dashed border-[#D9CFB4] text-slate-400'}`} data-testid={item ? 'roster-slot-filled' : 'roster-slot-empty'}>
                  <span className="font-semibold text-slate-400">{index + 1}</span>
                  <span className="min-w-0 truncate">{item ? personName(item.person) : 'Casilla libre'}</span>
                  {item?.pair && <span className="ml-auto rounded bg-[#F3EBD7] px-1 text-[9px] font-semibold uppercase text-[#7A5F22]">Equipo</span>}
                </li>
              );
            })}
          </ol>
        </>
      ) : <p className="text-xs text-slate-500">Escoge la cantidad y aparecerán las casillas para llenar.</p>}
    </div>
  );
}

export function GroupRosterEditor({ groupId, initialEntries = [], initialTargetSize = null, excludedIds = [], onSave, onCancel, saveLabel = 'Confirmar y guardar' }) {
  const [entries, setEntries] = useState(initialEntries);
  const [targetSize, setTargetSize] = useState(initialTargetSize || null);
  const [notice, setNotice] = useState('');
  const [pairingKey, setPairingKey] = useState(null);
  const [reviewing, setReviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  const inList = new Set(entries.flatMap((entry) => entry.people.map((person) => person.person_id)));
  const individuals = entries.filter((entry) => entry.people.length === 1);
  const pairs = entries.filter((entry) => entry.people.length === 2);
  const people = entries.reduce((total, entry) => total + entry.people.length, 0);
  const overCapacity = Boolean(targetSize) && people > targetSize;

  const addPerson = (person) => {
    if (inList.has(person.person_id) || excludedIds.includes(person.person_id)) return;
    if (targetSize && people >= targetSize) {
      setNotice(`Las ${targetSize} casillas están llenas. Escoge una cantidad mayor para agregar a más personas.`);
      return;
    }
    setNotice('');
    setEntries((current) => [...current, { key: nextKey(), people: [{ person_id: person.person_id, name: personName(person) }] }]);
  };
  const remove = (personId) => setEntries((current) => current.flatMap((entry) => {
    const rest = entry.people.filter((person) => person.person_id !== personId);
    return rest.length ? [{ ...entry, people: rest }] : [];
  }));
  const pairWith = (key, partnerKey) => setEntries((current) => {
    const first = current.find((entry) => entry.key === key);
    const second = current.find((entry) => entry.key === partnerKey);
    if (!first || !second) return current;
    return current.filter((entry) => entry.key !== partnerKey).map((entry) => (entry.key === key ? { ...entry, people: [...first.people, ...second.people] } : entry));
  });
  const split = (key) => setEntries((current) => current.flatMap((entry) => (entry.key === key ? entry.people.map((person) => ({ key: nextKey(), people: [person] })) : [entry])));

  const save = async () => {
    setSaving(true);
    try { await onSave(entries.map((entry) => ({ person_ids: entry.people.map((person) => person.person_id) })), targetSize); } finally { setSaving(false); }
  };

  const summary = <p className="text-sm text-slate-600" data-testid="roster-editor-summary"><b>{people}</b> {people === 1 ? 'persona' : 'personas'} · <b>{pairs.length}</b> {pairs.length === 1 ? 'equipo' : 'equipos'} · <b>{individuals.length}</b> {individuals.length === 1 ? 'individual' : 'individuales'}</p>;

  if (reviewing) {
    return (
      <section className="space-y-3 rounded-xl border border-amber-300 bg-amber-50 p-4" data-testid="roster-review">
        <h3 className="flex items-center gap-2 font-semibold text-amber-900"><CheckCircle2 className="h-4 w-4" />Revisa la lista antes de guardar</h3>
        {summary}
        {targetSize && <p className="text-sm text-slate-600" data-testid="roster-review-slots">Casillas: <b>{people}</b> de <b>{targetSize}</b></p>}
        {overCapacity && <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">La lista tiene más personas que casillas. Vuelve a editar y aumenta las casillas o quita personas.</p>}
        <ol className="space-y-1.5 text-sm">
          {entries.map((entry, index) => <li key={entry.key} className="rounded-lg bg-white px-3 py-2" data-testid="roster-review-entry"><span className="mr-2 text-xs text-slate-400">{index + 1}.</span>{entry.people.length === 2 ? <><span className="mr-1 rounded bg-[#F3EBD7] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#7A5F22]">Equipo</span>{entry.people.map(personName).join(' y ')}</> : personName(entry.people[0])}</li>)}
          {!entries.length && <li className="text-slate-500">La lista está vacía: se retirarán todos los integrantes.</li>}
        </ol>
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-11" onClick={() => setReviewing(false)} disabled={saving} data-testid="roster-review-back">Volver a editar</Button>
          <Button className="h-11 bg-amber-700 text-white hover:bg-amber-800" onClick={save} disabled={saving || overCapacity} data-testid="roster-review-confirm">{saving && <Loader2 className="h-4 w-4 animate-spin" />}{saveLabel}</Button>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3 rounded-xl border border-[#E8E5DE] bg-white p-4 shadow-sm" data-testid="roster-editor">
      <div>
        <h3 className="font-semibold text-[#101D36]">Agregar personas desde Persona 360</h3>
        <div className="mt-2"><PersonQuickPicker groupId={groupId} assign={false} placeholder="Buscar por nombre…" onPicked={addPerson} /></div>
        {notice && <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900" role="status" data-testid="roster-full-notice">{notice}</p>}
      </div>
      <SlotGrid targetSize={targetSize} entries={entries} onTargetSize={(size) => { setTargetSize(size); setNotice(''); }} />
      {summary}
      <ul className="space-y-2">
        {entries.map((entry) => (
          <li key={entry.key} className={`rounded-lg border p-3 ${entry.people.length === 2 ? 'border-[#D9CFB4] bg-[#FBF6EA]' : 'border-[#EEECE6]'}`} data-testid="roster-editor-entry">
            {entry.people.length === 2 && <p className="mb-1 text-[10px] font-semibold uppercase text-[#7A5F22]">Equipo</p>}
            {entry.people.map((person) => (
              <div key={person.person_id} className="flex min-h-10 items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">{personName(person)}</span>
                <button type="button" onClick={() => remove(person.person_id)} className="inline-flex h-9 shrink-0 items-center gap-1 px-2 text-xs text-red-600" aria-label={`Quitar a ${personName(person)}`}><UserMinus className="h-3.5 w-3.5" />Quitar</button>
              </div>
            ))}
            {entry.people.length === 2 && <button type="button" onClick={() => split(entry.key)} className="mt-1 inline-flex h-9 items-center gap-1 text-xs font-semibold text-slate-600"><Unlink className="h-3.5 w-3.5" />Separar equipo</button>}
            {entry.people.length === 1 && individuals.length > 1 && (pairingKey === entry.key ? (
              <div className="mt-2 space-y-1" data-testid="roster-pair-options">
                <p className="text-xs text-slate-500">Formar equipo con:</p>
                {individuals.filter((other) => other.key !== entry.key).map((other) => <button type="button" key={other.key} onClick={() => { pairWith(entry.key, other.key); setPairingKey(null); }} className="block min-h-10 w-full rounded-md border border-[#E8E5DE] px-3 text-left text-sm hover:bg-amber-50">{personName(other.people[0])}</button>)}
                <button type="button" onClick={() => setPairingKey(null)} className="text-xs text-slate-500 underline">Cancelar</button>
              </div>
            ) : <button type="button" onClick={() => setPairingKey(entry.key)} className="mt-1 inline-flex h-9 items-center gap-1 text-xs font-semibold text-[#7A5F22]" data-testid="roster-make-pair"><Link2 className="h-3.5 w-3.5" />Crear equipo</button>)}
          </li>
        ))}
      </ul>
      <div className={`grid gap-2 ${onCancel ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {onCancel && <Button variant="outline" className="h-11" onClick={onCancel}>Cancelar</Button>}
        <Button className="h-11 bg-[#101D36] text-white hover:bg-[#1b2c4f]" onClick={() => setReviewing(true)} data-testid="roster-editor-review">Revisar lista</Button>
      </div>
    </section>
  );
}
