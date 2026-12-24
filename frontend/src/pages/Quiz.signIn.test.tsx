/**
 * Results survive signing in, creating an account and visiting other pages (docs/contracts.md,
 * "Signing in from the results" and "Comparison page"). Everything is real except HTTP and the
 * file builders.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  EXPORT, SUBMIT, UI, USER, click, comparison, expectPath, finishFullQuiz, finishQuickQuiz, openSite, option, server, signOut,
  stored, textOf, visit, visited, type Copy,
} from "@/test/quizResults";
import { LANGUAGES, SHOWN, SNAPSHOT, UNIVERSITIES, exportOf, fullQuizResponse, type Language } from "@/test/comparisonFixtures";

const builders = vi.hoisted(() => ({ pdf: vi.fn(), excel: vi.fn() }));
vi.mock("@/lib/comparison/pdf", () => ({ createPdfBlob: builders.pdf }));
vi.mock("@/lib/comparison/excel", () => ({ createExcelBlob: builders.excel }));

const [A, , C] = SHOWN;
const SAVE = "/api/quiz/save-attempt";
const INITIAL = "/api/questions/initial";
const PENDING = "pendingQuizSave";
const WAYS = ["login", "signup"] as const;
type Way = (typeof WAYS)[number];
/** What the account must receive for the full quiz of `openResults`. */
const ATTEMPT = {
  quiz_type: "extended",
  num_questions: 1,
  main_match: A.program_name,
  score_percentage: A.match_score,
  matched_universities: SHOWN.map((program) => program.university_name),
  quiz_answers: { full: "first_option" },
  quiz_version: 1,
};

let downloads: string[];

beforeEach(() => {
  downloads = [];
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
});
afterEach(() => {
  delete (URL as Partial<typeof URL>).createObjectURL;
  delete (URL as Partial<typeof URL>).revokeObjectURL;
});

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

const pending = () => JSON.parse(localStorage.getItem(PENDING) ?? "null");
const saved = () => server.requests(SAVE).map((config) => JSON.parse(config.data));
const cards = () => [...document.querySelectorAll(".match-card")].map(textOf);
const { add, expectAdded, expectSelected, openCompare, backToResults, openTab, slotButton, choose } = comparison();
const UNIVERSITY = UNIVERSITIES[1];

/** On the universities tab, picks one for the first empty slot. */
async function selectUniversity() {
  fireEvent.click(slotButton(0, UI.en.addUniversity));
  await screen.findByRole("dialog");
  await waitFor(() => choose(UNIVERSITY));
  await waitFor(() => expectSelected(UNIVERSITY));
}

/** From the results, follows "Sign in" under a download that needs an account. */
async function followSignIn(language: Language = "en", format: "pdf" | "excel" = "excel") {
  await comparison(language).openCompare();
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
    await comparison(language).openCompare();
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
      quizVersion: 1, timestamp: expect.any(Number),
    });
    expect(saved()).toEqual([]);
  });

  it.each(WAYS)("saves the quiz once and returns to the same comparison and results after %s", async (way) => {
    const copy = await openResults(language);
    comparison(language).add(C, A);
    const before = cards();
    await followSignIn(language);
    await authenticate(copy, way);

    await expectPath("/compare");
    await waitFor(() => expect(comparison(language).pageHeading()).toHaveFocus());
    comparison(language).expectSelected(C, A);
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

    await comparison(language).backToResults();
    expect(cards()).toEqual(before);
    comparison(language).expectAdded(SHOWN, C, A);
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

    await expectPath("/compare");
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

    await expectPath("/compare");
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
    server.failures["/api/auth/login"] = { status: 401, detail: "Synthetic refusal" };
    await authenticate(copy, "login");
    expect(await screen.findByText("Synthetic refusal")).toBeInTheDocument();
    expect(saved()).toEqual([]);

    server.failures = {};
    await authenticate(copy, "login");
    await expectPath("/compare");
    await waitFor(() => expectSelected(A));
    expect(saved()).toEqual([ATTEMPT]);
  });

  it("lets the student edit the answers", async () => {
    const copy = await openResults();
    add(A);
    await followSignIn();
    await authenticate(copy, "login");
    await expectPath("/compare");
    await backToResults();

    fireEvent.click(await screen.findByRole("button", { name: UI.en.edit }));
    await screen.findByText("Synthetic full?");
    expect(option()).toHaveClass("selected");
    fireEvent.click(option("SECOND"));
    click(copy.quiz.submit);
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
    const request = server.requests(SUBMIT).at(-1)!;
    expect(JSON.parse(request.data).answers).toEqual([{ question_id: "full", answer: "second_option" }]);
    expect(request.headers.get("X-Quiz-Profile-Token")).toBe("synthetic.profile.token");
    expectAdded(SHOWN, A);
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
    expectAdded(SHOWN, C, A);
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
});

