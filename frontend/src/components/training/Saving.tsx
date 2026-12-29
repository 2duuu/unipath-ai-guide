/** How saving goes, and the choice between two versions. Contract: "Saving" in docs/decisions/0028-cv-and-letter-training.md, 0033 and 0034 */
import { Check, LoaderCircle } from 'lucide-react';
import { SignInLink, type From } from '@/components/applications/Account';
import { useCopy, type Copy } from '@/i18n';
import { useApplicationsState } from '@/lib/applications';
import { nameOfProgram } from '@/lib/letter';
import { cvView, emptyContent, isLayout, type CvTexts } from '@/lib/cv';
import { chooseVersion, isRecommendationPart, isUnsaved, letterPlace, partState, problemsOf, retryTraining, type ApplicationPart, type Place, type TrainingState } from '@/lib/training';
import { CV_TEXTS, type CvPart, type LetterDetails, type LetterText, type Teacher } from '@/services/training';

/** Not announced: it changes all the time. A failure is. */
export function SaveState({ part, state }: { part: Place; state: TrainingState }) {
  const { training: t } = useCopy();
  const current = partState(state, part);
  if (!current.isTouched || current.failure || current.conflict) return null;
  const isSaving = isUnsaved(part, current);
  const Icon = isSaving ? LoaderCircle : Check;
  return <p className={`training-saving${isSaving ? '' : ' saved'}`}><Icon aria-hidden="true" />{isSaving ? t.saving : t.saved}</p>;
}

const letterPart = (place: Place) => place.split('/')[1] as ApplicationPart | undefined;

function Version({ part: place, state, copy }: { part: Place; state: TrainingState; copy: Copy }) {
  const other = partState(state, place).conflict?.other;
  const ofLetter = letterPart(place);
  if (ofLetter) {
    const { recommendation: t, cv } = copy.training;
    const namesOf = ({ way, language, ...texts }: Partial<Teacher>) => [way && t.ways[way], language && cv.languageNames[language], ...Object.values(texts)];
    const lines = !other ? [] : isRecommendationPart(ofLetter) ? namesOf(other.content as Partial<Teacher>).map((value) => value ?? '')
      : ofLetter === 'details'
      ? Object.values(other.content as LetterDetails).map((value) => String(value ?? ''))
      : [...(other.content as LetterText).answers.map(({ answer }) => answer), (other.content as LetterText).text];
    const filled = lines.filter((line) => line.trim());
    return filled.length ? <ul>{filled.map((line, index) => <li key={index}>{line}</li>)}</ul> : <p>{copy.training.otherEmpty}</p>;
  }
  const part = place as CvPart;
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
export function SavingProblems({ state, from }: { state: TrainingState; from: From }) {
  const copy = useCopy();
  const { training: t } = copy;
  const nameOf = (place: Place) => {
    const ofLetter = letterPart(place);
    if (ofLetter) return isRecommendationPart(ofLetter) ? t.recommendation.steps[ofLetter] : t.letter.steps[ofLetter];
    return place === 'layout' ? t.cv.layout : t.cv.steps[place as Exclude<CvPart, 'layout'>];
  };
  const { entries } = useApplicationsState();
  const letterFor = (place: Place) => entries?.applications.find(({ id }) => letterPlace(id, 'details').split('/')[0] === place.split('/')[0]);
  const { failures, conflicts } = problemsOf(state);
  const failure = (['signIn', 'notIncluded', 'gone', 'generic'] as const).find((each) => failures.includes(each));
  return (
    <>
      {failure && (
        <div role="alert" className="applications-alert">
          <p>{failure === 'gone' ? t.letter.gone : t.failures[failure]}</p>
          {failure === 'signIn' && <p><SignInLink from={from}>{copy.nav.logIn}</SignInLink></p>}
          {failure === 'generic' && <button type="button" className="applications-button" onClick={retryTraining}>{copy.common.tryAgain}</button>}
        </div>
      )}
      {state.deletionFailure && (
        <p role="alert" className="applications-alert">
          {copy.applications.failures[state.deletionFailure]} {state.deletionFailure === 'signIn' && <SignInLink from={from}>{copy.nav.logIn}</SignInLink>}
        </p>
      )}
      {!state.isDeleting && conflicts.map((part) => (
        <section key={part} className="applications-alert training-conflict" aria-label={nameOf(part)}>
          <h3>{nameOf(part)}</h3>
          {letterFor(part) && <p>{t.letter.for(nameOfProgram(letterFor(part)!))}</p>}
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
