/** The parts of a CV and how it reads. Contract: docs/decisions/0028-cv-and-letter-training.md and 0029 */
import type { Copy } from '@/i18n';
import { CV_SECTIONS, type Content, type CvPart, type CvSection, type CvText, type Entry, type Layout, type TextContent } from '@/services/training';

const EXPERIENCE = ['title', 'place', 'start', 'end', 'details'];
export const FIELDS: Record<CvText, string[]> = {
  contact: ['name', 'email', 'phone'],
  education: EXPERIENCE,
  projects: EXPERIENCE,
  activities: EXPERIENCE,
  awards: ['title', 'place', 'start', 'details'],
  languages: ['language', 'level'],
  skills: ['name', 'details'],
};
export const MAX_ENTRIES = 20;
export const lengthOf = (field: string) => (field === 'details' ? 1000 : ['start', 'end', 'phone'].includes(field) ? 40 : 200);

export const blankEntry = (part: CvText): Entry => Object.fromEntries(FIELDS[part].map((field) => [field, '']));
export const isBlank = (entry: Entry) => Object.values(entry).every((text) => !text.trim());
export const DEFAULT_LAYOUT: Layout = { order: [...CV_SECTIONS], design: 'modern', color: 'blue' };
export const isLayout = (content: Content): content is Layout => 'order' in content;
export const emptyContent = (part: CvPart): Content =>
  (part === 'layout' ? DEFAULT_LAYOUT : part === 'contact' ? blankEntry(part) : []);
/** The entries of a section, or the contact details as the only one. */
export const entriesOf = (content: TextContent): Entry[] => (Array.isArray(content) ? content : [content]);

/** What is sent: without blank entries, with the fields in their order. */
export function tidied(part: CvPart, content: Content): Content {
  if (part === 'layout' || isLayout(content)) {
    const { order, design, color } = content as Layout;
    return { order, design, color };
  }
  const inOrder = (entry: Entry) => Object.fromEntries(FIELDS[part].map((field) => [field, entry[field] ?? '']));
  return Array.isArray(content) ? content.filter((entry) => !isBlank(entry)).map(inOrder) : inOrder(content as Entry);
}
export const isSame = (part: CvPart, one: Content, other: Content) =>
  JSON.stringify(tidied(part, one)) === JSON.stringify(tidied(part, other));

/** The server refuses control characters, which pasted text can have, and halves of characters. */
export const withoutControls = (text: string) =>
  text.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').replace(/\p{Cs}/gu, '');

/** Of titles and lines. Each has a contrast of at least 4.5:1 on white. The PDF rounds the colour of a line; all but the blue of 0028 stay the same. */
export const ACCENTS: Record<Layout['color'], string> = {
  blue: '#1d5fa8', navy: '#1f3b5e', green: '#176633', burgundy: '#8a1c3b', graphite: '#424d59',
};

export type CvTexts = Record<CvText, TextContent>;
export const isWritten = (content: TextContent) => entriesOf(content).some((entry) => !isBlank(entry));
/** Awards are optional, so they never count. */
export const COUNTED_SECTIONS: readonly CvSection[] = CV_SECTIONS.filter((section) => section !== 'awards');
export const writtenSections = (texts: CvTexts, order: readonly CvSection[] = CV_SECTIONS): CvSection[] =>
  order.filter((section) => isWritten(texts[section]));

/** Changes places with the next written section. The others keep theirs. */
export function movedSection(order: CvSection[], written: CvSection[], section: CvSection, step: 1 | -1): CvSection[] {
  const other = written[written.indexOf(section) + step];
  return order.map((each) => (each === section ? other : each === other ? section : each));
}

// --- How it reads ---

export interface CvLine {
  /** Which entry of the section it is. */
  entry: number;
  title: string;
  /** Beside the title: a time or a level. */
  aside: string;
  place: string;
  details: string;
}
export interface CvView {
  name: string;
  contact: string;
  sections: { id: CvSection; title: string; lines: CvLine[] }[];
}

/** Invisible characters, which only leave gaps. */
export const INVISIBLE = /\u00ad|\u200b|\u200c|\u200d|\u2060|\ufe0e|\ufe0f|\ufeff/g;
/** What the PDF's font has (assets/fonts). */
const NOT_IN_FONT = new RegExp(
  '[^\\n\\u0020-\\u007e\\u00a0-\\u00ac\\u00ae-\\u0148\\u014a-\\u01c3\\u01c5-\\u024f\\u02c6-\\u02dd\\u0386-\\u038a\\u038c\\u038e-\\u03a1\\u03a3-\\u03ce'
  + '\\u0400-\\u045f\\u1e00-\\u1e9b\\u1e9d-\\u1efb\\u2010-\\u2026\\u2030\\u2039\\u203a\\u20ac\\u2116\\u2122\\u2212]', 'gu',
);
const read = (text: string | undefined) => (text ?? '').normalize('NFC').replace(INVISIBLE, '').trim();

/** The CV with titles from this dictionary. The student's own text stays as it is. */
export function cvView(texts: CvTexts, copy: Copy, order?: CvSection[]): CvView {
  const { steps, native } = copy.training.cv;
  const lineOf = (section: CvSection, entry: Entry): Omit<CvLine, 'entry'> => {
    const field = (name: string) => read(entry[name]);
    if (section === 'languages') {
      return { title: field('language'), aside: entry.level === 'native' ? native : entry.level, place: '', details: '' };
    }
    if (section === 'skills') return { title: field('name'), aside: '', place: '', details: field('details') };
    return {
      title: field('title'),
      aside: [field('start'), field('end')].filter(Boolean).join(' – '),
      place: field('place'),
      details: field('details'),
    };
  };
  const [contact] = entriesOf(texts.contact);
  return {
    name: read(contact.name),
    contact: [contact.email, contact.phone].map(read).filter(Boolean).join('  |  '),
    sections: writtenSections(texts, order).map((id) => ({
      id,
      title: steps[id],
      lines: entriesOf(texts[id]).flatMap((entry, index) => (isBlank(entry) ? [] : [{ entry: index, ...lineOf(id, entry) }])),
    })),
  };
}

/** Of the contact details or an entry on the sheet. */
export const keyOf = (section: CvText, entry = 0) => `${section}-${entry}`;
export const isEmptyView = ({ name, contact, sections }: CvView) => !name && !contact && !sections.length;

const textsOf = ({ name, contact, sections }: CvView) =>
  [name, contact, ...sections.flatMap(({ lines }) => lines.flatMap(({ title, aside, place, details }) => [title, aside, place, details]))].join('\n');
/** Each character that the PDF cannot show, once. */
export const unprintable = (text: string) => [...new Set(text.match(NOT_IN_FONT) ?? [])];
export const missingCharacters = (view: CvView) => unprintable(textsOf(view));
/** Without them, because the font would draw a box. */
export const printable = (text: string) => text.replace(NOT_IN_FONT, '');
