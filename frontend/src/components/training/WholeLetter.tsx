/** "Your letter": every section in one place, written by the AI from the answers and rephrased by the student. Contract: docs/decisions/0041-the-whole-letter-from-the-answers.md */
import { useEffect, useRef } from 'react';
import { LetterTextField } from '@/components/training/LetterTextField';
import type { LetterWriting } from '@/hooks/use-letter-writing';
import { useCopy } from '@/i18n';
import { canBeWritten, isBlankText, isReady, type LetterContents } from '@/lib/letter';
import { letterPlace, writePart } from '@/lib/training';
import { LETTER_SECTIONS, type LetterSection } from '@/services/training';

function Part({ application, section, letter, hasAi, shouldFocus }: {
  application: number;
  section: LetterSection;
  letter: LetterContents;
  hasAi: boolean;
  /** The AI has just finished, and this is the first part that it wrote. */
  shouldFocus: boolean;
}) {
  const { letter: t } = useCopy().training;
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const content = letter[section];
  const given = content.answers.filter(({ answer }) => answer.trim());
  useEffect(() => {
    if (shouldFocus && !document.activeElement?.matches('textarea, input, select')) titleRef.current?.focus();
  }, [shouldFocus]);
  return (
    <LetterTextField
      title={t.steps[section]}
      content={content}
      language={letter.details.language}
      fieldRef={fieldRef}
      titleRef={titleRef}
      firstIdea={(LETTER_SECTIONS.indexOf(section) + 2) % t.own.ideas.length}
      onType={(text) => writePart(letterPlace(application, section), { ...content, text })}
    >
      {!hasAi && isBlankText(content) && given.length > 0 && (
        <ul className="letter-given">
          {given.map(({ about, question, answer }) => (
            <li key={about}>
              <p className="applications-small">{question}</p>
              <p className="letter-said">{answer}</p>
            </li>
          ))}
        </ul>
      )}
    </LetterTextField>
  );
}

export function WholeLetter({ application, letter, hasAi, writing, onOpen }: {
  application: number;
  letter: LetterContents;
  /** Whether this student can use the AI. */
  hasAi: boolean;
  writing: LetterWriting;
  onOpen: (section: LetterSection) => void;
}) {
  const { letter: t, cv: { rephrase: ai } } = useCopy().training;
  const { whole } = t;
  const { now, failure, written, isReady: isFinished } = writing;
  const notWritten = writing.notWritten.filter((section) => isBlankText(letter[section]));
  const namesOf = (sections: LetterSection[]) => sections.map((section) => t.steps[section]).join(', ');
  const hasBlank = LETTER_SECTIONS.some((section) => isBlankText(letter[section]));
  const toAnswer = LETTER_SECTIONS.filter((section) => !isReady(letter[section]));
  const hasStopped = failure === 'disabled' || failure === 'budget_exceeded';
  const canWrite = hasAi && !hasStopped && !toAnswer.length && LETTER_SECTIONS.some((section) => canBeWritten(letter[section]));
  // Only when it finishes while this step is open: on the way here, the heading of the step has the focus.
  const wasWorking = useRef(false);
  const hasJustFinished = wasWorking.current && !now;
  useEffect(() => {
    if (now) wasWorking.current = true;
  }, [now]);
  // The pressed button goes away when the AI stops for good.
  const alertRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (hasStopped && document.activeElement === document.body) alertRef.current?.focus();
  }, [hasStopped]);

  return (
    <>
      {!hasAi && hasBlank && <p className="applications-box">{whole.off}</p>}
      {hasAi && hasBlank && toAnswer.length > 0 && (
        <div className="letter-whole">
          <p>{whole.first}</p>
          <p>{whole.toAnswer}</p>
          <div className="training-buttons">
            {toAnswer.map((section) => <button key={section} type="button" className="applications-button" onClick={() => onOpen(section)}>{t.steps[section]}</button>)}
          </div>
        </div>
      )}
      {(canWrite || now) && (
        <div className="letter-whole">
          <p className="applications-small">{whole.notice}</p>
          <p className="applications-small">{t.rules}</p>
          <button type="button" className="applications-button primary" aria-disabled={Boolean(now)} onClick={() => void writing.write()}>{whole.write}</button>
        </div>
      )}
      {failure && <p role="alert" ref={alertRef} tabIndex={-1} className="applications-alert">{ai.failures[failure]}</p>}
      {!failure && notWritten.length > 0 && <p role="alert" className="applications-alert">{whole.notWritten(namesOf(notWritten))}</p>}
      <p role="status" className="applications-status">{now ? whole.writing(t.steps[now.section], now.n, now.total) : isFinished && whole.ready}</p>
      <div className="letter-parts">
        {LETTER_SECTIONS.map((section) => (
          <Part key={section} application={application} section={section} letter={letter} hasAi={hasAi} shouldFocus={hasJustFinished && written[0] === section} />
        ))}
      </div>
    </>
  );
}
