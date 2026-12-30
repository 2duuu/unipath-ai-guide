/**
 * The one list of services and what each package includes (docs/decisions/0026-one-list-of-services.md, with
 * 0028-cv-and-letter-training.md for `cv_letters` and 0028-free-explanations.md for the line about explanations, and 0036-cost-calculator.md), written out
 * from the contract; the texts are in servicesText.json. The tests never read the site's own list or texts for it. The markup is open, except that
 * what a package includes is a list; everything else is found by role, name and text.
 */
import { expect } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { Language } from "./comparisonFixtures";
import texts from "./servicesText.json";
import { PACKAGE_INFO, address, openSite, packageInfo, server, textOf, type Copy } from "./quizResults";

export const TIERS = ["free", "decision_clarity", "application_prep", "guided_support"] as const;
export type Tier = (typeof TIERS)[number];
export const PAID = ["decision_clarity", "application_prep", "guided_support"] as const;

export const packageName = (language: Language, tier: Tier) => ({
  free: texts[language].free,
  decision_clarity: "Choose Confidently", application_prep: "Prepare to Apply", guided_support: "Apply with Support",
})[tier];
export const PRICES = { free: "0", decision_clarity: "36.30", application_prep: "121", guided_support: "484" };
export const OLD_NAMES = /Decision (&|and) Clarity|Application Prep|Guided (Application )?Support|Academic Orientation/;

export interface Service { id: string; package: Tier; status: "available" | "coming_soon"; path: string | null }
export const SERVICES: Service[] = [
  { id: "quiz", package: "free", status: "available", path: "/quiz" },
  { id: "compare", package: "free", status: "available", path: "/compare" },
  { id: "cost_calculator", package: "decision_clarity", status: "available", path: "/cost-calculator" },
  { id: "ai_chat", package: "decision_clarity", status: "coming_soon", path: null },
  { id: "applications", package: "application_prep", status: "available", path: "/applications" },
  { id: "documents", package: "application_prep", status: "available", path: "/documents" },
  { id: "cv_letters", package: "application_prep", status: "available", path: "/cv-and-letter-training" },
  { id: "counselling", package: "guided_support", status: "coming_soon", path: null },
];
export const SERVICE_NAMES: Record<Language, Record<string, string>> = { en: texts.en.names, ro: texts.ro.names };
export const SOON = { en: texts.en.soon, ro: texts.ro.soon };
const soonPattern = (language: Language) => new RegExp(`\\(?${SOON[language]}\\)?`, "iu");
/** The mark directly after a service's name. What a service does may speak of a part that is coming soon (0028). */
const soonMark = (language: Language) => new RegExp(`^[\\s\\p{P}]*${SOON[language]}\\)?`, "iu");

/** Signs a student in with this package. The features are left out, because the state of a service follows from the package. */
export function student(tier: Tier) {
  localStorage.setItem("access_token", "synthetic-access");
  server.replies[PACKAGE_INFO] = packageInfo(tier);
}

// --- The menus ---

type State = "available" | "locked" | "soon";
export const stateFor = (tier: Tier, service: Service): State =>
  service.status === "coming_soon" ? "soon" : TIERS.indexOf(tier) >= TIERS.indexOf(service.package) ? "available" : "locked";
/** What a screen reader calls the link of a service that has a page. */
export function linkName(language: Language, tier: Tier, service: Service) {
  const name = SERVICE_NAMES[language][service.id];
  return stateFor(tier, service) === "locked" ? `${name}. ${texts[language].includedIn} ${packageName(language, service.package)}` : name;
}

export const packageButton = () => waitFor(() => {
  const found = document.querySelector<HTMLElement>("nav [aria-haspopup=menu]");
  expect(found, "the package button").not.toBeNull();
  return found!;
});
export async function openPackageMenu() {
  fireEvent.keyDown(await packageButton(), { key: "Enter" });
  return screen.findByRole("menu");
}
/** Opens the mobile menu when the package is known, and returns the element with everything in it. */
export async function openMobileMenu(copy: Copy) {
  await packageButton();
  const controls = () => [...document.querySelectorAll<HTMLElement>("nav a, nav button")];
  const before = new Set(controls());
  fireEvent.click(screen.getByRole("button", { name: copy.nav.toggleMenu }));
  return waitFor(() => {
    const added = controls().filter((each) => !before.has(each));
    expect(added, "entries of the mobile menu").not.toEqual([]);
    let menu = added[0].parentElement!;
    while (!added.every((each) => menu.contains(each))) menu = menu.parentElement!;
    return menu;
  });
}

const CONTROL = "a, button, [role=menuitem]";
/** The pieces of text in which this menu shows the name. */
function places(menu: Element, name: string) {
  const found: { element: HTMLElement; index: number }[] = [];
  const walker = document.createTreeWalker(menu, NodeFilter.SHOW_TEXT);
  for (let index = 0; walker.nextNode(); index++) {
    if (walker.currentNode.textContent!.includes(name)) found.push({ element: walker.currentNode.parentElement!, index });
  }
  return found;
}

