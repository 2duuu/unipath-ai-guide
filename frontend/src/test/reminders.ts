/**
 * The bell in the header, its panel and the link to Google Calendar (docs/decisions/0022-reminders-and-google-calendar.md).
 * The bell is part of the profile button (0025-navbar-order-and-profile-panel.md); without reminders only the profile is left.
 * The markup is open in the contract, so everything is found by role and name. What the account holds: applications.ts.
 */
import { expect } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import { USER, textOf } from "./quizResults";
import { TEXT, loose, onPage, whatIsLeft, type Days } from "./applications";
import services from "./servicesText.json";

export const REMINDERS = { en: TEXT.en.reminders, ro: TEXT.ro.reminders };
/** Its name with this many dates. The names with 2 to 19 follow the one with 3. */
function bellName(language: Language, count: number) {
  const names: Record<string, string> = REMINDERS[language].names;
  return names[count] ?? names[3].replace("3", String(count));
}

/** The words for the profile, in the name of the button and in the panel's last link. */
export const PROFILE = { en: "My profile", ro: "Profilul meu" };

/** Lets a request and its answer pass. */
export const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

// --- The bell ---

/** The profile button while its name has reminders. There may be one for each width of the screen; then all say the same. */
export function queryBell(language: Language): HTMLElement | null {
  const found = screen.queryAllByRole("button", { name: new RegExp(`^${PROFILE[language]}: .+\\. ${REMINDERS[language].title}(?!\\p{L})`, "u") });
  expect(new Set(found.map(textOf)).size, "bells that say different things").toBeLessThanOrEqual(1);
  return found[0] ?? null;
}
/** Checks its name and the number that it shows. The usernames in these tests have no digits. */
export function expectBell(language: Language, count: number) {
  const bell = queryBell(language);
  expect(bell, "the bell in the header").not.toBeNull();
  expect(bell).toHaveAccessibleName(expect.stringMatching(new RegExp(`^${PROFILE[language]}: \\S+\\. ${bellName(language, count)}$`)));
  expect(/\d+/.exec(bell!.textContent!)?.[0] ?? "0", "the number that the bell shows").toBe(String(count));
}
export const findBell = (language: Language, count: number) => waitFor(() => {
  expectBell(language, count);
  return queryBell(language)!;
});

/** The link to the applications when it is known that the package does not include them (0025). */
export const LOCKED = {
  en: `${TEXT.en.title}. ${services.en.includedIn} Prepare to Apply`, ro: `${TEXT.ro.title}. ${services.ro.includedIn} Prepare to Apply`,
};

/**
 * The signed-in student has the profile button, but neither the button nor its panel says anything about reminders.
 * The link to the applications is locked, or plain while the package is not known.
 */
export async function expectProfileOnly(language: Language, link: "locked" | "plain", username = USER.username) {
  const [button] = await screen.findAllByRole("button", { name: `${PROFILE[language]}: ${username}` });
  expect(queryBell(language)).toBeNull();
  expect(button.textContent, "a number on the button").not.toMatch(/\d/);
  fireEvent.click(button);
  const opened = await screen.findByRole("dialog", { name: PROFILE[language] });
  expect(opened.querySelectorAll("a, button, input, select")).toHaveLength(2);
  const [applications, account] = within(opened).getAllByRole("link");
  expect(applications).toHaveAccessibleName(link === "locked" ? LOCKED[language] : TEXT[language].title);
  expect(account).toHaveAccessibleName(PROFILE[language]);
  const { title, remindMe, onlyHere, none } = REMINDERS[language];
  for (const text of [title, remindMe, onlyHere, ...Object.values(none)]) expect(textOf(opened)).not.toContain(text);
  expect(alerts()).toBe("");
  fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
}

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

// --- The link to Google Calendar ---

/** All links to it on the page, or only those for this date. The countdown and the list can both have one. */
export const googleLinks = (language: Language, title?: string) =>
  screen.queryAllByRole<HTMLAnchorElement>("link", {
    name: (name) => (title === undefined ? name.startsWith(REMINDERS[language].google) : name === `${REMINDERS[language].google}: ${title}`),
  }).filter(onPage);
export const inList = (link: Element) => link.closest("li, [role=listitem]") !== null;
/** The link in the list for this date. */
export function googleLink(language: Language, title: string) {
  const found = googleLinks(language, title).filter(inList);
  expect(found, `links in the list for "${title}"`).toHaveLength(1);
  return found[0];
}
/** What Google reads in the address, which must have nothing else. */
export function googleEvent(link: HTMLAnchorElement) {
  const { origin, pathname, hash, username, password, searchParams } = new URL(link.getAttribute("href")!);
  expect({ origin, pathname, hash, username, password }).toEqual({
    origin: "https://calendar.google.com", pathname: "/calendar/render", hash: "", username: "", password: "",
  });
  expect([...searchParams.keys()].sort()).toEqual(["action", "dates", "details", "text"]);
  expect(searchParams.get("action")).toBe("TEMPLATE");
  return { text: searchParams.get("text")!, dates: searchParams.get("dates")!, details: searchParams.get("details")! };
}
