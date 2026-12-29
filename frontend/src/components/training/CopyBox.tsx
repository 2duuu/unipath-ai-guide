/** Starts a letter or a request from that of another application. Contracts: docs/decisions/0033-motivation-letter.md and 0034 */
import { useId, useState } from 'react';
import { SignInLink, type From } from '@/components/applications/Account';
import { useCopy } from '@/i18n';
import { nameOfProgram } from '@/lib/letter';
import type { TrainingFailure } from '@/lib/training';
import type { Application } from '@/services/applications';

export function CopyBox({ texts: t, sources, page, copyFrom, onCopied }: {
  texts: { title: string; which: string; button: string; hint: string };
  /** At least one. */
  sources: Application[];
  page: From;
  copyFrom: (application: number) => Promise<TrainingFailure | null>;
  onCopied: () => void;
}) {
  const copy = useCopy();
  const [from, setFrom] = useState(sources[0].id);
  const [isBusy, setIsBusy] = useState(false);
  const [failure, setFailure] = useState<TrainingFailure | null>(null);
  const id = useId();
  const start = async () => {
    if (isBusy) return;
    setIsBusy(true);
    const failed = await copyFrom(sources.some((each) => each.id === from) ? from : sources[0].id);
    setIsBusy(false);
    setFailure(failed);
    if (!failed) onCopied();
  };
  return (
    <section className="letter-copy" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t.title}</h2>
      <p className="applications-small">{t.hint}</p>
      <div className="letter-copy-choice">
        <div className="applications-field">
          <label htmlFor={id}>{t.which}</label>
          <select id={id} value={from} onChange={(event) => setFrom(Number(event.target.value))}>
            {sources.map((each) => <option key={each.id} value={each.id}>{nameOfProgram(each)}</option>)}
          </select>
        </div>
        <button type="button" className="applications-button" aria-disabled={isBusy} onClick={() => void start()}>{t.button}</button>
      </div>
      {failure && (
        <p role="alert" className="applications-alert">
          {copy.applications.failures[failure]} {failure === 'signIn' && <SignInLink from={page}>{copy.nav.logIn}</SignInLink>}
        </p>
      )}
    </section>
  );
}
