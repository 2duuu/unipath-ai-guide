/** A section's text, where it came from, and tips for rephrasing it. Contract: "A section" in docs/decisions/0033-motivation-letter.md, and 0041 */
import { useId, useState, type ReactNode, type RefObject } from 'react';
import { Lightbulb, PenLine, Sparkles } from 'lucide-react';
import { useCopy, useLanguage, type Language } from '@/i18n';
import { withoutControls } from '@/lib/cv';
import { isBlankText, MAX_TEXT } from '@/lib/letter';
import { countWords, generalSentence, isUnchanged } from '@/lib/letterChecks';
import type { LetterText } from '@/services/training';

function MakeItOwn({ text, language, firstIdea, onShow }: {
  text: string;
  language: Language;
  firstIdea: number;
  onShow: (sentence: string) => void;
}) {
  const { own: t } = useCopy().training.letter;
  const id = useId();
  const [index, setIndex] = useState(0);
  const general = language === 'en' ? generalSentence(text) : '';
  const own = [...t.ideas.slice(firstIdea), ...t.ideas.slice(0, firstIdea)];
  const ideas = general ? [null, ...own] : own;
  const idea = ideas[index % ideas.length];
  return (
    <section className="letter-own" aria-labelledby={id}>
      <h4 id={id}><Lightbulb aria-hidden="true" />{t.title}</h4>
      <div aria-live="polite"><p key={index} className="training-idea">{idea ?? t.general(general)}</p></div>
      <div className="training-buttons">
        {idea === null && <button type="button" className="applications-button" onClick={() => onShow(general)}>{t.show}</button>}
        <button type="button" className="applications-quiet" onClick={() => setIndex(index + 1)}>{t.another}</button>
      </div>
    </section>
  );
}

export function LetterTextField({ title, content, language, fieldRef, titleRef, firstIdea = 0, onType, children }: {
  title: string;
  content: LetterText;
  /** Of the letter. */
  language: Language;
  fieldRef: RefObject<HTMLTextAreaElement>;
  titleRef?: RefObject<HTMLHeadingElement>;
  /** The tip to begin with, so that several fields do not all show the same one. */
  firstIdea?: number;
  onType: (text: string) => void;
  /** Between the text and the tips. */
  children?: ReactNode;
}) {
  const { letter: t } = useCopy().training;
  const page = useLanguage();
  const id = useId();
  const { text, draft } = content;
  const hasText = !isBlankText(content);
  const isStill = isUnchanged(text, draft);
  const Icon = isStill ? Sparkles : PenLine;
  const show = (sentence: string) => {
    const field = fieldRef.current;
    const at = text.indexOf(sentence);
    if (!field || at < 0) return;
    field.focus();
    field.setSelectionRange(at, at + sentence.length);
  };
  return (
    <section className="letter-text" aria-labelledby={`${id}-title`}>
      <h3 id={`${id}-title`} ref={titleRef} tabIndex={titleRef && -1}><label htmlFor={id}>{title}</label></h3>
      <textarea
        id={id}
        ref={fieldRef}
        rows={9}
        lang={language === page ? undefined : language}
        maxLength={MAX_TEXT}
        value={text}
        aria-describedby={`${id}-state`}
        onChange={(event) => onType(withoutControls(event.target.value))}
      />
      <div id={`${id}-state`} className="letter-text-state">
        <p className="applications-small">{t.words(countWords(text))}</p>
        {hasText && draft !== null && <p className={isStill ? 'letter-origin still' : 'letter-origin'}><Icon aria-hidden="true" />{isStill ? t.unchanged : t.changed}</p>}
      </div>
      {children}
      {hasText && <MakeItOwn text={text} language={language} firstIdea={firstIdea} onShow={show} />}
    </section>
  );
}
