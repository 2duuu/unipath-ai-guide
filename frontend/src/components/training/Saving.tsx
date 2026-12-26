/** How saving goes, and the choice between two versions. Contract: "Saving" in docs/decisions/0028-cv-and-letter-training.md */
import { Check, LoaderCircle } from 'lucide-react';
import { SignInLink } from '@/components/applications/Account';
import { useCopy, type Copy } from '@/i18n';
import { cvView, emptyContent, isLayout, type CvTexts } from '@/lib/cv';
import { chooseVersion, isUnsaved, retryTraining, type TrainingState } from '@/lib/training';
import { CV_PARTS, CV_TEXTS, type CvPart } from '@/services/training';

/** Not announced: it changes all the time. A failure is. */
export function SaveState({ part, state }: { part: CvPart; state: TrainingState }) {
  const { training: t } = useCopy();
  const current = state.cv[part];
  if (!current.isTouched || current.failure || current.conflict) return null;
  const isSaving = isUnsaved(part, current);
  const Icon = isSaving ? LoaderCircle : Check;
  return <p className={`training-saving${isSaving ? '' : ' saved'}`}><Icon aria-hidden="true" />{isSaving ? t.saving : t.saved}</p>;
}

function Version({ part, state, copy }: { part: CvPart; state: TrainingState; copy: Copy }) {
  const other = state.cv[part].conflict?.other;
  if (part === 'layout') {
    const content = other?.content ?? emptyContent(part);
    if (!isLayout(content)) return null;
    const { cv: t } = copy.training;
    return (
      <ul>
        <li>{t.order}: {content.order.map((section) => t.steps[section]).join(', ')}</li>
        <li>{t.design}: {t.designs[content.design]}</li>
        <li>{t.color}: {t.colors[content.color]}</li>
      </ul>
    );
  }
  const empty = Object.fromEntries(CV_TEXTS.map((each) => [each, emptyContent(each)])) as CvTexts;
  const { name, contact, sections } = cvView({ ...empty, ...(other && { [part]: other.content }) }, copy);
  const texts = [name, contact, ...sections.flatMap(({ lines }) => lines.map((line) => [line.title, line.aside, line.place, line.details].filter(Boolean).join('\n')))].filter(Boolean);
  if (!texts.length) return <p>{copy.training.otherEmpty}</p>;
  return <ul>{texts.map((text, index) => <li key={index}>{text}</li>)}</ul>;
}

/** What stands in the way of saving, for every part, whichever step is open. */
export function SavingProblems({ state, from }: { state: TrainingState; from: 'training' | 'cv' }) {
  const copy = useCopy();
  const { training: t } = copy;
  const nameOf = (part: CvPart) => (part === 'layout' ? t.cv.layout : t.cv.steps[part]);
  const failures = CV_PARTS.filter((part) => isUnsaved(part, state.cv[part])).map((part) => state.cv[part].failure);
  const failure = (['signIn', 'notIncluded', 'generic'] as const).find((each) => failures.includes(each));
  return (
    <>
      {failure && (
        <div role="alert" className="applications-alert">
          <p>{t.failures[failure]}</p>
          {failure === 'signIn' && <p><SignInLink from={from}>{copy.nav.logIn}</SignInLink></p>}
          {failure === 'generic' && <button type="button" className="applications-button" onClick={retryTraining}>{copy.common.tryAgain}</button>}
        </div>
      )}
      {state.deletionFailure && (
        <p role="alert" className="applications-alert">
          {copy.applications.failures[state.deletionFailure]} {state.deletionFailure === 'signIn' && <SignInLink from={from}>{copy.nav.logIn}</SignInLink>}
        </p>
      )}
      {!state.isDeleting && CV_PARTS.filter((part) => state.cv[part].conflict).map((part) => (
        <section key={part} className="applications-alert training-conflict" aria-label={nameOf(part)}>
          <h3>{nameOf(part)}</h3>
          <p role="alert">{t.conflict}</p>
          <h4>{t.other}</h4>
          <Version part={part} state={state} copy={copy} />
          <div className="training-buttons">
            <button type="button" className="applications-button" onClick={() => chooseVersion(part, 'own')}>{t.keepOwn}</button>
            <button type="button" className="applications-button" onClick={() => chooseVersion(part, 'other')}>{t.useOther}</button>
          </div>
        </section>
      ))}
    </>
  );
}
