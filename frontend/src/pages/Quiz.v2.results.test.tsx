/**
 * Version 2's results in both quizzes (docs/decisions/0018-quiz-v2-pages.md, "Results").
 */
import { describe, expect, it } from "vitest";
import { fireEvent, screen, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { server, textOf } from "@/test/quizResults";
import {
  KINDS, card, nameOf, openResultsV2, pageText, partsUnder, response, resultsTitle, switchTo, type Part, type V2Result,
} from "@/test/quizV2";
import realFacts from "@/test/realFactsText.json";
import { FILTERS, GRADES, NOTICES, v2Copy } from "@/test/quizV2Copy";

type Copy = Awaited<ReturnType<typeof openResultsV2>>;
const BOTH = KINDS.flatMap((kind) => LANGUAGES.map((language) => ({ kind, language })));
const ONE_AS_PLURAL = { en: /\b1 (programs|universities|criteria)\b/, ro: /\b1 (programe|universități|criterii)\b/ };

const part = (id: string, points: number | null, max_points: number, status = points === null ? "unknown" : "scored") =>
  ({ id, group: "interests", points, max_points, status }) as Part;
/** "Iasi, Romania" with the country in the page's language (docs/decisions/0037-real-programs-in-the-catalog.md). */
const placeIn = (language: "en" | "ro", location: string) =>
  location.replace(/, (\w+)$/, (_, country: "Romania") => `, ${realFacts[language].countries[country]}`);
/** A first result with these parts. */
function withParts(kind: "quick" | "full", ...parts: Part[]) {
  const reply = response(kind);
  reply.matches[0].components = parts as V2Result["components"];
  return reply;
}
/** Expects these texts on the page in this order. */
function expectInOrder(...texts: string[]) {
  const page = pageText();
  let from = 0;
  for (const text of texts) {
    const index = page.indexOf(text.replace(/\s+/g, " "), from);
    expect(index, `"${text}" is missing or in another place`).toBeGreaterThanOrEqual(0);
    from = index + 1;
  }
}
function openCriteria(copy: Copy, result: V2Result) {
  const inside = card(result);
  const isShown = () => {
    const table = inside.querySelector("table");
    if (!table) return false;
    try {
      expect(table).toBeVisible();
      return true;
    } catch {
      return false;
    }
  };
  expect(isShown()).toBe(false);
  fireEvent.click(within(inside).getByText(v2Copy(copy).allCriteria));
  expect(isShown()).toBe(true);
  return within(inside.querySelector("table")!).getAllByRole("row").map(textOf);
}

describe.each(BOTH)("the $kind quiz's results in $language", ({ kind, language }) => {
  it("come in the agreed order", async () => {
    const reply = response(kind);
    const copy = await openResultsV2(kind, reply, language);
    const texts = v2Copy(copy);
    expect(screen.getByRole("heading", { level: 1, name: resultsTitle(copy, kind) })).toHaveFocus();
    const filtered = reply.filtered.map(({ filter, removed, only }) => texts.filtered[filter](removed, only));
    expect(filtered.length).toBeGreaterThan(1);
    expectInOrder(
      resultsTitle(copy, kind), texts.scoreMeaning, texts.sampleNotice, ...reply.matches.map(nameOf),
      texts.unrankedTitle, texts.unrankedIntro, ...reply.unranked.map(nameOf), texts.filteredTitle, ...filtered,
      ...(kind === "quick" ? [texts.withoutPrograms(reply.without_programs)] : []),
    );
    expect(screen.getByText(texts.sampleNotice)).toBeVisible();
    expect(screen.queryByText(texts.noneRanked)).not.toBeInTheDocument();
    expect(screen.queryByText(texts.noMatch)).not.toBeInTheDocument();
  });

  it("show the ranked ones as an ordered list with rank, score and coverage", async () => {
    const reply = response(kind);
    reply.matches[1].rank = 37; // so that the number cannot come from anything else
    const copy = await openResultsV2(kind, reply, language);
    const list = card(reply.matches[0]).closest("ol")!;
    expect(list).not.toBeNull();
    expect([...list.children].map((item) => reply.matches.findIndex((match) => item === card(match as V2Result))))
      .toEqual(reply.matches.map((_, index) => index));
    const ranked = card(reply.matches[1]) as HTMLLIElement;
    expect(textOf(ranked).includes("37") || ranked.value === 37).toBe(true);
    for (const match of reply.matches) {
      expect(card(match)).toHaveTextContent(v2Copy(copy).score(Math.round(match.match_score)));
      expect(card(match)).toHaveTextContent(v2Copy(copy).coverage(match.coverage.known, match.coverage.answered));
    }
    const [unranked] = reply.unranked;
    expect(list).not.toContainElement(card(unranked));
    expect(card(unranked)).toHaveTextContent(v2Copy(copy).coverage(unranked.coverage.known, unranked.coverage.answered));
    // No score: neither 0 nor the word for one
    const score = v2Copy(copy).score(0).replace("0", "\\d+");
    expect(textOf(card(unranked))).not.toMatch(new RegExp(`(^|\\s)${score}`));
  });

  it("say what each one is", async () => {
    const reply = response(kind);
    const copy = await openResultsV2(kind, reply, language);
    for (const result of [...reply.matches, ...reply.unranked]) {
      const inside = card(result);
      expect(inside).toHaveTextContent(placeIn(language, result.university_location));
      if (kind === "quick") {
        // An unranked university has no best program.
        const { bestProgram, oneProgram, matchingPrograms } = v2Copy(copy);
        const [said, other] = result.rank === null ? [oneProgram, bestProgram] : [bestProgram, oneProgram];
        expect(inside).toHaveTextContent(said(result.best_program.program_name));
        expect(inside).not.toHaveTextContent(other(result.best_program.program_name));
        expect(inside).toHaveTextContent(matchingPrograms(result.matching_programs));
        continue;
      }
      expect(inside).toHaveTextContent(result.university_name);
      expect(inside).toHaveTextContent(language === "en" ? `${result.duration_years} years` : `${result.duration_years} ani`);
      const { degree_level, teaching_language } = copy.comparison.values;
      const text = textOf(inside).toLowerCase();
      expect(text).toContain(degree_level[result.degree_level.toLowerCase()].toLowerCase());
      // In the interface language, not as stored
      expect(text).toContain(teaching_language[result.language.toLowerCase()].toLowerCase());
    }
  });

  it("list in \"All criteria\" the parts that were asked, closed at first", async () => {
    const reply = withParts(
      kind, part("field", 24, 30), part("subjects", 4, 12), part("cost", 100 / 7, 15), part("class_size", 1.5, 4.5),
      part("city", null, 4), part("support", null, 4, "not_asked"),
    );
    const copy = await openResultsV2(kind, reply, language);
    const { parts } = v2Copy(copy);
    const rows = openCriteria(copy, reply.matches[0]);
    const row = (id: string) => {
      const found = rows.filter((each) => each.includes(parts[id]));
      expect(found, id).toHaveLength(1);
      return found[0];
    };
    const number = (value: string) => (language === "ro" ? value.replace(".", ",") : value);
    for (const [id, points, max] of [["field", "24", "30"], ["subjects", "4", "12"], ["cost", "14.3", "15"], ["class_size", "1.5", "4.5"]]) {
      if (language === "en") expect(row(id)).toContain(`${points} of ${max} points`);
      expect(row(id).match(/\d+([.,]\d+)?/g)).toEqual([number(points), number(max)]);
    }
    expect(row("city")).toMatch(language === "en" ? /unknown/i : /necunoscut/i);
    expect(row("city")).not.toMatch(/\d/);
    expect(rows.some((each) => each.includes(parts.support))).toBe(false);
  });

  it("never show codes, admission claims or version 1's groups", async () => {
    const copy = await openResultsV2(kind, response(kind), language);
    const { quiz, comparison } = copy;
    const text = pageText();
    expect(text).toContain(v2Copy(copy).scoreMeaning);
    for (const word of [...Object.values(quiz.badge), quiz.strategyTitle, quiz.fields.acceptanceRate, quiz.fields.tuition, quiz.whyThisMatch]) {
      expect(text).not.toContain(word);
    }
    expect(text).not.toMatch(/\b(safety|target|reach)\b/i);
    // Each quiz offers to compare only what it recommends (docs/decisions/0019-quiz-v2-comparison.md).
    const other = kind === "quick" ? "programs" : "universities";
    for (const n of [0, 1]) expect(text).not.toContain(comparison.open[other](n, 3));
    expect(text).not.toMatch(/undefined|\bnull\b|NaN|\[object|[a-z]_[a-z]/);
  });
});

describe.each(KINDS)("the %s quiz's explanations", (kind) => {
  it("list at most 3 matching parts from 70%, most points first", async () => {
    const reply = withParts(
      kind, part("grades", 7, 10), part("field", 20.99, 30), part("cost", 12, 12), part("country", 4, 4), part("subjects", 9, 12),
      part("city", null, 40), part("support", null, 40, "not_asked"),
    );
    const copy = await openResultsV2(kind, reply);
    expect(partsUnder(copy, reply.matches[0], "matches")).toEqual(["cost", "subjects", "grades"]);
  });

  it("list at most 3 missed parts up to 40%, most missing points first", async () => {
    const reply = withParts(
      kind, part("country", 0, 4), part("subjects", 4.8, 12), part("grades", 0, 8), part("activities", 2.51, 6), part("field", 12, 30),
      part("city", null, 40), part("support", null, 40, "not_asked"),
    );
    const copy = await openResultsV2(kind, reply);
    expect(partsUnder(copy, reply.matches[0], "mismatches")).toEqual(["field", "grades", "subjects"]);
    expect(partsUnder(copy, reply.matches[0], "matches")).toEqual([]);
  });

  it("list every unknown part, and never as a mismatch", async () => {
    const unknown = ["subjects", "activities", "cost", "city", "grades"];
    const reply = withParts(kind, part("field", 24, 30), ...unknown.map((id) => part(id, null, 8)), part("support", null, 4, "not_asked"));
    const copy = await openResultsV2(kind, reply);
    expect(partsUnder(copy, reply.matches[0], "unknowns").sort()).toEqual([...unknown].sort());
    expect(partsUnder(copy, reply.matches[0], "matches")).toEqual(["field"]);
    expect(partsUnder(copy, reply.matches[0], "mismatches")).toEqual([]);
  });

  it("are there for results without a score too", async () => {
    const reply = response(kind);
    const copy = await openResultsV2(kind, reply);
    const [unranked] = reply.unranked;
    const unknown = unranked.components.filter(({ status }) => status === "unknown").map(({ id }) => id);
    expect(partsUnder(copy, unranked, "matches")).toEqual(["country"]);
    expect(partsUnder(copy, unranked, "unknowns").sort()).toEqual(unknown.sort());
  });

  it.each(LANGUAGES)("say how the grades compare in %s", async (language) => {
    const reply = response(kind);
    const [match] = reply.matches;
    reply.matches = [...GRADES, null].map((grades, index) => ({
      ...match, grades, program_id: index + 1, university_id: index + 1, rank: index + 1,
      ...(kind === "quick" ? { university_name: `Sample ${"ABCDE"[index]}` } : { program_name: `Sample ${"ABCDE"[index]}` }),
    }) as V2Result);
    const copy = await openResultsV2(kind, reply, language);
    const { gradesLabel } = v2Copy(copy);
    for (const match of reply.matches) {
      for (const value of GRADES) {
        expect(textOf(card(match)).includes(gradesLabel[value]), `${match.grades}: ${value}`).toBe(match.grades === value);
      }
    }
  });

  it.each(LANGUAGES)("show every notice, and only those of the result, in %s", async (language) => {
    const reply = response(kind);
    reply.matches[0].notices = NOTICES;
    reply.matches[1].notices = [];
    const copy = await openResultsV2(kind, reply, language);
    for (const notice of NOTICES) {
      expect(card(reply.matches[0])).toHaveTextContent(v2Copy(copy).notices[notice]);
      expect(card(reply.matches[1])).not.toHaveTextContent(v2Copy(copy).notices[notice]);
    }
  });

  it.each(LANGUAGES)("show what every filter removed in %s", async (language) => {
    const reply = response(kind);
    reply.filtered = FILTERS.map((filter, index) => ({ filter, removed: index + 11, only: index }));
    const copy = await openResultsV2(kind, reply, language);
    const { filtered, filteredTitle } = v2Copy(copy);
    expectInOrder(filteredTitle, ...reply.filtered.map(({ filter, removed, only }) => filtered[filter](removed, only)));
  });

  it("say nothing about filters that removed nothing", async () => {
    const copy = await openResultsV2(kind, { ...response(kind), filtered: [] });
    expect(pageText()).not.toContain(v2Copy(copy).filteredTitle);
  });
});

describe.each(KINDS)("invented values in the %s quiz", (kind) => {
  const withSample = (ranked: boolean, unranked: boolean) => {
    const reply = response(kind);
    reply.matches.forEach((match, index) => { match.sample_data = ranked && index === 1; });
    reply.unranked[0].sample_data = unranked;
    return reply;
  };

  it.each([[true, false], [false, true]])("are announced and marked (ranked %s, unranked %s)", async (ranked, unranked) => {
    const reply = withSample(ranked, unranked);
    const copy = await openResultsV2(kind, reply);
    const { sampleNotice, sampleTag } = v2Copy(copy);
    expect(screen.getByText(sampleNotice)).toBeVisible();
    for (const result of [...reply.matches, ...reply.unranked]) {
      expect(within(card(result)).queryAllByText(sampleTag)).toHaveLength(result.sample_data ? 1 : 0);
    }
  });

  it("are not mentioned when there are none", async () => {
    const copy = await openResultsV2(kind, withSample(false, false));
    expect(pageText()).toContain(v2Copy(copy).scoreMeaning);
    expect(pageText()).not.toContain(v2Copy(copy).sampleNotice);
    expect(pageText()).not.toContain(v2Copy(copy).sampleTag);
  });
});

describe.each(BOTH)("without ranked results in the $kind quiz in $language", ({ kind, language }) => {
  it("says that information is missing when there are results without a score", async () => {
    const reply = { ...response(kind), matches: [] };
    const copy = await openResultsV2(kind, reply, language);
    const { noneRanked, noMatch, unrankedTitle } = v2Copy(copy);
    expectInOrder(resultsTitle(copy, kind), noneRanked, unrankedTitle, nameOf(reply.unranked[0]));
    expect(pageText()).not.toContain(noMatch);
    expect(card(reply.unranked[0])).toBeInTheDocument();
  });

  it("says that nothing matches when nothing is left, and why", async () => {
    const reply = { ...response(kind), matches: [], unranked: [], total: { ranked: 0, unranked: 0 } };
    const copy = await openResultsV2(kind, reply, language);
    const { noneRanked, noMatch, unrankedTitle, filteredTitle, filtered } = v2Copy(copy);
    const [{ filter, removed, only }] = reply.filtered;
    expectInOrder(resultsTitle(copy, kind), noMatch, filteredTitle, filtered[filter](removed, only));
    expect(pageText()).not.toContain(noneRanked);
    expect(pageText()).not.toContain(unrankedTitle);
    expect(screen.getByRole("button", { name: copy.comparison.editAnswers })).toBeEnabled(); // the way out
  });
});

it.each(KINDS)("shows no title for unranked results of the %s quiz when there are none", async (kind) => {
  const copy = await openResultsV2(kind, { ...response(kind), unranked: [] });
  expect(pageText()).toContain(v2Copy(copy).scoreMeaning);
  expect(pageText()).not.toContain(v2Copy(copy).unrankedTitle);
});

it.each(BOTH)("says that nothing was answered instead of 0 of 0 criteria in the $kind quiz in $language", async ({ kind, language }) => {
  const reply = response(kind);
  const unranked = { ...reply.unranked[0], coverage: { known: 0, answered: 0 }, grades: null, notices: [] } as V2Result;
  unranked.components = unranked.components.map((each) => ({ ...each, status: "not_asked", points: null }));
  const copy = await openResultsV2(kind, { ...reply, matches: [], unranked: [unranked], filtered: [] }, language);
  const texts = v2Copy(copy);
  expect(card(unranked)).toHaveTextContent(texts.coverageNone);
  expect(card(unranked)).not.toHaveTextContent(texts.coverage(0, 0));
  for (const title of ["matches", "mismatches", "unknowns"] as const) expect(partsUnder(copy, unranked, title)).toEqual([]);
  // The missing information is the student's answers, not our data.
  expectInOrder(resultsTitle(copy, kind), texts.noAnswers, texts.noAnswersTitle, texts.noAnswersIntro, nameOf(unranked));
  expect(screen.getByRole("heading", { name: texts.noAnswersTitle })).toBeInTheDocument();
  for (const other of [texts.noneRanked, texts.unrankedTitle, texts.unrankedIntro, texts.noMatch]) expect(pageText()).not.toContain(other);
});

it.each(KINDS)("speaks of missing information in the %s quiz as soon as one result has an answered criterion", async (kind) => {
  const reply = response(kind);
  const [unranked] = reply.unranked;
  const other = {
    ...unranked, coverage: { known: 0, answered: 0 }, program_id: 9001, university_id: 9001,
    ...(kind === "quick" ? { university_name: "Sample Other" } : { program_name: "Sample Other" }),
  } as V2Result;
  const copy = await openResultsV2(kind, { ...reply, matches: [], unranked: [other, unranked] });
  const texts = v2Copy(copy);
  expectInOrder(texts.noneRanked, texts.unrankedTitle, texts.unrankedIntro);
  for (const key of ["noAnswers", "noAnswersTitle", "noAnswersIntro"] as const) {
    expect(texts[key], key).toEqual(expect.stringMatching(/\S/));
    expect(pageText()).not.toContain(texts[key]);
  }
});

it.each(LANGUAGES)("shows missing program facts as unknown in %s", async (language) => {
  const reply = response("full");
  reply.matches[0] = {
    ...reply.matches[0], duration_years: null, language: null, grades: null, notices: [], components: [part("field", 24, 30)],
  } as V2Result;
  await openResultsV2("full", reply, language);
  expect(textOf(card(reply.matches[0])).match(language === "en" ? /unknown/gi : /necunoscut/gi)).toHaveLength(2);
});

it("uses the singular for one program", async () => {
  const reply = response("quick");
  reply.matches[0].matching_programs = 1;
  reply.without_programs = 1;
  reply.filtered = [{ filter: "degree", removed: 1, only: 1 }];
  let copy = await openResultsV2("quick", reply);
  for (const language of LANGUAGES) {
    copy = await switchTo(language);
    expect(pageText()).toContain(v2Copy(copy).withoutPrograms(1));
    expect(pageText()).not.toMatch(ONE_AS_PLURAL[language]);
  }
});

it.each(KINDS)("follows the language without submitting the %s quiz again", async (kind) => {
  const reply = response(kind);
  const english = await openResultsV2(kind, reply);
  const requests = server.sent.length;
  const copy = await switchTo("ro");
  expectInOrder(resultsTitle(copy, kind), v2Copy(copy).scoreMeaning, v2Copy(copy).unrankedTitle);
  expect(pageText()).not.toContain(v2Copy(english).scoreMeaning);
  expect(card(reply.matches[0])).toHaveTextContent(v2Copy(copy).score(Math.round(reply.matches[0].match_score)));
  expect(server.sent).toHaveLength(requests);
});
