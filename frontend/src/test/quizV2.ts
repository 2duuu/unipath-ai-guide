/**
 * Version 2 of the quiz on the real site (docs/decisions/0018-quiz-v2-pages.md). Only HTTP is fake.
 *
 * quizV2.json holds the backend's own responses to synthetic answers, with QUIZ_SAMPLE_DATA=true. They
 * are shortened (fewer countries, cities, questions and results) and the universities are renamed. The
 * unranked results come from the same answers without the sample data.
 */
import { expect } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { SNAPSHOT_V2, comparisonOf } from "./comparisonV2";
import data from "./quizV2.json";
import { USER, click, expectPath, openSite, server, textOf, type Copy } from "./quizResults";
import { v2Copy } from "./quizV2Copy";

export const INITIAL = "/api/questions/initial";
export const SUBMIT_QUICK = "/api/submit/initial";
export const EXTENDED = "/api/questions/extended";
export const SUBMIT_FULL = "/api/submit/extended";
export const SAVE = "/api/quiz/save-attempt";
/** Where an earlier version of the site kept a quiz that waited for a sign-in. Nothing may write it now. */
export const PENDING = "pendingQuizSave";

export interface V2Question {
  id: string; type: string; question: string; options: string[];
  labels: Record<string, string>; descriptions: Record<string, string>;
  max_selections?: number; exclusive?: string[]; max_length?: number; levels?: string[]; cities?: string[];
  ranges?: Record<string, string[]>; range_labels?: Record<string, Record<string, string>>;
}
export type Kind = "quick" | "full";
export const KINDS: Kind[] = ["quick", "full"];
export type V2Response = typeof data.quickResults & typeof data.fullResults;
export type V2Result = V2Response["matches"][number];
export type Part = Omit<V2Result["components"][number], "points"> & { points: number | null };

const all = (language: Language) => [
  ...data.quickQuestions[language], ...data.fullQuestions[language], data.textQuestion[language],
] as unknown as V2Question[];
export const question = (id: string, language: Language = "en") => all(language).find((each) => each.id === id)!;
export const COURSE = data.fullQuestions.en.at(-1)!.id;

/** A copy of the backend's response, which a test may change. The student has the full comparison; a free one's: freeComparison.ts */
export const response = (kind: Kind) =>
  ({ access: "full", ...structuredClone(kind === "quick" ? data.quickResults : data.fullResults) }) as unknown as V2Response;
export const nameOf = (result: V2Result) => result.program_name ?? result.university_name;

/** Offers these questions in the language that a request asks for, as the backend does. */
export function offer(kind: Kind, ids: string[], version = 2) {
  Object.defineProperty(server.replies, kind === "quick" ? INITIAL : EXTENDED, {
    configurable: true,
    enumerable: true,
    get: () => {
      const language = server.sent.at(-1)!.headers.get("Accept-Language") as Language;
      const questions = ids.map((id) => question(id, language));
      return kind === "quick" ? { questions, quiz_version: version } : { questions };
    },
  });
}
/** Submitting gives these results; those of the full quiz come with the data to compare them. */
export const replyWith = (kind: Kind, reply: V2Response) => {
  server.replies[kind === "quick" ? SUBMIT_QUICK : SUBMIT_FULL] =
    kind === "quick" ? reply : { ...reply, comparison: comparisonOf(reply), snapshot: SNAPSHOT_V2 };
};

// --- Controls ---

const squash = (text: string) => text.replace(/\s+/g, " ").trim();
/** The group of controls with this name, or the text field, which needs no group. */
export function queryGroup(name: string) {
  const options = { name: (found: string) => squash(found) === squash(name) };
  return (["group", "radiogroup", "textbox"] as const).flatMap((role) => screen.queryAllByRole(role, options))[0] ?? null;
}
export function group(name: string) {
  const found = queryGroup(name);
  if (!found) throw new Error(`No group is named "${name}"`);
  return found;
}
/** Waits for the question. Its text is the name of its group of controls. */
export const findQuestion = (id: string, language: Language = "en") => waitFor(() => group(question(id, language).question));

