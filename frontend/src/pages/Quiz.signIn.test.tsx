/**
 * Results survive signing in or creating an account (docs/contracts.md, "Signing in from the
 * results"). The quiz, sign-in and sign-up pages, page header, account context and API client are
 * real; only HTTP and the file builders are fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate, type NavigateFunction } from "react-router-dom";
import {
  EXPORT, SUBMIT, UI, click, comparison, fakeServer, finishFullQuiz, finishQuickQuiz, option, server, stored, textOf,
} from "@/test/quizResults";
import { LANGUAGES, SHOWN, SNAPSHOT, exportOf, fullQuizResponse, type Language } from "@/test/comparisonFixtures";

const builders = vi.hoisted(() => ({ pdf: vi.fn(), excel: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));
vi.mock("@/lib/comparison/excel", () => ({ createExcelBlob: builders.excel }));

const [A, , C] = SHOWN;
const SAVE = "/api/quiz/save-attempt";
const INITIAL = "/api/questions/initial";
const PENDING = "pendingQuizSave";
const WAYS = ["login", "signup"] as const;
type Way = (typeof WAYS)[number];
const USER = { id: 7, username: "synthetic", email: "synthetic@example.com", name: "Synthetic", is_verified: false };
/** What the account must receive for the full quiz of `openResults`. */
const ATTEMPT = {
  quiz_type: "extended",
  num_questions: 1,
  main_match: A.program_name,
  score_percentage: A.match_score,
  matched_universities: SHOWN.map((program) => program.university_name),
  quiz_answers: { full: "first_option" },
};

let refuseLogin: boolean;
let downloads: string[];
/** Every address and history state the student went through. */
let visited: string[];
let goTo: NavigateFunction;
let signOut: () => void;

