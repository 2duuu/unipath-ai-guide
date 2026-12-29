/**
 * The page "My applications" on the real site (docs/decisions/0021-applications-and-deadlines.md). Only HTTP is fake.
 * For the bell and the link to Google Calendar (0022) see reminders.ts too, for the document checklist (0024) documents.ts.
 *
 * applicationsText.json holds the strings that the contract fixes. Under "loose" are patterns for names that it
 * leaves open; the tests match those by role and pattern only. All names and dates are invented.
 */
import { expect, vi } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { PACKAGE_INFO, USER, openSite, packageInfo, server, textOf } from "./quizResults";
import { accessToken } from "./tokens";
import texts from "./applicationsText.json";

export const TEXT = texts;
export type Loose = keyof typeof texts.en.loose;
export type Group = keyof typeof texts.en.groups;
export const loose = (language: Language, name: Loose) => new RegExp(TEXT[language].loose[name], "iu");

export const APPLICATIONS = "/api/applications";
export const DATES = "/api/application-dates";
export const SETTINGS = "/api/application-settings";
export const DOCUMENTS = "/api/application-documents";
export const HOME_ZONE = "Europe/Bucharest";

export interface Application {
  id: number; program_id: number | null; program_name: string; university_name: string; created_at: string;
}
export interface OwnDate {
  id: number; application_id: number | null; title: string; date: string; time: string | null; time_zone: string | null;
  note: string | null; done: boolean; source: "student"; source_url: null; academic_year: null;
  created_at: string | null;
}
/** The general documents, in the order of the list. */
export const KINDS = ["diploma", "identity", "language_certificate", "cv", "motivation_letter", "recommendation_letter"] as const;
export type Kind = (typeof KINDS)[number];
export type Status = "todo" | "in_progress" | "ready" | "sent";
export interface ChecklistDocument {
  id: number; application_id: number; kind: Kind | null; name: string | null; status: Status; due_date: string | null;
  note: string | null; created_at: string; source: "student"; source_url: null; academic_year: null;
}

// --- The server ---

export type Days = 7 | 3 | 1;
/** The saved parts of a motivation letter (docs/decisions/0033-motivation-letter.md). The tests of the letter fill them in: letters.ts. */
export type SavedLetter = Record<string, { content: object; revision: string; saved_at: string }>;
/** What the account holds. The requests change it as the contract says. */
export const account = {
  /** By the ID of the application. */
  letters: {} as Record<number, SavedLetter>,
  /** The requests for a recommendation letter (docs/decisions/0034-recommendation-letter.md), by the same ID: recommendations.ts. */
  recommendations: {} as Record<number, SavedLetter>,
  canEdit: true, reminderDays: 7 as Days, applications: [] as Application[], dates: [] as OwnDate[], documents: [] as ChecklistDocument[],
};
let lastId = 100;
/** Programs that the catalog knows, for `program_id`. */
const catalog = new Map<number, { program_name: string; university_name: string }>();

const body = () => JSON.parse(server.sent.at(-1)!.data);
const trimmed = (data: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(data).map(([key, value]) => [key, typeof value === "string" ? value.trim() || null : value]));

export function addApplication(values: Partial<Application> = {}): Application {
  const made: Application = {
    id: ++lastId, program_id: null, program_name: "Synthetic Engineering", university_name: "Example University",
    created_at: "2026-12-20T10:00:00Z", ...values,
  };
  account.applications.push(made);
  server.replies[`DELETE ${APPLICATIONS}/${made.id}`] = () => {
    account.applications = account.applications.filter(({ id }) => id !== made.id);
    account.dates = account.dates.filter(({ application_id }) => application_id !== made.id);
    account.documents = account.documents.filter(({ application_id }) => application_id !== made.id);
    delete account.letters[made.id];
    delete account.recommendations[made.id];
    return { deleted: true };
  };
  return made;
}
/** Added now, unless the values say when. */
export function addDate(title: string, date: string, values: Partial<OwnDate> = {}): OwnDate {
  const made: OwnDate = {
    id: ++lastId, application_id: null, title, date, time: null, time_zone: null, note: null, done: false,
    source: "student", source_url: null, academic_year: null, created_at: new Date().toISOString(), ...values,
  };
  if (made.time && !made.time_zone) made.time_zone = HOME_ZONE;
  account.dates.push(made);
  const path = `${DATES}/${made.id}`;
  server.replies[`PUT ${path}`] = () => {
    account.dates = account.dates.map((each) => (each.id === made.id ? { ...each, ...trimmed(body()) } : each));
    return account.dates.find(({ id }) => id === made.id);
  };
  server.replies[`DELETE ${path}`] = () => {
    account.dates = account.dates.filter(({ id }) => id !== made.id);
    return { deleted: true };
  };
  return made;
}

