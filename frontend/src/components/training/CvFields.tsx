/** The fields of the contact details and of the sections. Contract: "Page /cv-and-letter-training/cv" in docs/decisions/0028-cv-and-letter-training.md, and 0029 */
import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Field } from '@/components/applications/Forms';
import { Phrasing } from '@/components/training/CvPhrasing';
import { useCopy, type Language } from '@/i18n';
import { FIELDS, MAX_ENTRIES, blankEntry, entriesOf, isBlank, lengthOf, withoutControls } from '@/lib/cv';
import type { Idea } from '@/lib/cvPhrasing';
import { openedAt, tidyPart, writePart, type Opened } from '@/lib/training';
import { LEVELS, type CvSection, type Entry, type TextContent } from '@/services/training';

const EMAIL = /^\S+@\S+\.\S+$/;
const MOVE_UP = 'moveUp';
const focusIn = (box: HTMLElement | null, name: string) => box?.querySelector<HTMLElement>(`[data-focus="${name}"]`)?.focus();
const TIMES = ['start', 'end'];
const AUTOCOMPLETE: Record<string, string> = { name: 'name', email: 'email', phone: 'tel' };

export function ContactFields({ content, opened }: { content: TextContent; opened: Opened }) {
  const { training: { cv: t } } = useCopy();
  const [contact] = entriesOf(content);
  const [isLeft, setIsLeft] = useState(true);
  const email = contact.email.trim();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (opened.focus) focusIn(ref.current, opened.focus);
  }, [opened]);
  return (
    <div className="applications-box" ref={ref}>
      <p>{t.contactHint}</p>
      <p className="applications-small">{t.never}</p>
      <div className="training-contact">
        {(['name', 'email', 'phone'] as const).map((name) => (
          <Field key={name} label={t.contact[name]} error={name === 'email' && isLeft && email && !EMAIL.test(email) ? t.checkEmail : undefined}>
            {(props) => (
              <input
                {...props}
                data-focus={name}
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

function EntryFields({ section, entry, titles, onChange, onShow }: {
  section: CvSection;
  entry: Entry;
  titles: Language;
  onChange: (entry: Entry) => void;
  onShow: (place: Pick<Idea, 'field' | 'start' | 'end'>) => void;
}) {
  const { training: { cv: t } } = useCopy();
  const labels: Record<string, string> = { ...t.when, details: t.details, ...t.fields[section] };
  const field = (name: string) => {
    const common = {
      'data-focus': name,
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
          <p className="applications-small">{section === 'awards' ? t.yearHint : t.whenHint}</p>
          <div className="applications-when">{TIMES.filter((name) => names.includes(name)).map(field)}</div>
        </>
      )}
      {names.includes('details') && field('details')}
      {section !== 'languages' && <Phrasing section={section} entry={entry} titles={titles} onShow={onShow} onRephrase={(details) => onChange({ ...entry, details: withoutControls(details) })} />}
    </>
  );
}

/** The entries of a section, one open at a time. Give it the section as its key. */
export function Entries({ section, content, titles, opened, onOpen, onLost }: {
  section: CvSection;
  content: TextContent;
  titles: Language;
  opened: Opened;
  onOpen: (opened: Opened) => void;
  onLost: () => void;
}) {
  const { training: { cv: t } } = useCopy();
  const saved = entriesOf(content);
  // The first entry is there before anything is typed.
  const entries = saved.length ? saved : [blankEntry(section)];
  // After a removal, another entry can have the same place, and must not inherit what was done in it.
  const [removals, setRemovals] = useState(0);
  const open = Math.min(opened.index, entries.length - 1);
  const ref = useRef<HTMLOListElement>(null);

  useEffect(() => {
    if (opened.focus) focusIn(ref.current, opened.focus);
  }, [opened]);
  useEffect(() => () => tidyPart(section), [section]);

  /** Selects the words that an idea is about. */
  const showIdea = ({ field, start, end }: Pick<Idea, 'field' | 'start' | 'end'>) => {
    const input = ref.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-focus="${field}"]`);
    input?.focus();
    input?.setSelectionRange(start, end);
  };
  const nameOf = (entry: Entry, index: number) => (entry.title ?? entry.language ?? entry.name).trim() || t.entry(index + 1);
  const add = () => {
    writePart(section, [...entries, blankEntry(section)]);
    onOpen({ index: entries.length, focus: FIELDS[section][0] });
  };
  const remove = () => {
    if (!isBlank(entries[open]) && !window.confirm(t.confirmRemove)) return;
    writePart(section, entries.filter((_, index) => index !== open));
    setRemovals(removals + 1);
    onOpen({ index: Math.max(0, open - 1), focus: null });
    onLost();
  };
  const moveUp = () => {
    const next = [...entries];
    [next[open - 1], next[open]] = [next[open], next[open - 1]];
    writePart(section, next);
    onOpen({ index: open - 1, focus: open === 1 ? null : MOVE_UP });
    if (open === 1) onLost(); // the button goes away
  };

  return (
    <>
      <ol className="training-entries" ref={ref}>
        {entries.map((entry, index) => (index === open ? (
          <li key={`${removals}-${index}`} className="training-entry open">
            <h3>{nameOf(entry, index)}</h3>
            <EntryFields
              section={section}
              entry={entry}
              titles={titles}
              onChange={(changed) => writePart(section, entries.map((each, at) => (at === index ? changed : each)))}
              onShow={showIdea}
            />
            {(entries.length > 1 || !isBlank(entry)) && (
              <div className="training-buttons">
                {index > 0 && <button type="button" className="applications-quiet" data-focus={MOVE_UP} onClick={moveUp}>{t.moveUp}</button>}
                <button type="button" className="applications-quiet" onClick={remove}>{t.remove}</button>
              </div>
            )}
          </li>
        ) : (
          <li key={`${removals}-${index}`} className="training-entry">
            <button type="button" aria-expanded="false" onClick={() => onOpen(openedAt(section, saved, index))}>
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
