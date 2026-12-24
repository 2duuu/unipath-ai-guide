/**
 * The text of quiz version 2 in both languages (docs/decisions/0018-quiz-v2-pages.md): every code
 * that the backend can send has words, and no text promises admission.
 */
import { describe, expect, it } from "vitest";
import { FILTERS, GRADES, NOTICES, PARTS, connectionError, v2Copy, type V2Copy } from "@/test/quizV2Copy";
import { LANGUAGES, dictionaries, type Language } from "./index";

/** Every text by key; those with numbers or names get examples. */
function textsOf(language: Language): Record<string, string> {
  const texts = v2Copy(dictionaries[language]);
  const found: Record<string, string> = {};
  const visit = (value: unknown, key: string) => {
    if (typeof value === "function") {
      const isName = key === "bestProgram" || key === "oneProgram";
      found[key] = isName ? value("Example") : value(5, 3);
      if (!isName) found[`${key} (one)`] = value(1, 1);
    } else if (value && typeof value === "object") {
      for (const [name, each] of Object.entries(value)) visit(each, key ? `${key}.${name}` : name);
    } else found[key] = value as string;
  };
  visit(texts, "");
  return found;
}

const PLAIN: (keyof V2Copy)[] = [
  "skip", "mainField", "gradeRange", "gradeRangeMissing", "noLevel", "clearAnswer", "cities", "scoreMeaning", "sampleNotice", "noneRanked",
  "noMatch", "unrankedTitle", "unrankedIntro", "filteredTitle", "coverageNone", "matches", "mismatches", "unknowns", "sampleTag",
  "allCriteria", "invalidAnswer", "noAnswers", "noAnswersTitle", "noAnswersIntro",
];

describe.each(LANGUAGES)("the texts in %s", (language) => {
  it("exist for every code and state", () => {
    const texts = v2Copy(dictionaries[language]);
    for (const key of PLAIN) expect(texts[key], key).toEqual(expect.stringMatching(/\S/));
    const codes = { filtered: FILTERS, notices: NOTICES, gradesLabel: GRADES, parts: PARTS } as const;
    for (const [key, names] of Object.entries(codes)) {
      expect(Object.keys(texts[key as keyof typeof codes]).sort()).toEqual([...names].sort());
    }
    for (const [key, text] of Object.entries(textsOf(language))) {
      expect(text, key).toEqual(expect.stringMatching(/\S/));
      expect(text, key).not.toMatch(/undefined|\bnull\b|NaN|\[object|[a-z]_[a-z]/);
    }
  });

  it("have a different text for every part, notice, filter and grades label", () => {
    const texts = v2Copy(dictionaries[language]);
    const lists = [texts.parts, texts.notices, texts.gradesLabel].map((each) => Object.values(each));
    for (const list of [...lists, FILTERS.map((filter) => texts.filtered[filter](5, 3))]) expect(new Set(list).size).toBe(list.length);
  });

  it("carry the numbers and names they are given", () => {
    const texts = v2Copy(dictionaries[language]);
    for (const filter of FILTERS) {
      expect(texts.filtered[filter](17, 6)).toMatch(/17/);
      expect(texts.filtered[filter](17, 6)).toMatch(/(^|\D)6(\D|$)/);
    }
    expect(texts.bestProgram("Example")).toContain("Example");
    expect(texts.coverage(10, 14)).toMatch(/10.*14/);
    for (const text of [texts.limit(17), texts.score(17), texts.matchingPrograms(17), texts.withoutPrograms(17)]) expect(text).toContain("17");
  });

  it("promise no admission", () => {
    expect(v2Copy(dictionaries[language]).scoreMeaning).toMatch(language === "en" ? /\bnot\b.*admi/i : /\bnu\b.*admi/i);
    for (const [key, text] of Object.entries(textsOf(language))) {
      expect(text, key).not.toMatch(/\b(safety|target|reach)\b|acceptance rate|rat[ăa] de (admitere|acceptare)/i);
      // A chance or guarantee may only be denied.
      for (const sentence of text.split(/[.!?]/).filter((each) => /chance|probabil|guarantee|șans|garant/i.test(each))) {
        expect(sentence, key).toMatch(/\b(not?|never|nu|nicio)\b/i);
      }
    }
  });
});

it("is translated", () => {
  const [english, romanian] = [textsOf("en"), textsOf("ro")];
  expect(Object.keys(romanian)).toEqual(Object.keys(english));
  // "1 program" is the same in both languages.
  for (const key of Object.keys(english).filter((each) => !each.endsWith("(one)"))) expect(romanian[key], key).not.toBe(english[key]);
});

it("has the English words that the decision fixes", () => {
  const texts = v2Copy(dictionaries.en);
  expect([
    texts.skip, texts.noLevel, texts.unrankedTitle, texts.matches, texts.mismatches, texts.unknowns, texts.allCriteria,
    texts.score(79), texts.coverage(10, 14),
  ]).toEqual([
    "Skip", "I don't study in it", "Not enough information yet", "What matches", "What does not match", "What we don't know",
    "All criteria", "79 out of 100", "Based on 10 of 14 criteria",
  ]);
});

it("says what the number of programs and an unranked university's program mean", () => {
  const texts = v2Copy(dictionaries.en);
  expect(texts.matchingPrograms(4)).toBe("4 programs not ruled out by your answers");
  expect(texts.matchingPrograms(1)).toBe("1 program not ruled out by your answers");
  expect(texts.oneProgram("Example")).toBe("One of its programs: Example");
  // They are only not ruled out: no text calls them suitable.
  expect(v2Copy(dictionaries.ro).matchingPrograms(4)).not.toMatch(/potrivi/i);
  expect(v2Copy(dictionaries.ro).oneProgram("Example")).toContain("Example");
  expect(v2Copy(dictionaries.ro).oneProgram("Example")).not.toMatch(/potrivi|cel mai/i);
});

it.each(LANGUAGES)("does not blame our data when nothing was answered, in %s", (language) => {
  const texts = v2Copy(dictionaries[language]);
  const pairs = [["noAnswers", "noneRanked"], ["noAnswersTitle", "unrankedTitle"], ["noAnswersIntro", "unrankedIntro"]] as const;
  for (const [own, other] of pairs) {
    expect(texts[own]).toEqual(expect.stringMatching(/\S/));
    expect(texts[own]).not.toBe(texts[other]);
    expect(texts[own]).not.toMatch(/we (don't )?have (too little|enough)|(avem|știm) (destule|prea puțin)/i);
  }
});

it("explains a missing connection in both languages", () => {
  const [english, romanian] = [connectionError(dictionaries.en), connectionError(dictionaries.ro)];
  expect(english).not.toBe(romanian);
  for (const text of [english, romanian]) expect(text).not.toMatch(/network error/i);
});

it("uses the Romanian form for larger numbers", () => {
  const texts = v2Copy(dictionaries.ro);
  expect(texts.withoutPrograms(80)).toMatch(/80 de universități/);
  expect(texts.matchingPrograms(20)).toMatch(/20 de programe/);
  expect(texts.matchingPrograms(5)).toMatch(/5 programe/);
  // The field alone has 20 points, or 30 as a priority.
  expect(texts.pointsOf("16", "20")).toMatch(/16 din 20 de puncte/);
  expect(texts.pointsOf("4,5", "9")).toMatch(/4,5 din 9 puncte/);
  expect(texts.pointsOf("7,5", "7,5")).toMatch(/7,5 din 7,5 puncte/);
});