/** A general document, or one with any other name. Added now, unless the values say when. */
export function addDocument(application: { id: number }, which: Kind | string, values: Partial<ChecklistDocument> = {}): ChecklistDocument {
  const isGeneral = (KINDS as readonly string[]).includes(which);
  const made: ChecklistDocument = {
    id: ++lastId, application_id: application.id, kind: isGeneral ? (which as Kind) : null, name: isGeneral ? null : which, status: "todo",
    due_date: null, note: null, created_at: new Date().toISOString(), source: "student", source_url: null, academic_year: null, ...values,
  };
  account.documents.push(made);
  const path = `${DOCUMENTS}/${made.id}`;
  server.replies[`PUT ${path}`] = () => {
    const { kind = null, name = null, status, due_date = null, note = null } = trimmed(body()) as Partial<ChecklistDocument>;
    account.documents = account.documents.map((each) => (each.id === made.id ? { ...each, kind, name, status: status!, due_date, note } : each));
    return structuredClone(account.documents.find(({ id }) => id === made.id));
  };
  server.replies[`DELETE ${path}`] = () => {
    account.documents = account.documents.filter(({ id }) => id !== made.id);
    return { deleted: true };
  };
  return made;
}

/** Someone is signed in, with or without the package, and has nothing yet. Call it before opening the site. */
export function signedIn({ canEdit = true, userId = USER.id } = {}) {
  localStorage.setItem("access_token", accessToken(userId));
  emptyAccount(canEdit);
}
export function emptyAccount(canEdit = true) {
  Object.assign(account, { canEdit, reminderDays: 7, applications: [], dates: [], documents: [], letters: {}, recommendations: {} });
  server.replies[PACKAGE_INFO] = canEdit
    ? packageInfo("application_prep", ["basic_quiz", "comparison_export", "deadline_timeline"]) : packageInfo("free", ["basic_quiz"]);
  server.replies[`GET ${APPLICATIONS}`] = () => structuredClone({
    can_edit: account.canEdit,
    applications: account.applications,
    dates: [...account.dates].sort((a, b) =>
      a.date.localeCompare(b.date) || (a.time ?? "").localeCompare(b.time ?? "") || a.id - b.id),
    documents: [...account.documents].sort((a, b) => a.id - b.id),
    reminder_days: account.reminderDays,
    letters: Object.keys(account.letters).map(Number).sort((a, b) => a - b),
    recommendations: Object.keys(account.recommendations).map(Number).sort((a, b) => a - b),
  });
  server.replies[`PUT ${SETTINGS}`] = () => {
    account.reminderDays = body().reminder_days;
    return { reminder_days: account.reminderDays };
  };
  server.replies[`POST ${APPLICATIONS}`] = () => {
    const { program_id = null, ...names } = trimmed(body()) as Partial<Application>;
    return structuredClone(addApplication({ program_id, ...names, ...(program_id === null ? {} : catalog.get(program_id)) }));
  };
  server.replies[`POST ${DATES}`] = () => {
    const { title, date, ...rest } = trimmed(body()) as unknown as OwnDate;
    return structuredClone(addDate(title, date, { ...rest, done: false }));
  };
  server.replies[`POST ${DOCUMENTS}`] = () => {
    const { application_id, documents, due_date = null } = body();
    return structuredClone({
      documents: (documents as { kind?: Kind; name?: string }[]).map(({ kind, name }) =>
        addDocument({ id: application_id }, kind ?? name!.trim(), kind ? { due_date } : { kind: null, name: name!.trim(), due_date })),
    });
  };
}
export const inCatalog = (programs: { program_id: number; program_name: string; university_name: string }[]) =>
  programs.forEach(({ program_id, program_name, university_name }) => catalog.set(program_id, { program_name, university_name }));

/** The server handles this request at once, but its answer arrives only after calling the result. */
export function hold(key: string) {
  let release: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const original = server.replies[key] as () => unknown;
  server.replies[key] = () => {
    const answer = original();
    return gate.then(() => answer);
  };
  return () => act(async () => {
    release();
    await gate;
    for (let turn = 0; turn < 10; turn++) await Promise.resolve();
  });
}
export const bodies = (method: "POST" | "PUT", path: string) => server.requests(path, method).map(({ data }) => JSON.parse(data));

// --- The clock ---

/**
 * Stops the clock at this moment, for a student in this time zone. With `running`, timers follow the clock too, and
 * `later` moves both.
 */