export const radio = (groupName: string, name: string) => within(group(groupName)).getByRole<HTMLInputElement>("radio", { name });
export function control(id: string, option: string, language: Language = "en") {
  const { type, question: text, labels } = question(id, language);
  const role = type === "fields" || type === "multiple_choice" ? "checkbox" : "radio";
  return within(group(text)).getByRole<HTMLInputElement>(role, { name: labels[option] });
}
export const cityBox = (copy: Copy, city: string) =>
  within(group(v2Copy(copy).cities)).getByRole<HTMLInputElement>("checkbox", { name: city });
export const levelSelect = (option: string, language: Language = "en") => {
  const { question: text, labels } = question("languages", language);
  return within(group(text)).getByRole<HTMLSelectElement>("combobox", { name: labels[option] });
};
/** The first entry means "I don't study in it"; the levels follow in the backend's order. */
export function setLevel(option: string, level: string | null, language: Language = "en") {
  const select = levelSelect(option, language);
  const index = level === null ? 0 : question("languages").levels!.indexOf(level) + 1;
  fireEvent.change(select, { target: { value: select.options[index].value } });
}
export const textField = (language: Language = "en") =>
  screen.getByRole<HTMLInputElement>("textbox", { name: question("interest_text", language).question });

/** The button that goes on, whatever it says now. */
export function forward(copy: Copy) {
  const { next, submit } = copy.quiz;
  const names = [next, submit, (copy.quiz as { v2?: { skip: string } }).v2?.skip];
  return screen.getByRole<HTMLButtonElement>("button", { name: (name) => names.includes(name) });
}
export const goOn = (copy: Copy) => fireEvent.click(forward(copy));
export const goBack = (copy: Copy) => click(copy.quiz.previous);
export const statusText = () => screen.queryAllByRole("status").map(textOf).join(" ");

// --- Answers ---

type Fields = { options: string[]; main: string };
type Grades = { diploma: string; range?: string };
type Level = { language: string; level: string };
type Place = { kind: string; cities?: string[] };
export type Answers = Record<string, string | string[] | Fields | Grades | Level[] | Place>;

export const PRIVATE_TEXT = "synthetic private wish";
export const QUICK_ANSWERS: Answers = {
  degree: "bachelor",
  fields: { options: ["computing_it", "engineering"], main: "engineering" },
  subjects: ["mathematics", "physics"],
  grades: { diploma: "ro_bac", range: "9_9.49" },
  budget: "up_to_10000",
  countries: ["DE", "RO"],
  languages: [{ language: "en", level: "B2" }, { language: "ro", level: "native" }],
};
export const FULL_ANSWERS: Answers = {
  teaching_formats: ["laboratory", "project_based"],
  class_size: "small",
  interest_text: PRIVATE_TEXT,
  place: { kind: "cities", cities: ["Cluj-Napoca"] },
  support: ["dorm", "scholarship"],
  [COURSE]: "high",
};
export const answersOf = (kind: Kind) => (kind === "quick" ? QUICK_ANSWERS : FULL_ANSWERS);

/** Answers the question on screen with its controls. */
export function give(copy: Copy, id: string, answer: Answers[string], language: Language = "en") {
  const { type, range_labels } = question(id, language);
  if (type === "text") fireEvent.change(textField(language), { target: { value: answer as string } });
  else if (type === "choice") fireEvent.click(control(id, answer as string, language));
  else if (type === "multiple_choice") (answer as string[]).forEach((option) => fireEvent.click(control(id, option, language)));
  else if (type === "languages") (answer as Level[]).forEach((each) => setLevel(each.language, each.level, language));
  else if (type === "fields") {
    const { options, main } = answer as Fields;
    options.forEach((option) => fireEvent.click(control(id, option, language)));
    if (options.length > 1) fireEvent.click(radio(v2Copy(copy).mainField, question(id, language).labels[main]));
  } else if (type === "grades") {
    const { diploma, range } = answer as Grades;
    fireEvent.click(control(id, diploma, language));
    if (range) fireEvent.click(radio(v2Copy(copy).gradeRange, range_labels![diploma][range]));
  } else {
    const { kind, cities = [] } = answer as Place;
    fireEvent.click(control(id, kind, language));
    cities.forEach((city) => fireEvent.click(cityBox(copy, city)));
  }
}

