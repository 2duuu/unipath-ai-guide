/** What the phrasing help knows about an entry, by fixed rules. Contract: docs/decisions/0030-phrasing-help-in-the-cv.md */
import { dictionaries, LANGUAGES, type Language } from '@/i18n';
import type { CvSection, Entry } from '@/services/training';

export const TOPICS = ['care', 'tutoring', 'volunteering', 'council', 'sport', 'music', 'stage', 'coding', 'science', 'creative', 'event', 'job'] as const;
export type Topic = (typeof TOPICS)[number];
export const RULES = ['duty', 'part', 'vague', 'claim', 'wish', 'empty', 'passive', 'broad', 'team', 'long', 'number'] as const;
export type Rule = (typeof RULES)[number];

export interface Idea {
  rule: Rule;
  field: string;
  /** Places in the text of the field, as typed. */
  start: number;
  end: number;
  /** Empty for an idea about the whole text. */
  quote: string;
}

const MAX_IDEAS = 5;
const MAX_WORDS = 25;
const QUOTED_WORDS = 5;
const FEW_WORDS = 6;

type Find = (typeof dictionaries)['en']['training']['cv']['phrasing']['find'];
const FIND: Find[] = LANGUAGES.map((language) => dictionaries[language].training.cv.phrasing.find);
/** The words of all languages: a text may mix them. */
const all = (pick: (find: Find) => string) => FIND.map(pick).join(', ');
const listOf = (words: string) => words.split(', ');

/** Without marks, and each character at its place. */
const plainOf = (text: string) => text.split('').map((each) => (each === '\u2019' || each === '\u2018' ? "'" : each.normalize('NFD')[0])).join('');
const fold = (text: string) => plainOf(text).split('').map((each) => each.toLowerCase()[0]).join('');

/** A star at the end goes on with any letters. */
const oneOf = (words: string) => `(?:${listOf(words)
  .map((word) => word.replace(/\./g, '\\.').replace(/\s+/g, '\\s+').replace(/\*$/, '\\p{L}*'))
  .join('|')})`;
