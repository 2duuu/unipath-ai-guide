/** The forms for an application and for a date. What was typed stays until the server has saved it. */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useCopy } from '@/i18n';
import { addApplication, addDate, changeDate, type Failure } from '@/lib/applications';
import { ownZone } from '@/lib/deadlines';
import type { Application, ApplicationDate } from '@/services/applications';

export const NAME_LENGTH = 200;
export const NOTE_LENGTH = 1000;

/** The server refuses control characters, which pasted text can have. */
export const clean = (text: string) => text.replace(/[^\P{Cc}\n]/gu, ' ').trim();

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

export function Field({ label, hint, error, children }: {
  label: ReactNode;
  hint?: string;
  error?: string;
  children: (props: { id: string; 'aria-invalid': boolean; 'aria-describedby': string | undefined }) => ReactNode;
}) {
  const id = useId();
  const described = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ');
  return (
    <div className="applications-field">
      <label htmlFor={id}>{label}</label>
      {hint && <p id={`${id}-hint`} className="applications-small">{hint}</p>}
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': described || undefined })}
      {error && <p id={`${id}-error`} className="applications-error">{error}</p>}
    </div>
  );
}

export function Form({ title, level: Heading = 'h2', failures, check, send, onSaved, onCancel, children }: {
  title: string;
  level?: 'h2' | 'h3';
  /** Texts that say more than the usual ones. */
  failures?: Partial<Record<Failure, string>>;
  /** Finds errors and shows them. Whether there are none. */
  check: () => boolean;
  send: () => Promise<Failure | null>;
  onSaved: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  const copy = useCopy();
  const t = copy.applications;
  const ref = useRef<HTMLFormElement>(null);
  const isSending = useRef(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  /** Counts the refused attempts, so that focus moves to the first error each time. */
  const [refused, setRefused] = useState(0);
  const titleId = useId();

  useEffect(() => ref.current?.querySelector<Control>('input, select')?.focus(), []);
  useEffect(() => {
    if (refused) ref.current?.querySelector<Control>('[aria-invalid=true]')?.focus();
  }, [refused]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSending.current) return;
    setFailure(null);
    if (!check()) return setRefused(refused + 1);
    isSending.current = true;
    setBusy(true);
    const failed = await send();
    isSending.current = false;
    setBusy(false);
    if (failed) setFailure(failed);
    else onSaved();
  };

  return (
    <form ref={ref} className="applications-form" aria-labelledby={titleId} noValidate onSubmit={(event) => void submit(event)}>
      <Heading id={titleId}>{title}</Heading>
      {children}
      {failure && <p role="alert" className="applications-alert">{failures?.[failure] ?? t.failures[failure]}</p>}
      <div className="applications-actions">
        <button type="submit" className="applications-button primary" aria-disabled={busy}>{busy ? t.form.saving : t.form.save}</button>
        <button type="button" className="applications-button" onClick={onCancel}>{copy.common.cancel}</button>
      </div>
    </form>
  );
}

/** Whether the server takes this date. */
export const isDate = (date: string) => date >= '2000-01-01' && date <= '2100-12-31';

export interface Closing {
  onSaved: () => void;
  onCancel: () => void;
}

export function ApplicationForm(closing: Closing) {
  const { form } = useCopy().applications;
  const [values, setValues] = useState({ program: '', university: '' });
  const [wrong, setWrong] = useState({ program: false, university: false });
  const names = ['program', 'university'] as const;

  const check = () => {
    const found = { program: !clean(values.program), university: !clean(values.university) };
    setWrong(found);
    return !found.program && !found.university;
  };
  const send = () => addApplication({ program_name: clean(values.program), university_name: clean(values.university) });
  return (
    <Form title={form.newApplication} check={check} send={send} {...closing}>
      {names.map((name) => (
        <Field key={name} label={form[name]} error={wrong[name] ? form.errors[name] : undefined}>
          {(props) => (
            <input
              {...props}
              type="text"
              autoComplete="off"
              maxLength={NAME_LENGTH}
              value={values[name]}
              onChange={(event) => setValues({ ...values, [name]: event.target.value })}
            />
          )}
        </Field>
      ))}
    </Form>
  );
}

/** The browser's time zones, with these too if it does not list them. */
function zones(...more: string[]): string[] {
  const { supportedValuesOf } = Intl as { supportedValuesOf?: (key: 'timeZone') => string[] };
  return [...new Set([...(supportedValuesOf?.('timeZone') ?? []), 'UTC', ...more])].sort();
}

const WITHOUT_ERRORS = { title: false, date: false, time: false, zone: false };
/** What a browser says when it cannot tell the time zone. */
const UNKNOWN_ZONE = 'Etc/Unknown';

/** For a new date, or to change this one. */
export function DateForm({ entry, applications, ...closing }: Closing & { entry: ApplicationDate | null; applications: Application[] }) {
  const copy = useCopy();
  const { form, personal } = copy.applications;
  const [typed, setValues] = useState(() => ({
    application: String(entry?.application_id ?? ''),
    title: entry?.title ?? '',
    date: entry?.date ?? '',
    time: entry?.time ?? '',
    zone: entry?.time_zone ?? (ownZone() === UNKNOWN_ZONE ? '' : ownZone()),
    note: entry?.note ?? '',
  }));
  // Another tab may have deleted the chosen application.
  const isThere = applications.some(({ id }) => String(id) === typed.application);
  const values = { ...typed, application: isThere ? typed.application : '' };
  const [wrong, setWrong] = useState(WITHOUT_ERRORS);
  const [zoneNames] = useState(() => zones(values.zone).filter((name) => name !== UNKNOWN_ZONE));
  const timeRef = useRef<HTMLInputElement>(null);

  const field = (name: keyof typeof values) => ({
    value: values[name],
    onChange: (event: { target: Control }) => setValues({ ...values, [name]: event.target.value }),
  });
  const error = (name: keyof typeof wrong) => (wrong[name] ? form.errors[name] : undefined);
  const check = () => {
    const found = {
      title: !clean(values.title),
      date: !isDate(values.date),
      time: timeRef.current?.validity.badInput ?? false, // only a part of it was typed
      zone: Boolean(values.time) && !values.zone,
    };
    setWrong(found);
    return !Object.values(found).includes(true);
  };
  const send = () => {
    const sent = {
      application_id: values.application ? Number(values.application) : null,
      title: clean(values.title),
      date: values.date,
      time: values.time || null,
      time_zone: values.time ? values.zone : null,
      note: clean(values.note) || null,
    };
    return entry ? changeDate(entry.id, { ...sent, done: entry.done }) : addDate(sent);
  };

  return (
    <Form title={entry ? form.editDate : form.newDate} check={check} send={send} {...closing}>
      <Field label={form.application}>
        {(props) => (
          <select {...props} {...field('application')}>
            <option value="">{personal}</option>
            {applications.map(({ id, program_name: program, university_name: university }) => (
              <option key={id} value={id}>{copy.comparison.program(program, university)}</option>
            ))}
          </select>
        )}
      </Field>
      <Field label={form.title} hint={form.titleHint} error={error('title')}>
        {(props) => <input {...props} {...field('title')} type="text" autoComplete="off" maxLength={NAME_LENGTH} />}
      </Field>
      <div className="applications-when">
        <Field label={form.date} error={error('date')}>
          {(props) => <input {...props} {...field('date')} type="date" />}
        </Field>
        <Field label={form.time} error={error('time')}>
          {(props) => <input {...props} {...field('time')} ref={timeRef} type="time" />}
        </Field>
        {values.time && (
          <Field label={form.zone} error={error('zone')}>
            {(props) => (
              <select {...props} {...field('zone')}>
                {zoneNames.map((name) => <option key={name} value={name}>{name.replace(/_/g, ' ')}</option>)}
              </select>
            )}
          </Field>
        )}
      </div>
      <Field label={form.note}>
        {(props) => <textarea {...props} {...field('note')} rows={3} maxLength={NOTE_LENGTH} />}
      </Field>
    </Form>
  );
}
