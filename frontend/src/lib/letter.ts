/** The parts of a motivation letter and how it reads. Contract: docs/decisions/0033-motivation-letter.md */
import type { Copy } from '@/i18n';
import { INVISIBLE, unprintable } from '@/lib/cv';
import {
  LETTER_PARTS, LETTER_SECTIONS, type Content, type LetterDetails, type LetterPart, type LetterSection, type LetterText,
} from '@/services/training';

export const MAX_TEXT = 5000;
export const MAX_ANSWER = 500;
export const MAX_ANSWERS = 4;
export const MAX_LIMIT = 20_000;

/** The content of each part, also of those that were never saved. */
export type LetterContents = Record<LetterSection, LetterText> & { details: LetterDetails };

const NO_DETAILS: LetterDetails = {
  language: 'en', greeting: '', closing: '', name: '', email: '', phone: '', program: '', university: '', min: null, max: null, unit: 'words',
};
export const emptyLetterPart = (part: LetterPart): LetterText | LetterDetails =>
  (part === 'details' ? NO_DETAILS : { answers: [], text: '', draft: null });

/** What is sent: only the known fields, in their order. */
export function tidiedLetterPart(part: LetterPart, content: Content): Content {
  if (part === 'details') {
    const details = content as LetterDetails;
    return Object.fromEntries(Object.keys(NO_DETAILS).map((key) => [key, details[key as keyof LetterDetails]])) as unknown as LetterDetails;
  }
  const { answers, text, draft } = content as LetterText;
  return { answers: answers.map(({ about, question, answer }) => ({ about, question, answer })), text, draft };
}

export const isBlankText = ({ text }: LetterText) => !text.trim();
export const writtenParts = (letter: LetterContents): LetterSection[] => LETTER_SECTIONS.filter((section) => !isBlankText(letter[section]));
/** Whether a section has a text or an answer. */
export const isStarted = ({ text, answers }: LetterText) => Boolean(text.trim()) || answers.some(({ answer }) => answer.trim());
/** Whether the questions of a section need no more answers before the AI writes the letter. */
export const isReady = (section: LetterText) => isStarted(section) || section.answers.length >= MAX_ANSWERS;
/** Whether the AI can write a section: it has no text, and something to write from. */
export const canBeWritten = (section: LetterText) => isBlankText(section) && isStarted(section);
/** What another letter can take from this one. "Why this program" is about one program only. */
export const canBeCopied = (letter: LetterContents) => LETTER_SECTIONS.some((section) => section !== 'program' && isStarted(letter[section]));
export const isEmptyLetter = (letter: LetterContents) => !LETTER_SECTIONS.some((section) => isStarted(letter[section]));
export const nameOfProgram = ({ program_name, university_name }: { program_name: string; university_name: string }) => `${program_name}, ${university_name}`;

// --- How it reads ---

export interface LetterView {
  name: string;
  contact: string;
  /** "Application for: ..." in the language of the letter. */
  about: string;
  greeting: string;
  /** With empty lines between them where the student left some. */
  sections: { id: LetterSection; text: string }[];
  closing: string;
  /** Below the closing. */
  signature: string;
}

const read = (text: string) => text.normalize('NFC').replace(INVISIBLE, '').trim();

/** `copy` is the dictionary of the letter's language. */
export function letterView(letter: LetterContents, copy: Copy): LetterView {
  const { details } = letter;
  const name = read(details.name);
  const closing = read(details.closing);
  const about = [details.program, details.university].map(read).filter(Boolean).join(', ');
  return {
    name,
    contact: [details.email, details.phone].map(read).filter(Boolean).join('  |  '),
    about: about && `${copy.training.letter.applicationFor}: ${about}`,
    greeting: read(details.greeting),
    sections: writtenParts(letter).map((id) => ({ id, text: read(letter[id].text) })),
    closing,
    signature: closing && name,
  };
}

export const missingInLetter = ({ name, contact, about, greeting, sections, closing }: LetterView) =>
  unprintable([name, contact, about, greeting, ...sections.map(({ text }) => text), closing].join('\n'));

export const forLetterParts = <T>(make: (part: LetterPart) => T) =>
  Object.fromEntries(LETTER_PARTS.map((part) => [part, make(part)])) as Record<LetterPart, T>;