/** Checks that the menu has every service once, in order, in the right state. */
export function expectServices(menu: HTMLElement, language: Language, tier: Tier) {
  const names = SERVICE_NAMES[language];
  const found = SERVICES.flatMap(({ id }) => places(menu, names[id]).map((place) => ({ id, ...place }))).sort((a, b) => a.index - b.index);
  const entries = found.map(({ id, element }) => {
    const control = element.closest<HTMLElement>(CONTROL);
    const link = control?.getAttribute("href") ?? null;
    if (link) return { id, path: link, soon: soonPattern(language).test(textOf(control!)) };
    // The entry is the smallest part of the menu with the name and "Coming soon".
    let entry = element;
    while (entry !== menu && !soonPattern(language).test(textOf(entry))) entry = entry.parentElement!;
    const others = SERVICES.filter((other) => other.id !== id && textOf(entry).includes(names[other.id])).map((other) => other.id);
    return { id, path: null, soon: entry !== menu && others.length === 0 };
  });
  expect(entries).toEqual(SERVICES.map(({ id, path }) => ({ id, path, soon: path === null })));

  for (const service of SERVICES) {
    const name = names[service.id];
    const [{ element }] = places(menu, name);
    const state = stateFor(tier, service);
    const control = element.closest<HTMLElement>(CONTROL);
    if (state === "soon") {
      // A menu may mark it as an entry that cannot be used; then a screen reader says so.
      if (control) {
        expect(control.matches("a, button"), `${name} is a link or a button`).toBe(false);
        expect(control, name).toHaveAttribute("aria-disabled", "true");
      }
      const focusable = element.closest("[tabindex], a, button, input");
      expect(!focusable || !menu.contains(focusable) || focusable === menu || focusable.getAttribute("tabindex") === "-1", `${name} takes focus`).toBe(true);
      expect(element.closest("[aria-hidden=true]"), `${name} is hidden from a screen reader`).toBeNull();
    } else {
      expect(control).toHaveAccessibleName(linkName(language, tier, service));
      const packages = PAID.map((each) => packageName(language, each)).filter((each) => control!.textContent!.includes(each));
      expect(packages, `packages named with ${name}`).toEqual(state === "locked" ? [packageName(language, service.package)] : []);
      expect(control!.querySelector("svg.lucide-lock") !== null, `a lock beside ${name}`).toBe(state === "locked");
    }
  }
}

/** Clicks everything that is coming soon, and expects that nothing happens. */
export async function expectSoonIsNotClickable(menu: HTMLElement, language: Language) {
  const before = { address: address(), requests: server.sent.length + server.fetched.length };
  for (const { id } of SERVICES.filter(({ status }) => status === "coming_soon")) {
    const [{ element }] = places(menu, SERVICE_NAMES[language][id]);
    fireEvent.pointerDown(element);
    fireEvent.pointerUp(element);
    fireEvent.click(element);
    await act(async () => {});
    expect(menu, `the menu after a click on ${id}`).toBeInTheDocument();
    expect({ address: address(), requests: server.sent.length + server.fetched.length }, id).toEqual(before);
  }
}

// --- What a package includes ---

export interface Line { name: string; soon: boolean; /** One line that says what it does. */ explained: boolean }
const EXPLAINED = ["cost_calculator", "applications", "documents", "cv_letters", "counselling"];
/** Lines without a service of their own: first in Choose Confidently, last in Free. */
const EXTRAS = { en: texts.en.extras, ro: texts.ro.extras };
const EXPLANATIONS = { en: texts.en.explained, ro: texts.ro.explained };
/** The last line of each paid package: how much of the cost calculator it has (0036). */
const COST_LIMITS = { decision_clarity: "3", application_prep: "10", guided_support: null };
const limitLine = (language: Language, tier: Exclude<Tier, "free">) =>
  (COST_LIMITS[tier] === null ? texts[language].noLimits : texts[language].limits.replace(/\{n\}/g, COST_LIMITS[tier]));
const everythingIn = (language: Language, tier: Tier) => `${texts[language].everythingIn} ${packageName(language, tier)}`;
/** The lines that this package adds to the one below it. */
export function linesOf(language: Language, tier: Tier): Line[] {
  const services = SERVICES.filter((each) => each.package === tier).map(({ id, status }) =>
    ({ name: SERVICE_NAMES[language][id], soon: status === "coming_soon", explained: EXPLAINED.includes(id) }));
  const plain = (name: string) => ({ name, soon: false, explained: false });
  return [
    ...(tier === "decision_clarity" ? EXTRAS[language].map(plain) : []), ...services,
    plain(tier === "free" ? EXPLANATIONS[language] : limitLine(language, tier)),
  ];
}
export function contentsOf(language: Language, tier: Tier): Line[] {
  const below = TIERS[TIERS.indexOf(tier) - 1];
  return [...(below ? [{ name: everythingIn(language, below), soon: false, explained: false }] : []), ...linesOf(language, tier)];
}

