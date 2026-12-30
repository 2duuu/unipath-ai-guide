/**
 * "CV and letter training" on the real site (docs/decisions/0028-cv-and-letter-training.md and 0029-cv-for-high-school-students.md). Only HTTP is
 * fake. trainingText.json holds the strings that the contracts fix. The markup is open in it, so everything is found by role and name. All texts are invented.
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, expect, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { account, later, links, signedIn as signedInWithEntries } from "./applications";
import { say } from "./documents";
import { openSite, server, textOf } from "./quizResults";
import texts from "./trainingText.json";

export const CV_TEXT = texts;
export const CARDS = "/cv-and-letter-training";
export const CV = "/cv-and-letter-training/cv";
export const TRAINING = "/api/training";
export const CV_API = "/api/training/cv";
export const REPHRASE = "/api/training/rephrase";
export const INTERVIEW = "/api/training/interview";
/** The five that count. Awards are a section too, but never missing. */
export const SECTIONS = ["education", "projects", "activities", "languages", "skills"] as const;
export type Section = (typeof SECTIONS)[number];
/** All sections, in the order of the CV before the student changes it. */
export const ORDER = ["education", "projects", "activities", "awards", "languages", "skills"] as const;
export const PARTS = ["contact", ...ORDER] as const;
export type Part = (typeof PARTS)[number];
export type Step = Part | "preview";
export const STEPS: Step[] = [...PARTS, "preview"];
export type Values = Record<string, string>;
export interface Layout { order: string[]; design: string; color: string }
export const LAYOUT: Layout = { order: [...ORDER], design: "modern", color: "blue" };
export type Content = Values | Values[] | Layout;
/** What the account keeps under one revision. */
type Saved = Part | "layout";

// --- The server ---

const EMPTY: Record<Part, Values> = {
  contact: { name: "", email: "", phone: "" },
  education: { title: "", place: "", start: "", end: "", details: "" },
  projects: { title: "", place: "", start: "", end: "", details: "" },
  activities: { title: "", place: "", start: "", end: "", details: "" },
  awards: { title: "", place: "", start: "", details: "" },
  languages: { language: "", level: "" },
  skills: { name: "", details: "" },
};
/** An entry, or the contact details, with these values and the others empty. */
export const entry = (part: Part, values: Values): Values => ({ ...EMPTY[part], ...values });

interface SavedPart { content: Content; revision: string; saved_at: string }
/** What the account holds, and how the next saves fail. The requests change it as the contract says. */
export const cvAccount = {
  canEdit: true, cv: {} as Partial<Record<Saved, SavedPart>>,
  /** Every save fails like this; without a status the connection fails. */
  failure: null as { status?: number } | null,
  /** The AI services that can rephrase, in order, or null when it is off (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md and 0035). */
  rephrase: null as { services: string[] } | null,
};
/** How a page names the AI services that may get the text (docs/decisions/0035-switching-between-ai-services.md). */
export const NAMED: Record<Language, [services: string[], named: string][]> = {
  en: [[["Cloudflare"], "Cloudflare"], [["Cloudflare", "Groq"], "Cloudflare or Groq"], [["Cloudflare", "Groq", "Synthetic Cloud"], "Cloudflare, Groq or Synthetic Cloud"]],
  ro: [[["Cloudflare"], "Cloudflare"], [["Cloudflare", "Groq"], "Cloudflare sau Groq"], [["Cloudflare", "Groq", "Synthetic Cloud"], "Cloudflare, Groq sau Synthetic Cloud"]],
};
let revisions = 0;
/** Saves a part in the account, as this student did before or another tab does now. */
export function savedPart(part: Saved, content: Content) {
  cvAccount.cv[part] = { content, revision: `revision-${++revisions}`, saved_at: "2027-01-10T09:00:00Z" };
}
export const titled = (part: Section | "awards", ...titles: string[]) =>
  titles.map((title) => entry(part, { [Object.keys(EMPTY[part])[0]]: title }));
export const savedContent = (part: Saved) => cvAccount.cv[part]?.content;
/** The titles that the account holds for a section. */
export const savedTitles = (part: Section | "awards") =>
  (savedContent(part) as Values[] | undefined)?.map((each) => each[Object.keys(EMPTY[part])[0]]);

