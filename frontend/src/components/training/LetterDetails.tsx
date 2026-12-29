/** Greeting, closing and the student's details, all optional. Contract: "Greeting and details" in docs/decisions/0033-motivation-letter.md */
import { Field } from '@/components/applications/Forms';
import { useCopy } from '@/i18n';
import { entriesOf, lengthOf, withoutControls } from '@/lib/cv';
import { letterPlace, saveNow, textsOf, writePart, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import type { LetterDetails as Details } from '@/services/training';

const TEXTS = ['greeting', 'closing', 'name', 'email', 'phone', 'program', 'university'] as const;
const AUTOCOMPLETE: Partial<Record<(typeof TEXTS)[number], string>> = { name: 'name', email: 'email', phone: 'tel' };
const CONTACT = ['name', 'email', 'phone'] as const;

export function LetterDetails({ application, content, state }: { application: Application; content: Details; state: TrainingState }) {
  const { letter: t, cv } = useCopy().training;
  const labels = { ...t.fields, ...cv.contact };
  const [contact] = entriesOf(textsOf(state).contact);
  const write = (change: Partial<Details>) => writePart(letterPlace(application.id, 'details'), { ...content, ...change });
  /** Only what is still empty. */
  const fill = (values: Partial<Record<(typeof TEXTS)[number], string>>) => {
    write(Object.fromEntries(Object.entries(values).filter(([key, value]) => value && !content[key as keyof Details])));
    saveNow();
  };
  const hasContact = CONTACT.some((field) => contact[field].trim());
  return (
    <>
      <p>{t.purpose.details}</p>
      <div className="training-buttons letter-fill">
        <button type="button" className="applications-button" onClick={() => fill({ program: application.program_name, university: application.university_name })}>
          {t.fillFromApplication}
        </button>
        {hasContact && (
          <button type="button" className="applications-button" onClick={() => fill(Object.fromEntries(CONTACT.map((field) => [field, contact[field]])))}>
            {t.fillFromCv}
          </button>
        )}
      </div>
      <div className="letter-details">
        {TEXTS.map((name) => (
          <Field key={name} label={labels[name]}>
            {(field) => (
              <input
                {...field}
                type={name === 'email' ? 'email' : name === 'phone' ? 'tel' : 'text'}
                autoComplete={AUTOCOMPLETE[name] ?? 'off'}
                maxLength={lengthOf(name)}
                value={content[name]}
                onChange={(event) => write({ [name]: withoutControls(event.target.value) })}
              />
            )}
          </Field>
        ))}
      </div>
    </>
  );
}
