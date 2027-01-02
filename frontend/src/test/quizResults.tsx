/**
 * Opens the real site (every route, the page header and the account context) on synthetic data.
 * Only HTTP is fake.
 */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import type { ComparisonProgram } from "@/types/quiz";
import { SHOWN, UNIVERSITIES, fullQuizResponse, type Language, type University } from "./comparisonFixtures";
import countedText from "./countedText.json";
import romanian from "./romanian.json";
import servicesText from "./servicesText.json";

/** Visible strings that docs/contracts.md fixes. */
export const UI = {
  en: {
    comparePrograms: "Compare programs", add: "Add to comparison", remove: "Remove from comparison",
    empty: "You have not added any programs yet.", score: "Preference match index", noChance: "It is not an admission chance.",
    limit: "You can compare up to {n} programs.", replace: "Replace", keep: "Keep my selection",
    edit: "Edit answers", reset: "Start over", pdf: "Download PDF", excel: "Download Excel", of: "of",
    group: "Programs in the PDF", signIn: "Sign in", packages: "See packages",
    signInHint: "Your quiz will be saved to your account, and you will come back to these results.",
    heading: "Compare", programs: "Programs", universities: "Universities",
    takeQuiz: "Take the full quiz to compare the programs that match you.", goToQuiz: "Go to the quiz",
    backToResults: "Back to your results", compareUniversities: "Compare universities",
    selection: "Your selection", addProgram: "Add a program", addUniversity: "Add a university", change: "Change",
    chooseProgram: "Choose a program", chooseUniversity: "Choose a university", search: "Search by name",
    nothingFound: "Nothing matches your search.", limitUniversities: "You can compare up to {n} universities.",
    yourMatches: "Your matches", matchesHere: "of the programs in your results", bestMatch: "Best match",
    noMatchHere: "None of the programs in your results is at this university.",
    quizForMatches: "Take the full quiz to see your matches here.", tryAgain: "Try again",
    exportFeature: "Program comparison as PDF and Excel",
    loadingResults: "Loading your results…", loadFailed: "We could not load your saved results.",
    deleteFailed: "We could not delete the results saved in your account. Please try again.",
    savedOn: "Saved in your account on {date}, so you can compare anytime without taking the quiz again.",
    inThisTab: "These results stay in this tab until you close it. Sign in and they are saved in your account.",
    notSaved: "We could not save these results in your account. They stay in this tab until you close it.",
    delete: "Delete these results",
    confirmDelete: "Delete these results? To compare programs again you would have to take the quiz again.",
    alreadyResults: "You already have results.",
    quizSaved: "This quiz is saved in your account.",
    quizSignedOut: "Sign in or create an account and this quiz is saved in it.",
    quizNotSaved: "We could not save this quiz in your account.",
    deleteAfterSignIn: "Your sign-in has ended. Sign in again, then delete these results.",
  },
  ro: romanian.ui,
};

export const SUBMIT = "/api/submit/extended";
export const EXPORT = "/api/exports/comparison";
export const SAVE = "/api/quiz/save-attempt";
/** The pairs of programs that a free student has compared (docs/decisions/0040-two-packages.md, "How many times"). */
export const COMPARISONS = "/api/comparisons";
/** The comparison that the account keeps (docs/contracts.md, "Results that stay"). */
export const LATEST = "/api/quiz/latest-results";
export const SAVED_AT = "2026-12-20T10:00:00Z";
export const FRESH_SNAPSHOT = "fresh.snapshot.token";
/** Where the open tab keeps the comparison. */
export const TAB_KEY = "comparisonResults";
/** What GET answers for an account with these results. */
export const savedResults = ({ comparison } = fullQuizResponse()) => ({ saved_at: SAVED_AT, comparison, snapshot: FRESH_SNAPSHOT });
const NO_RESULTS = { saved_at: null, comparison: null, snapshot: null };
export const UNIVERSITIES_URL = "/api/universities";
export const PACKAGE_INFO = "/api/user/package-info";
export const USER = { id: 7, username: "synthetic", email: "synthetic@example.com", name: "Synthetic", is_verified: false };
export const packageInfo = (tier: string, features: string[] = []) =>
  ({ package_tier: tier, purchased_at: null, expires_at: null, features });
