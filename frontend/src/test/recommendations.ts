/**
 * The help with the recommendation letter on the real site (docs/decisions/0034-recommendation-letter.md). Only HTTP is fake, as in training.ts.
 * recommendationsText.json holds the strings that the contract fixes; those of the CV and the motivation letter are in trainingText.json and
 * lettersText.json. All texts are invented.
 */
import { expect } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { account, links, type Application } from "./applications";
import { say } from "./documents";
import { LETTER_TEXT, addProgram, nameOf } from "./letters";
import { openSite, server, textOf } from "./quizResults";
import texts from "./recommendationsText.json";
import { CV_TEXT, cvAccount, flush, heading, main, page } from "./training";

export const REQUEST_TEXT = texts;
export const RECOMMENDATIONS = "/cv-and-letter-training/recommendation-letter";
export const PARTS = ["teacher", "facts", "request"] as const;
export type Part = (typeof PARTS)[number];
export type Step = Part | "preview";
export const STEPS: Step[] = [...PARTS, "preview"];
/** Each part as it is without a saved one. */
export const EMPTY = {
  teacher: { language: "ro", name: "", subject: "", know: "" },
  facts: { name: "", email: "", program: "", university: "", needed_by: "", send: "", work: "", achievements: "", plans: "", mention: "" },
  request: { text: "" },
};
type Contents = typeof EMPTY;

// --- The server ---

export const requestApi = ({ id }: { id: number }, part = "") => `/api/training/recommendations/${id}${part && `/${part}`}`;
let revisions = 0;
/** Saves a part in the account, as this student did before or another tab does now. Every value that is not given is empty. */
export function savedRequest<P extends Part>(application: Application, part: P, content: Partial<Contents[P]>) {
  (account.recommendations[application.id] ??= {})[part] = {
    content: { ...EMPTY[part], ...content }, revision: `request-${++revisions}`, saved_at: "2027-01-10T09:00:00Z",
  };
}
export const savedOf = <P extends Part>(application: Application, part: P) => account.recommendations[application.id]?.[part]?.content as Contents[P] | undefined;
export const requestPuts = (application: Application, part: Part) => server.requests(requestApi(application, part), "PUT").map(({ data }) => JSON.parse(data));

/** An application whose request and motivation letter can be saved, as the contracts say. */
export function addTarget(program_name: string, university_name: string): Application {
  const application = addProgram(program_name, university_name);
  const { id } = application;
  server.replies[`DELETE ${requestApi(application)}`] = () => {
    delete account.recommendations[id];
    return { deleted: true };
  };
  for (const part of PARTS) {
    const url = requestApi(application, part);
    const isSame = (content: Record<string, string>) => {
      const saved = savedOf(application, part) as Record<string, string> | undefined;
      return saved !== undefined && Object.keys({ ...saved, ...content }).every((key) => saved[key] === content[key]);
    };
    server.failures[`PUT ${url}`] = ({ data }) => {
      if (cvAccount.failure) return cvAccount.failure;
      const { content, revision } = JSON.parse(data);
      return isSame(content) || revision === (account.recommendations[id]?.[part]?.revision ?? null) ? undefined : { status: 409 };
    };
    server.replies[`PUT ${url}`] = () => {
      const { content } = JSON.parse(server.requests(url, "PUT").at(-1)!.data);
      expect(Object.keys(content).sort(), `the fields of "${part}"`).toEqual(Object.keys(EMPTY[part]).sort());
      if (!isSame(content)) savedRequest(application, part, content);
      return structuredClone(account.recommendations[id][part]);
    };
  }
  return application;
}

// --- The page ---

export async function openRequests(language: Language = "en") {
  const copy = await openSite(RECOMMENDATIONS, language);
  await screen.findByRole("heading", { level: 1, name: texts[language].title });
  await flush();
  return copy;
}
export async function chooseRequest(application: Application, language: Language = "en") {
  fireEvent.click(await page().findByRole("link", { name: nameOf(application) }));
  await waitFor(() => expect(main().textContent).toContain(say(LETTER_TEXT[language].for, { program: application.program_name, university: application.university_name })));
  await flush();
}
/** Opens the request from the list, and one of its steps. */
export async function openRequest(application: Application, step?: Step, language: Language = "en") {
  const copy = await openRequests(language);
  await chooseRequest(application, language);
  if (step) await goTo(step, language);
  return copy;
}
export const querySteps = (language: Language = "en") => screen.queryByRole("navigation", { name: texts[language].steps });
const isNameOf = (language: Language, step: Step) => (name: string) =>
  [texts[language].parts[step], say(CV_TEXT[language].written, { step: texts[language].parts[step] })].includes(name);
/** The names of the steps for a screen reader. */
export const stepNames = (language: Language = "en") =>
  within(querySteps(language)!).getAllByRole("button").map((each) => each.getAttribute("aria-label") ?? textOf(each));
export function expectStep(step: Step, language: Language = "en") {
  const steps = within(querySteps(language)!);
  expect(steps.getAllByRole("button").filter((each) => each.getAttribute("aria-current") === "step")).toEqual([steps.getByRole("button", { name: isNameOf(language, step) })]);
  expect(heading(2, texts[language].parts[step])).toHaveLength(1);
}
export async function goTo(step: Step, language: Language = "en") {
  await waitFor(() => expect(querySteps(language)).not.toBeNull());
  fireEvent.click(within(querySteps(language)!).getByRole("button", { name: isNameOf(language, step) }));
  await waitFor(() => expectStep(step, language));
}
type Field = HTMLInputElement | HTMLTextAreaElement;
export const teacherField = (name: keyof typeof texts.en.teacher, language: Language = "en") => page().getByRole<Field>("textbox", { name: texts[language].teacher[name] });
export const factField = (name: keyof typeof texts.en.facts, language: Language = "en") => page().getByRole<Field>("textbox", { name: texts[language].facts[name] });
/** "Your message". */
export const messageField = (language: Language = "en") => page().getByRole<HTMLTextAreaElement>("textbox", { name: texts[language].request });
export const typeInto = (field: Field, value: string) => fireEvent.change(field, { target: { value } });
export const backToRequests = (language: Language = "en") => links(RECOMMENDATIONS).filter((link) => textOf(link).includes(texts[language].all));
/** The ready message, with these values and a gap for each other one. */
export const readyMessage = (language: Language, values: { program: string; university: string; teacher?: string; needed_by?: string; name?: string }) =>
  say(texts[language].message, { ...texts[language].gaps, ...values });
