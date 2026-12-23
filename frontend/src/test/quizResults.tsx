/* eslint-disable react-refresh/only-export-components -- a test helper is never hot-reloaded */
/**
 * Opens the real quiz page with the real API client on synthetic results.
 * Only HTTP, the page frame, the account context and the file builders are fake.
 */
import { afterEach, beforeEach, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AxiosError, type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import type { ComparisonProgram } from "@/types/quiz";
import { fullQuizResponse, type Language } from "./comparisonFixtures";
import romanian from "./romanian.json";

vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));
// The page never learns of a sign-in in another tab, so the account context stays signed out.
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null }) }));

/** Visible strings that docs/contracts.md fixes. */
export const UI = {
  en: {
    section: "Compare programs", add: "Add to comparison", remove: "Remove from comparison",
    empty: "You have not added any programs yet.", score: "Preference match index", noChance: "It is not an admission chance.",
    limit: "You can compare up to 3 programs.", replace: "Replace", keep: "Keep my selection",
    edit: "Edit answers", reset: "Start over", pdf: "Download PDF", excel: "Download Excel", of: "of",
    group: "Programs in the PDF", signIn: "Sign in", packages: "See packages",
    signInHint: "Your quiz will be saved to your account, and you will come back to these results.",
  },
  ro: romanian.ui,
};

export const SUBMIT = "/api/submit/extended";
export const EXPORT = "/api/exports/comparison";
const question = (id: string) => ({
  id, type: "choice", field: id, question: `Synthetic ${id}?`, options: ["first_option", "second_option"],
});

export const server = {
  sent: [] as InternalAxiosRequestConfig[],
  /** Reply per path; a promise delays it. */
  replies: {} as Record<string, unknown>,
  failures: {} as Record<string, { status?: number; detail?: string }>,
  requests: (url: string) => server.sent.filter((config) => config.url === url),
};
/** Every key and value written to localStorage or sessionStorage. */
export const stored: string[] = [];

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  stored.length = 0;
  server.sent = [];
  server.failures = {};
  server.replies = {
    "/api/questions/initial": { questions: [question("quick")] },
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
  };
  vi.stubGlobal("alert", vi.fn());
  vi.stubGlobal("scrollTo", vi.fn());
  Element.prototype.scrollIntoView = vi.fn();
  const setItem = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    stored.push(`${key}=${value}`);
    setItem.call(this, key, value);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function Location() {
  const { pathname, search, hash } = useLocation();
  return <output data-testid="location">{pathname + search + hash}</output>;
}

/** Answers the API client's requests from `server`. */
export function fakeServer(api: AxiosInstance) {
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    server.sent.push(config);
    const url = config.url ?? "";
    const failure = server.failures[url];
    const reply = { status: 200, data: await server.replies[url], statusText: "", headers: {}, config };
    if (!failure) return reply;
    if (failure.status === undefined) throw new AxiosError("Network Error", "ERR_NETWORK", config);
    const response = { ...reply, status: failure.status, data: { detail: failure.detail ?? "Synthetic detail" } };
    throw new AxiosError(`Status ${failure.status}`, undefined, config, null, response);
  };
}

/** Opens the quiz and returns the copy of the existing quiz page. */
export async function openQuiz(language: Language = "en") {
  localStorage.setItem("unihub.language", language);
  vi.resetModules();
  const { initLanguage, getCopy } = await import("@/i18n");
  initLanguage();
  const { default: api } = await import("@/services/api");
  const { default: Quiz } = await import("@/pages/Quiz");
  const { ROUTES } = await import("@/lib/routes");
  fakeServer(api);
  render(
    <MemoryRouter initialEntries={[ROUTES.quiz]}>
      <Location />
      <Routes>
        <Route path={ROUTES.quiz} element={<Quiz />} />
        <Route path="*" element={null} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByText("Synthetic quick?");
  return getCopy().quiz;
}
export type QuizCopy = Awaited<ReturnType<typeof openQuiz>>;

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

const label = ({ program_name, university_name }: ComparisonProgram) => `${program_name}, ${university_name}`;

/** The comparison as a student meets it, in one language. */
export function comparison(language: Language = "en") {
  const ui = UI[language];
  const named = (action: "add" | "remove" | "replace", program: ComparisonProgram) =>
    `${ui[action]}${action === "replace" ? "" : ":"} ${label(program)}`;
  const section = () => screen.getByRole("region", { name: ui.section });
  const card = (program: ComparisonProgram) =>
    screen.getByText(`Synthetic reasoning ${program.program_id}`).closest<HTMLElement>(".match-card")!;
  const cardButton = (action: "add" | "remove", program: ComparisonProgram) =>
    within(card(program)).getByRole("button", { name: named(action, program) });
  const articles = () => within(section()).queryAllByRole("article");
  return {
    ui, label, named, section, card, cardButton, articles,
    article: (program: ComparisonProgram) =>
      within(section()).getByRole("article", { name: (name) => name.includes(program.program_name) }),
    add: (...programs: ComparisonProgram[]) => programs.forEach((program) => fireEvent.click(cardButton("add", program))),
    /** The section shows exactly these programs, in this order. */
    expectSelected: (...programs: ComparisonProgram[]) => {
      const shown = articles();
      expect(shown).toHaveLength(programs.length);
      programs.forEach((program, index) => expect(shown[index]).toHaveAccessibleName(expect.stringContaining(program.program_name)));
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
