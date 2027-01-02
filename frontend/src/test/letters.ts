/**
 * The motivation letter on the real site (docs/decisions/0033-motivation-letter.md and 0041-the-whole-letter-from-the-answers.md). Only HTTP is fake, as in training.ts.
 * lettersText.json holds the strings that the contract fixes; those of the CV are in trainingText.json. All texts are invented.
 */
import { expect, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { account, addApplication, links, type Application } from "./applications";
import { say } from "./documents";
import { openSite, server, textOf } from "./quizResults";
import texts from "./lettersText.json";
import { CV_TEXT, button, cvAccount, fakeAi, flush, heading, main, page } from "./training";

export const LETTER_TEXT = texts;
export const LETTERS = "/cv-and-letter-training/motivation-letter";
export const SECTIONS = ["opening", "field", "experiences", "program", "next"] as const;
export type Section = (typeof SECTIONS)[number];
export type LetterPart = Section | "details";
export type LetterStep = LetterPart | "letter" | "preview";
export const STEPS: LetterStep[] = [...SECTIONS, "letter", "details", "preview"];
export interface Answer { about: string; question: string; answer: string }
export interface SectionContent { answers: Answer[]; text: string; draft: string | null }
export const DETAILS = {
  language: "en", greeting: "", closing: "", name: "", email: "", phone: "", program: "", university: "", min: null as number | null, max: null as number | null, unit: "words",
};
export type Details = typeof DETAILS;
export interface HistoryRow {
  id: number; section: Section; kind: "version" | "ai_draft" | "copied"; text: string; answers: Answer[]; draft: string | null; copied_from: string | null;
  started_at: string; updated_at: string;
}
export type LetterApplication = Application;

// --- The server ---

export const letterApi = ({ id }: { id: number }, rest = "") => `/api/training/letters/${id}${rest && `/${rest}`}`;
const histories = new Map<number, HistoryRow[]>();
let revisions = 0;

export const section = (values: Partial<SectionContent> = {}): SectionContent => ({ answers: [], text: "", draft: null, ...values });
export const topicsOf = (which: Section) => Object.keys(texts.en.questions[which]);
export const questionOf = (language: Language, which: Section, about: string) => (texts[language].questions[which] as Record<string, string>)[about];
/** Answers to the first questions of the section, one after another. */
export const answered = (which: Section, ...answers: string[]): Answer[] =>
  answers.map((answer, index) => ({ about: topicsOf(which)[index], question: questionOf("en", which, topicsOf(which)[index]), answer }));

/** Saves a part in the account, as this student did before or another tab does now. Every value that is not given is empty. */
export function savedLetter(application: Application, part: "details", content: Partial<Details>): void;
export function savedLetter(application: Application, part: Section, content: Partial<SectionContent>): void;
export function savedLetter(application: Application, part: LetterPart, content: object) {
  (account.letters[application.id] ??= {})[part] = {
    content: part === "details" ? { ...DETAILS, ...content } : section(content), revision: `letter-${++revisions}`, saved_at: "2027-01-10T09:00:00Z",
  };
}
export const savedPartOf = (application: Application, part: Section) => account.letters[application.id]?.[part]?.content as SectionContent | undefined;
export const savedDetails = (application: Application) => account.letters[application.id]?.details?.content as Details | undefined;

/** An application whose letter can be saved, as the contract says. */
export function addProgram(program_name: string, university_name: string): Application {
  const application = addApplication({ program_name, university_name });
  const { id } = application;
  histories.set(id, []);
  server.replies[`GET ${letterApi(application, "history")}`] = () => structuredClone({ history: histories.get(id) });
  server.replies[`DELETE ${letterApi(application, "history")}`] = () => {
    histories.set(id, []);
    return { deleted: true };
  };
  server.replies[`DELETE ${letterApi(application)}`] = () => {
    delete account.letters[id];
    histories.set(id, []);
    return { deleted: true };
  };
  server.replies[`POST ${letterApi(application, "copy")}`] = () => {
    const { from } = JSON.parse(server.requests(letterApi(application, "copy"), "POST").at(-1)!.data);
    const source = account.letters[from];
    for (const part of ["opening", "field", "experiences", "next"] as const) if (source[part]) savedLetter(application, part, source[part].content);
    if (source.details && !account.letters[id]?.details) {
      const { language, name, email, phone, closing } = source.details.content as Details;
      savedLetter(application, "details", { language, name, email, phone, closing });
    }
    return structuredClone({ letter: account.letters[id] });
  };
  for (const part of [...SECTIONS, "details"] as LetterPart[]) {
    const url = letterApi(application, part);
    const isSame = (content: object) => JSON.stringify(account.letters[id]?.[part]?.content) === JSON.stringify(content);
    server.failures[`PUT ${url}`] = ({ data }) => {
      if (cvAccount.failure) return cvAccount.failure;
      const { content, revision } = JSON.parse(data);
      return isSame(content) || revision === (account.letters[id]?.[part]?.revision ?? null) ? undefined : { status: 409 };
    };
    server.replies[`PUT ${url}`] = () => {
      const { content } = JSON.parse(server.requests(url, "PUT").at(-1)!.data);
      if (!isSame(content)) (savedLetter as (a: Application, p: LetterPart, c: object) => void)(application, part, content);
      return structuredClone(account.letters[id][part]);
    };
  }
  return application;
}
/** What the server wrote down, oldest first. */
export function addHistory(application: Application, ...rows: (Partial<HistoryRow> & Pick<HistoryRow, "section" | "kind" | "text">)[]) {
  const history = histories.get(application.id)!;
  for (const row of rows) {
    const time = `2027-01-0${history.length + 1}T10:15:00Z`;
    history.push({ id: history.length + 1, answers: [], draft: null, copied_from: null, started_at: time, updated_at: time, ...row });
  }
}
export const historyOf = (application: Application) => histories.get(application.id)!;
export const letterPuts = (application: Application, part: LetterPart) => server.requests(letterApi(application, part), "PUT").map(({ data }) => JSON.parse(data));

/** What the AI answers. Without any of them, all are null. */
export interface Interviewed { question?: string | null; about?: string; paragraph?: string; fallback_reason?: string }
export const interviewerOf = (application: Application) =>
  fakeAi<Interviewed>(letterApi(application, "interview"), { question: null, about: null, paragraph: null, fallback_reason: null });

// --- The page ---

export const nameOf = ({ program_name, university_name }: Application) => `${program_name}, ${university_name}`;
export async function openLetters(language: Language = "en") {
  const copy = await openSite(LETTERS, language);
  await screen.findByRole("heading", { level: 1, name: texts[language].title });
  await flush();
  return copy;
}
/** The names of the applications in the list to choose from. */
export const offered = () => heading(2).map(textOf);
export async function chooseLetter(application: Application, language: Language = "en") {
  fireEvent.click(await page().findByRole("link", { name: nameOf(application) }));
  await waitFor(() => expect(main().textContent).toContain(say(texts[language].for, { program: application.program_name, university: application.university_name })));
  await flush();
}
/** Opens the letter from the list, and one of its steps. */
export async function openLetter(application: Application, step?: LetterStep, language: Language = "en") {
  const copy = await openLetters(language);
  await chooseLetter(application, language);
  if (step) await goTo(step, language);
  return copy;
}
export const querySteps = (language: Language = "en") => screen.queryByRole("navigation", { name: texts[language].steps });
export const stepButtons = (language: Language = "en") => within(querySteps(language)!).getAllByRole("button");
const isNameOf = (language: Language, step: LetterStep) => (name: string) =>
  [texts[language].parts[step], say(CV_TEXT[language].written, { step: texts[language].parts[step] })].includes(name);
export function expectStep(step: LetterStep, language: Language = "en") {
  const current = stepButtons(language).filter((each) => each.getAttribute("aria-current") === "step");
  expect(current).toEqual([within(querySteps(language)!).getByRole("button", { name: isNameOf(language, step) })]);
  expect(heading(2, texts[language].parts[step])).toHaveLength(1);
}
export async function goTo(step: LetterStep, language: Language = "en") {
  await waitFor(() => expect(querySteps(language)).not.toBeNull());
  fireEvent.click(within(querySteps(language)!).getByRole("button", { name: isNameOf(language, step) }));
  await waitFor(() => expectStep(step, language));
}
/** "Your text". */
export const textField = (language: Language = "en") => page().getByRole<HTMLTextAreaElement>("textbox", { name: texts[language].text });
export const typeText = (value: string, language: Language = "en") => fireEvent.change(textField(language), { target: { value } });
export const detail = (name: keyof typeof texts.en.fields, language: Language = "en") => page().getByRole<HTMLInputElement>("textbox", { name: texts[language].fields[name] });
/** Presses as with the keyboard, which leaves the focus on the button. */
export async function press(target: HTMLElement | string) {
  const found = typeof target === "string" ? button(target) : target;
  act(() => found.focus());
  fireEvent.click(found);
  await flush();
}
/** Chooses in a list or among radio buttons. */
export function choose(group: string, name: string) {
  const list = page().queryByRole<HTMLSelectElement>("combobox", { name: group });
  if (!list) return void fireEvent.click(within(page().getByRole("radiogroup", { name: group })).getByRole("radio", { name }));
  fireEvent.change(list, { target: { value: [...list.options].find((option) => textOf(option) === name)!.value } });
}
export function chosen(group: string) {
  const list = page().queryByRole<HTMLSelectElement>("combobox", { name: group });
  if (list) return textOf(list.selectedOptions[0]);
  const radio = within(page().getByRole("radiogroup", { name: group })).getByRole<HTMLInputElement>("radio", { checked: true });
  return textOf(radio.closest("label") ?? radio.labels![0]);
}
export const backToLetters = (language: Language = "en") => links(LETTERS).filter((link) => textOf(link).includes(texts[language].all));
/** Checks that each comes after the one before it. */
export function inOrder(whole: string, parts: string[]) {
  let from = 0;
  for (const part of parts) {
    const at = whole.indexOf(part, from);
    expect(at, `"${part}" after ${from} in ${whole}`).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
}
/** Everything that was put where others could read it. */
export const watchConsole = () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}));
  return () => spies.flatMap(({ mock }) => mock.calls.flat().map(String));
};
