/** The help with a recommendation letter: its parts, how they read, and what to look at again. Contract: docs/decisions/0034-recommendation-letter.md */
import type { Copy } from '@/i18n';
import { INVISIBLE, unprintable } from '@/lib/cv';
import { nameOfProgram } from '@/lib/letter';
import { gapIn, otherUniversity } from '@/lib/letterChecks';
import {
  RECOMMENDATION_PARTS, type Content, type FactSheet, type Recommendation, type RecommendationDraft, type RecommendationPart, type Teacher,
} from '@/services/training';

type Way = Teacher['way'];
type Names = { program_name: string; university_name: string };

const EMPTY: Recommendation = {
  teacher: { way: 'teacher', language: 'ro', name: '', subject: '', know: '' },
  facts: { name: '', email: '', program: '', university: '', needed_by: '', send: '', work: '', achievements: '', plans: '', mention: '' },
  request: { text: '' },
  draft: { language: 'en', name: '', position: '', greeting: '', knows: '', example: '', strengths: '', fit: '', closing: '' },
};
export const emptyRecommendationPart = <P extends RecommendationPart>(part: P): Recommendation[P] => EMPTY[part];
/** What is sent: only the known fields, in their order. */
export function tidiedRecommendationPart(part: RecommendationPart, content: Content): Content {
  const texts = content as unknown as Record<string, string>;
  return Object.fromEntries(Object.keys(EMPTY[part]).map((key) => [key, texts[key]]));
}

/** The four texts of the fact sheet, and those of the draft. */
export const FACT_TEXTS = ['work', 'achievements', 'plans', 'mention'] as const;
export const DRAFT_TEXTS = ['knows', 'example', 'strengths', 'fit'] as const;
export const MAX_FACT = 1000;
export const MAX_DRAFT = 2000;
export const MAX_MESSAGE = 3000;
export const MAX_LINE = 200;

/** What the student fills in for each way. */
export const PARTS_OF: Record<Way, readonly RecommendationPart[]> = { teacher: ['teacher', 'facts', 'request'], draft: ['teacher', 'draft'] };

export const isPartWritten = ({ teacher, facts, request, draft }: Recommendation, part: RecommendationPart) => [{
  teacher: teacher.name, facts: FACT_TEXTS.map((name) => facts[name]).join(''), request: request.text, draft: DRAFT_TEXTS.map((name) => draft[name]).join(''),
}[part]].some((text) => text.trim());
/** Also of the way that is not chosen. */
export const isRequestStarted = (own: Recommendation) => RECOMMENDATION_PARTS.some((part) => isPartWritten(own, part));
/** What another request can take from this one. The message is about one program only. */
export const canBeCopied = (own: Recommendation) => (['teacher', 'facts', 'draft'] as const).some((part) => isPartWritten(own, part));

/** The other request's texts about the teacher and the student, where this one has none. Never what is about the other program. */
export function copiedParts(own: Recommendation, other: Recommendation): Partial<Recommendation> {
  const fill = <T extends object>(mine: T, theirs: T, keys: readonly (keyof T)[]) =>
    ({ ...mine, ...Object.fromEntries(keys.filter((key) => !String(mine[key]).trim()).map((key) => [key, theirs[key]])) });
  const isThere = (part: RecommendationPart) => JSON.stringify(tidiedRecommendationPart(part, other[part])) !== JSON.stringify(EMPTY[part]);
  const { way, language } = other.teacher;
  return {
    ...(isThere('teacher') && { teacher: { ...fill<Teacher>(own.teacher, other.teacher, ['name', 'subject', 'know']), way, language } }),
    ...(isThere('facts') && { facts: fill<FactSheet>(own.facts, other.facts, ['name', 'email', 'work', 'achievements', 'mention']) }),
    ...(isThere('draft') && {
      draft: {
        ...fill<RecommendationDraft>(own.draft, other.draft, ['name', 'position', 'closing', 'knows', 'example', 'strengths']), language: other.draft.language,
      },
    }),
  };
}

