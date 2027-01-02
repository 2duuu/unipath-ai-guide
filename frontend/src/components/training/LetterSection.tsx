/** One section of the letter: the answers, and the student's text beside them. Contract: "A section" in docs/decisions/0033-motivation-letter.md */
import { useEffect, useRef, useState } from 'react';
import { LetterInterview } from '@/components/training/LetterInterview';
import { LetterTextField } from '@/components/training/LetterTextField';
import { useCopy, type Language } from '@/i18n';
import { letterPlace, saveNow, writePart } from '@/lib/training';
import type { LetterSection as Section, LetterText } from '@/services/training';

/** Give it the section as its key. */
export function LetterSection({ application, section, content, language, hasAi, pending }: {
  application: number;
  section: Section;
  content: LetterText;
  /** Of the letter. */
  language: Language;
  hasAi: boolean;
  pending: { current: (() => void) | null };
}) {
  const { letter: t, cv: { rephrase: ai } } = useCopy().training;
  const [used, setUsed] = useState<{ before: LetterText; after: string } | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const undoRef = useRef<HTMLButtonElement>(null);
  const place = letterPlace(application, section);
  const { answers, text } = content;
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
  return (
    <>
      <p>{t.purpose[section]}</p>
      <div className="letter-beside">
        <LetterInterview
          application={application}
          section={section}
          language={language}
          answers={answers}
          hasAi={hasAi}
          pending={pending}
          onAnswers={(next) => {
            write({ answers: next });
            saveNow();
          }}
          onUse={use}
        />
        <LetterTextField
          title={t.text}
          content={content}
          language={language}
          fieldRef={textRef}
          onType={(typed) => {
            setUsed(null);
            write({ text: typed });
          }}
        >
          {canUndo && <button type="button" className="applications-quiet" ref={undoRef} onClick={undo}>{ai.undo}</button>}
        </LetterTextField>
      </div>
    </>
  );
}
