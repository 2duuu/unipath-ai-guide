/** Help with recommendation letters: the choice of an application, and its request. Contract: "The page" in docs/decisions/0034-recommendation-letter.md */
import { ApplicationChoice } from '@/components/training/ApplicationChoice';
import { RecommendationPreview } from '@/components/training/RecommendationPreview';
import { RecommendationSteps } from '@/components/training/RecommendationSteps';
import { useOpenApplication } from '@/hooks/use-open-application';
import { useCopy } from '@/i18n';
import { nameOfProgram } from '@/lib/letter';
import { isPartWritten, PARTS_OF } from '@/lib/recommendation';
import { ROUTES } from '@/lib/routes';
import { hasSaved, hasUnsaved, recommendationOf, type TrainingState } from '@/lib/training';
import type { Application } from '@/services/applications';
import { RECOMMENDATION_PARTS } from '@/services/training';

export function Recommendations({ state, applications, open, onDeleted }: {
  state: TrainingState;
  applications: Application[];
  /** The application whose request is open. */
  open: number | null;
  onDeleted: () => void;
}) {
  const { letter, recommendation: t } = useCopy().training;
  const hasText = (id: number) => hasUnsaved(state, id, RECOMMENDATION_PARTS);
  const isSaved = (id: number) => hasSaved(state, id, RECOMMENDATION_PARTS);
  const application = useOpenApplication(applications, open, hasText);

  if (application) {
    return (
      <>
        <p className="letter-for">{letter.for(nameOfProgram(application))}</p>
        {state.canEdit || hasText(application.id)
          ? <RecommendationSteps key={application.id} state={state} application={application} applications={applications} onDeleted={onDeleted} />
          : isSaved(application.id) && <RecommendationPreview state={state} application={application} others={[]} onOpen={null} onDeleted={onDeleted} />}
      </>
    );
  }
  return (
    <ApplicationChoice
      canEdit={Boolean(state.canEdit)}
      applications={state.canEdit ? applications : applications.filter(({ id }) => isSaved(id) || hasText(id))}
      texts={t}
      path={ROUTES.recommendation}
      progressOf={(id) => {
        const own = recommendationOf(state, id);
        const written = PARTS_OF[own.teacher.way].map((part) => isPartWritten(own, part));
        return { written, text: t.progress(written.filter(Boolean).length, written.length) };
      }}
    />
  );
}
