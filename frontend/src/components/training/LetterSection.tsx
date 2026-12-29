/** One section of the letter: the answers, and the student's text beside them. Contract: "A section" in docs/decisions/0033-motivation-letter.md */
import { useEffect, useRef, useState } from 'react';
import { Lightbulb, PenLine, Sparkles } from 'lucide-react';
import { LetterInterview } from '@/components/training/LetterInterview';
import { useCopy, useLanguage, type Language } from '@/i18n';
import { withoutControls } from '@/lib/cv';
import { MAX_TEXT } from '@/lib/letter';
import { countWords, generalSentence, isUnchanged } from '@/lib/letterChecks';
import { letterPlace, saveNow, writePart } from '@/lib/training';
import type { LetterSection as Section, LetterText } from '@/services/training';

function MakeItOwn({ text, language, onShow }: { text: string; language: Language; onShow: (sentence: string) => void }) {
  const { own: t } = useCopy().training.letter;
  const [index, setIndex] = useState(0);
  const general = language === 'en' ? generalSentence(text) : '';
  const ideas = general ? [null, ...t.ideas] : t.ideas;
  const idea = ideas[index % ideas.length];
  return (
    <section className="letter-own" aria-labelledby="letter-own">
      <h4 id="letter-own"><Lightbulb aria-hidden="true" />{t.title}</h4>
      <div aria-live="polite"><p key={index} className="training-idea">{idea ?? t.general(general)}</p></div>
      <div className="training-buttons">
        {idea === null && <button type="button" className="applications-button" onClick={() => onShow(general)}>{t.show}</button>}
        <button type="button" className="applications-quiet" onClick={() => setIndex(index + 1)}>{t.another}</button>
      </div>
    </section>
  );
}

/** Give it the section as its key. */
export function LetterSection({ application, section, content, language, service, pending }: {
  application: number;
  section: Section;
  content: LetterText;
  /** Of the letter. */
  language: Language;
  service: string | null;
  pending: { current: (() => void) | null };
}) {
  const { letter: t, cv: { rephrase: ai } } = useCopy().training;
  const page = useLanguage();
  const [used, setUsed] = useState<{ before: LetterText; after: string } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const place = letterPlace(application, section);
  const { answers, text, draft } = content;
  const canUndo = used !== null && used.after === text && used.before.text.trim() !== '';

  useEffect(() => {
    if (used) (undoRef.current ?? textRef.current)?.focus();
  }, [used]);

  const write = (change: Partial<LetterText>) => writePart(place, { ...content, ...change });
  const use = (paragraph: string) => {
    write({ text: paragraph, draft: paragraph });
    saveNow();
    // After several drafts, the way back still leads to what the student wrote.
    setUsed({ before: used?.after === text ? used.before : content, after: paragraph });
  };
  const undo = () => {
    if (!used) return;
    write({ text: used.before.text, draft: used.before.draft });
    saveNow();
    setUsed(null);
    textRef.current?.focus();
  };
  const show = (sentence: string) => {
    const field = textRef.current;
    const at = text.indexOf(sentence);
    if (!field || at < 0) return;
    field.focus();
    field.setSelectionRange(at, at + sentence.length);
  };

  const isFromAi = draft !== null && text.trim() !== '';
  const isStill = isUnchanged(text, draft);
  const Icon = isStill ? Sparkles : PenLine;
  return (
    <>
      <p>{t.purpose[section]}</p>
      <div className="letter-beside">
        <LetterInterview
          application={application}
          section={section}
          language={language}
          answers={answers}
          service={service}
          pending={pending}
          onAnswers={(next) => {
            write({ answers: next });
            saveNow();
          }}
          onUse={use}
        />
        <section className="letter-text" aria-labelledby="letter-text-title">
          <h3 id="letter-text-title"><label htmlFor="letter-text">{t.text}</label></h3>
          <textarea
            id="letter-text"
            ref={textRef}
            rows={9}
            lang={language === page ? undefined : language}
            maxLength={MAX_TEXT}
            value={text}
            aria-describedby="letter-text-state"
            onChange={(event) => {
              setUsed(null);
              write({ text: withoutControls(event.target.value) });
            }}
          />
          <div id="letter-text-state" className="letter-text-state">
            <p className="applications-small">{t.words(countWords(text))}</p>
            {isFromAi && <p className={isStill ? 'letter-origin still' : 'letter-origin'}><Icon aria-hidden="true" />{isStill ? t.unchanged : t.changed}</p>}
          </div>
          {canUndo && <button type="button" className="applications-quiet" ref={undoRef} onClick={undo}>{ai.undo}</button>}
          {isFromAi && <MakeItOwn text={text} language={language} onShow={show} />}
        </section>
      </div>
    </>
  );
}
