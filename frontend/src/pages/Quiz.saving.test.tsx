/**
 * Every finished quiz is saved to the account's history without a button (docs/contracts.md,
 * "Every quiz is saved"). Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  FULL_ATTEMPT, QUICK_ATTEMPT, SAVE, UI, WAYS, authenticate, click, expectPath, finishFullQuiz, finishQuickQuiz,
  followHeaderLogIn, openQuiz, openResults, openSite, option, reload, saved, server, signOut, statusText, stored, visit, quizPageSays,
} from "@/test/quizResults";
import { LANGUAGES } from "@/test/comparisonFixtures";

const BOTH = [QUICK_ATTEMPT, FULL_ATTEMPT];
const PENDING = "pendingQuizSave";
const signIn = () => localStorage.setItem("access_token", "new-token");
const quiz = () => within(document.querySelector<HTMLElement>(".quiz-container")!);
const isFull = (config: { data?: string }) => JSON.parse(config.data ?? "{}").quiz_type === "extended";

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe.each(LANGUAGES)("signed in, in %s", (language) => {
  const ui = UI[language];

  it("saves the quick and then the full quiz when their results arrive, each once", async () => {
    signIn();
    const copy = await openQuiz(language);
    expect(saved()).toEqual([]);
    await finishQuickQuiz(copy);
    await quizPageSays(ui.quizSaved);
    expect(saved()).toEqual([QUICK_ATTEMPT]);
    await finishFullQuiz(copy);
    await waitFor(() => expect(saved()).toEqual(BOTH));
    await quizPageSays(ui.quizSaved);
    expect(statusText()).not.toContain(ui.quizSignedOut);
    expect(quiz().queryByRole("link", { name: ui.signIn })).not.toBeInTheDocument();
    expect(quiz().queryByRole("button", { name: ui.tryAgain })).not.toBeInTheDocument();
    for (const { headers } of server.requests(SAVE)) expect(headers.get("Authorization")).toBe("Bearer new-token");

    for (const page of ["/", "/compare"]) {
      await visit(page);
      await visit("/quiz");
      await quizPageSays(ui.quizSaved);
    }
    expect(server.requests(SAVE)).toHaveLength(2);
    expect(alert).not.toHaveBeenCalled(); // no message box
  });

  it("says when saving failed, and \"Try again\" saves only what is missing", async () => {
    signIn();
    server.failures[SAVE] = (config) => (isFull(config) ? { status: 500, detail: "Synthetic server text" } : undefined);
    await openResults(language);
    await quizPageSays(ui.quizNotSaved);
    expect(statusText()).not.toContain(ui.quizSaved);
    expect(document.body).not.toHaveTextContent("Synthetic server text");

    fireEvent.click(quiz().getByRole("button", { name: ui.tryAgain }));
    await waitFor(() => expect(server.requests(SAVE)).toHaveLength(3));
    await quizPageSays(ui.quizNotSaved);
    server.failures = {};
    fireEvent.click(quiz().getByRole("button", { name: ui.tryAgain }));
    await quizPageSays(ui.quizSaved);
    expect(saved()).toEqual(BOTH);
    expect(statusText()).not.toContain(ui.quizNotSaved);
    expect(quiz().queryByRole("button", { name: ui.tryAgain })).not.toBeInTheDocument();
  });
});

describe.each(LANGUAGES)("signed out, in %s", (language) => {
  const ui = UI[language];

  it.each(["quick", "full"])("tells the student on the %s quiz's results, with a link to sign in", async (kind) => {
    if (kind === "quick") await finishQuickQuiz(await openQuiz(language));
    else await openResults(language);
    await quizPageSays(ui.quizSignedOut);
    expect(quiz().getByRole("link", { name: ui.signIn })).toHaveAttribute("href", "/login");
    expect(statusText()).not.toContain(ui.quizSaved);
    expect(server.requests(SAVE)).toEqual([]);
  });

  it("has no \"Save\" button on any results", async () => {
    const button = () => quiz().queryAllByRole("button").filter((element) => /save|profile|salveaz|profil/i.test(element.textContent ?? ""));
    const copy = await openQuiz(language);
    await finishQuickQuiz(copy);
    expect(button()).toEqual([]);
    await finishFullQuiz(copy);
    expect(button()).toEqual([]);
  });

  it.each(WAYS)("saves the quick quiz, then the full one, after %s through the page header, and says so once", async (way) => {
    await openResults(language);
    const copy = (await import("@/i18n")).getCopy();
    await followHeaderLogIn(copy);
    await authenticate(copy, way);
    await expectPath("/quiz");
    expect((await screen.findAllByText(copy.auth.quizSavedTitle)).filter((element) => element.closest("li"))).toHaveLength(1);
    await quizPageSays(ui.quizSaved);
    expect(saved()).toEqual(BOTH);
    for (const { headers } of server.requests(SAVE)) expect(headers.get("Authorization")).toBe("Bearer new-token");
    expect(server.requests(SAVE)).toHaveLength(2);
  });
});

it.each(WAYS)("saves a quick quiz alone after %s through the page header", async (way) => {
  await finishQuickQuiz(await openQuiz());
  const copy = (await import("@/i18n")).getCopy();
  await followHeaderLogIn(copy);
  await authenticate(copy, way);
  await expectPath("/quiz");
  await quizPageSays(UI.en.quizSaved);
  expect(saved()).toEqual([QUICK_ATTEMPT]);
});

describe("exactly once", () => {
  it("saves edited answers as another quiz", async () => {
    signIn();
    const copy = await openResults();
    await waitFor(() => expect(saved()).toEqual(BOTH));
    click(UI.en.edit);
    await screen.findByText("Synthetic full?");
    fireEvent.click(option("SECOND"));
    click(copy.submit);
    await screen.findByRole("heading", { name: copy.programResultsTitle });
    await waitFor(() => expect(saved()).toEqual([...BOTH, { ...FULL_ATTEMPT, quiz_answers: { full: "second_option" } }]));
  });

  it("does not save a quiz that was not finished", async () => {
    signIn();
    const copy = await openQuiz();
    fireEvent.click(option());
    await visit("/");
    expect(server.requests(SAVE)).toEqual([]);
    await visit("/quiz");
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy);
    await quizPageSays(UI.en.quizSaved);
    click(copy.takeExtended);
    await screen.findByText("Synthetic full?");
    fireEvent.click(option());
    await visit("/");
    expect(saved()).toEqual([QUICK_ATTEMPT]);
  });

  it("saves neither quiz after a reload, because the answers are gone", async () => {
    await openResults();
    const copy = await reload("/login");
    await authenticate(copy, "login");
    await expectPath("/");
    await visit("/quiz");
    await screen.findByText("Synthetic quick?");
    expect(server.requests(SAVE)).toEqual([]);
  });

  it("saves only what is missing when signing in saved the first quiz but not the second", async () => {
    const copy = await openSite("/quiz");
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy.quiz);
    await finishFullQuiz(copy.quiz);
    await followHeaderLogIn(copy);
    server.failures[SAVE] = (config) => (isFull(config) ? { status: 500 } : undefined);
    await authenticate(copy, "login");
    await expectPath("/quiz"); // signing in worked
    expect((await screen.findAllByText(copy.common.warning)).length).toBeGreaterThan(0);
    await quizPageSays(UI.en.quizNotSaved);

    server.failures = {};
    click(UI.en.tryAgain);
    await quizPageSays(UI.en.quizSaved);
    expect(saved()).toEqual(BOTH);
    expect(server.accepted.filter(({ url }) => url === SAVE)).toHaveLength(2);
  });

  it("does not save the results of someone who signed out for the next person", async () => {
    signIn();
    server.failures[SAVE] = { status: 500 };
    const copy = await openSite("/quiz");
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy.quiz);
    await quizPageSays(UI.en.quizNotSaved);
    await visit("/account");
    act(() => signOut());
    server.failures = {};
    await visit("/login");
    await authenticate(copy, "login");
    await expectPath("/");
    expect(saved()).toEqual([]);
  });
});

it("counts a 401 as signed out, and saves after signing in again", async () => {
  localStorage.setItem("access_token", "expired-token");
  server.failures[SAVE] = (config) => (config.headers.get("Authorization") === "Bearer new-token" ? undefined : { status: 401 });
  const copy = await openSite("/quiz");
  await screen.findByText("Synthetic quick?");
  await finishQuickQuiz(copy.quiz);
  await quizPageSays(UI.en.quizSignedOut);
  expect(statusText()).not.toContain(UI.en.quizNotSaved);
  fireEvent.click(quiz().getByRole("link", { name: UI.en.signIn }));
  await expectPath("/login");
  await authenticate(copy, "login");
  await expectPath("/quiz");
  await quizPageSays(UI.en.quizSaved);
  expect(saved()).toEqual([QUICK_ATTEMPT]);
});

it("removes a quiz that waited for a sign-in on an earlier visit, and never saves it", async () => {
  localStorage.setItem(PENDING, JSON.stringify({
    quizType: "initial", answers: { quick: "old_option" }, matches: [], profileId: 1, timestamp: Date.now(),
  }));
  stored.length = 0;
  const copy = await openSite("/");
  expect(localStorage.getItem(PENDING)).toBeNull();
  await visit("/login");
  await authenticate(copy, "login");
  await expectPath("/");
  expect(server.requests(SAVE)).toEqual([]);
  await visit("/quiz");
  await screen.findByText("Synthetic quick?");
  await finishQuickQuiz(copy.quiz);
  await waitFor(() => expect(saved()).toEqual([QUICK_ATTEMPT]));
  expect(stored.join()).not.toContain(PENDING);
});
