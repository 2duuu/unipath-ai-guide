/**
 * The texts of the phrasing help in both languages: their shape, and that no example breaks a rule of the site
 * (docs/decisions/0030-phrasing-help-in-the-cv.md, "Texts"). The wording may change; trainingText.json holds what the contract fixes.
 */
import { describe, expect, it } from "vitest";
import { LANGUAGES, dictionaries, type Language } from "@/i18n";
import { RULES, TOPICS, ideasOf, languageOf } from "@/lib/cvPhrasing";
import { pointsOf } from "@/lib/cvPoints";
import { phrasingOf } from "@/test/phrasing";
import fixed from "@/test/trainingText.json";

const SECTIONS = ["education", "projects", "activities", "awards", "skills"] as const;
const HELPED = [...TOPICS, ...SECTIONS] as string[];
type Section = (typeof SECTIONS)[number];
const isText = (text: unknown) => typeof text === "string" && text.trim() === text && text.length > 0;
const sorted = (names: Iterable<string>) => [...names].sort();
/** The sections where a help is shown: that of a topic in both that have topics. */
const shownIn = (name: string): Section[] => ((SECTIONS as readonly string[]).includes(name) ? [name as Section] : ["projects", "activities"]);
const entry = (section: Section, details: string) => ({ ...(section === "skills" ? { name: "" } : { title: "", place: "", start: "", end: "" }), details });
const found = (section: Section, details: string) => ideasOf(section, entry(section, details)).map(({ rule, quote }) => `${rule}: ${quote}`);
/** Every text that can be shown, also what the functions make. `find` holds the words that the rules look for, which are not. */
const shownTexts = (language: Language) => textsOf({ ...phrasingOf(language), find: "-" });
const textsOf = (value: unknown): string[] =>
  typeof value === "string" ? [value] : typeof value === "function" ? [value("1", "2")] : Object.values(value as object).flatMap(textsOf);

describe.each(LANGUAGES)("the texts of the phrasing help in %s", (language: Language) => {
  const own = fixed[language];

  it("have the shape and the fixed words of the contract", () => {
    const phrasing = phrasingOf(language);
    const { tabs, topic, waysHint, before, after, ideas } = phrasing;
    expect(tabs).toEqual(own.phrasing.tabs);
    expect({ waysHint, before, after }).toEqual({ waysHint: own.phrasing.waysHint, before: own.phrasing.before, after: own.phrasing.after });
    expect(topic("Example")).toBe(own.phrasing.topic.replace("{topic}", "Example"));
    expect(phrasing.topics.sport).toBe(own.phrasing.sport);
    const { title, show, next, words, none } = ideas;
    expect({ title, show, next, words, none, count: ideas.count(2, 3) })
      .toEqual({ ...own.phrasing.ideas, count: own.phrasing.ideas.count.replace("{n}", "2").replace("{total}", "3") });
    expect(ideas.advice.wish).toBe(own.phrasing.wish);
    expect(isText(phrasing.label)).toBe(true);
    expect(sorted(Object.keys(phrasing.topics))).toEqual(sorted(TOPICS));
    expect(sorted(Object.keys(phrasing.questions))).toEqual(sorted(TOPICS));
    expect(sorted(Object.keys(phrasing.help))).toEqual(sorted(HELPED));
    expect(sorted(Object.keys(phrasing.why))).toEqual(sorted(HELPED));
    expect(sorted(Object.keys(ideas.advice))).toEqual(sorted(RULES));
    expect(new Set(Object.values(phrasing.topics)).size, "each topic has its own name").toBe(TOPICS.length);
    expect(shownTexts(language).filter((text) => !isText(text))).toEqual([]);
  });

  it("have three questions for each topic, and none that its section asks too", () => {
    const { questions } = phrasingOf(language);
    const ofSections = [...own.questions.projects, ...own.questions.activities];
    for (const topic of TOPICS) {
      expect(questions[topic], topic).toHaveLength(3);
      expect(new Set(questions[topic]).size, topic).toBe(3);
      expect(questions[topic].filter((question) => ofSections.includes(question)), topic).toEqual([]);
    }
  });

  it.each(HELPED)("have ways, verbs, and a before and after for %s", (name) => {
    const { ways, verbs, before, after } = phrasingOf(language).help[name];
    expect(ways).toHaveLength(3);
    expect(new Set(ways).size, "ways").toBe(3);
    expect(verbs).toHaveLength(6);
    expect(new Set(verbs).size, "verbs").toBe(6);
    expect(before).not.toBe(after);
    for (const section of shownIn(name)) {
      for (const way of ways) {
        // A gap that is left in the text is found by the point of 0029.
        const gaps = way.match(/\[[^[\]]*[^[\]\s][^[\]]*\]/g) ?? [];
        expect(gaps.length, way).toBeGreaterThan(0);
        expect(way.replace(/\[[^[\]]*\]/g, ""), way).not.toMatch(/[[\]]/);
        const point = pointsOf(section, [entry(section, way)], dictionaries[language]).find(({ id }) => id === "toFill");
        expect(point?.text, way).toContain(gaps[0]);
        // The site does not suggest words that it then has an idea about. The facts for the gaps come from the student.
        expect(found(section, way).filter((idea) => !/^(team|number|long)/.test(idea)), way).toEqual([]);
      }
      expect(verbs.flatMap((verb) => found(section, verb)), "verbs").toEqual([]);
      expect(found(section, after), `after: ${after}`).toEqual([]);
      if (/\d/.test(before)) expect(found(section, before), `before: ${before}`).not.toEqual([]);
    }
    for (const text of [before, after]) expect(text, "an example has no gaps").not.toMatch(/[[\]]/);
    // In the student's text it is seen as what it is.
    expect(languageOf(shownIn(name)[0], entry(shownIn(name)[0], after), language)).toBe(language);
  });

  it("claim nothing, give no score, do not speak of careers, and the ideas call nothing a mistake", () => {
    const wrong = { en: /mistake|error|\bwrong\b|incorrect|\bbad\b|\bweak\b|perfect/iu, ro: /greșeal|greșit|\beror|eroare|incorect|\bslab|perfect/iu }[language];
    for (const text of shownTexts(language)) {
      for (const pattern of [own.claims, own.score, own.work]) expect(text).not.toMatch(new RegExp(pattern, "iu"));
    }
    for (const text of textsOf(phrasingOf(language).ideas)) expect(text).not.toMatch(wrong);
  });
});
