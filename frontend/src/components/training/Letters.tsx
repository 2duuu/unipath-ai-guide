/** The motivation letters: the choice of an application, and its letter. Contract: "The page" in docs/decisions/0033-motivation-letter.md */
import { ApplicationChoice } from '@/components/training/ApplicationChoice';
import { LetterPreview } from '@/components/training/LetterPreview';
import { LetterSteps } from '@/components/training/LetterSteps';
import { useOpenApplication } from '@/hooks/use-open-application';
import { useCopy } from '@/i18n';
import { nameOfProgram, writtenParts } from '@/lib/letter';
import { ROUTES } from '@/lib/routes';
import { hasSaved, hasUnsaved, letterOf, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { LETTER_PARTS, LETTER_SECTIONS } from '@/services/training';

export function Letters({ state, applications, open, onDeleted }: {
  state: TrainingState;
  applications: Application[];
  /** The application whose letter is open. */
  open: number | null;
  onDeleted: () => void;
}) {
  const { letter: t, progress } = useCopy().training;
  const hasText = (id: number) => hasUnsaved(state, id, LETTER_PARTS);
  const isSaved = (id: number) => hasSaved(state, id, LETTER_PARTS);
  const application = useOpenApplication(applications, open, hasText);

  if (application) {
    return (
      <>
        <p className="letter-for">{t.for(nameOfProgram(application))}</p>
        {state.canEdit || hasText(application.id)
          ? <LetterSteps key={application.id} state={state} application={application} applications={applications} onDeleted={onDeleted} />
          : isSaved(application.id) && (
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
  return (
    <ApplicationChoice
      canEdit={Boolean(state.canEdit)}
      applications={state.canEdit ? applications : applications.filter(({ id }) => isSaved(id) || hasText(id))}
      texts={t}
      path={ROUTES.letter}
      progressOf={(id) => {
        const written = writtenParts(letterOf(state, id));
        return { written: LETTER_SECTIONS.map((section) => written.includes(section)), text: progress(written.length, LETTER_SECTIONS.length) };
      }}
    />
  );
}