/** Someone is signed in, with or without the package, and has no CV yet. Call it before opening the site. */
export function signedIn({ canEdit = true, userId }: { canEdit?: boolean; userId?: number } = {}) {
  signedInWithEntries({ canEdit, userId });
  emptyCv(canEdit);
}
export function emptyCv(canEdit = true) {
  Object.assign(cvAccount, { canEdit, cv: {}, failure: null, rephrase: null });
  server.replies[`GET ${TRAINING}`] = () => structuredClone({
    can_edit: cvAccount.canEdit, cv: cvAccount.cv, rephrase: cvAccount.rephrase, letters: account.letters, recommendations: account.recommendations,
  });
  server.replies[`DELETE ${CV_API}`] = () => {
    cvAccount.cv = {};
    return { deleted: true };
  };
  for (const part of [...PARTS, "layout"] as Saved[]) {
    const url = `${CV_API}/${part}`;
    const isSame = (content: Content) => JSON.stringify(savedContent(part)) === JSON.stringify(content);
    server.failures[`PUT ${url}`] = ({ data }) => {
      if (cvAccount.failure) return cvAccount.failure;
      const { content, revision } = JSON.parse(data);
      return isSame(content) || revision === (cvAccount.cv[part]?.revision ?? null) ? undefined : { status: 409 };
    };
    server.replies[`PUT ${url}`] = () => {
      const { content } = JSON.parse(server.requests(url, "PUT").at(-1)!.data);
      if (!isSame(content)) savedPart(part, content);
      return structuredClone(cvAccount.cv[part]);
    };
  }
}
/** The next save of a part fails, but only when the returned function is called. The saves after it go as usual. */
export function holdFailure(part: Part, failure: { status?: number }) {
  const key = `PUT ${CV_API}/${part}`;
  const usual = [server.failures[key], server.replies[key]] as const;
  let fail = () => {};
  const gate = new Promise<void>((resolve) => { fail = resolve; });
  server.failures[key] = () => {
    // The fake server reads the reply right after this.
    queueMicrotask(() => { [server.failures[key], server.replies[key]] = usual; });
    return failure;
  };
  server.replies[key] = gate;
  return async () => {
    await act(async () => fail());
    await flush();
  };
}

/** What the AI answers: exactly one of the three. */
export interface Rephrased { question?: string; suggestions?: string[]; fallback_reason?: string }
/** The same in an interview (docs/decisions/0032-interview-for-a-cv-entry.md). With `about` but no question, the site asks its own. */
export interface Interviewed extends Omit<Rephrased, "question"> { about?: string; question?: string | null }

/** The AI behind one address. No service is ever called. */
export function fakeAi<Answer>(url: string, empty: object) {
  const key = `POST ${url}`;
  const answerOf = (answer: Answer) => ({ ...empty, ...answer });
  return {
    /** It gives these answers in order, and the last one again after that. */
    says(...answers: Answer[]) {
      const left = [...answers];
      delete server.failures[key];
      server.replies[key] = () => answerOf(left.length > 1 ? left.shift()! : left[0]);
    },
    fails(failure: { status?: number }) {
      server.failures[key] = failure;
    },
    /** The next answer comes only when the returned function is called. */
    holds(answer: Answer) {
      let release = () => {};
      const gate = new Promise<void>((resolve) => { release = resolve; });
      server.replies[key] = () => gate.then(() => answerOf(answer));
      return async () => {
        await act(async () => release());
        await flush();
      };
    },
    /** What was sent to it. */
    asked: () => server.requests(url, "POST").map(({ data }) => JSON.parse(data)),
  };
}
const NOTHING = { question: null, suggestions: [], fallback_reason: null };
export const { says: aiSays, fails: aiFails, holds: holdAi, asked: askedAi } = fakeAi<Rephrased>(REPHRASE, NOTHING);
export const interviewer = fakeAi<Interviewed>(INTERVIEW, { ...NOTHING, about: null });

export const puts = (part: Saved) => server.requests(`${CV_API}/${part}`, "PUT");
export const allPuts = () => ([...PARTS, "layout"] as Saved[]).flatMap(puts);