/** `copy` is the dictionary of the teacher's language. */
export function readyMessage({ teacher, facts }: Recommendation, application: Names, copy: Copy): string {
  const { gaps, message } = copy.training.recommendation;
  return message({
    teacher: teacher.name.trim() || gaps.teacher,
    program: facts.program.trim() || application.program_name,
    university: facts.university.trim() || application.university_name,
    neededBy: facts.needed_by.trim() || gaps.neededBy,
    name: facts.name.trim() || gaps.name,
  });
}

// --- How it reads ---

const read = (text: string) => text.normalize('NFC').replace(INVISIBLE, '').trim();

export interface SheetView {
  title: string;
  name: string;
  email: string;
  /** Short facts beside their titles. */
  rows: { title: string; text: string }[];
  texts: { title: string; text: string }[];
}
/** The fact sheet. `copy` is the dictionary of the teacher's language. */
export function sheetView({ facts }: Recommendation, copy: Copy): SheetView {
  const { sheet: t } = copy.training.recommendation;
  const hasText = ({ text }: { text: string }) => text;
  return {
    title: t.title,
    name: read(facts.name),
    email: read(facts.email),
    rows: [
      { title: t.for, text: [facts.program, facts.university].map(read).filter(Boolean).join(', ') },
      { title: t.needed_by, text: read(facts.needed_by) },
      { title: t.send, text: read(facts.send) },
    ].filter(hasText),
    texts: FACT_TEXTS.map((name) => ({ title: t[name], text: read(facts[name]) })).filter(hasText),
  };
}

export interface DraftView {
  title: string;
  about: string;
  /** The greeting, the four texts and the closing. */
  paragraphs: string[];
  /** Below the line for the signature: the teacher's name and position. */
  signedBy: string[];
}
/** The draft. `copy` is the dictionary of the letter's language. */
export function draftView({ teacher, draft }: Recommendation, application: Names, copy: Copy): DraftView {
  const { recommendation: t, cards } = copy.training;
  const name = read(draft.name);
  return {
    title: name ? t.letterFor(name) : cards.recommendation_letter.title,
    about: nameOfProgram(application),
    paragraphs: [draft.greeting, ...DRAFT_TEXTS.map((each) => draft[each]), draft.closing].map(read).filter(Boolean),
    signedBy: [teacher.name, draft.position].map(read).filter(Boolean),
  };
}
/** For the teacher to change, without the line for the signature. */
export const draftText = ({ title, about, paragraphs, signedBy }: DraftView) =>
  [`${title}\n${about}`, ...paragraphs, signedBy.join('\n')].filter(Boolean).join('\n\n');

export const missingInSheet = ({ name, email, rows, texts }: SheetView) =>
  unprintable([name, email, ...rows.map(({ text }) => text), ...texts.map(({ text }) => text)].join('\n'));
export const missingInDraft = (view: DraftView) => unprintable(draftText(view));

// --- What to look at again ---

export interface RequestFinding {
  /** `part`: a whole part is missing. `text`: a field of the draft is empty. */
  rule: 'part' | 'text' | 'gap' | 'university';
  part: RecommendationPart;
  /** The words that were found, or the name of the empty field. */
  quote: string;
}
/** Of the parts of the chosen way. `university` is that of this application, `others` those of the student's other ones. */
export function checkRequest(own: Recommendation, university: string, others: string[]): RequestFinding[] {
  const parts = PARTS_OF[own.teacher.way];
  const textOf = (part: RecommendationPart) => {
    const { way: _, language: __, ...texts } = own[part] as unknown as Record<string, string>;
    return Object.values(texts).filter((text) => text.trim()).join('\n');
  };
  const isDraft = parts.includes('draft') && isPartWritten(own, 'draft');
  return [
    ...parts.filter((part) => !isPartWritten(own, part)).map((part) => ({ rule: 'part' as const, part, quote: '' })),
    ...(isDraft ? [...DRAFT_TEXTS, 'name' as const].filter((name) => !own.draft[name].trim()).map((quote) => ({ rule: 'text' as const, part: 'draft' as const, quote })) : []),
    ...parts.map((part) => ({ rule: 'gap' as const, part, quote: gapIn(textOf(part)) })).filter(({ quote }) => quote),
    ...parts.filter((part) => part !== 'teacher')
      .map((part) => ({ rule: 'university' as const, part, quote: otherUniversity(textOf(part), university, others) })).filter(({ quote }) => quote),
  ];
}
