/** The AI writes every blank section of a letter from its answers, one after another. Contract: "Writing" in docs/decisions/0041-the-whole-letter-from-the-answers.md */
import { useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/i18n';
import { canBeWritten, isBlankText, type LetterContents } from '@/lib/letter';
import { letterPlace, saveNow, thisVisit, writePart } from '@/lib/training';
import { authHeaders } from '@/services/api';
import { interviewForLetter, LETTER_SECTIONS, type LetterSection, type RephraseFailure } from '@/services/training';

interface State {
  /** What is being written, or null. */
  now: { section: LetterSection; n: number; total: number } | null;
  /** Why it stopped. */
  failure: RephraseFailure | null;
  /** The AI gave nothing good for these. */
  notWritten: LetterSection[];
  /** By the last run, in their order. */
  written: LetterSection[];
  /** The last run wrote everything that it was asked for. */
  isReady: boolean;
}
export type LetterWriting = State & { write: () => Promise<void> };
const IDLE: State = { now: null, failure: null, notWritten: [], written: [], isReady: false };

/** It goes on while the student opens another step. It ends when the letter is closed or being deleted, and does not start again by itself. */
export function useLetterWriting(application: number, letter: LetterContents, isDeleting: boolean): LetterWriting {
  const page = useLanguage();
  const [state, setState] = useState(IDLE);
  const newest = useRef(letter);
  newest.current = letter;
  const isBusy = useRef(false);
  /** Goes up when a run must end. */
  const run = useRef(0);
  useEffect(() => () => {
    run.current += 1;
  }, []);
  useEffect(() => {
    if (!isDeleting) return;
    // A paragraph that came now would bring the letter back.
    run.current += 1;
    isBusy.current = false;
    setState(IDLE);
  }, [isDeleting]);

  const write = async () => {
    if (isBusy.current || isDeleting) return;
    isBusy.current = true;
    const own = run.current;
    const isSameVisit = thisVisit();
    const sections = LETTER_SECTIONS.filter((section) => canBeWritten(newest.current[section]));
    const notWritten: LetterSection[] = [], written: LetterSection[] = [];
    let failure: RephraseFailure | null = null;
    for (const [index, section] of sections.entries()) {
      const { [section]: { answers }, details: { language } } = newest.current;
      if (!canBeWritten(newest.current[section])) continue; // the student wrote it meanwhile
      setState({ ...IDLE, now: { section, n: index + 1, total: sections.length } });
      const { paragraph, fallback_reason: reason } = await interviewForLetter(application, { section, language, ask_in: page, answers, write: true }, authHeaders())
        .catch(() => ({ paragraph: null, fallback_reason: 'provider_unavailable' as const }));
      if (run.current !== own || !isSameVisit()) return;
      if (paragraph) {
        const content = newest.current[section];
        if (!isBlankText(content)) continue; // never over the student's own words
        writePart(letterPlace(application, section), { ...content, text: paragraph, draft: paragraph });
        saveNow();
        written.push(section);
      } else if (!reason || reason === 'invalid_output' || reason === 'no_facts') notWritten.push(section);
      else {
        failure = reason;
        break;
      }
    }
    isBusy.current = false;
    setState({ now: null, failure, notWritten, written, isReady: !failure && !notWritten.length });
  };
  return { ...state, write };
}