const known = (language: Language) =>
  // The limits first, because they start with the name of a service.
  [...PAID.map((tier) => limitLine(language, tier)), ...TIERS.map((tier) => everythingIn(language, tier)), ...EXTRAS[language], EXPLANATIONS[language], ...Object.values(SERVICE_NAMES[language])];
/** A line that the contract does not have keeps its whole text as its name. */
function readLine(language: Language, item: Element): Line {
  const text = textOf(item);
  const name = known(language).find((each) => text === each || (text.startsWith(each) && !/^\p{L}/u.test(text.slice(each.length)))) ?? text;
  const after = text.slice(name.length);
  const rest = after.replace(soonMark(language), "").replace(/^[\s\p{P}]+$/u, "").trim();
  return { name, soon: soonMark(language).test(after), explained: rest !== "" };
}
const items = (list: HTMLElement) => within(list).getAllByRole("listitem");
export const readList = (language: Language, list: HTMLElement) => items(list).map((item) => readLine(language, item));
/** The lists on the page or in a window, without those of the header and the footer. */
export const listsIn = (root: HTMLElement) =>
  within(root).queryAllByRole("list").filter((list) => !list.closest("nav, footer") && within(list).queryAllByRole("listitem").length > 0);

/** What is coming soon has no check mark, neither as an icon nor as a character. */
export function expectNoCheckForSoon(language: Language, list: HTMLElement) {
  for (const item of items(list).filter((each) => readLine(language, each).soon)) {
    expect([...item.querySelectorAll("svg")].filter((icon) => /check/.test(icon.getAttribute("class") ?? "")), textOf(item)).toEqual([]);
    expect(item.textContent).not.toMatch(/[✓✔☑✅]/u);
  }
}

/** Promises of the old lists that are not on the new one. The kept notes about admission and own writing are not among them. */
export const OLD_PROMISES = { en: new RegExp(texts.en.oldPromises, "iu"), ro: new RegExp(texts.ro.oldPromises, "iu") };

// --- Where a package is shown ---

/** The smallest part around the only heading with this name that has what `isWhole` asks for. */
export async function around(name: string, isWhole: (element: HTMLElement) => boolean) {
  const heading = await waitFor(() => {
    const headings = screen.queryAllByRole("heading", { name }).filter((each) => !each.closest("nav, footer"));
    expect(headings.map(textOf), `headings "${name}"`).toEqual([name]);
    return headings[0];
  });
  let element = heading.parentElement!;
  while (!isWhole(element) && element !== document.body) element = element.parentElement!;
  expect(element, `what is around "${name}"`).not.toBe(document.body);
  return element;
}
export const cardOf = (language: Language, tier: Tier) =>
  around(packageName(language, tier), (element) => element.querySelector("ul, ol, [role=list]") !== null && element.querySelector("a, button") !== null);
export async function openWindow(card: HTMLElement, name: string) {
  fireEvent.click(within(card).getByRole("button", { name }));
  return screen.findByRole("dialog");
}
export async function openAccountPackage(language: Language, tier: Tier) {
  student(tier);
  const copy = await openSite("/account", language);
  fireEvent.click(await screen.findByRole("button", { name: copy.account.sidebar.package }));
  return around(packageName(language, tier), (element) => element.querySelector("ul, ol, [role=list]") !== null);
}
export async function openCheckout(language: Language, tier: string, from?: string) {
  const copy = await openSite(`/packages/checkout?package=${tier}${from === undefined ? "" : `&from=${from}`}`, language);
  await screen.findByText(copy.checkout.total);
  await act(async () => {}); // the answer about the package
  return copy;
}

/** Every place that shows what a package includes. Each opens the site and returns the part about this package. */
export const PLACES: { place: string; tiers: readonly Tier[]; open: (language: Language, tier: Tier) => Promise<HTMLElement> }[] = [
  { place: "the card on the packages page", tiers: PAID, open: async (language, tier) => {
    await openSite("/packages", language);
    return cardOf(language, tier);
  } },
  { place: "the details window", tiers: PAID, open: async (language, tier) => {
    const copy = await openSite("/packages", language);
    return openWindow(await cardOf(language, tier), copy.packages.details.view);
  } },
  { place: "the card on the home page", tiers: PAID, open: async (language, tier) => {
    await openSite("/", language);
    return cardOf(language, tier);
  } },
  { place: "the window on the home page", tiers: PAID, open: async (language, tier) => {
    const copy = await openSite("/", language);
    return openWindow(await cardOf(language, tier), copy.pricing.viewDetails);
  } },
  { place: "the account page", tiers: TIERS, open: openAccountPackage },
  { place: "checkout", tiers: TIERS, open: async (language, tier) => {
    await openCheckout(language, tier);
    return document.body;
  } },
];
