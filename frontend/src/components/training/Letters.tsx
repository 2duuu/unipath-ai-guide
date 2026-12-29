/** The motivation letters: the choice of an application, and its letter. Contract: "The page" in docs/decisions/0033-motivation-letter.md */
import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { LetterPreview } from '@/components/training/LetterPreview';
import { LetterProgress } from '@/components/training/LetterProgress';
import { LetterSteps } from '@/components/training/LetterSteps';
import { useCopy } from '@/i18n';
import { nameOfProgram, writtenParts } from '@/lib/letter';
import { ROUTES } from '@/lib/routes';
import { hasUnsaved, letterOf, letterPlace, partState, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { LETTER_PARTS, LETTER_SECTIONS } from '@/services/training';

/** Whether the account has something of the letter. */
export const isLetterSaved = (state: TrainingState, application: number) =>
  LETTER_PARTS.some((part) => partState(state, letterPlace(application, part)).saved);

export function Letters({ state, applications, open, onDeleted }: {
  state: TrainingState;
  applications: Application[];
  /** The application whose letter is open. */
  open: number | null;
  onDeleted: () => void;
}) {
  const { training: { letter: t, progress }, applications: a } = useCopy();
  const known = useRef<Application | null>(null);
  const found = applications.find(({ id }) => id === open);
  if (found) known.current = found;
  // Deleted in another tab, it stays while there is text to be copied.
  const application = found ?? (open !== null && known.current?.id === open && hasUnsaved(state, open) ? known.current : null);

  if (application) {
    const isWriting = state.canEdit || hasUnsaved(state, application.id);
    return (
      <>
        <p className="letter-for">{t.for(nameOfProgram(application))}</p>
        {isWriting
          ? <LetterSteps key={application.id} state={state} application={application} applications={applications} onDeleted={onDeleted} />
          : isLetterSaved(state, application.id) && (
            <LetterPreview
              state={state}
              application={application}
              letter={letterOf(state, application.id)}
              others={[]}
              onOpen={null}
              onDeleted={onDeleted}
            />
          )}
      </>
    );
  }
  const shown = state.canEdit ? applications : applications.filter(({ id }) => isLetterSaved(state, id) || hasUnsaved(state, id));
  if (!shown.length) {
    return state.canEdit && (
      <div className="applications-box">
        <p>{t.noApplications}</p>
        <p><Link to={ROUTES.applications}>{a.title}</Link></p>
      </div>
    );
  }
  return (
    <>
      <p>{t.choose}</p>
      <ul className="letter-list">
        {shown.map((each) => {
          const written = writtenParts(letterOf(state, each.id));
          return (
            <li key={each.id} className="training-card">
              <LetterProgress written={LETTER_SECTIONS.map((section) => written.includes(section))} />
              <div>
                <h2><Link to={ROUTES.letter} state={{ application: each.id, focusHeading: true }}>{nameOfProgram(each)}</Link></h2>
                <p className="training-card-state">{progress(written.length, LETTER_SECTIONS.length)}</p>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