const SIGNED_IN = { access_token: "new-token", refresh_token: "new-refresh", token_type: "bearer", user: USER };
const question = (id: string) => ({
  id, type: "choice", field: id, question: `Synthetic ${id}?`, options: ["first_option", "second_option"],
});

type Failure = { status?: number; detail?: string };

export const server = {
  /** Requests of the API client. */
  sent: [] as InternalAxiosRequestConfig[],
  /** Those of them that did not fail. */
  accepted: [] as InternalAxiosRequestConfig[],
  /** The comparison saved in the account, or null. PUT and DELETE change it. */
  account: null as ReturnType<typeof savedResults> | null,
  /** The pairs counted for the account, each from the lower ID. POST and the PDF of two programs add to them. */
  comparisons: [] as number[][],
  /** Addresses requested with fetch. */
  fetched: [] as string[],
  /** The Authorization headers of those requests. */
  fetchedAs: [] as (string | null)[],
  /** Reply per path, or per method and path such as "PUT /api/x". A promise delays it, and a function makes it. */
  replies: {} as Record<string, unknown>,
  /** By the same keys. Without a status the connection fails. A function decides per request. */
  failures: {} as Record<string, Failure | ((config: InternalAxiosRequestConfig) => Failure | undefined)>,
  requests: (url: string, method?: string) =>
    server.sent.filter((config) => config.url === url && (!method || config.method?.toUpperCase() === method)),
};
/** Every key and value written to localStorage or sessionStorage. */
export const stored: string[] = [];
/** The same for localStorage alone. */
export const storedLocally: string[] = [];
/** Every address and history state the student went through. */
export const visited: string[] = [];
/** Signs out as the account page does. */
export let signOut: () => void;

const hasPackage = () =>
  ["application_prep", "guided_support"].includes((server.replies[PACKAGE_INFO] as Partial<ReturnType<typeof packageInfo>>).package_tier ?? "");
