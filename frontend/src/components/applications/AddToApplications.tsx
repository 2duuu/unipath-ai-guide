/** The button that adds a program of the catalog to "My applications", for students whose package includes it. */
import { useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApplications } from '@/hooks/use-applications';
import { useCopy } from '@/i18n';
import { addApplication, type Failure } from '@/lib/applications';
import { ROUTES } from '@/lib/routes';
import './applications.css';

export function AddToApplications({ programId, program, university }: { programId: number; program: string; university: string }) {
  const copy = useCopy();
  const t = copy.applications;
  const { entries } = useApplications();
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const hasAdded = useRef(false);
  const textId = useId();
  if (!entries?.can_edit) return null;

  if (entries.applications.some(({ program_id }) => program_id === programId)) {
    return (
      <p className="add-application">
        <span id={textId}>{t.add.added}</span>{' '}
        <Link
          to={ROUTES.applications}
          aria-describedby={textId}
          ref={(link) => {
            // The button is gone, so focus moves to what took its place.
            if (link && hasAdded.current) link.focus();
            hasAdded.current = false;
          }}
        >
          {t.title}
        </Link>
      </p>
    );
  }

  const add = async () => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    hasAdded.current = true;
    const failed = await addApplication({ program_id: programId });
    if (failed) hasAdded.current = false;
    setFailure(failed);
    setBusy(false);
  };
  return (
    <div className="add-application">
      <button
        type="button"
        className="compare-button"
        aria-label={t.named(t.add.button, copy.comparison.program(program, university))}
        aria-disabled={busy}
        onClick={() => void add()}
      >
        {t.add.button}
      </button>
      {failure && <p role="alert">{t.failures[failure]}</p>}
    </div>
  );
}