/**
 * Each test loads the site afresh, but what earlier ones listen to stays in the window, together with their unsaved text. Without this
 * they would go on saving when a later test comes back online.
 */
const LISTENED = ["beforeunload", "online", "visibilitychange", "focus", "pageshow", "pagehide"];
let stopListening: (() => void)[] = [];
beforeEach(() => {
  for (const target of [window, document]) {
    const original = target.addEventListener.bind(target) as Window["addEventListener"];
    vi.spyOn(target as Window, "addEventListener").mockImplementation((name: string, listener: EventListenerOrEventListenerObject, options?: boolean | AddEventListenerOptions) => {
      original(name, listener, options);
      if (LISTENED.includes(name)) stopListening.push(() => target.removeEventListener(name, listener, options));
    });
  }
});
afterEach(() => {
  stopListening.forEach((stop) => stop());
  stopListening = [];
});

// --- Time ---

/** Moves the clock and the timers. Needs `clock(..., true)`. */
export const seconds = (count: number) => later(count / 60);
/** Lets requests pass that are sent at once, without giving a timer of the page time to run. */
export const flush = () => act(async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); });

// --- The page ---

export function main() {
  const found = document.querySelector("main");
  expect(found, "the main part of the page").not.toBeNull();
  return found!;
}
export const page = () => within(main());
export const heading = (level: number, name?: string) => page().queryAllByRole("heading", { level, ...(name === undefined ? {} : { name }) });
export async function openCards(language: Language) {
  const copy = await openSite(CARDS, language);
  await screen.findByRole("heading", { level: 1, name: CV_TEXT[language].title });
  await flush();
  return copy;
}
/** Opens the CV and waits for its steps. */
export async function openCv(language: Language = "en") {
  const copy = await openSite(CV, language);
  await findSteps(language);
  return copy;
}
export const findSteps = (language: Language = "en") => screen.findByRole("navigation", { name: CV_TEXT[language].steps });
export const querySteps = (language: Language = "en") => screen.queryByRole("navigation", { name: CV_TEXT[language].steps });
export const stepName = (language: Language, step: Step, isWritten = false) => {
  const name = CV_TEXT[language].parts[step];
  return isWritten ? say(CV_TEXT[language].written, { step: name }) : name;
};
export const stepButtons = (language: Language) => within(querySteps(language)!).getAllByRole("button");
/** Whether it is written or not. */
const stepButton = (language: Language, step: Step) => within(querySteps(language)!).getByRole("button", {
  name: (name) => [stepName(language, step), stepName(language, step, true)].includes(name),
});
/** Checks the names of all steps, with these written. */
export function expectWritten(language: Language, ...written: Step[]) {
  const buttons = stepButtons(language);
  expect(buttons).toHaveLength(STEPS.length);
  STEPS.forEach((step, index) => expect(buttons[index]).toHaveAccessibleName(stepName(language, step, written.includes(step))));
}
export function expectStep(language: Language, step: Step) {
  const current = stepButtons(language).filter((each) => each.hasAttribute("aria-current"));
  expect(current).toEqual([stepButton(language, step)]);
  expect(current[0]).toHaveAttribute("aria-current", "step");
  expect(heading(2, CV_TEXT[language].parts[step])).toHaveLength(1);
}
export async function goTo(step: Step, language: Language = "en") {
  await findSteps(language);
  fireEvent.click(stepButton(language, step));
  await waitFor(() => expectStep(language, step));
}
type Control = HTMLInputElement & HTMLSelectElement & HTMLTextAreaElement;
const label = (language: Language, part: Part, name: string) => (CV_TEXT[language].fields[part] as Values)[name];
export const field = (part: Part, name: string, language: Language = "en") => page().getByLabelText<Control>(label(language, part, name));
export const queryField = (part: Part, name: string, language: Language = "en") => page().queryByLabelText<Control>(label(language, part, name));
export const fieldNames = (part: Part) => Object.keys(EMPTY[part]);
export const type = (part: Part, name: string, value: string, language: Language = "en") =>
  fireEvent.change(field(part, name, language), { target: { value } });
