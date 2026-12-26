/**
 * The panel under a saved result of quiz version 2. Contract: docs/decisions/0028-free-explanations.md, "The page".
 * The English sentences are written out from it. The Romanian ones are only different, with the same facts in them.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExplanationPanel } from "@/components/llm/ExplanationPanel";
import { dictionaries, setLanguage } from "@/i18n";
import { explainResults } from "@/services/llm";
import type { Language } from "@/test/comparisonFixtures";
import { textOf } from "@/test/quizResults";
import { question } from "@/test/quizV2";
import { v2Copy } from "@/test/quizV2Copy";

vi.mock("@/services/llm", () => ({ explainResults: vi.fn() }));

const SENTENCES: Record<string, [matches: string, mismatches: string]> = {
  field: ["It is in the field that interests you most: Computing and IT.", "It is not in a field you chose."],
  subjects: ["It uses all the school subjects you chose.", "It uses few or none of the school subjects you chose."],
  activities: ["It includes all the activities you chose.", "It includes few or none of the activities you chose."],
  theory_practice: [
    "Its mix of theory and practice fits how you like to study.", "Its mix of theory and practice differs from how you like to study."],
  career_goal: ["It is linked to the career goal you chose.", "It is not linked to the career goal you chose."],
  cost: [
    "The yearly cost, about 7,000 EUR, is within your budget or at most 10% above it.",
    "The yearly cost, about 7,000 EUR, is more than 10% above your budget."],
  country: ["It is in a country you chose.", "It is not in a country you chose."],
};
const INTRO = "Based on your answers and our catalog, without AI. The catalog may have changed since you took the quiz.";
const COST_NOTE = "Yearly cost means tuition and living costs. Check it with the university.";
const DISCLAIMER = "These are preference matches, not predictions of admission.";
const NO_LONGER_MATCHES = "Its programs no longer fit your answers in our catalog.";
const NOT_IN_CATALOG = "This university is no longer in our catalog.";
const EMPTY = "This result has no university to explain. You can take the quiz again.";
const TITLES = ["matches", "mismatches", "unknowns"] as const;
const NAMES = ["Synthetic University A", "Synthetic University B", "Synthetic University C"];

type Fields = Partial<Record<(typeof TITLES)[number] | "notices", string[]>> &
  { grades?: string | null; yearly_cost_eur?: number | null; sample_data?: boolean };

const explained = (index: number, fields: Fields = {}) => ({
  rank: index + 1, university_id: index + 3, university_name: NAMES[index], status: "explained",
  program: { program_id: index + 14, program_name: `Synthetic Program ${index + 1}`, field: "computing_it" },
  matches: [], mismatches: [], unknowns: [], grades: null, notices: [], yearly_cost_eur: null, sample_data: false, ...fields,
});
const special = (index: number, status: string) => ({
  ...explained(index), status, program: null, university_id: status === "not_in_catalog" ? null : index + 3,
});

async function show(universities: object[], language: Language = "en") {
  act(() => setLanguage(language));
  // The type of the first contract does not know this answer.
  vi.mocked(explainResults).mockResolvedValue(
    { schema_version: "2", quiz_result_id: 12, method: "deterministic", universities } as unknown as Awaited<ReturnType<typeof explainResults>>);
  const { container } = render(<ExplanationPanel quizResultId={12} />);
  fireEvent.click(screen.getByRole("button", { name: dictionaries[language].explanation.explain }));
  await screen.findByRole("heading", { name: dictionaries[language].explanation.heading });
  return container;
}

const count = (text: string, part: string) => text.split(part).length - 1;
/** What the panel says about one university. */
function about(index: number) {
  const part = screen.getByRole("heading", { name: new RegExp(NAMES[index]) }).closest("li, article");
  expect(part, "the university is a list item or an article").not.toBeNull();
  return textOf(part!);
}
/** The text under each title that is shown, without the sentences about grades and the notices. */
function sections(text: string, language: Language = "en") {
  const texts = v2Copy(dictionaries[language]);
  const ends = [...Object.values(texts.gradesLabel), ...Object.values(texts.notices), texts.sampleTag, ...TITLES.map((title) => texts[title])];
  return Object.fromEntries(TITLES.filter((title) => text.includes(texts[title])).map((title) => {
    const rest = text.slice(text.indexOf(texts[title]) + texts[title].length);
    const end = Math.min(...ends.map((each) => rest.indexOf(each)).filter((at) => at >= 0), rest.length);
    return [title, rest.slice(0, end).trim()];
  }));
}
/** Every piece of text on the panel, in order. */
function pieces(container: HTMLElement) {
  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const found: string[] = [];
  while (walker.nextNode()) if (/\p{L}/u.test(walker.currentNode.textContent!)) found.push(walker.currentNode.textContent!.trim());
  return found;
}

