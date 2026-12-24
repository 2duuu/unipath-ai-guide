/**
 * The bell in the header, its panel and the calendar file (docs/decisions/0022-reminders-and-calendar-file.md).
 * The markup is open in the contract, so everything is found by role and name. What the account holds: applications.ts.
 */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { textOf } from "./quizResults";
import { TEXT, buttons, loose, whatIsLeft, type Days } from "./applications";
import { readCalendar } from "./calendar";

export const REMINDERS = { en: TEXT.en.reminders, ro: TEXT.ro.reminders };
/** Its name with this many dates. The names with 2 to 19 follow the one with 3. */
function bellName(language: Language, count: number) {
  const names: Record<string, string> = REMINDERS[language].names;
  return names[count] ?? names[3].replace("3", String(count));
}

/** Lets a request and its answer pass. */
export const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

// --- The bell ---

/** Its name starts with the title. There may be one for each width of the screen; then all say the same. */
export function queryBell(language: Language): HTMLElement | null {
  const found = screen.queryAllByRole("button", { name: new RegExp(`^${REMINDERS[language].title}(?!\\p{L})`, "u") });
  expect(new Set(found.map(textOf)).size, "bells that say different things").toBeLessThanOrEqual(1);
  return found[0] ?? null;
}
/** Checks its name and the number that it shows. */
export function expectBell(language: Language, count: number) {
  const bell = queryBell(language);
  expect(bell, "the bell in the header").not.toBeNull();
  expect(bell).toHaveAccessibleName(bellName(language, count));
  expect(/\d+/.exec(bell!.textContent!)?.[0] ?? "0", "the number that the bell shows").toBe(String(count));
}
export const findBell = (language: Language, count: number) => waitFor(() => {
  expectBell(language, count);
  return queryBell(language)!;
});

// --- The panel ---

/** The smallest element with the heading, the sentence and the link, or null while the panel is closed. */
export function queryPanel(language: Language): HTMLElement | null {
  const heading = screen.queryByRole("heading", { name: REMINDERS[language].title });
  for (let element = heading?.parentElement; element && element !== document.body; element = element.parentElement) {
    if (textOf(element).includes(REMINDERS[language].onlyHere) && pageLinks(element, language).length) return element;
  }
  expect(heading, "a heading without the rest of the panel").toBeNull();
  return null;
}
const pageLinks = (element: HTMLElement, language: Language) =>
  within(element).queryAllByRole<HTMLAnchorElement>("link", { name: TEXT[language].title });
export function panel(language: Language): HTMLElement {
  const found = queryPanel(language);
  expect(found, "the open panel").not.toBeNull();
  return found!;
}
export const pageLink = (language: Language) => pageLinks(panel(language), language)[0];
export async function openPanel(language: Language) {
  const bell = await waitFor(() => {
    const found = queryBell(language);
    expect(found, "the bell in the header").not.toBeNull();
    return found!;
  });
  expect(queryPanel(language)).toBeNull();
  bell.focus();
  fireEvent.click(bell);
  return waitFor(() => panel(language));
}

/** What the panel says about each of these dates, in the order in which it shows them. Those it does not show are left out. */
export function reminders(language: Language, titles: string[]) {
  const inside = panel(language);
  const walker = document.createTreeWalker(inside, NodeFilter.SHOW_TEXT);
  const found: { title: string; element: HTMLElement }[] = [];
  while (walker.nextNode()) {
    const title = titles.find((each) => walker.currentNode.textContent!.includes(each));
    if (title) found.push({ title, element: walker.currentNode.parentElement! });
  }
  const others = [...within(inside).getAllByRole("heading"), ...pageLinks(inside, language)];
  return found.map(({ title, element }) => {
    // Up to everything that belongs to this date alone.
    const isShared = (each: Element) =>
      others.some((other) => each.contains(other)) || found.some((other) => other.title !== title && each.contains(other.element));
    while (!isShared(element.parentElement!)) element = element.parentElement!;
    return { title, text: textOf(element) };
  });
}
/** The same with only the titles, or with what is left. */
export const remindedOf = (language: Language, titles: string[]) => reminders(language, titles).map(({ title }) => title);
export const leftOf = (language: Language, titles: string[]) =>
  reminders(language, titles).map(({ title, text }) => [title, loose(language, "earlierToday").test(text) ? "earlier today" : whatIsLeft(text, language)]);

