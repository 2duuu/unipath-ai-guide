/** What to look at again in a letter, by fixed rules. Contract: "Checks without AI" in docs/decisions/0033-motivation-letter.md */
import { TO_FILL } from '@/lib/cvPoints';
import { isBlankText, type LetterContents } from '@/lib/letter';
import { letterPhrases } from '@/i18n/en';
import { LETTER_PARTS, LETTER_SECTIONS, type LetterPart } from '@/services/training';

export interface Finding {
  rule: 'missing' | 'short' | 'long' | 'placeholder' | 'university' | 'general';
  /** Null for the whole letter. */
  part: LetterPart | null;
  /** The words that were found, or "". */
  quote: string;
  /** The words or characters for `short` and `long`, else null. */
  count: number | null;
}

export const countWords = (text: string) => (text.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}'’.@-]*/gu) ?? []).length;

const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase().split(/\s+/).filter(Boolean).join(' ');
/** Whether a text is still what the AI wrote. */
export const isUnchanged = (text: string, draft: string | null) =>
  draft !== null && text.trim() !== '' && text.toLowerCase().split(/\s+/).join(' ').trim() === draft.toLowerCase().split(/\s+/).join(' ').trim();

/** "e.g." and initials do not end a sentence. */
const SENTENCE = /(?:[^.!?…\n]|[.!?…]+(?=[^\s.!?…"”»')\]])|(?<=(?:^|[\s(])(?:\p{L}|e\.g|i\.e|etc|Mr|Mrs|Ms|Dr|Prof|dl|dna|nr|St))\.(?=\s))+(?:[.!?…]+["”»')\]]*)?/gu;
export const sentencesAt = (text: string) => [...text.matchAll(SENTENCE)]
  .map((found) => ({ text: found[0].trim(), start: found.index! + found[0].length - found[0].trimStart().length }))
  .filter((sentence) => /[\p{L}\p{N}]/u.test(sentence.text));
export const sentencesOf = (text: string) => sentencesAt(text).map((sentence) => sentence.text);

/** The first gap that is still to be filled in. */
export const gapIn = (text: string) => TO_FILL.map((pattern) => pattern.exec(text)?.[1]).find(Boolean) ?? '';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PHRASES = letterPhrases.map((phrase) => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(phrase)}(?![\\p{L}\\p{N}])`, 'u'));
/** The first sentence that could be in anyone's letter. */
export const generalSentence = (text: string) =>
  sentencesOf(text).find((sentence) => PHRASES.some((phrase) => phrase.test(plain(sentence)))) ?? '';

/** Of the words that begin with a capital, also without the city: "Academia de Studii Economice din București" is ASEB and ASE. */
const initialsOf = (name: string) => [...new Set([name, name.split(/,|\s(?:din|in|from)\s/u)[0]]
  .map((each) => (each.match(/(?<![\p{L}\p{N}])\p{Lu}/gu) ?? []).join('')))].filter((initials) => initials.length >= 3);

/** The place of a name in a text, with the marks and case of both ignored. */
function findName(text: string, name: string): string {
  const letters = [...text.normalize('NFC')];
  let folded = '';
  const from: number[] = [];
  letters.forEach((letter, index) => {
    const simple = /\s/.test(letter) ? ' ' : letter.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (simple === ' ' && folded.endsWith(' ')) return;
    folded += simple;
    for (let each = 0; each < simple.length; each += 1) from.push(index);
  });
  const found = new RegExp(`(?<![\\p{L}\\p{N}])${escaped(plain(name))}(?![\\p{L}\\p{N}])`, 'u').exec(folded);
  return found ? letters.slice(from[found.index], from[found.index + found[0].length - 1] + 1).join('') : '';
}

/** The name or the initials of another university in a text. */
export function otherUniversity(text: string, own: string, others: string[]): string {
  const ownName = ` ${plain(own)} `;
  for (const other of others) {
    const name = plain(other);
    if (!name || ownName.includes(` ${name} `)) continue;
    const found = findName(text, other);
    if (found) return found;
    const initials = initialsOf(other).find((each) =>
      !initialsOf(own).includes(each) && new RegExp(`(?<![\\p{L}\\p{N}])${each}(?![\\p{L}\\p{N}])`, 'u').test(text));
    if (initials) return initials;
  }
  return '';
}

/** `own` is the university of the letter's application, `others` those of the student's other applications. */
export function checkLetter(letter: LetterContents, own: string, others: string[]): Finding[] {
  const { min, max, unit, language, greeting, closing, name, email, phone, program, university } = letter.details;
  const textOf = (part: LetterPart) =>
    (part === 'details' ? [greeting, closing, name, email, phone, program, university].filter((text) => text.trim()).join('\n') : letter[part].text);
  const findings: Finding[] = [];
  const add = (rule: Finding['rule'], part: Finding['part'], quote = '', count: number | null = null) => findings.push({ rule, part, quote, count });

  for (const section of LETTER_SECTIONS) if (isBlankText(letter[section])) add('missing', section);
  const texts = LETTER_SECTIONS.map((section) => letter[section].text.trim()).filter(Boolean);
  const count = texts.reduce((sum, text) => sum + (unit === 'words' ? countWords(text) : [...text].length), 0);
  if (min !== null && count < min) add('short', null, '', count);
  if (max !== null && count > max) add('long', null, '', count);
  for (const part of LETTER_PARTS) {
    const found = gapIn(textOf(part));
    if (found) add('placeholder', part, found);
  }
  for (const part of LETTER_PARTS) {
    const found = otherUniversity(textOf(part), own, others);
    if (found) add('university', part, found);
  }
  if (language === 'en') {
    for (const section of LETTER_SECTIONS) {
      const found = generalSentence(letter[section].text);
      if (found) add('general', section, found);
    }
  }
  return findings;
}