/** Every part with a sentence, three at each university: once where it matches and once where it does not. */
const parts = Object.keys(SENTENCES);
const thirds = [parts.slice(0, 3), parts.slice(3, 6), parts.slice(6)];
const everyPart = () => thirds.map((own, index) => explained(index, {
  matches: own, mismatches: thirds[(index + 1) % 3], yearly_cost_eur: 7000,
}));

beforeEach(() => vi.mocked(explainResults).mockReset());
afterEach(() => act(() => setLanguage("en")));

it("has the sentence of the contract for each part, and says once what the cost means", async () => {
  const container = await show(everyPart());

  for (const [index, own] of thirds.entries()) {
    expect(about(index)).toMatch(new RegExp(`^\\D*${index + 1}\\D.*${NAMES[index]}.*Best matching program: Synthetic Program ${index + 1}`));
    expect(sections(about(index))).toEqual({
      matches: own.map((part) => SENTENCES[part][0]).join(" "),
      mismatches: thirds[(index + 1) % 3].map((part) => SENTENCES[part][1]).join(" "),
    });
  }
  const text = textOf(container);
  expect(text).toMatch(new RegExp(NAMES.join(".*")));
  expect([INTRO, COST_NOTE, DISCLAIMER].map((each) => count(text, each))).toEqual([1, 1, 1]);
  // Of the first version's panel
  for (const label of ["Generated from your match scores", "What this is based on", "Contains invented values"]) expect(text).not.toContain(label);
  expect(text).not.toMatch(/undefined|null|NaN|[a-z]_[a-z]/);
  await waitFor(() => expect(screen.getByRole("heading", { name: "Why these universities" })).toHaveFocus());
});

it("says the same in Romanian, with its amounts and names", async () => {
  const universities = [...everyPart().slice(0, 2), explained(2, {
    unknowns: ["career_goal", "city"], grades: "below", notices: ["assumed_eu_fee"], sample_data: true })];
  const container = await show(universities);
  const english = pieces(container);
  act(() => setLanguage("ro"));

  const romanian = pieces(container);
  expect(romanian).toHaveLength(english.length);
  const same = romanian.filter((piece, at) => piece === english[at]);
  expect(same.filter((piece) => !/^(\d+\. )?Synthetic (University|Program)/.test(piece))).toEqual([]);
  const text = textOf(container);
  expect(text).toContain(question("fields", "ro").labels!.computing_it);
  expect(count(text, "7.000")).toBe(2);
  expect(text).not.toMatch(/7,000|undefined|null|NaN|[a-z]_[a-z]/);
  expect(sections(about(2), "ro")).toEqual({ unknowns: "Obiectiv profesional Oraș" });
  expect(explainResults).toHaveBeenCalledTimes(1);
});

it("names what is unknown, and any part that has no sentence", async () => {
  const container = await show([explained(0, { matches: ["class_size"], unknowns: ["career_goal", "country"] })]);
  expect(sections(about(0))).toEqual({ matches: "Class size", unknowns: "Career goal Country" });
  for (const list of container.querySelectorAll("ul, ol")) expect(list).not.toBeEmptyDOMElement();
});