export function clock(moment: string, zone = HOME_ZONE, running = false) {
  process.env.TZ = zone;
  expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe(zone);
  if (running) {
    vi.useFakeTimers({
      now: new Date(moment), shouldAdvanceTime: true, toFake: ["Date", "setTimeout", "clearTimeout", "setInterval", "clearInterval"],
    });
  } else vi.useFakeTimers({ now: new Date(moment), toFake: ["Date"] });
}
export const later = (minutes: number) => act(async () => void (await vi.advanceTimersByTimeAsync(minutes * 60_000)));
const zoneBefore = process.env.TZ;
export function resetClock() {
  vi.useRealTimers();
  if (zoneBefore === undefined) delete process.env.TZ;
  else process.env.TZ = zoneBefore;
}

// --- The page ---

/** Whether something belongs to the page and not to the site's header or footer. */
export const onPage = (element: Element) => !document.querySelector("nav")?.contains(element) && !element.closest("footer");
export const pageHeading = (language: Language) => screen.findByRole("heading", { level: 1, name: TEXT[language].title });
export async function openPage(language: Language) {
  const copy = await openSite("/applications", language);
  await pageHeading(language);
  await act(async () => {});
  return copy;
}
/** All text on the page for a screen reader, without what a closed list of choices holds. */
export function pageText() {
  const page = document.body.cloneNode(true) as HTMLElement;
  page.querySelector("nav")?.remove();
  page.querySelectorAll("footer, option, script, style").forEach((each) => each.remove());
  return textOf(page);
}
export const buttons = (name: string | RegExp) => screen.queryAllByRole("button", { name }).filter(onPage);
/** Links of the page itself to this path. */
export const links = (path: string) =>
  screen.queryAllByRole<HTMLAnchorElement>("link").filter((link) => onPage(link) && link.pathname === path);
/** What the page announces, in an alert or a status. */
export const announced = () =>
  [...screen.queryAllByRole("alert"), ...screen.queryAllByRole("status")].filter(onPage).map(textOf).join(" ").trim();

/** "In 5 minutes" in a text, or null. A zero after "and" may be left out, and Romanian may say "o" or "un" for 1. */
export function whatIsLeft(text: string, language: Language) {
  const found = new RegExp(`(?<![\\p{L}\\d])(?:${TEXT[language].left})(?![\\p{L}\\d])`, "u").exec(text)?.[0];
  return found ? found.replace(new RegExp(` ${TEXT[language].and} 0 .*$`), "").replace(/(?<= )(?:o|un)(?= )/g, "1") : null;
}

const HEADINGS = "h1, h2, h3, h4, h5, h6, [role=heading]";
const isTitleOf = (heading: Element, name: string) => {
  const text = textOf(heading);
  return text.startsWith(name) && !/^[\p{L}]/u.test(text.slice(name.length));
};
const groupOf = (heading: Element, language: Language) =>
  (Object.entries(TEXT[language].groups) as [Group, string][]).find(([, name]) => isTitleOf(heading, name))?.[0];

/** The groups of the list in order, each with its items: the list items between its heading and the next one. */
export function groups(language: Language) {
  const all = [...document.querySelectorAll<HTMLElement>(`${HEADINGS}, li, [role=listitem]`)].filter(onPage);
  const isItem = (element: Element) =>
    element.matches("li, [role=listitem]") && ![...element.querySelectorAll(HEADINGS)].some((heading) => groupOf(heading, language));
  const found: { group: Group; items: HTMLElement[] }[] = [];
  let current: HTMLElement[] | null = null;
  for (const element of all) {
    if (all.some((other) => other !== element && other.contains(element) && isItem(other))) continue;
    if (element.matches(HEADINGS)) {
      const group = groupOf(element, language);
      current = group ? [] : null;
      if (group) found.push({ group, items: current! });
    } else if (isItem(element)) current?.push(element);
  }
  return found;
}
/** The same with the titles of the dates. */
export const grouped = (language: Language, titles: string[]) =>
  groups(language).map(({ group, items }) => [group, items.map((item) => titles.find((title) => textOf(item).includes(title)))]);
export function item(language: Language, title: string): HTMLElement {
  const found = groups(language).flatMap(({ items }) => items).filter((each) => textOf(each).includes(title));
  expect(found, `list items with "${title}"`).toHaveLength(1);
  return found[0];
}
export const findItem = (language: Language, title: string) => waitFor(() => item(language, title));