/** What the open fields hold. */
export const typed = (part: Part, language: Language = "en") =>
  Object.fromEntries(fieldNames(part).map((name) => [name, field(part, name, language).value]));
export const button = (name: string) => page().getByRole<HTMLButtonElement>("button", { name });
export const queryButton = (name: string) => page().queryByRole<HTMLButtonElement>("button", { name });
export const canPress = (name: string) => {
  const found = queryButton(name);
  return found !== null && !found.disabled && found.getAttribute("aria-disabled") !== "true";
};
/** The names of the closed entries, in order. */
export const closedEntries = (language: Language = "en") =>
  page().queryAllByRole("button", { expanded: false }).map(textOf).filter((name) => ![CV_TEXT[language].tips, CV_TEXT[language].showCv].includes(name));
export const alerts = () => page().queryAllByRole("alert").map(textOf).join(" ").trim();
export const findAlert = (text: string) => waitFor(() => expect(alerts()).toContain(text));
/** The state of saving beside the heading, which a screen reader does not announce. */
export function saveState(language: Language = "en") {
  const { savedNow, saving } = CV_TEXT[language];
  const found = [savedNow, saving].filter((text) => page().queryAllByText(text).length > 0);
  for (const text of found) {
    for (const each of page().getAllByText(text)) expect(each.closest("[role=status], [role=alert], [aria-live]:not([aria-live=off])"), "is announced").toBeNull();
  }
  return found.join(" ");
}
/** Everything on the page, with what the fields hold. */
export const everything = () =>
  [document.body.textContent, ...[...document.querySelectorAll<Control>("input, textarea, select")].map(({ value }) => value)].join(" ");
/** The box with the lock: one, with the package and the link to the packages. */
export function lockedBox(language: Language) {
  expect(main().querySelectorAll("svg.lucide-lock"), "locks on the page").toHaveLength(1);
  const [link, ...others] = links("/packages");
  expect(others).toEqual([]);
  expect(link).toHaveAccessibleName(CV_TEXT[language].seePackages);
  let box = main().querySelector("svg.lucide-lock")!.parentElement!;
  while (!box.contains(link)) box = box.parentElement!;
  expect(box.querySelector("h1"), "a box of its own").toBeNull();
  expect(textOf(box)).toContain(CV_TEXT[language].notIncluded);
  return box;
}

/**
 * Does something that asks first, in the browser's dialog or the page's own, and answers. Returns the question, or "" if there was none.
 * In the page's own dialog, "no" is the button that cancels or keeps.
 */
export async function answering(answer: "yes" | "no", act_: () => void) {
  const asked = vi.mocked(window.confirm);
  asked.mockClear();
  asked.mockReturnValue(answer === "yes");
  act_();
  await flush();
  if (asked.mock.calls.length) return String(asked.mock.calls[0][0]);
  const dialog = screen.queryByRole("alertdialog") ?? screen.queryByRole("dialog");
  if (!dialog) return "";
  const question = textOf(dialog);
  const isNo = (each: HTMLElement) => new RegExp(`${texts.en.dialogNo}|${texts.ro.dialogNo}`, "iu").test(textOf(each));
  fireEvent.click(within(dialog).getAllByRole("button").find((each) => isNo(each) === (answer === "no"))!);
  await flush();
  return question;
}

// --- The preview and the PDF ---

/** Everything in it, also what is hidden from a screen reader, which `textOf` leaves out. */
export const allText = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim();
/** What a screen reader finds in it, without what is hidden from it. */
export function spoken(element: Element) {
  const copy = element.cloneNode(true) as HTMLElement;
  copy.querySelectorAll("[aria-hidden=true]").forEach((each) => each.remove());
  return textOf(copy);
}
/** The texts that the account holds, line by line. */
const savedLines = () => PARTS.flatMap((part): Values[] => {
  const content = savedContent(part) ?? [];
  return Array.isArray(content) ? content : [content as Values];
}).flatMap((entry) =>
  Object.entries(entry).filter(([name]) => name !== "level").flatMap(([, value]) => value.split("\n")))
  .map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
