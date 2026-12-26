/** Tips, questions and points for a section. They never write anything. Contract: docs/decisions/0029-cv-for-high-school-students.md */
import { useRef, useState } from 'react';
import { ChevronDown, CircleCheck, CircleHelp, Eye, Lightbulb } from 'lucide-react';
import { useCopy } from '@/i18n';
import { entriesOf, isWritten } from '@/lib/cv';
import { pointsOf, type Point } from '@/lib/cvPoints';
import type { CvSection, TextContent } from '@/services/training';

/** Give it the section as its key. */
export function Tips({ section, content }: { section: CvSection; content: TextContent }) {
  const { general, cv: t } = useCopy().training;
  const written = isWritten(content);
  const [isOpen, setIsOpen] = useState(!written);
  return (
    <>
      <div className="training-tips">
        <h3>
          <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
            <Lightbulb aria-hidden="true" />{t.tipsTitle}<ChevronDown aria-hidden="true" className="training-tips-arrow" />
          </button>
        </h3>
        {isOpen && (
          <div>
            <ul>{t.tips[section].map((tip) => <li key={tip}>{tip}</li>)}</ul>
            <p className="training-example"><strong>{t.exampleTitle}</strong> <span>{t.examples[section]}</span></p>
            <p className="applications-small">{general}</p>
          </div>
        )}
      </div>
      {(!written || section === 'awards') && <p className="training-forgotten"><strong>{t.forgotten}</strong> {t.easyToForget[section]}</p>}
      {!written && section === 'awards' && <p className="training-forgotten">{t.noAwards}</p>}
    </>
  );
}

export function Question({ section }: { section: Exclude<CvSection, 'languages'> }) {
  const { training: { cv: t } } = useCopy();
  const [index, setIndex] = useState(0);
  const questions = t.questions[section];
  return (
    <div className="training-question">
      <CircleHelp aria-hidden="true" />
      <div>
        <p className="applications-small">{t.question}</p>
        <p className="training-question-text" aria-live="polite"><span key={index}>{questions[index]}</span></p>
        <button type="button" className="applications-quiet" onClick={() => setIndex((index + 1) % questions.length)}>{t.nextQuestion}</button>
        <p className="applications-small">{t.notEvery}</p>
      </div>
    </div>
  );
}

function PointItem({ point, onOpen }: { point: Point; onOpen: (entry: number, field: string) => void }) {
  const { training: { cv: { points: t } } } = useCopy();
  const wasGood = useRef(point.isGood);
  if (!point.isGood) {
    wasGood.current = false;
    return (
      <li>
        <button type="button" onClick={() => onOpen(point.entry, point.field)}>
          <Eye aria-hidden="true" /><span><strong>{t.look}</strong> <span>{point.text}</span></span>
        </button>
      </li>
    );
  }
  return (
    <li className={`good${wasGood.current ? '' : ' drawn'}`}>
      <CircleCheck aria-hidden="true" /><span><strong>{t.good}</strong> <span>{point.text}</span></span>
    </li>
  );
}

/** Give it the section as its key. */
export function Points({ section, content, onOpen }: { section: CvSection; content: TextContent; onOpen: (entry: number, field: string) => void }) {
  const copy = useCopy();
  const { points: t } = copy.training.cv;
  if (!isWritten(content)) return null;
  return (
    <section className="training-points" aria-labelledby="cv-points">
      <h3 id="cv-points">{t.title}</h3>
      <ul>{pointsOf(section, entriesOf(content), copy).map((point) => <PointItem key={point.id} point={point} onOpen={onOpen} />)}</ul>
      <p className="applications-small">{t.ideas}</p>
    </section>
  );
}