it.each([
  ["meets", { matches: ["subjects", "grades"] }], ["below", { mismatches: ["subjects", "grades"] }],
  ["slightly_below", {}], ["unknown", { unknowns: ["cost", "grades"] }],
] as const)("has the sentence about grades that are %s once", async (grades, lists) => {
  await show([explained(0, { ...lists, grades } as Fields)]);
  const { gradesLabel } = v2Copy(dictionaries.en);
  expect(Object.values(gradesLabel).filter((sentence) => about(0).includes(sentence))).toEqual([gradesLabel[grades]]);
  expect(count(about(0), gradesLabel[grades])).toBe(1);
});

it("has the sentence about grades in the list that has grades, or else after the lists", async () => {
  const { gradesLabel, notices } = v2Copy(dictionaries.en);
  await show([
    explained(0, { matches: ["grades"], grades: "meets" }), explained(1, { mismatches: ["country", "grades"], grades: "below", unknowns: ["cost"] }),
    explained(2, { matches: ["subjects"], unknowns: ["cost"], grades: "slightly_below", notices: ["cost_unknown"] }),
  ]);
  const after = (index: number) => about(index).split(`Synthetic Program ${index + 1} `)[1];
  expect(after(0)).toBe(`What matches ${gradesLabel.meets}`);
  expect(after(1)).toBe(`What does not match ${SENTENCES.country[1]} ${gradesLabel.below} What we don't know Yearly cost`);
  expect(after(2)).toBe(
    `What matches ${SENTENCES.subjects[0]} What we don't know Yearly cost ${gradesLabel.slightly_below} ${notices.cost_unknown}`);
});

it.each([["en", "7,001"], ["ro", "7.001"]] as const)("rounds the cost to whole euros in %s", async (language, amount) => {
  await show([explained(0, { matches: ["cost"], yearly_cost_eur: 7000.75 })], language);
  expect(about(0).match(/\d[\d.,]*(?= EUR)/g)).toEqual([amount]);
});

it.each(["en", "ro"] as const)("names the part when the main field is \"other\", in %s", async (language) => {
  const program = { program_id: 14, program_name: "Synthetic Program 1", field: "other" };
  await show([{ ...explained(0, { matches: ["field"] }), program }], language);
  expect(sections(about(0), language)).toEqual({ matches: v2Copy(dictionaries[language]).parts.field });
});

it("shows notices and the tag for invented values only where they belong", async () => {
  const notices = ["cost_unknown", "language_level_unknown"];
  await show([explained(0), explained(1, { notices, sample_data: true })]);
  const texts = v2Copy(dictionaries.en);
  const shown = (index: number) => [texts.sampleTag, ...Object.values(texts.notices)].filter((each) => about(index).includes(each));
  expect(shown(0)).toEqual([]);
  expect(shown(1).sort()).toEqual([texts.sampleTag, ...notices.map((notice) => texts.notices[notice])].sort());
});

it("explains the cost only if an amount is shown", async () => {
  const container = await show([explained(0, { matches: ["subjects"], yearly_cost_eur: 7000 }), explained(1, { unknowns: ["cost"] })]);
  expect(sections(about(1))).toEqual({ unknowns: "Yearly cost" });
  expect(textOf(container)).not.toMatch(/7,000|Yearly cost means/);
});

it("says why a university is not explained, in both languages", async () => {
  const container = await show([special(0, "no_longer_matches"), explained(1), special(2, "not_in_catalog")]);
  expect(about(0)).toMatch(new RegExp(`${NAMES[0]} ${NO_LONGER_MATCHES}$`));
  expect(about(2)).toMatch(new RegExp(`${NAMES[2]} ${NOT_IN_CATALOG}$`));
  act(() => setLanguage("ro"));
  const text = textOf(container);
  expect(text).not.toMatch(/no longer|Best matching|undefined|null/);
  for (const index of [0, 2]) expect(about(index).split(NAMES[index])[1]).toMatch(/\p{L}{3}/u);
});

it("says that a result without universities has nothing to explain", async () => {
  const container = await show([]);
  expect(count(textOf(container), EMPTY)).toBe(1);
  expect(screen.queryAllByRole("listitem")).toEqual([]);
  await waitFor(() => expect(screen.getByRole("heading", { name: "Why these universities" })).toHaveFocus());
  act(() => setLanguage("ro"));
  expect(textOf(container)).not.toMatch(/no university|take the quiz/);
});
