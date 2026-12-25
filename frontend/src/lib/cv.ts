/** The parts of a CV and how it reads. Contract: docs/decisions/0028-cv-and-letter-training.md */
import type { Copy } from '@/i18n';
import { CV_SECTIONS, type Content, type CvPart, type CvSection, type Entry } from '@/services/training';

const EXPERIENCE = ['title', 'place', 'start', 'end', 'details'];
export const FIELDS: Record<CvPart, string[]> = {
  contact: ['name', 'email', 'phone'],
  education: EXPERIENCE,
  projects: EXPERIENCE,
  activities: EXPERIENCE,
  languages: ['language', 'level'],
  skills: ['name', 'details'],
};
export const MAX_ENTRIES = 20;
export const lengthOf = (field: string) => (field === 'details' ? 1000 : ['start', 'end', 'phone'].includes(field) ? 40 : 200);

export const blankEntry = (part: CvPart): Entry => Object.fromEntries(FIELDS[part].map((field) => [field, '']));
export const isBlank = (entry: Entry) => Object.values(entry).every((text) => !text.trim());
export const emptyContent = (part: CvPart): Content => (part === 'contact' ? blankEntry(part) : []);
/** The entries of a section, or the contact details as the only one. */
export const entriesOf = (content: Content): Entry[] => (Array.isArray(content) ? content : [content]);

/** What is sent: without blank entries, with the fields in their order. */
export function tidied(part: CvPart, content: Content): Content {
  const inOrder = (entry: Entry) => Object.fromEntries(FIELDS[part].map((field) => [field, entry[field] ?? '']));
  return Array.isArray(content) ? content.filter((entry) => !isBlank(entry)).map(inOrder) : inOrder(content);
}
export const isSame = (part: CvPart, one: Content, other: Content) =>
  JSON.stringify(tidied(part, one)) === JSON.stringify(tidied(part, other));

/** The server refuses control characters, which pasted text can have, and halves of characters. */
export const withoutControls = (text: string) =>
  text.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').replace(/\p{Cs}/gu, '');

export type CvTexts = Record<CvPart, Content>;
export const isWritten = (content: Content) => entriesOf(content).some((entry) => !isBlank(entry));
export const writtenSections = (texts: CvTexts): CvSection[] => CV_SECTIONS.filter((section) => isWritten(texts[section]));

// --- How it reads ---

export interface CvLine {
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
const INVISIBLE = /\u00ad|\u200b|\u200c|\u200d|\u2060|\ufe0e|\ufe0f|\ufeff/g;
/** What the PDF's font has (assets/fonts). */
const NOT_IN_FONT = new RegExp(
  '[^\\n\\u0020-\\u007e\\u00a0-\\u00ac\\u00ae-\\u0148\\u014a-\\u01c3\\u01c5-\\u024f\\u02c6-\\u02dd\\u0386-\\u038a\\u038c\\u038e-\\u03a1\\u03a3-\\u03ce'
  + '\\u0400-\\u045f\\u1e00-\\u1e9b\\u1e9d-\\u1efb\\u2010-\\u2026\\u2030\\u2039\\u203a\\u20ac\\u2116\\u2122\\u2212]', 'gu',
);
const read = (text: string | undefined) => (text ?? '').normalize('NFC').replace(INVISIBLE, '').trim();

/** The CV with titles from this dictionary. The student's own text stays as it is. */
export function cvView(texts: CvTexts, copy: Copy): CvView {
  const { steps, native } = copy.training.cv;
  const lineOf = (section: CvSection, entry: Entry): CvLine => {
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
    sections: writtenSections(texts).map((id) => ({
      id,
      title: steps[id],
      lines: entriesOf(texts[id]).filter((entry) => !isBlank(entry)).map((entry) => lineOf(id, entry)),
    })),
  };
}

export const isEmptyView = ({ name, contact, sections }: CvView) => !name && !contact && !sections.length;

const textsOf = ({ name, contact, sections }: CvView) =>
  [name, contact, ...sections.flatMap(({ lines }) => lines.flatMap((line) => Object.values(line)))].join('\n');
/** Each character that the PDF cannot show, once. */
export const missingCharacters = (view: CvView) => [...new Set(textsOf(view).match(NOT_IN_FONT) ?? [])];
/** Without them, because the font would draw a box. */
export const printable = (text: string) => text.replace(NOT_IN_FONT, '');