/** The controls show exactly this answer; undefined means none. */
export function expectAnswer(copy: Copy, id: string, answer: Answers[string] | undefined, language: Language = "en") {
  const { type, options, labels, range_labels, levels, cities } = question(id, language);
  if (type === "text") return expect(textField(language)).toHaveValue((answer as string) ?? "");
  if (type === "languages") {
    const given = Object.fromEntries(((answer ?? []) as Level[]).map((each) => [each.language, each.level]));
    const shown = Object.fromEntries(options.map((each) => [each, levelSelect(each, language).selectedIndex]));
    return expect(shown).toEqual(Object.fromEntries(options.map((each) => [each, given[each] ? levels!.indexOf(given[each]) + 1 : 0])));
  }
  const { options: several, main, diploma, range, kind, cities: chosen = [] } = (answer ?? {}) as Partial<Fields & Grades & Place>;
  const expected = typeof answer === "string" ? [answer] : Array.isArray(answer) ? answer : several ?? [diploma ?? kind];
  expect(options.filter((option) => control(id, option, language).checked).sort())
    .toEqual((expected as string[]).filter(Boolean).sort());
  if (several?.length > 1) expect(radio(v2Copy(copy).mainField, labels[main!])).toBeChecked();
  if (range) expect(radio(v2Copy(copy).gradeRange, range_labels![diploma!][range])).toBeChecked();
  if (kind === "cities") expect(cities!.filter((city) => cityBox(copy, city).checked)).toEqual(chosen);
}

const order = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(order).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1))
    : value && typeof value === "object"
      ? Object.fromEntries(Object.entries(value).map(([key, each]) => [key, order(each)]))
      : value;
/** Without the order of chosen options, which has no meaning. */
export const sameAnswers = (answers: unknown) => order(answers) as Answers;
const bodies = (url: string) => server.requests(url).map((config) => JSON.parse(config.data));
/** Every submission, with its answers by question ID. A question that is sent twice fails. */
export const submitted = (kind: Kind) =>
  bodies(kind === "quick" ? SUBMIT_QUICK : SUBMIT_FULL).map(({ answers, ...rest }) => {
    const ids = answers.map((each: { question_id: string }) => each.question_id);
    expect(new Set(ids).size).toBe(ids.length);
    return { ...rest, answers: sameAnswers(Object.fromEntries(answers.map((each) => [each.question_id, each.answer]))) };
  });
export const saved = () => bodies(SAVE).map((body) => ({ ...body, quiz_answers: sameAnswers(body.quiz_answers) }));

// --- Journeys ---

export const resultsTitle = (copy: Copy, kind: Kind) =>
  kind === "quick" ? copy.quiz.universityResultsTitle : copy.quiz.programResultsTitle;
export const findResults = (copy: Copy, kind: Kind) => screen.findByRole("heading", { level: 1, name: resultsTitle(copy, kind) });

/** Opens the quiz with these questions of the quick quiz. */
export async function openV2(ids: string[], language: Language = "en") {
  offer("quick", ids);
  const copy = await openSite("/quiz", language);
  await findQuestion(ids[0], language);
  return copy;
}

