/** The fields of the contact details and of the sections. Contract: "Page /cv-and-letter-training/cv" in docs/decisions/0028-cv-and-letter-training.md */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { useCopy } from '@/i18n';
import { FIELDS, MAX_ENTRIES, blankEntry, entriesOf, isBlank, lengthOf, withoutControls } from '@/lib/cv';
import { tidyPart, writePart } from '@/lib/training';
import { LEVELS, type Content, type CvSection, type Entry } from '@/services/training';

const EMAIL = /^\S+@\S+\.\S+$/;
const FIRST_FIELD = 'input, select, textarea';
const MOVE_UP = '.training-entry.open .training-buttons button';
const TIMES = ['start', 'end'];
const AUTOCOMPLETE: Record<string, string> = { name: 'name', email: 'email', phone: 'tel' };

export function ContactFields({ content }: { content: Content }) {
  const { training: { cv: t } } = useCopy();
  const [contact] = entriesOf(content);
  const [isLeft, setIsLeft] = useState(true);
  const email = contact.email.trim();
  return (
    <div className="applications-box">
      <p>{t.contactHint}</p>
      <p className="applications-small">{t.never}</p>
      <div className="training-contact">
        {(['name', 'email', 'phone'] as const).map((name) => (
          <Field key={name} label={t.contact[name]} error={name === 'email' && isLeft && email && !EMAIL.test(email) ? t.checkEmail : undefined}>
            {(props) => (
              <input
                {...props}
                type="text"
                inputMode={name === 'email' ? 'email' : name === 'phone' ? 'tel' : undefined}
                autoComplete={AUTOCOMPLETE[name]}
                maxLength={lengthOf(name)}
                value={contact[name]}
                onBlur={() => name === 'email' && setIsLeft(true)}
                onChange={(event) => {
                  if (name === 'email') setIsLeft(false);
                  writePart('contact', { ...contact, [name]: withoutControls(event.target.value) });
                }}
              />
            )}
          </Field>
        ))}
      </div>
    </div>
  );
}

function EntryFields({ section, entry, onChange }: { section: CvSection; entry: Entry; onChange: (entry: Entry) => void }) {
  const { training: { cv: t } } = useCopy();
  const labels: Record<string, string> = { ...t.when, details: t.details, ...t.fields[section] };
  const field = (name: string) => {
    const common = {
      value: entry[name],
      onChange: (event: { target: { value: string } }) => onChange({ ...entry, [name]: withoutControls(event.target.value) }),
    };
    return (
      <Field key={name} label={labels[name]}>
        {(props) => (name === 'level' ? (
          <select {...props} {...common}>
            {LEVELS.map((level) => <option key={level} value={level}>{level === '' ? t.noLevel : level === 'native' ? t.native : level}</option>)}
          </select>
        ) : name === 'details' ? <textarea {...props} {...common} rows={4} maxLength={lengthOf(name)} />
          : <input {...props} {...common} type="text" autoComplete="off" maxLength={lengthOf(name)} />)}
      </Field>
    );
  };
  const names = FIELDS[section];
  return (
    <>
      {names.filter((name) => !TIMES.includes(name) && name !== 'details').map(field)}
      {names.includes('start') && (
        <>
          <p className="applications-small">{t.whenHint}</p>
          <div className="applications-when">{TIMES.map(field)}</div>
        </>
      )}
      {names.includes('details') && field('details')}
    </>
  );
}

/** The entries of a section, one open at a time. Give it the section as its key. */
export function Entries({ section, content, onLost }: { section: CvSection; content: Content; onLost: () => void }) {
  const { training: { cv: t } } = useCopy();
  const saved = entriesOf(content);
  // The first entry is there before anything is typed.
  const entries = saved.length ? saved : [blankEntry(section)];
  const [chosen, setOpen] = useState(0);
  const open = Math.min(chosen, entries.length - 1);
  const ref = useRef<HTMLOListElement>(null);
  const focusNext = useRef<string | null>(null);

  useEffect(() => {
    if (!focusNext.current) return;
    ref.current?.querySelector<HTMLElement>(focusNext.current)?.focus();
    focusNext.current = null;
  });
  useEffect(() => () => tidyPart(section), [section]);

  const nameOf = (entry: Entry, index: number) => (entry.title ?? entry.language ?? entry.name).trim() || t.entry(index + 1);
  const openEntry = (index: number) => {
    // A blank one goes away when it is closed.
    const isDropped = isBlank(entries[open]);
    tidyPart(section);
    focusNext.current = FIRST_FIELD;
    setOpen(isDropped && open < index ? index - 1 : index);
  };
  const add = () => {
    focusNext.current = FIRST_FIELD;
    writePart(section, [...entries, blankEntry(section)]);
    setOpen(entries.length);
  };
  const remove = () => {
    if (!isBlank(entries[open]) && !window.confirm(t.confirmRemove)) return;
    writePart(section, entries.filter((_, index) => index !== open));
    setOpen(Math.max(0, open - 1));
    onLost();
  };
  const moveUp = () => {
    const next = [...entries];
    [next[open - 1], next[open]] = [next[open], next[open - 1]];
    writePart(section, next);
    setOpen(open - 1);
    if (open === 1) onLost(); // the button goes away
    else focusNext.current = MOVE_UP;
  };

  return (
    <>
      <ol className="training-entries" ref={ref}>
        {entries.map((entry, index) => (index === open ? (
          <li key={index} className="training-entry open">
            <h3>{nameOf(entry, index)}</h3>
            <EntryFields section={section} entry={entry} onChange={(changed) => writePart(section, entries.map((each, at) => (at === index ? changed : each)))} />
            {(entries.length > 1 || !isBlank(entry)) && (
              <div className="training-buttons">
                {index > 0 && <button type="button" className="applications-quiet" onClick={moveUp}>{t.moveUp}</button>}
                <button type="button" className="applications-quiet" onClick={remove}>{t.remove}</button>
              </div>
            )}
          </li>
        ) : (
          <li key={index} className="training-entry">
            <button type="button" aria-expanded="false" onClick={() => openEntry(index)}>
              <span>{nameOf(entry, index)}</span>
              <ChevronDown aria-hidden="true" />
            </button>
          </li>
        )))}
      </ol>
      {entries.length < MAX_ENTRIES && (
        <button type="button" className="applications-button" disabled={isBlank(entries[open])} onClick={add}>{t.add}</button>
      )}
    </>
  );
}