const pairOf = (ids: number[]) => [...ids].sort((a, b) => a - b);
const isCounted = (ids: number[]) => server.comparisons.some((pair) => String(pair) === String(pairOf(ids)));
function count(ids: number[]) {
  if (!hasPackage() && !isCounted(ids)) server.comparisons.push(pairOf(ids));
}
const comparisonsAnswer = () => ({ limit: hasPackage() ? null : 5, pairs: structuredClone(server.comparisons) });
/** The two programs that this request would count: to compare them, or for their PDF. */
function pairToCount({ url, method, data }: InternalAxiosRequestConfig): number[] | null {
  if (method?.toUpperCase() !== "POST" || (url !== COMPARISONS && url !== EXPORT)) return null;
  const { program_ids: ids } = JSON.parse(data);
  return ids?.length === 2 ? ids : null;
}

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stored.length = 0;
  storedLocally.length = 0;
  visited.length = 0;
  server.sent = [];
  server.accepted = [];
  server.account = null;
  server.comparisons = [];
  server.fetched = [];
  server.fetchedAs = [];
  server.failures = {};
  server.replies = {
    "/api/questions/initial": { questions: [question("quick")], quiz_version: 1 },
    "/api/submit/initial": {
      profile_id: 1, profile_token: "synthetic.profile.token", match_type: "university",
      matches: [{
        university_name: "Example University", location: "Testville", match_score: 80, match_type: "target",
        reasoning: "Synthetic quick result", tuition_annual: 1000, acceptance_rate: 0.5, strong_programs: ["stem"],
        size: "large", description: "Synthetic",
      }],
    },
    "/api/questions/extended": { questions: [question("full")] },
    [SUBMIT]: fullQuizResponse(),
    // Not sorted, because the contract gives the endpoint no order.
    [UNIVERSITIES_URL]: { universities: [2, 4, 0, 3, 1].map((index) => UNIVERSITIES[index]), total: UNIVERSITIES.length },
    "/api/auth/me": USER,
    "/api/auth/login": SIGNED_IN,
    "/api/auth/register": SIGNED_IN,
    [PACKAGE_INFO]: packageInfo("free"),
    "GET /api/applications": { can_edit: false, applications: [], dates: [], documents: [], reminder_days: 7, letters: [], recommendations: [] },
    "GET /api/training": { can_edit: false, cv: {}, rephrase: false, letters: {}, recommendations: {} },
    "GET /api/costs": { can_edit: false, limits: { estimates: 0, exports: 0 }, exports_used: 0, estimates: [], test_data: { universities: [], records: [] } },
    [`GET ${COMPARISONS}`]: comparisonsAnswer,
    [`POST ${COMPARISONS}`]: () => {
      count(JSON.parse(server.sent.at(-1)!.data).program_ids);
      return comparisonsAnswer();
    },
    "GET /api/costs/rates": { rates: {} },
    "/api/user/invoices": { invoices: [] },
    "/api/quiz/results": { quiz_results: [] },
    "/api/quiz/attempts": { quiz_attempts: [] },
    [SAVE]: { success: true, message: "Synthetic message", attempt_id: 1 },
    [`GET ${LATEST}`]: () => server.account ?? NO_RESULTS,
    [`PUT ${LATEST}`]: () => {
      server.account = savedResults(server.replies[SUBMIT] as ReturnType<typeof fullQuizResponse>);
      return { saved_at: SAVED_AT, comparison: server.account.comparison };
    },
    [`DELETE ${LATEST}`]: () => {
      const deleted = server.account !== null;
      server.account = null;
      return { deleted };
    },
  };
  vi.stubGlobal("alert", vi.fn());
  vi.stubGlobal("confirm", vi.fn(() => true));
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("IntersectionObserver", NoopObserver);
  vi.stubGlobal("ResizeObserver", NoopObserver);
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    server.fetched.push(url);
    server.fetchedAs.push(new Headers(input instanceof Request ? input.headers : init?.headers).get("Authorization"));
    const { pathname } = new URL(url, window.location.href);
    const failure = server.failures[pathname] as Failure | undefined;
    if (failure && failure.status === undefined) throw new TypeError("Failed to fetch");
    if (failure) return Response.json({ detail: failure.detail ?? "Synthetic detail" }, { status: failure.status });
    if (!(pathname in server.replies)) throw new Error(`unexpected fetch: ${url}`);
    return Response.json(await server.replies[pathname]);
  }));
  Element.prototype.scrollIntoView = vi.fn();
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    stored.push(`${key}=${value}`);
    if (this === localStorage) storedLocally.push(`${key}=${value}`);
    setItem.call(this, key, value);
  });
  for (const method of ["pushState", "replaceState"] as const) {
    const original = History.prototype[method];
    vi.spyOn(History.prototype, method).mockImplementation(function (this: History, state, unused, url) {
      visited.push(`${url} ${JSON.stringify(state)}`);
      original.call(this, state, unused, url);
    });
  }
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Answers the API client's requests from `server`. */
export function fakeServer(api: AxiosInstance) {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    server.sent.push(config);
    const url = config.url ?? "";
    const key = `${config.method?.toUpperCase()} ${url}`;
    const pair = pairToCount(config);
    const isRefused = pair && !hasPackage() && !isCounted(pair) && server.comparisons.length >= 5;
    const found = server.failures[key] ?? server.failures[url] ?? (isRefused ? { status: 409, detail: "There are no comparisons left" } : undefined);
    const failure = typeof found === "function" ? found(config) : found;
    const answer = server.replies[key] ?? server.replies[url];
    // A failed request changes nothing in the account.
    const data = await (typeof answer === "function" ? (failure ? undefined : answer()) : answer);
    const reply = { status: 200, data, statusText: "", headers: {}, config };
    if (!failure) {
      server.accepted.push(config);
      if (pair) count(pair);
      return reply;
    }
    if (failure.status === undefined) throw new AxiosError("Network Error", "ERR_NETWORK", config);
    const response = { ...reply, status: failure.status, data: { detail: failure.detail ?? "Synthetic detail" } };
    throw new AxiosError(`Status ${failure.status}`, undefined, config, null, response);
  };
}

/** What the page listens to on the window. A page that is left or reloaded stops listening; modules of a test do not. */
const listening: Parameters<typeof window.removeEventListener>[] = [];
const addListener = window.addEventListener;
window.addEventListener = function (this: Window, ...args: Parameters<typeof addListener>) {
  if (args[0] === "packageUpdated") listening.push([args[0], args[1], args[2]]);
  addListener.apply(this, args);
} as typeof addListener;

