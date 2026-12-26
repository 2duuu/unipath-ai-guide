/**
 * What the server answers a free or signed-out student (docs/decisions/0027-free-and-full-comparison.md), made from the
 * complete answer, and a server that decides by the student's package. Only HTTP is fake.
 */
import { expect } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { fullQuizResponse, type Language } from "./comparisonFixtures";
import { comparisonOf, fullResponseV2, listsOf, type ProgramV2 } from "./comparisonV2";
import {
  FRESH_SNAPSHOT, LATEST, PACKAGE_INFO, SAVED_AT, comparison, expectPath, packageInfo, server, textOf, visit, type Copy,
} from "./quizResults";
import {
  SUBMIT_FULL, SUBMIT_QUICK, findResults, goOn, openV2, response, startFull, type Kind, type Part, type V2Response,
} from "./quizV2";
import texts from "./servicesText.json";

export const PACKAGE = "Choose Confidently";
/** The English strings of the contract. It fixes no Romanian ones, so there the tests look for the package's name and the links. */
export const EN = {
  lockInResults: `In ${PACKAGE}`, lockInComparison: `Included in ${PACKAGE}`, box: "See the full comparison",
  boxLink: /^See what['’]s included$/, partOf: `Part of the package ${PACKAGE}`, stays: "Your programs stay selected",
  slot: "Third program in the full comparison",
  again: "Your package includes the points. Take the quiz again to see them.",
};
export const lockName = (language: Language) => `${texts[language].includedIn} ${PACKAGE}`;

type Component = Omit<Part, "max_points"> & { max_points: number | null; locked?: true };
const lock = (part: Component): Component =>
  part.id === "field" ? part
    : part.status === "unknown" || part.status === "not_asked" ? { ...part, max_points: null }
      : { ...part, points: null, max_points: null, locked: true };
const fitOf = (entry: { components: Component[] }) => {
  const { matches, mismatches } = listsOf(entry as unknown as ProgramV2);
  return { fit: { matches, mismatches } };
};
const lockEntry = <T extends { components: unknown }>(entry: T, isCriteria: boolean): T =>
  ({ ...entry, components: (entry.components as Component[]).map(lock), ...(isCriteria ? fitOf(entry as { components: Component[] }) : {}) });

interface Complete { schema_version: string; access?: string; programs: { components: unknown }[] }
export const basicComparison = <T extends object>(complete: T): T => {
  const { schema_version, programs } = complete as Complete;
  return { ...complete, access: "basic", programs: programs.map((each) => lockEntry(each, schema_version === "2")) };
};
/** Version 2's results without the package. */
export const basicResults = (reply: V2Response): V2Response => ({
  ...reply, access: "basic", matches: reply.matches.map((each) => lockEntry(each, true)), unranked: reply.unranked.map((each) => lockEntry(each, true)),
}) as unknown as V2Response;

// --- The server ---

const CLAIM = "/api/user/claim-package";
const FEATURES = ["tradeoff_analysis", "comparison_export", "ranked_recommendations"];
let tier = "free";
/** Version 1's quick results, which have no points of parts. */
let firstVersion: unknown;
export const setPackage = (next: string) => {
  tier = next;
  server.replies[PACKAGE_INFO] = packageInfo(next, next === "free" ? [] : FEATURES);
};
export const signIn = () => localStorage.setItem("access_token", "new-token");

/**
 * Answers every request by the package at that moment. The account keeps complete results: PUT saves those of the
 * latest full quiz, whatever the browser has.
 */
export function serveByPackage({ quick = response("quick"), full = fullResponseV2(), version = 2, start = "free" } = {}) {
  setPackage(start);
  const isFull = () => tier !== "free" && Boolean(server.sent.at(-1)!.headers.get("Authorization"));
  const complete = version === 2 ? comparisonOf(full) : fullQuizResponse().comparison;
  const seen = <T extends object>(data: T): T => (isFull() ? data : basicComparison(data));
  if (typeof server.replies[SUBMIT_QUICK] !== "function") firstVersion = server.replies[SUBMIT_QUICK];
  server.replies[SUBMIT_QUICK] = version === 2 ? () => (isFull() ? quick : basicResults(quick)) : firstVersion;
  server.replies[SUBMIT_FULL] = () => version === 2
    ? { ...(isFull() ? full : basicResults(full)), comparison: seen(complete), snapshot: "synthetic.snapshot.version2" }
    : { ...fullQuizResponse(), comparison: seen(complete) };
  server.replies[`PUT ${LATEST}`] = () => {
    server.account = { saved_at: SAVED_AT, comparison: complete, snapshot: FRESH_SNAPSHOT } as unknown as typeof server.account;
    return { saved_at: SAVED_AT, comparison: seen(complete) };
  };
  server.replies[`GET ${LATEST}`] = () => (server.account
    ? { ...server.account, comparison: seen(server.account.comparison) }
    : { saved_at: null, comparison: null, snapshot: null });
  Object.defineProperty(server.replies, CLAIM, { configurable: true, enumerable: true, get: () => {
    const [, init] = fetchCalls().at(-1)!;
    const claimed = JSON.parse(String(init!.body)).package_tier;
    setPackage(claimed);
    return { message: "Synthetic message", package_tier: claimed, package_name: "Synthetic" };
  } });
}
const fetchCalls = () => (fetch as unknown as { mock: { calls: [unknown, RequestInit | undefined][] } }).mock.calls;

/** Takes version 2's quizzes up to these results, with the answers of `serveByPackage`. */
export async function takeQuizzes(kind: Kind = "full", language: Language = "en") {
  const copy = await openV2(["degree"], language);
  goOn(copy);
  await findResults(copy, "quick");
  if (kind === "full") {
    await startFull(copy, ["class_size"], language);
    goOn(copy);
    await findResults(copy, "full");
  }
  return copy;
}

// --- Changing the package as a student does, without loading the site again ---

export async function buyInCheckout(copy: Copy, to = "decision_clarity", from = "free") {
  await visit(`/packages/checkout?package=${to}&from=${from}`);
  fireEvent.click(await screen.findByRole("button", { name: copy.checkout.confirmUpgrade }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: copy.checkout.confirmPayment }));
  await waitFor(() => expect(tier).toBe(to), { timeout: 4000 }); // the page waits 2 seconds for the payment
  await waitFor(() => expect(screen.getByRole("dialog")).toBeInTheDocument());
}
export async function leaveOnAccountPage(copy: Copy) {
  await visit("/account");
  fireEvent.click(await screen.findByRole("button", { name: copy.account.sidebar.package }));
  fireEvent.click(await screen.findByRole("button", { name: copy.account.cancelPremium }));
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: copy.account.confirmCancel }));
  await waitFor(() => expect(tier).toBe("free"));
}
export async function goTo(path: string) {
  await visit(path);
  await expectPath(path);
}

