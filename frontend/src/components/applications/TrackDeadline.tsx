/**
 * The button that adds a program of the catalog to "My applications" after a confirmation, for students whose package includes it.
 * Contract: docs/decisions/0023-track-deadline.md
 */
import { useId, useRef, useState, type FormEvent, type MutableRefObject } from 'react';
import { Link } from 'react-router-dom';
import { Field, isDate } from '@/components/applications/Forms';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useApplications } from '@/hooks/use-applications';
import { useCopy } from '@/i18n';
import { trackProgram } from '@/lib/applications';
import { deadlineText, suggestedDate } from '@/lib/comparison/programFacts';
import { today } from '@/lib/deadlines';
import { ROUTES } from '@/lib/routes';
import type { KnownDeadline } from '@/types/quiz';
import './applications.css';

interface Program {
  programId: number;
  program: string;
  university: string;
  /** Those of the catalog, if it has any. */
  deadlines?: KnownDeadline[] | null;
}

function Confirmation({ programId, program, university, deadlines, isSending, onDone, onCancel }: Program & {
  /** While it is true, the dialog stays open. */
  isSending: MutableRefObject<boolean>;
  onDone: () => void;
  onCancel: () => void;
}) {
  const copy = useCopy();
  const t = copy.applications;
  const [date, setDate] = useState(() => suggestedDate(deadlines ?? [], today()));
  const [isWrong, setIsWrong] = useState(false);
  const [failure, setFailure] = useState<Awaited<ReturnType<typeof trackProgram>>>(null);
  const [busy, setBusy] = useState(false);
  const listId = useId();
  const dateRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (isSending.current) return;
    setFailure(null);
    // A date of which only a part was typed has no value.
    const wrong = Boolean(dateRef.current?.validity.badInput) || (date !== '' && !isDate(date));
    setIsWrong(wrong);
    if (wrong) return dateRef.current?.focus();
    isSending.current = true;
    setBusy(true);
    const failed = await trackProgram(programId, date ? { title: t.track.dateTitle, date } : null);
    isSending.current = false;
    setBusy(false);
    if (failed) setFailure(failed);
    else onDone();
  };

  return (
    <form className="track-dialog" noValidate onSubmit={(event) => void submit(event)}>
      <DialogHeader>
        <DialogTitle>{t.track.question}</DialogTitle>
        <DialogDescription>{copy.comparison.program(program, university)}</DialogDescription>
      </DialogHeader>
      <p>{t.track.where}</p>
      {deadlines?.length > 0 && (
        <>
          <p id={listId}>{t.track.known}</p>
          <ul className="track-known" aria-labelledby={listId}>
            {deadlines.map((deadline, index) => <li key={index}>{deadlineText(copy, deadline)}</li>)}
          </ul>
        </>
      )}
      <Field label={t.track.date} hint={deadlines?.length > 0 ? copy.comparison.deadlines.check : t.track.noDeadline} error={isWrong ? t.form.errors.date : undefined}>
        {(props) => <input {...props} ref={dateRef} type="date" value={date} onChange={(event) => setDate(event.target.value)} />}
      </Field>
      {failure && <p role="alert" className="applications-alert">{failure === 'dateFailed' ? t.track.dateFailed : t.failures[failure]}</p>}
      <div className="applications-actions">
        <button type="submit" className="applications-button primary" aria-disabled={busy}>{busy ? t.form.saving : t.track.confirm}</button>
        <button type="button" className="applications-button" aria-disabled={busy} onClick={onCancel}>{copy.common.cancel}</button>
      </div>
    </form>
  );
}

export function TrackDeadline(program: Program) {
  const copy = useCopy();
  const t = copy.applications;
  const { entries } = useApplications();
  const [isOpen, setIsOpen] = useState(false);
  const isSending = useRef(false);
  const placeRef = useRef<HTMLDivElement>(null);
  const textId = useId();
  if (!entries?.can_edit) return null;

  const isTracked = entries.applications.some(({ program_id }) => program_id === program.programId);
  const change = (open: boolean) => {
    if (!isSending.current) setIsOpen(open);
  };
  const close = () => change(false);
  return (
    <div className="add-application" ref={placeRef}>
      {isTracked ? (
        <p>
          <span id={textId}>{t.track.added}</span>{' '}
          <Link to={ROUTES.applications} aria-describedby={textId}>{t.title}</Link>
        </p>
      ) : (
        <button
          type="button"
          className="compare-button"
          aria-haspopup="dialog"
          aria-label={t.named(t.track.button, copy.comparison.program(program.program, program.university))}
          onClick={() => setIsOpen(true)}
        >
          {t.track.button}
        </button>
      )}
      <Dialog open={isOpen} onOpenChange={change}>
        <DialogContent
          className="max-h-full overflow-y-auto"
          onCloseAutoFocus={(event) => {
            // To the button, or to the link that took its place.
            event.preventDefault();
            placeRef.current?.querySelector<HTMLElement>('a, button')?.focus();
          }}
        >
          <Confirmation {...program} isSending={isSending} onDone={close} onCancel={close} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