/** Loads the site afresh, as opening or reloading a page does, and returns its copy. */
export async function openSite(path: string, language: Language = "en") {
  listening.splice(0).forEach((args) => window.removeEventListener(...args));
  localStorage.setItem("unihub.language", language);
  window.history.replaceState(null, "", path);
  vi.resetModules();
  const { initLanguage, getCopy } = await import("@/i18n");
  initLanguage();
  fakeServer((await import("@/services/api")).default);
  const { AuthProvider, useAuth } = await import("@/contexts/AuthContext");
  const { default: App } = await import("@/App");
  function Account() {
    signOut = useAuth().logout;
    return null;
  }
  render(<AuthProvider><Account /><App /></AuthProvider>);
  await act(async () => {}); // the account context reads the saved token
  return getCopy();
}
export type Copy = Awaited<ReturnType<typeof openSite>>;

/** As a reload of the tab, or opening another address in it: only storage and the server stay. */
export async function reload(path: string, language: Language = "en") {
  cleanup();
  return openSite(path, language);
}

/** The current address, without the origin. */
export const address = () => window.location.pathname + window.location.search + window.location.hash;
/** Waits for a page; the address may have a query, as /login has after "Save". */
export const expectPath = (path: string) => waitFor(() => expect(window.location.pathname).toBe(path));