/** Answers these questions, starting from the first, and submits. */
export async function complete(copy: Copy, kind: Kind, answers: Answers, language: Language = "en") {
  for (const [id, answer] of Object.entries(answers)) {
    await findQuestion(id, language);
    give(copy, id, answer, language);
    goOn(copy);
  }
  await findResults(copy, kind);
}

/** From the quick quiz's results to the first question of the full quiz. */
export async function startFull(copy: Copy, ids: string[], language: Language = "en") {
  offer("full", ids);
  click(copy.quiz.takeExtended);
  await findQuestion(ids[0], language);
}

/** Opens a quiz's results by skipping one question in each quiz up to it. */
export async function openResultsV2(kind: Kind, reply = response(kind), language: Language = "en") {
  replyWith("quick", kind === "quick" ? reply : response("quick"));
  const copy = await openV2(["degree"], language);
  goOn(copy);
  await findResults(copy, "quick");
  if (kind === "full") {
    replyWith("full", reply);
    await startFull(copy, ["class_size"], language);
    goOn(copy);
    await findResults(copy, "full");
  }
  return copy;
}

/** Takes a quiz up to its results with every answer of `answersOf`. */
export async function takeQuiz(kind: Kind, language: Language = "en") {
  replyWith("quick", response("quick"));
  replyWith("full", response("full"));
  const copy = await openV2(Object.keys(QUICK_ANSWERS), language);
  await complete(copy, "quick", QUICK_ANSWERS, language);
  if (kind === "full") {
    await startFull(copy, Object.keys(FULL_ANSWERS), language);
    await complete(copy, "full", FULL_ANSWERS, language);
  }
  return copy;
}

export async function switchTo(language: Language) {
  const { setLanguage, getCopy } = await import("@/i18n");
  await act(async () => setLanguage(language));
  return getCopy();
}

/** From the sign-in page, until this many waiting quizzes are saved. */
export async function signIn(copy: Copy, quizzes = 1) {
  await expectPath("/login");
  for (const [id, value] of [["username", USER.username], ["password", "synthetic-pass-1"]]) {
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  }
  click(copy.auth.login.submit);
  await waitFor(() => expect(server.requests(SAVE)).toHaveLength(quizzes));
}

// --- Results ---

/** Everything on the page that a screen reader gets, without the site's header and footer. */
export function pageText() {
  const page = document.body.cloneNode(true) as HTMLElement;
  page.querySelectorAll("nav, footer").forEach((each) => each.remove());
  return textOf(page);
}

/** A result: the list item or article around the heading with its name. */
export function card(result: V2Result): HTMLElement {
  const headings = screen.getAllByRole("heading").filter((each) => textOf(each).includes(nameOf(result)));
  expect(headings).toHaveLength(1);
  const found = headings[0].closest<HTMLElement>("li, article");
  expect(found).not.toBeNull();
  return found!;
}

/** The parts named under one of a result's titles, in order; [] if the title is not there. */
export function partsUnder(copy: Copy, result: V2Result, title: "matches" | "mismatches" | "unknowns") {
  const texts = v2Copy(copy);
  const text = textOf(card(result));
  const start = text.indexOf(texts[title]);
  if (start < 0) return [];
  const others = [
    texts.matches, texts.mismatches, texts.unknowns, texts.allCriteria, texts.sampleTag,
    ...Object.values(texts.gradesLabel), ...Object.values(texts.notices),
  ];
  const end = Math.min(text.length, ...others.map((each) => text.indexOf(each, start + 1)).filter((index) => index > start));
  let section = text.slice(start + texts[title].length, end);
  const found: [number, string][] = [];
  // Longest names first, because one may be part of another.
  for (const [id, name] of Object.entries(texts.parts).sort(([, a], [, b]) => b.length - a.length)) {
    const index = section.indexOf(name);
    if (index < 0) continue;
    found.push([index, id]);
    section = section.slice(0, index) + " ".repeat(name.length) + section.slice(index + name.length);
  }
  return found.sort(([a], [b]) => a - b).map(([, id]) => id);
}