describe("visiting other pages", () => {
  it.each([
    { who: "signed in", from: "/universities", back: "/quiz" },
    { who: "signed in", from: "/", back: -1 },
    { who: "signed out", from: "/", back: "/quiz" },
    { who: "signed out", from: "/login", back: -1 },
  ])("shows the same results again, $who, from $from and back to $back", async ({ who, from, back }) => {
    if (who === "signed in") localStorage.setItem("access_token", "new-token");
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
      expectAdded(SHOWN, C, A);
    }
    expect(saved()).toEqual([]);
    await openCompare();
    expectSelected(C, A);
  });

  it("shows the results again after leaving while editing the answers", async () => {
    await openResults();
    add(A);
    const before = cards();
    click(UI.en.edit);
    await screen.findByText("Synthetic full?");
    await visit("/");
    await visit("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    expectAdded(SHOWN, A);
  });

  it("keeps the selected universities, also through signing in without results", async () => {
    const copy = await openSite("/compare?tab=universities");
    await selectUniversity();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/"); // there are no results to return to
    await visit("/compare?tab=universities");
    await waitFor(() => expectSelected(UNIVERSITY));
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
    await visit("/quiz");
    await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
  });

  it("\"Save\" ends on the account page also after an earlier \"Sign in\" that was not completed", async () => {
    const copy = await openResults();
    await followSignIn();
    await visit(-1);
    await expectPath("/compare");
    await backToResults();
    click(copy.quiz.saveFull);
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
  it("keeps them for every later visit after signing in", async () => {
    const copy = await openResults();
    add(A);
    await followSignIn();
    await authenticate(copy, "login");
    await expectPath("/compare");
    for (let times = 0; times < 2; times++) {
      await visit("/");
      await visit("/quiz");
      await screen.findByRole("heading", { name: copy.quiz.programResultsTitle });
      expectAdded(SHOWN, A);
    }
    expect(saved()).toEqual([ATTEMPT]);
  });

  it("forgets them at \"Start over\"", async () => {
    const copy = await openResults();
    add(A);
    await followSignIn();
    await visit(-1);
    await expectPath("/compare");
    await backToResults();
    click(UI.en.reset);
    await expectNewQuiz();
    expect(localStorage.getItem(PENDING)).toBeNull();

    await visit("/");
    await visit("/quiz");
    await expectNewQuiz();
    await visit("/compare");
    expect(await screen.findByText(UI.en.takeQuiz)).toBeInTheDocument();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/");
    expect(saved()).toEqual([]);
  });

  it("forgets them and the selected universities at sign-out", async () => {
    localStorage.setItem("access_token", "new-token");
    await openResults();
    add(A);
    await openCompare();
    openTab("universities");
    await selectUniversity();

    await visit("/account");
    act(() => signOut());
    await visit("/compare");
    expect(await screen.findByText(UI.en.takeQuiz)).toBeInTheDocument();
    openTab("universities");
    expectSelected();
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
    await visit("/compare");
    expect(await screen.findByText(UI.en.takeQuiz)).toBeInTheDocument();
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
    await expectPath("/compare");
    await waitFor(() => expectSelected(C, A));
    openTab("universities");
    await selectUniversity();

    const keys = new Set(stored.map((entry) => entry.slice(0, entry.indexOf("="))));
    expect([...keys].sort()).toEqual(["access_token", PENDING, "quizStarted", "refresh_token", "unihub.language"]);
    expect(Object.keys(pending()).sort()).toEqual(["answers", "matches", "profileId", "quizType", "quizVersion", "timestamp"]);
    const places = [stored, visited, server.fetched, server.sent.map(({ url, params }) => JSON.stringify([url, params])),
      logs.flatMap((log) => log.mock.calls.map((call) => call.map(String).join(" ")))].flat().join("\n");
    expect(places).not.toContain(SNAPSHOT);
    expect(places).not.toContain("synthetic.profile.token");
    const selected = [A.program_name, C.program_id, UNIVERSITY.name, UNIVERSITY.id].join("|");
    // The router's own random key may hold any digits.
    expect(visited.map((entry) => entry.replace(/"key":"\w*"/, "")).join()).not.toMatch(new RegExp(selected));
    expect(stored.join()).not.toContain(UNIVERSITY.name);
  });
});

describe("saving a quiz once and for the right person", () => {
  it("does not save it again at the next sign-in after a retry with \"Save\"", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const copy = await openResults();
    await followSignIn();
    server.failures[SAVE] = { status: 500 };
    await authenticate(copy, "login");
    await expectPath("/compare");
    expect(pending()).not.toBeNull();

    server.failures = {};
    await backToResults();
    click(copy.quiz.saveFull);
    await waitFor(() => expect(alert).toHaveBeenCalledWith(copy.quiz.savedAlert));
    expect(localStorage.getItem(PENDING)).toBeNull();
    expect(saved()).toHaveLength(2); // the failed one and the retry
    await visit("/login");
    await authenticate(copy, "login");
    await expectPath("/quiz"); // the results are still there
    expect(saved()).toHaveLength(2);
  });

  it("does not save the earlier answers when the student edited them after an abandoned sign-in", async () => {
    const copy = await openResults();
    await followSignIn();
    await visit(-1);
    await expectPath("/compare");
    await backToResults();
    click(UI.en.edit);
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

  it.each(["quick", "full"])("does not keep %s quiz results that arrive after a sign-out", async (quiz) => {
    localStorage.setItem("access_token", "valid-token");
    const copy = quiz === "full" ? await openQuickResults() : await openSite("/quiz");
    if (quiz === "full") click(copy.quiz.takeExtended);
    await screen.findByText(`Synthetic ${quiz}?`);
    fireEvent.click(option());
    const url = quiz === "full" ? SUBMIT : "/api/submit/initial";
    const reply = server.replies[url];
    let answer!: () => void;
    server.replies[url] = new Promise((resolve) => (answer = () => resolve(reply)));
    click(copy.quiz.submit);
    await waitFor(() => expect(server.requests(url)).toHaveLength(1));

    await visit("/account");
    act(() => signOut());
    await act(async () => answer());
    await visit("/quiz");
    await expectNewQuiz(); // not the previous person's results
  });

  it("returns to the results from \"Log in\" in the header after an abandoned \"Sign in\" under the downloads", async () => {
    const copy = await openResults();
    await followSignIn();
    await visit(-1);
    await expectPath("/compare");
    await backToResults();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/quiz");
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
  it("shows the results after \"Save\" and going back, and also after \"Save\" and signing in", async () => {
    const copy = await openResults();
    add(C, A);
    const before = cards();
    click(copy.quiz.saveFull);
    await expectPath("/login");
    await visit(-1);
    await expectPath("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    expectAdded(SHOWN, C, A);

    click(copy.quiz.saveFull);
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/account");
    expect(saved()).toEqual([ATTEMPT]);
    await visit("/quiz");
    await waitFor(() => expect(cards()).toEqual(before));
    expectAdded(SHOWN, C, A);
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