// --- Reading the pages ---

/** What a screen reader gets, with the names of icons. */
export function heard(element: Element): string {
  const names = [...element.querySelectorAll("[aria-label], svg > title")]
    .filter((each) => !each.closest("[aria-hidden=true]")).map((each) => each.getAttribute("aria-label") ?? each.textContent ?? "");
  return [textOf(element), ...names].join(" ");
}
export const packageLinks = (inside: HTMLElement) =>
  within(inside).queryAllByRole("link").filter((link) => link.getAttribute("href") === "/packages");

/** The comparison page for a free student. */
export function freePage(language: Language) {
  const page = comparison(language);
  /** The box that says what the package adds: what is around its heading and its link. */
  const box = () => {
    const links = packageLinks(page.panel());
    expect(links, "links to the packages").toHaveLength(1);
    let element = links[0].parentElement!;
    while (!within(element).queryByRole("heading") && element !== page.panel()) element = element.parentElement!;
    expect(element, "the box with a heading").not.toBe(page.panel());
    return element;
  };
  return {
    ...page, box,
    /** The third slot is a link to the box and names the package's third program. */
    expectLockedSlot: () => {
      const slots = page.slots();
      expect(slots).toHaveLength(3);
      expect(within(slots[2]).queryByRole("button")).toBeNull();
      const link = within(slots[2]).getByRole<HTMLAnchorElement>("link");
      if (language === "en") expect(link).toHaveAccessibleName(expect.stringContaining(EN.slot));
      expect(heard(slots[2])).not.toContain(page.ui.addProgram);
      expect(link.querySelector("svg"), "a lock").not.toBeNull();
      const { pathname, hash } = new URL(link.href);
      expect(pathname).toBe("/compare");
      const target = document.getElementById(decodeURIComponent(hash.slice(1)));
      expect(target, `the target of ${link.href}`).not.toBeNull();
      expect(target!.contains(packageLinks(page.panel())[0]) || box().contains(target)).toBe(true);
    },
    downloads: () => [
      ...[page.ui.pdf, page.ui.excel].flatMap((name) => screen.queryAllByRole("button", { name })),
      ...screen.queryAllByRole("group", { name: page.ui.group }),
    ],
  };
}