/** The elements that directly hold a text with this title, for a screen reader. */
export function mentions(title: string) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const found: HTMLElement[] = [];
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement!;
    if (walker.currentNode.textContent!.includes(title) && onPage(element) && !element.closest("[aria-hidden=true]")) found.push(element);
  }
  return found;
}
/** The text of the countdown for this title: outside lists, tables and forms, together with what is left. Null without one. */
export function countdown(language: Language, title: string): string | null {
  for (const start of mentions(title)) {
    if (start.closest("li, [role=listitem], table, [role=grid], form, [role=dialog], [role=status], [role=alert], option")) continue;
    for (let element: HTMLElement | null = start; element; element = element.parentElement) {
      if ([...element.querySelectorAll(HEADINGS)].some((heading) => groupOf(heading, language))) break;
      if (whatIsLeft(textOf(element), language)) return textOf(element);
    }
  }
  return null;
}

/** The control in an item that marks it as done or not done: a checkbox, a switch or a button. */
export function doneControl(language: Language, title: string) {
  const inside = [...item(language, title).querySelectorAll<HTMLElement>("input[type=checkbox], [role=checkbox], [role=switch]")];
  return inside[0] ?? itemButton(language, title, "done");
}
export function itemButton(language: Language, title: string, action: "edit" | "delete" | "done") {
  const holder = item(language, title);
  const found = buttons(loose(language, action)).filter((button) => holder.contains(button));
  expect(found, `"${action}" for "${title}"`).toHaveLength(1);
  return found[0];
}
/** Deletes a whole application: named after its program, unlike the button of one of its dates. */
export function deleteApplicationButton(language: Language, application: Application) {
  const found = screen.queryAllByRole("button", {
    name: (name) => loose(language, "delete").test(name) && name.includes(application.program_name)
      && !account.dates.some(({ title }) => name.includes(title)),
  });
  expect(found, `a button to delete "${application.program_name}"`).toHaveLength(1);
  return found[0];
}
/** Presses a button that asks first, in the browser's dialog or the page's own, and answers. Returns the question. */
export async function pressAndAnswer(language: Language, button: HTMLElement, answer: "yes" | "no") {
  const asked = vi.mocked(window.confirm);
  asked.mockClear();
  asked.mockReturnValue(answer === "yes");
  fireEvent.click(button);
  const dialog = () => screen.queryByRole("alertdialog") ?? screen.queryByRole("dialog");
  await waitFor(() => expect(asked.mock.calls.length > 0 || dialog() !== null, "a question before deleting").toBe(true));
  if (asked.mock.calls.length) return String(asked.mock.calls[0][0]);
  const open = dialog()!;
  const question = textOf(open);
  const choice = [...open.querySelectorAll("button")].find((each) => loose(language, answer).test(textOf(each)));
  fireEvent.click(choice!);
  return question;
}

// --- Forms ---

export type Field = "program" | "university" | "application" | "title" | "date" | "time" | "zone" | "note";
type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;
export const queryField = (language: Language, name: Field) =>
  screen.queryAllByLabelText<Control>(loose(language, name)).find((each) => each.matches("input, select, textarea") && onPage(each)) ?? null;
export function field(language: Language, name: Field): Control {
  const found = queryField(language, name);
  expect(found, `a field for "${name}"`).not.toBeNull();
  return found!;
}
/** Shows the form if it is not there yet. */
export async function openForm(language: Language, kind: "application" | "date") {
  const first = kind === "application" ? "program" : "title";
  if (!queryField(language, first)) {
    const [button] = buttons(TEXT[language][kind === "application" ? "addApplication" : "addDate"]);
    expect(button, `the button that opens the form for a new ${kind}`).toBeDefined();
    fireEvent.click(button);
  }
  await waitFor(() => field(language, first));
}
export function fill(language: Language, values: Partial<Record<Field, string>>) {
  for (const [name, value] of Object.entries(values) as [Field, string][]) {
    const control = field(language, name);
    fireEvent.change(control, { target: { value: name === "application" ? choice(control, value) : value } });
  }
}
/** The value of the choice with this text. */
function choice(control: Control, text: string) {
  const found = [...(control as HTMLSelectElement).options].find((option) => textOf(option).includes(text));
  expect(found, `the choice "${text}"`).toBeDefined();
  return found!.value;
}
export function submitButton(language: Language, kind: "application" | "date") {
  const { form } = field(language, kind === "application" ? "program" : "title");
  expect(form, "a form around the fields").not.toBeNull();
  const found = [...form!.querySelectorAll("button")].filter(({ type }) => type === "submit");
  expect(found, "one button that sends the form").toHaveLength(1);
  return found[0];
}
/** The error that belongs to a field, or "" if the field is not marked as wrong. */
export function errorOf(control: Control) {
  if (control.getAttribute("aria-invalid") !== "true") return "";
  const ids = `${control.getAttribute("aria-describedby") ?? ""} ${control.getAttribute("aria-errormessage") ?? ""}`;
  return ids.split(/\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent ?? "").join(" ").trim();
}
