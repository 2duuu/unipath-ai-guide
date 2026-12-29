/** What to look at again in a section, by fixed rules. Contract: "Points for each section" in docs/decisions/0029-cv-for-high-school-students.md */
import type { Copy } from '@/i18n';
import { FIELDS, isBlank } from '@/lib/cv';
import type { CvSection, Entry } from '@/services/training';

export interface Point {
  id: string;
  isGood: boolean;
  text: string;
  /** Where to go: the entry, by its place in the section, and its field. */
  entry: number;
  field: string;
}

const MAX_DETAILS = 400;
const SAME = 3;
/** Lines may start with a dash or a number. */
const FIRST_WORD = /^\P{L}*(\p{L}{3,})(?!\p{L})/u;
/** Marks for something that is still to be written. The words are in the first group. */
export const TO_FILL = [
  /^[^\S\n]*(\.{3}|…)[^\S\n]*$/mu,
  /(?<![\p{L}\p{N}])(x{3,})(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(TODO)(?![\p{L}\p{N}])/u,
  /(\[[^[\]\n]*[^[\]\s][^[\]\n]*\])/u,
  /(lorem ipsum)/iu,
];

export function pointsOf(section: CvSection, content: Entry[], { training: { cv: { points: t } } }: Copy): Point[] {
  const entries = content.map((entry, index) => ({ entry, index })).filter(({ entry }) => !isBlank(entry));
  const fields = FIELDS[section];
  const points: Point[] = [];
  const add = (id: string, field: string, [good, look]: string[], isWrong: (text: string) => boolean) => {
    const found = entries.find(({ entry }) => isWrong(entry[field].trim()));
    points.push({ id, field, isGood: !found, text: found ? look : good, entry: found?.index ?? 0 });
  };
  const isMissing = (text: string) => !text;
  const isDone = ['projects', 'activities'].includes(section);

  add('name', fields[0], t.name, isMissing);
  if (isDone || section === 'awards') add('when', 'start', t.when, isMissing);
  if (isDone) add('what', 'details', t.what, isMissing);
  if (section === 'skills') add('used', 'details', t.used, isMissing);
  if (section === 'languages') add('level', 'level', t.level, isMissing);

  const lines = fields.includes('details')
    ? entries.flatMap(({ entry, index }) => entry.details.split('\n').filter((line) => line.trim()).map((line) => ({ line, index })))
    : [];
  if (lines.length) add('short', 'details', t.short, (text) => text.length > MAX_DETAILS);
  if (lines.length > 1) {
    const counts = new Map<string, number>();
    const third = lines.map(({ line, index }) => ({ word: FIRST_WORD.exec(line)?.[1] ?? '', index })).find(({ word }) => {
      const key = word.toLocaleLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
      return word && counts.get(key) === SAME;
    });
    points.push({
      id: 'begin', field: 'details', isGood: !third, text: third ? t.beginSame(third.word) : t.begin, entry: third?.index ?? 0,
    });
  }

  for (const { entry, index } of entries) {
    for (const field of fields) {
      const text = TO_FILL.map((pattern) => pattern.exec(entry[field])?.[1]).find(Boolean);
      if (text) return [...points, { id: 'toFill', field, isGood: false, text: t.toFill(text), entry: index }];
    }
  }
  return points;
}