/** The choice "Remind me": radio buttons, a list of choices, or buttons that stay pressed. */
function choices(language: Language) {
  const { remindMe, choices: names } = REMINDERS[language];
  const inside = within(panel(language));
  const list = inside.queryByRole<HTMLSelectElement>("combobox", { name: remindMe });
  if (list) {
    expect([...list.options].map(textOf).sort()).toEqual(Object.values(names).sort());
    return { list, options: [] };
  }
  const group = inside.queryByRole("radiogroup", { name: remindMe }) ?? inside.queryByRole("group", { name: remindMe });
  expect(group, `a choice named "${remindMe}"`).not.toBeNull();
  const options = ([7, 3, 1] as const).map((days) => {
    const [found] = [...within(group!).queryAllByRole("radio", { name: names[days] }), ...within(group!).queryAllByRole("button", { name: names[days] })];
    expect(found, `the choice "${names[days]}"`).toBeDefined();
    return { days, element: found };
  });
  return { list: null, options };
}
export function chosen(language: Language): Days {
  const { list, options } = choices(language);
  if (list) return Number(Object.entries(REMINDERS[language].choices).find(([, name]) => name === textOf(list.selectedOptions[0]))![0]) as Days;
  const found = options.filter(({ element }) =>
    (element as HTMLInputElement).checked || element.getAttribute("aria-checked") === "true" || element.getAttribute("aria-pressed") === "true");
  expect(found, "one choice").toHaveLength(1);
  return found[0].days;
}
export function choose(language: Language, days: Days) {
  const { list, options } = choices(language);
  if (!list) return fireEvent.click(options.find((each) => each.days === days)!.element);
  const { value } = [...list.options].find((option) => textOf(option) === REMINDERS[language].choices[days])!;
  return fireEvent.change(list, { target: { value } });
}
export const alerts = () => screen.queryAllByRole("alert").map(textOf).join(" ").trim();

// --- The calendar file ---

export interface Download { name: string; address: string; file: Blob | undefined }
/** The files that the page gave to the browser, in order. */
export const downloads: Download[] = [];
/** Replaces what jsdom does not have for downloads. Call it at the top of a test file. */
export function catchDownloads() {
  beforeEach(() => {
    downloads.length = 0;
    const files = new Map<string, Blob>();
    URL.createObjectURL = vi.fn((file: Blob) => {
      files.set(`blob:synthetic-${files.size + 1}`, file);
      return `blob:synthetic-${files.size}`;
    });
    URL.revokeObjectURL = vi.fn();
    const take = (link: HTMLAnchorElement) => void downloads.push({ name: link.download, address: link.href, file: files.get(link.href) });
    const follow = HTMLAnchorElement.prototype.click;
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      if (this.download) take(this);
      else follow.call(this);
    });
  });
  afterEach(() => {
    delete (URL as Partial<typeof URL>).createObjectURL;
    delete (URL as Partial<typeof URL>).revokeObjectURL;
  });
}
export const downloadButtons = (language: Language) => buttons(REMINDERS[language].download);
/** Presses the button and returns the new file. */
export async function download(language: Language) {
  const [button] = await waitFor(() => {
    expect(downloadButtons(language), "the button for the calendar file").toHaveLength(1);
    return downloadButtons(language);
  });
  const before = downloads.length;
  fireEvent.click(button);
  await waitFor(() => expect(downloads, "one more file").toHaveLength(before + 1));
  const found = downloads[before];
  expect(found.file, `a file made in the browser, at ${found.address}`).toBeDefined();
  return { ...found, file: found.file! };
}
export async function bytesOf(file: Blob): Promise<Uint8Array> {
  const reader = new FileReader(); // jsdom's Blob cannot be read in every other way
  const read = new Promise((resolve) => reader.addEventListener("load", resolve));
  reader.readAsArrayBuffer(file);
  await read;
  return Uint8Array.from(new Uint8Array(reader.result as ArrayBuffer));
}
export const downloadCalendar = async (language: Language) => readCalendar(await bytesOf((await download(language)).file));