/** What the preview shows, in reading order: the smallest part of the page that has every text of the account. */
export function previewText() {
  const found = [main(), ...main().querySelectorAll<HTMLElement>("*")].filter((each) =>
    !each.closest("[aria-hidden=true]") && savedLines().every((line) => spoken(each).includes(line)));
  expect(found, "a part of the page with every text").not.toEqual([]);
  return spoken(found.at(-1)!);
}

// --- The CV beside the form ---

/** A screen of this width, for what asks with `matchMedia`. */
export function screenOf(width: number) {
  vi.stubGlobal("innerWidth", width);
  const fits = (query: string) => [...query.matchAll(/\(([^)]*)\)/g)].every(([, feature]) => {
    const [, limit, size, unit] = /^(min-width:|max-width:|width *>=|width *<=|width *<|width *>)\s*([\d.]+)(px|r?em)$/.exec(feature.trim()) ?? [];
    if (!limit) return false;
    const pixels = Number(size) * (unit === "px" ? 1 : 16);
    if (/min|>=/.test(limit)) return width >= pixels;
    if (/max|<=/.test(limit)) return width <= pixels;
    return limit.includes("<") ? width < pixels : width > pixels;
  });
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: fits(query), media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  }));
}
export const querySheet = (language: Language = "en") => page().queryByRole("region", { name: CV_TEXT[language].sheet });
export function sheet(language: Language = "en") {
  const found = querySheet(language);
  expect(found, "the CV beside the form").not.toBeNull();
  return found!;
}
export const pressEdit = (title: string, language: Language = "en") =>
  fireEvent.click(within(sheet(language)).getByRole("button", { name: say(CV_TEXT[language].edit, { title }) }));

/** Chooses the language of the titles, in a list or among radio buttons. */
export function chooseTitles(language: Language, titles: Language) {
  const { titlesIn, languages } = CV_TEXT[language];
  const list = page().queryByRole<HTMLSelectElement>("combobox", { name: titlesIn });
  if (!list) return void fireEvent.click(within(page().getByRole("radiogroup", { name: titlesIn })).getByRole("radio", { name: languages[titles] }));
  const { value } = [...list.options].find((option) => textOf(option) === languages[titles])!;
  fireEvent.change(list, { target: { value } });
}
export function chosenTitles(language: Language) {
  const { titlesIn } = CV_TEXT[language];
  const list = page().queryByRole<HTMLSelectElement>("combobox", { name: titlesIn });
  if (list) return textOf(list.selectedOptions[0]);
  const chosen = within(page().getByRole("radiogroup", { name: titlesIn })).getByRole<HTMLInputElement>("radio", { checked: true });
  return textOf(chosen.closest("label") ?? chosen.labels![0]);
}

export interface Download { name: string; blob: Blob }
/** Catches what the browser would download, and serves fonts that the page asks for from the project. Undo with `vi.unstubAllGlobals` and `resetDownloads`. */
export function catchDownloads(): Download[] {
  const downloads: Download[] = [];
  const blobs = new Map<string, Blob>();
  URL.createObjectURL = vi.fn((blob: Blob) => {
    const url = `blob:synthetic-${blobs.size}`;
    blobs.set(url, blob);
    return url;
  });
  URL.revokeObjectURL = vi.fn();
  // A link need not be in the page, so both ways to press it count.
  const press = function (this: HTMLAnchorElement) {
    const blob = blobs.get(this.href);
    if (blob) downloads.push({ name: this.download, blob });
  };
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(press);
  const dispatch = HTMLAnchorElement.prototype.dispatchEvent;
  vi.spyOn(HTMLAnchorElement.prototype, "dispatchEvent").mockImplementation(function (this: HTMLAnchorElement, event) {
    if (event.type !== "click" || !blobs.has(this.href)) return dispatch.call(this, event);
    press.call(this);
    return true;
  });
  const fromServer = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const name = decodeURIComponent(new URL(input instanceof Request ? input.url : String(input), window.location.href).pathname);
    if (!/\.(ttf|otf|woff2?)$/.test(name)) return fromServer(input, init);
    return new Response(fs.readFileSync(name.startsWith("/@fs/") ? name.slice(4) : path.join(process.cwd(), name)));
  });
  return downloads;
}
export function resetDownloads() {
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
}