beforeEach(() => {
  // The shared helper fakes these for tests without an account.
  vi.doUnmock("@/contexts/AuthContext");
  vi.doUnmock("@/components/layout/Navbar");
  refuseLogin = false;
  downloads = [];
  visited = [];
  server.replies[SAVE] = { success: true };
  server.replies[EXPORT] = exportOf("pdf");
  builders.pdf.mockReset().mockImplementation(async () => new Blob(["pdf"]));
  builders.excel.mockReset().mockImplementation(async () => new Blob(["excel"]));
  URL.createObjectURL = vi.fn(() => "blob:synthetic");
  URL.revokeObjectURL = vi.fn();
  // Only downloads: other links must keep working.
  const follow = HTMLAnchorElement.prototype.click;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    if (this.download) downloads.push(this.download);
    else follow.call(this);
  });
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/auth/me")) return Response.json(USER);
    if (url.endsWith("/user/package-info")) {
      return Response.json({ package_tier: "free", purchased_at: null, expires_at: null, features: [] });
    }
    if (url.endsWith("/auth/login") && refuseLogin) return Response.json({ detail: "Synthetic refusal" }, { status: 401 });
    if (/\/auth\/(login|register)$/.test(url)) {
      return Response.json({ access_token: "new-token", refresh_token: "new-refresh", token_type: "bearer", user: USER });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }));
});
afterEach(() => {
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

/** Loads the site afresh, as opening or reloading a page does. */
async function openSite(path: string, language: Language = "en") {
  localStorage.setItem("unihub.language", language);
  vi.resetModules();
  const { initLanguage, getCopy } = await import("@/i18n");
  initLanguage();
  fakeServer((await import("@/services/api")).default);
  const { AuthProvider, useAuth } = await import("@/contexts/AuthContext");
  const { Toaster } = await import("@/components/ui/toaster");
  const { default: Quiz } = await import("./Quiz");
  const { default: Login } = await import("./Login");
  const { default: Signup } = await import("./Signup");
  function Visit() {
    const { pathname, search, hash, state } = useLocation();
    visited.push(pathname + search + hash + JSON.stringify(state));
    goTo = useNavigate();
    signOut = useAuth().logout;
    return <output data-testid="path">{pathname}</output>;
  }
  render(
    <AuthProvider>
      <Toaster />
      <MemoryRouter initialEntries={[path]}>
        <Visit />
        <Routes>
          <Route path="/quiz" element={<Quiz />} />
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="*" element={null} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
  await act(async () => {}); // the account context reads the saved token
  return getCopy();
}
type Copy = Awaited<ReturnType<typeof openSite>>;

async function openQuickResults(language: Language = "en") {
  const copy = await openSite("/quiz", language);
  await screen.findByText("Synthetic quick?");
  await finishQuickQuiz(copy.quiz);
  return copy;
}
async function openResults(language: Language = "en") {
  const copy = await openQuickResults(language);
  await finishFullQuiz(copy.quiz);
  return copy;
}

const expectPath = (path: string) => waitFor(() => expect(screen.getByTestId("path").textContent).toBe(path));
const visit = (to: string | number) => act(async () => { await goTo(to as string); });
const pending = () => JSON.parse(localStorage.getItem(PENDING) ?? "null");
const saved = () => server.requests(SAVE).map((config) => JSON.parse(config.data));
const cards = () => [...document.querySelectorAll(".match-card")].map(textOf);
const { add, expectSelected } = comparison();

/** Follows "Sign in" under a download that needs an account. */
async function followSignIn(language: Language = "en", format: "pdf" | "excel" = "excel") {
  click(UI[language][format]);
  fireEvent.click(within(await screen.findByRole("alert")).getByRole("link", { name: UI[language].signIn }));
  await expectPath("/login");
}
async function followHeaderLogIn(copy: Copy) {
  fireEvent.click(screen.getByRole("link", { name: copy.nav.logIn }));
  await expectPath("/login");
}

const fill = (id: string, value: string) => fireEvent.change(document.getElementById(id)!, { target: { value } });
/** Completes sign-in, or signup through the link on the sign-in page. */
async function authenticate(copy: Copy, way: Way) {
  if (way === "signup") {
    fireEvent.click(screen.getByRole("link", { name: copy.auth.login.signUp }));
    await expectPath("/signup");
    fill("email", USER.email);
    fill("confirmPassword", "synthetic-pass-1");
  }
  fill("username", USER.username);
  fill("password", "synthetic-pass-1");
  click(copy.auth[way].submit);
}

async function expectNewQuiz() {
  expect(await screen.findByText("Synthetic quick?")).toBeInTheDocument();
  expect(option()).not.toHaveClass("selected");
  expect(cards()).toEqual([]);
}

describe.each(LANGUAGES)("\"Sign in\" under the downloads in %s", (language) => {
  it("opens in the same tab, says what happens, and keeps the quiz for the account", async () => {
    await openResults(language);
    comparison(language).add(C, A);
    click(UI[language].excel);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(UI[language].signInHint);
    expect(alert).not.toHaveTextContent(/new tab|filă nouă/);
    const link = within(alert).getByRole("link", { name: UI[language].signIn });
    expect(link.getAttribute("target") ?? "_self").toBe("_self");
    expect(pending()).toBeNull(); // the student has not chosen yet

    fireEvent.click(link);
    await expectPath("/login");
    expect(pending()).toEqual({
      quizType: "extended", answers: ATTEMPT.quiz_answers, matches: fullQuizResponse().matches, profileId: 1,
      timestamp: expect.any(Number),
    });
    expect(saved()).toEqual([]);
  });

  it.each(WAYS)("saves the quiz once and returns to the same results after %s", async (way) => {
    const copy = await openResults(language);
    comparison(language).add(C, A);
    const before = cards();
    await followSignIn(language);
    await authenticate(copy, way);

    await expectPath("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    comparison(language).expectSelected(C, A);
    await waitFor(() => expect(screen.getByRole("heading", { name: UI[language].section })).toHaveFocus());
    expect(saved()).toEqual([ATTEMPT]);
    expect(server.requests(SAVE)[0].headers.get("Authorization")).toBe("Bearer new-token");
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(server.requests(SUBMIT)).toHaveLength(1);

    click(UI[language].pdf);
    await waitFor(() => expect(downloads).toHaveLength(1));
    const [request] = server.requests(EXPORT);
    expect(request.headers.get("Authorization")).toBe("Bearer new-token");
    const { program_ids, ...body } = JSON.parse(request.data);
    expect(body).toEqual({ format: "pdf", snapshot: SNAPSHOT });
    expect([...program_ids].sort()).toEqual([A.program_id, C.program_id].sort());
    expect(saved()).toHaveLength(1);
  });
});

describe("after signing in from the downloads", () => {
  it.each(WAYS)("takes the same path when the server no longer accepts the sign-in (%s)", async (way) => {
    localStorage.setItem("access_token", "stale-token");
    server.failures[EXPORT] = { status: 401 };
    const copy = await openResults();
    add(A);
    await followSignIn();
    expect(server.requests(EXPORT)).toHaveLength(1);
    server.failures = {};
    await authenticate(copy, way);

    await expectPath("/quiz");
    await waitFor(() => expectSelected(A));
    expect(saved()).toEqual([ATTEMPT]);
    expect(server.requests(SAVE)[0].headers.get("Authorization")).toBe("Bearer new-token");
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it.each(WAYS)("warns, keeps the quiz for a retry and still returns when saving fails (%s)", async (way) => {
    const copy = await openResults();
    add(C, A);
    await followSignIn();
    const kept = pending();
    server.failures[SAVE] = { status: 500 };
    vi.spyOn(console, "error").mockImplementation(() => {});
    await authenticate(copy, way);

    await expectPath("/quiz");
    expect((await screen.findAllByText(copy.common.warning)).length).toBeGreaterThan(0);
    await waitFor(() => expectSelected(C, A));
    expect(saved()).toHaveLength(1);
    expect(kept).not.toBeNull();
    expect(pending()).toEqual(kept);
  });

  it("keeps everything through a refused sign-in", async () => {
    const copy = await openResults();
    add(A);
    await followSignIn();
    refuseLogin = true;
    await authenticate(copy, "login");
    expect(await screen.findByText("Synthetic refusal")).toBeInTheDocument();
    expect(saved()).toEqual([]);

    refuseLogin = false;
    await authenticate(copy, "login");
    await expectPath("/quiz");
    await waitFor(() => expectSelected(A));
    expect(saved()).toEqual([ATTEMPT]);
  });

  it("lets the student edit the answers", async () => {
    const copy = await openResults();
    add(A);
    await followSignIn();
    await authenticate(copy, "login");
    await expectPath("/quiz");

    fireEvent.click(await screen.findByRole("button", { name: UI.en.edit }));
    await screen.findByText("Synthetic full?");
    expect(option()).toHaveClass("selected");
    fireEvent.click(option("SECOND"));
    click(copy.quiz.submit);
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    const request = server.requests(SUBMIT).at(-1)!;
    expect(JSON.parse(request.data).answers).toEqual([{ question_id: "full", answer: "second_option" }]);
    expect(request.headers.get("X-Quiz-Profile-Token")).toBe("synthetic.profile.token");
    expectSelected(A);
  });

  it("goes to the account page when a reload dropped the results", async () => {
    await openResults();
    await followSignIn();
    cleanup();
    const copy = await openSite("/login");
    await authenticate(copy, "login");
    await expectPath("/account");
    expect(saved()).toEqual([ATTEMPT]);
    await visit("/quiz");
    await expectNewQuiz();
  });
});

describe("leaving the results another way while signed out", () => {
  it.each(WAYS)("returns to them after \"Log in\" in the header and %s, and saves nothing", async (way) => {
    const copy = await openResults();
    add(C, A);
    const before = cards();
    await followHeaderLogIn(copy);
    await authenticate(copy, way);

    await expectPath("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    expectSelected(C, A);
    expect(saved()).toEqual([]);
    expect(stored.join()).not.toContain(PENDING);
    click(copy.quiz.saveFull);
    await waitFor(() => expect(saved()).toEqual([ATTEMPT]));
  });

  it("returns to the quick quiz's results too, from which the full quiz still starts", async () => {
    const copy = await openQuickResults();
    const before = cards();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    expect(saved()).toEqual([]);
    await finishFullQuiz(copy.quiz);
    expect(server.requests("/api/questions/extended")[0].headers.get("X-Quiz-Profile-Token")).toBe("synthetic.profile.token");
  });

  it.each([
    { name: "going back from the sign-in page", from: "/login", back: -1 },
    { name: "opening the quiz again from the home page", from: "/", back: "/quiz" },
  ])("shows them again after $name", async ({ from, back }) => {
    await openResults();
    add(C, A);
    const before = cards();
    // The results need nothing from the server.
    server.failures[INITIAL] = { status: 500 };
    for (let times = 0; times < 2; times++) {
      await visit(from);
      await expectPath(from);
      await visit(back);
      await expectPath("/quiz");
      await waitFor(() => expect(cards()).toEqual(before));
      expectSelected(C, A);
    }
    expect(saved()).toEqual([]);
  });
});

describe("\"Save\" and signing in without results", () => {
  it.each(WAYS)("\"Save\" still ends on the account page after %s", async (way) => {
    const copy = await openResults();
    click(copy.quiz.saveFull);
    await expectPath("/login");
    await authenticate(copy, way);
    await expectPath("/account");
    expect(saved()).toEqual([ATTEMPT]);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it("\"Save\" ends on the account page also after an earlier \"Sign in\" that was not completed", async () => {
    const copy = await openResults();
    await followSignIn();
    await visit(-1);
    fireEvent.click(await screen.findByRole("button", { name: copy.quiz.saveFull }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/account");
    expect(saved()).toEqual([ATTEMPT]);
  });

  it.each(WAYS)("%s without a quiz still opens the home page", async (way) => {
    const copy = await openSite("/login");
    await authenticate(copy, way);
    await expectPath("/");
    expect(saved()).toEqual([]);
  });

  it("signing in before the quiz is finished still opens the home page", async () => {
    const copy = await openSite("/quiz");
    await screen.findByText("Synthetic quick?");
    fireEvent.click(option());
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/");
  });
});

describe("how long the results are kept", () => {
  it("uses them once", async () => {
    const copy = await openResults();
    await followSignIn();
    await authenticate(copy, "login");
    await expectPath("/quiz");
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    await visit("/");
    await visit("/quiz");
    await expectNewQuiz();
  });

  it("forgets them at \"Start over\"", async () => {
    const copy = await openResults();
    add(A);
    await followSignIn();
    await visit(-1);
    fireEvent.click(await screen.findByRole("button", { name: UI.en.reset }));
    await expectNewQuiz();
    expect(localStorage.getItem(PENDING)).toBeNull();

    await visit("/");
    await visit("/quiz");
    await expectNewQuiz();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/");
    expect(saved()).toEqual([]);
  });

  it("forgets them at sign-out", async () => {
    localStorage.setItem("access_token", "stale-token");
    server.failures[EXPORT] = { status: 401 };
    await openResults();
    await followSignIn();
    await visit("/account");
    act(() => signOut());
    await visit("/quiz");
    await expectNewQuiz();
  });

  it("forgets them at a reload", async () => {
    const copy = await openResults();
    await followHeaderLogIn(copy);
    await visit(-1);
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    await visit("/");
    cleanup();
    await openSite("/quiz");
    await expectNewQuiz();
  });

  it("keeps the snapshot and the selection out of storage, addresses, history and logs", async () => {
    const logs = (["log", "info", "warn", "error", "debug"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => {}));
    const copy = await openResults();
    add(C, A);
    await followHeaderLogIn(copy);
    await visit(-1);
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    await followSignIn();
    server.failures[SAVE] = { status: 500 }; // a failure is what gets logged
    await authenticate(copy, "login");
    await expectPath("/quiz");
    await waitFor(() => expectSelected(C, A));

    const keys = new Set(stored.map((entry) => entry.slice(0, entry.indexOf("="))));
    expect([...keys].sort()).toEqual(["access_token", PENDING, "quizStarted", "refresh_token", "unihub.language"]);
    expect(Object.keys(pending()).sort()).toEqual(["answers", "matches", "profileId", "quizType", "timestamp"]);
    const places = [stored, visited, server.sent.map(({ url, params }) => JSON.stringify([url, params])),
      logs.flatMap((log) => log.mock.calls.map((call) => call.map(String).join(" ")))].flat().join("\n");
    expect(places).not.toContain(SNAPSHOT);
    expect(places).not.toContain("synthetic.profile.token");
    expect(visited.join()).not.toMatch(new RegExp(`${A.program_name}|${C.program_id}`));
  });
});

describe("saving a quiz once and for the right person", () => {
  it("does not save it again at the next sign-in after a retry with \"Save\"", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const copy = await openResults();
    await followSignIn();
    server.failures[SAVE] = { status: 500 };
    await authenticate(copy, "login");
    await expectPath("/quiz");
    expect(pending()).not.toBeNull();

    server.failures = {};
    fireEvent.click(await screen.findByRole("button", { name: copy.quiz.saveFull }));
    await waitFor(() => expect(alert).toHaveBeenCalledWith(copy.quiz.savedAlert));
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(saved()).toHaveLength(2); // the failed one and the retry
    await visit("/login");
    await authenticate(copy, "login");
    await expectPath("/");
    expect(saved()).toHaveLength(2);
  });

  it("does not save the earlier answers when the student edited them after an abandoned sign-in", async () => {
    const copy = await openResults();
    await followSignIn();
    await visit(-1);
    fireEvent.click(await screen.findByRole("button", { name: UI.en.edit }));
    await screen.findByText("Synthetic full?");
    fireEvent.click(option("SECOND"));
    click(copy.quiz.submit);
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");

    await expectPath("/quiz");
    // Saving nothing or the new answers are both fine; the old ones are not on the page any more.
    expect(saved().map((attempt) => attempt.quiz_answers)).not.toContainEqual({ full: "first_option" });
  });

  it("does not give a waiting quiz to the next person after a sign-out", async () => {
    localStorage.setItem("access_token", "stale-token");
    server.failures[EXPORT] = { status: 401 };
    const copy = await openResults();
    await followSignIn();
    expect(pending()).not.toBeNull();
    await visit("/account");
    act(() => signOut());
    expect(localStorage.getItem(PENDING)).toBeNull();

    await visit("/login");
    await authenticate(copy, "login");
    await expectPath("/");
    expect(saved()).toEqual([]);
  });

  it("does not keep results that were open at a sign-out", async () => {
    localStorage.setItem("access_token", "valid-token");
    const copy = await openResults();
    add(A);
    act(() => signOut());
    await visit("/login");
    await authenticate(copy, "login");
    await expectPath("/");
    await visit("/quiz");
    await expectNewQuiz();
  });
});

describe("coming back without the downloads link", () => {
  it("shows the results after \"Save\" and going back, but not after \"Save\" and signing in", async () => {
    const copy = await openResults();
    add(C, A);
    const before = cards();
    click(copy.quiz.saveFull);
    await expectPath("/login");
    await visit(-1);
    await expectPath("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    expectSelected(C, A);

    click(copy.quiz.saveFull);
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/account");
    expect(saved()).toEqual([ATTEMPT]);
    await visit("/quiz");
    await expectNewQuiz();
  });

  it.each([
    { quiz: "quick", open: openQuickResults, title: "universityResultsTitle" as const },
    { quiz: "full", open: openResults, title: "programResultsTitle" as const },
  ])("focuses the page heading of the $quiz quiz's results after \"Log in\" in the header", async ({ open, title }) => {
    const copy = await open();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/quiz");
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: copy.quiz[title] })).toHaveFocus());
  });
});