const START = '(?<![\\p{L}\\p{N}])';
const END = '(?![\\p{L}\\p{N}])';
/** Whole words of folded text. */
const wordsOf = (words: string) => new RegExp(START + oneOf(words) + END, 'u');
const WORD = /[\p{L}\p{N}][\p{L}\p{N}'\u2019-]*/gu;

/** The letters that only Romanian has here: a with breve or circumflex, i with circumflex, s and t with comma or cedilla. */
const ROMANIAN_MARK = /[\u0103\u00e2\u00ee\u0219\u021b\u015f\u0163]/;
const COMMON = Object.fromEntries(LANGUAGES.map((language, index) => [language, new Set(listOf(FIND[index].common))])) as Record<Language, Set<string>>;
const TOPIC_WORDS = Object.fromEntries(TOPICS.map((topic) => [topic, wordsOf(all((find) => find.topics[topic]))])) as Record<Topic, RegExp>;

const isDone = (section: CvSection) => section === 'projects' || section === 'activities';

/** Rules that find words in the details. */
const FOUND: { rule: Rule; onlyDone: boolean; words: RegExp }[] = [
  { rule: 'duty', onlyDone: true, words: wordsOf(all((find) => find.duty)) },
  { rule: 'part', onlyDone: true, words: wordsOf(all((find) => find.part)) },
  { rule: 'vague', onlyDone: false, words: wordsOf(all((find) => find.vague)) },
  {
    rule: 'claim',
    onlyDone: false,
    // Elsewhere, such as in "motivated the team" or "am motivat echipa", it is something the student did.
    words: new RegExp(`${START}(?:${oneOf(all((find) => find.claim))}|(?<=${START}(?:am|i'm|is|a|very|highly)\\s+)motivated|(?<!${START}am\\s+)motivat)${END}`, 'u'),
  },
  { rule: 'wish', onlyDone: false, words: wordsOf(all((find) => find.wish)) },
  { rule: 'empty', onlyDone: false, words: wordsOf(all((find) => find.empty)) },
  {
    rule: 'passive',
    onlyDone: true,
    words: new RegExp(`${START}(?:${FIND.map((find) => `${oneOf(find.passive)}\\s+${oneOf(find.done)}`).join('|')})${END}`, 'u'),
  },
];
const BROAD = new Set(listOf(all((find) => find.broad)));
const NAMED = wordsOf(all((find) => find.named));
/** "S.A." in capitals is a company, not "and others". */
const COMPANY = /(?<![\p{L}\p{N}])S\.A\./gu;
const TEAM = wordsOf(all((find) => find.team));
const SELF = wordsOf(all((find) => find.self));
const NUMBER = new RegExp(`\\d|(?<!${START}(?:no|this)\\s+)${START}one${END}|${START}${oneOf(all((find) => find.number))}${END}`, 'u');
/** In text without marks. A dot inside "3.5" ends no sentence, and one of a short form only before a capital letter. */
const SENTENCE_END = /[!?\n]|(?<!(?<!\p{L})(?:[Ee]tc|[Ss]\.[Aa])(?=\.\s+\p{Ll}))\.(?![\p{L}\p{N}])/u;

const texts = (entry: Entry) => [entry.title ?? entry.name ?? '', entry.place ?? '', entry.details ?? ''];

/** The language the student writes in, not the one of the page. */
export function languageOf(_section: CvSection, entry: Entry, fallback: Language): Language {
  const words = texts(entry).join('\n').toLowerCase().match(WORD) ?? [];
  const count = { en: 0, ro: 0 };
  for (const word of words) {
    if (COMMON.en.has(word)) count.en += 1;
    if (COMMON.ro.has(word)) count.ro += 1;
    if (ROMANIAN_MARK.test(word)) count.ro += 1;
  }
  if (count.en === count.ro) return fallback;
  return count.en > count.ro ? 'en' : 'ro';
}

export function topicOf(section: CvSection, entry: Entry): Topic | null {
  if (!isDone(section)) return null;
  for (const text of texts(entry).map(fold)) {
    let first: { topic: Topic; at: number } | null = null;
    for (const topic of TOPICS) {
      const at = text.search(TOPIC_WORDS[topic]);
      if (at >= 0 && (!first || at < first.at)) first = { topic, at };
    }
    if (first) return first.topic;
  }
  return null;
}

/** The first of these words in a sentence that does not say later who did it. */
function unnamed(folded: string, text: string, words: RegExp): RegExpExecArray | null {
  for (const found of folded.matchAll(new RegExp(words.source, 'gu'))) {
    const from = found.index + found[0].length;
    const end = SENTENCE_END.exec(plainOf(text).slice(from));
    if (!NAMED.test(folded.slice(from, end ? from + end.index : undefined))) return found as RegExpExecArray;
  }
  return null;
}

function longSentence(text: string): Idea | null {
  const plain = plainOf(text);
  let start = 0;
  while (start < text.length) {
    const found = SENTENCE_END.exec(plain.slice(start));
    const end = found ? start + found.index + 1 : text.length;
    const sentence = text.slice(start, end);
    const words = [...sentence.matchAll(WORD)];
    if (words.length > MAX_WORDS) {
      const last = words[QUOTED_WORDS - 1];
      const from = start + sentence.search(/\S/);
      return {
        rule: 'long',
        field: 'details',
        start: from,
        end: start + sentence.trimEnd().length,
        quote: `${text.slice(from, start + last.index + last[0].length)}…`,
      };
    }
    start = end;
  }
  return null;
}

/** What the student could look at in an entry, one idea for each rule at most. */
export function ideasOf(section: CvSection, entry: Entry): Idea[] {
  const ideas: Idea[] = [];
  if (section === 'skills' && BROAD.has(fold(entry.name).trim().replace(/\s+/g, ' '))) {
    const start = entry.name.search(/\S/);
    const quote = entry.name.trim();
    ideas.push({ rule: 'broad', field: 'name', start, end: start + quote.length, quote });
  }
  const text = entry.details ?? '';
  if (!text.trim()) return ideas;

  const folded = fold(text.replace(COMPANY, (name) => '_'.repeat(name.length)));
  const placed: Idea[] = [];
  for (const { rule, onlyDone, words } of FOUND) {
    const found = onlyDone && !isDone(section) ? null
      : rule === 'passive' ? unnamed(folded, text, words)
        : words.exec(folded);
    if (found) {
      const end = found.index + found[0].length;
      placed.push({ rule, field: 'details', start: found.index, end, quote: text.slice(found.index, end) });
    }
  }
  const long = longSentence(text);
  if (long) placed.push(long);
  ideas.push(...placed.sort((one, other) => one.start - other.start || RULES.indexOf(one.rule) - RULES.indexOf(other.rule)));

  if (isDone(section)) {
    const whole = { field: 'details', start: 0, end: text.length, quote: '' };
    if (TEAM.test(folded) && !SELF.test(folded)) ideas.push({ rule: 'team', ...whole });
    if ((text.match(WORD) ?? []).length >= FEW_WORDS && !NUMBER.test(folded)) ideas.push({ rule: 'number', ...whole });
  }
  return ideas.slice(0, MAX_IDEAS);
}