/** Goes to another page, or through the history, without loading the site again. */
export const visit = (to: string | number) => act(async () => {
  if (typeof to === "string") {
    window.history.pushState(null, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
    return;
  }
  const arrived = new Promise((resolve) => window.addEventListener("popstate", resolve, { once: true }));
  window.history.go(to);
  await arrived;
});

const fill = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
export const WAYS = ["login", "signup"] as const;
export type Way = (typeof WAYS)[number];
/** From the sign-in page, completes sign-in, or signup through the link there. */
export async function authenticate(copy: Copy, way: Way) {
  if (way === "signup") {
    fireEvent.click(screen.getByRole("link", { name: copy.auth.login.signUp }));
    await expectPath("/signup");
    fill("email", USER.email);
    fill("confirmPassword", "synthetic-pass-1");
  }
  fill("username", USER.username);
  fill("password", "synthetic-pass-1");
  fireEvent.click(screen.getByRole("button", { name: copy.auth[way].submit }));
}
/** Opens the sign-in page through the page header. */
export async function followHeaderLogIn(copy: Copy) {
  fireEvent.click(screen.getByRole("link", { name: copy.nav.logIn }));
  await expectPath("/login");
}

/** What the account must receive for the quizzes of `openResults`. */
export const QUICK_ATTEMPT = {
  quiz_type: "initial", num_questions: 1, main_match: "Example University", score_percentage: 80,
  matched_universities: ["Example University"], quiz_answers: { quick: "first_option" },
  quiz_version: 1,
};
export const FULL_ATTEMPT = {
  quiz_type: "extended", num_questions: 1, main_match: SHOWN[0].program_name, score_percentage: SHOWN[0].match_score,
  matched_universities: SHOWN.map((program) => program.university_name), quiz_answers: { full: "first_option" },
  quiz_version: 1,
};
/** The quizzes in the account's history, in the order they were saved. */
export const saved = () => server.accepted.filter(({ url }) => url === SAVE).map((config) => JSON.parse(config.data));

/** Opens the quiz and returns its copy. */
export async function openQuiz(language: Language = "en") {
  const copy = await openSite("/quiz", language);
  await screen.findByText("Synthetic quick?");
  return copy.quiz;
}
export type QuizCopy = Copy["quiz"];

export const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
export const option = (name: "FIRST" | "SECOND" = "FIRST") => screen.getByRole("button", { name: `${name} OPTION` });

/** Answers the single quick quiz question, which must not have an answer yet. */
export async function finishQuickQuiz(copy: QuizCopy) {
  expect(option()).not.toHaveClass("selected");
  fireEvent.click(option());
  click(copy.submit);
  await screen.findByText("Synthetic quick result");
}

/** The same for the full quiz, from the quick quiz's results. */
export async function finishFullQuiz(copy: QuizCopy) {
  click(copy.takeExtended);
  await screen.findByText("Synthetic full?");
  expect(option()).not.toHaveClass("selected");
  fireEvent.click(option());
  click(copy.submit);
  await screen.findByRole("heading", { name: copy.programResultsTitle });
}

export async function openResults(language: Language = "en") {
  const copy = await openQuiz(language);
  await finishQuickQuiz(copy);
  await finishFullQuiz(copy);
  return copy;
}

/** How many the student compares side by side, by what the server answers about the account (docs/decisions/0040-two-packages.md). */
export function comparedAtOnce() {
  const isKnown = localStorage.getItem("access_token") !== null && !server.failures[PACKAGE_INFO];
  return isKnown && hasPackage() ? 3 : 2;
}
/** The links to the packages, which a place or a message without a package has. */
export const packageLinks = (inside: HTMLElement) =>
  within(inside).queryAllByRole("link").filter((link) => link.getAttribute("href") === "/packages");

type Item = ComparisonProgram | University;
/** How the contract names a program or a university in buttons. */
const label = (item: Item) => ("program_id" in item ? `${item.program_name}, ${item.university_name}` : item.name);
const title = (item: Item) => ("program_id" in item ? item.program_name : item.name);

/** Add, remove and compare as a student meets them, in one language. */
export function comparison(language: Language = "en") {
  const ui = UI[language];
  const named = (action: "add" | "remove" | "replace" | "change", item: Item) =>
    `${ui[action]}${action === "replace" ? "" : ":"} ${label(item)}`;

  // On the quiz results.
  const card = (program: ComparisonProgram) =>
    screen.getByText(`Synthetic reasoning ${program.program_id}`).closest<HTMLElement>(".match-card")!;
  const cardButton = (action: "add" | "remove", program: ComparisonProgram) =>
    within(card(program)).getByRole("button", { name: named(action, program) });
  const compareLink = (count: number) => screen.getByRole("link", { name: `${ui.comparePrograms} (${count} ${ui.of} ${comparedAtOnce()})` });
  const limitMessage = (kind: "programs" | "universities" = "programs") =>
    ui[kind === "programs" ? "limit" : "limitUniversities"].replace("{n}", String(comparedAtOnce()));

  // On the comparison page.
  const pageHeading = () => screen.getByRole("heading", { level: 1, name: ui.heading });
  const tab = (name: "programs" | "universities") => within(screen.getByRole("tablist")).getByRole("tab", { name: ui[name] });
  const panel = () => screen.getByRole("tabpanel");
  const slots = () => {
    const list = within(panel()).getByRole("list", { name: ui.selection });
    return within(list).getAllByRole("listitem").filter((item) => item.closest("ul, ol, [role=list]") === list);
  };
  const articles = () => within(panel()).queryAllByRole("article");
  const slotButton = (position: number, name: string) => within(slots()[position]).getByRole("button", { name });
  const dialog = () => screen.getByRole("dialog");
  /** What the open picker offers, in order. */
  const choices = (items: Item[]) =>
    [...dialog().querySelectorAll<HTMLElement>("button, [role=button], [role=option]")].flatMap((element) => {
      const text = `${element.getAttribute("aria-label") ?? ""} ${textOf(element)}`;
      const item = items.find((each) => label(each).split(", ").every((part) => text.includes(part)));
      return item ? [{ element, item }] : [];
    });

  return {
    ui, label, named, card, cardButton, compareLink, limitMessage, pageHeading, tab, panel, slots, articles, slotButton, dialog, choices,
    add: (...programs: ComparisonProgram[]) => programs.forEach((program) => fireEvent.click(cardButton("add", program))),
    /** On the quiz results: exactly these programs are marked as added. */
    expectAdded: (shown: ComparisonProgram[], ...programs: ComparisonProgram[]) => {
      for (const program of shown) {
        const [is, isNot] = programs.includes(program) ? ["remove", "add"] as const : ["add", "remove"] as const;
        expect(cardButton(is, program)).toBeEnabled();
        expect(within(card(program)).queryByRole("button", { name: named(isNot, program) })).not.toBeInTheDocument();
      }
      expect(compareLink(programs.length)).toHaveAttribute("href", "/compare");
    },
    /** From the results. A free student who chose two programs then presses the button that counts them, unless `press` is false. */
    openCompare: async ({ press = true } = {}) => {
      const link = screen.getByRole("link", { name: new RegExp(`^${ui.comparePrograms} \\(\\d ${ui.of} ${comparedAtOnce()}\\)$`) });
      const isPair = textOf(link).includes("(2 ") && comparedAtOnce() === 2;
      fireEvent.click(link);
      await screen.findByRole("heading", { level: 1, name: ui.heading });
      expect(address()).toBe("/compare");
      if (!press || !isPair || localStorage.getItem("access_token") === null) return;
      const offer = () => within(panel()).queryByRole("button", { name: countedText[language].button });
      await waitFor(() => expect(offer() ?? articles()[1], "the button to compare, or both programs").toBeTruthy());
      if (offer()) fireEvent.click(offer()!);
      await waitFor(() => expect(articles()).toHaveLength(2));
    },
    backToResults: async () => {
      fireEvent.click(await screen.findByRole("link", { name: ui.backToResults }));
      await expectPath("/quiz");
      await waitFor(() => expect(document.querySelector(".match-card")).not.toBeNull());
    },
    choose: (item: Item) => fireEvent.click(choices([item])[0].element),
    article: (item: Item) => within(panel()).getByRole("article", { name: (name) => name.includes(title(item)) }),
    /** On the comparison page: exactly these are chosen, in this order, and shown unless they are two that still have to be counted. The other slots are empty, or lead to the packages. */
    expectSelected: (...items: Item[]) => {
      const kind = tab("programs").getAttribute("aria-selected") === "true" ? "addProgram" : "addUniversity";
      const shown = articles();
      const isShown = kind === "addUniversity" || items.length !== 2 || comparedAtOnce() === 3
        || (localStorage.getItem("access_token") !== null && isCounted(items.map((item) => ("program_id" in item ? item.program_id : item.id))));
      expect(shown).toHaveLength(isShown ? items.length : 0);
      expect(slots()).toHaveLength(3);
      items.forEach((item, index) => {
        if (isShown) expect(shown[index]).toHaveAccessibleName(expect.stringContaining(title(item)));
        expect(slotButton(index, named("change", item))).toBeEnabled();
        expect(slotButton(index, named("remove", item))).toBeEnabled();
      });
      for (let index = items.length; index < comparedAtOnce(); index++) expect(slotButton(index, ui[kind])).toBeEnabled();
      for (let index = comparedAtOnce(); index < 3; index++) {
        expect(within(slots()[index]).queryAllByRole("button")).toEqual([]);
        expect(within(slots()[index]).getByRole("link", { name: servicesText[language].thirdPlace })).toHaveAttribute("href", "/packages");
      }
      // Without a package, the boxes of the PDF can have one more (Compare.limit.test.tsx).
      if (comparedAtOnce() === 3) expect(packageLinks(panel())).toEqual([]);
    },
    /** Works for tabs that react to pressing and for those that react to clicking. */
    openTab: (name: "programs" | "universities") => {
      fireEvent.mouseDown(tab(name), { button: 0 });
      fireEvent.click(tab(name));
      expect(tab(name)).toHaveAttribute("aria-selected", "true");
    },
  };
}

/** Text that a screen reader gets, with a space between pieces and without aria-hidden parts. */
export function textOf(element: Element): string {
  const parts: string[] = [];
  const visit = (node: Node) => {
    if (node instanceof Element && node.getAttribute("aria-hidden") === "true") return;
    if (node.nodeType === Node.TEXT_NODE) parts.push(node.textContent ?? "");
    node.childNodes.forEach(visit);
  };
  visit(element);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

export const statusText = () => screen.queryAllByRole("status").map(textOf).join(" ").trim();
/** Waits for a message on the quiz page itself. A toast can have the same text while another page is still shown. */
export const quizPageSays = (text: string) => waitFor(() =>
  expect([...document.querySelectorAll(".quiz-container [role=status]")].map(textOf).join(" ")).toContain(text));
