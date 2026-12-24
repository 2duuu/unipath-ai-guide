/**
 * Requests that overlap, and what one student leaves behind for the next (docs/contracts.md,
 * "Results that stay"). Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  FULL_ATTEMPT, LATEST, QUICK_ATTEMPT, SAVE, SUBMIT, TAB_KEY, UI, USER, authenticate, click, comparison, expectPath, finishFullQuiz,
  finishQuickQuiz, followHeaderLogIn, openQuiz, openResults, openSite, option, reload, saved, savedResults, server, signOut, statusText, textOf, visit,
} from "@/test/quizResults";
import { PROGRAMS, SHOWN, fullQuizResponse } from "@/test/comparisonFixtures";

const ui = UI.en;
const [A] = SHOWN;
const OTHERS = [PROGRAMS[5], PROGRAMS[6]].map((program, index) => ({ ...program, rank: index + 1 }));
const otherResults = () => fullQuizResponse(OTHERS, 2, "other.snapshot.token");
const { panel, slotButton, openCompare, dialog } = comparison();
const signIn = (token = "new-token") => localStorage.setItem("access_token", token);
const siteCopy = async () => (await import("@/i18n")).getCopy();
const requests = (method: string) => server.requests(LATEST, method);
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

/** Holds every answer to `key` until it is let go, one at a time and in the order of the requests. */
function hold(key: string) {
  const answer = server.replies[key];
  const waiting: (() => void)[] = [];
  server.replies[key] = () => new Promise((resolve) => {
    waiting.push(() => resolve(typeof answer === "function" ? answer() : answer));
  });
  return {
    next: async () => {
      await waitFor(() => expect(waiting.length).toBeGreaterThan(0));
      await act(async () => waiting.shift()!());
      await settle();
    },
    count: () => waiting.length,
  };
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("saving quizzes", () => {
  it("saves both in order when the full quiz is finished while the quick one is being saved", async () => {
    signIn();
    const saving = hold(SAVE);
    await openResults();
    expect(server.requests(SAVE)).toHaveLength(1); // one after the other
    await saving.next();
    await saving.next();
    await waitFor(() => expect(statusText()).toContain(ui.quizSaved));
    expect(saved()).toEqual([QUICK_ATTEMPT, FULL_ATTEMPT]);
    expect(server.requests(SAVE)).toHaveLength(2);
  });

  it("saves each later quiz once when an answer from before \"Start over\" arrives late", async () => {
    signIn();
    const saving = hold(SAVE);
    const copy = await openQuiz();
    await finishQuickQuiz(copy);
    await waitFor(() => expect(saving.count()).toBe(1));
    click(ui.reset);
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy);
    await waitFor(() => expect(saving.count()).toBe(2));
    await saving.next(); // the quiz from before "Start over"
    await finishFullQuiz(copy);
    for (let answers = 0; saving.count() && answers < 5; answers++) await saving.next();
    await waitFor(() => expect(statusText()).toContain(ui.quizSaved));
    expect(saved().map(({ quiz_type }) => quiz_type)).toEqual(["initial", "initial", "extended"]);
  });

  it("saves the quizzes after feedback given while signed out", async () => {
    server.replies["/api/feedback"] = { status: "success" };
    const copy = await openResults();
    click(copy.giveFeedback);
    click(copy.feedback.star(4));
    click(copy.feedback.yes);
    click(copy.feedback.submit);
    await screen.findByText("Synthetic quick?");
    const site = await siteCopy();
    await followHeaderLogIn(site);
    await authenticate(site, "login");
    await waitFor(() => expect(saved()).toEqual([QUICK_ATTEMPT, FULL_ATTEMPT]));
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
  });
});

describe("the comparison in the tab", () => {
  it("stays usable when the account cannot be asked", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    server.failures[`GET ${LATEST}`] = { status: 500 };
    await reload("/compare");
    await waitFor(() => slotButton(0, ui.addProgram));
    expect(within(panel()).queryByRole("alert")).not.toBeInTheDocument();
    expect(panel()).not.toHaveTextContent(ui.takeQuiz);
  });

  it("stays after a restart because the quiz session expired", async () => {
    await openResults();
    server.failures[SUBMIT] = { status: 403 };
    const copy = await siteCopy();
    click(ui.edit);
    await screen.findByText("Synthetic full?");
    fireEvent.click(option("SECOND"));
    click(copy.quiz.submit);
    fireEvent.click(await screen.findByRole("button", { name: copy.quiz.sessionExpired.restart }));
    await screen.findByText("Synthetic quick?");
    expect(document.body).toHaveTextContent(ui.alreadyResults);
    await visit("/compare");
    await waitFor(() => slotButton(0, ui.addProgram));
  });

  it("is deleted for good while it is still being saved", async () => {
    signIn();
    const saving = hold(`PUT ${LATEST}`);
    await openResults();
    await openCompare();
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    click(ui.delete);
    await saving.next();
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    expect(server.account).toBeNull();
    expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
    await reload("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
  });

  it("does not come back when the account's answer arrives after deleting", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    const old = savedResults();
    server.replies[`GET ${LATEST}`] = () => old;
    const loading = hold(`GET ${LATEST}`);
    await reload("/compare");
    await waitFor(() => slotButton(0, ui.addProgram));
    click(ui.delete);
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    await loading.next();
    expect(panel()).toHaveTextContent(ui.takeQuiz);
    expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
  });

  it("does not come back when the account's answer arrives while it is being deleted", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    const loading = hold(`GET ${LATEST}`);
    const deleting = hold(`DELETE ${LATEST}`);
    await reload("/compare");
    await waitFor(() => slotButton(0, ui.addProgram));
    click(ui.delete);
    await loading.next(); // the same results, with a new signature
    await deleting.next();
    expect(server.account).toBeNull();
    expect(panel()).toHaveTextContent(ui.takeQuiz);
    expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
  });

  it("keeps a new full quiz that was finished while the earlier results were being deleted", async () => {
    signIn();
    const copy = await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    const deleting = hold(`DELETE ${LATEST}`);
    click(ui.reset);
    await screen.findByText("Synthetic quick?");
    server.replies[SUBMIT] = otherResults();
    await finishQuickQuiz(copy);
    await finishFullQuiz(copy);
    await deleting.next();
    await visit("/compare");
    await waitFor(() => slotButton(0, ui.addProgram));
    await waitFor(() => expect(server.account?.comparison.programs).toEqual(OTHERS));
  });
});

describe("another student on the same computer", () => {
  const second = { ...USER, id: 8, username: "second" };

  it("does not get results that could not be saved for the student before", async () => {
    signIn();
    server.failures[`PUT ${LATEST}`] = { status: 500 };
    await openResults();
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    server.failures = {};
    server.replies["/api/auth/me"] = second;
    signIn("second-token");
    await reload("/compare");
    await settle();
    expect(requests("PUT")).toHaveLength(1);
    expect(sessionStorage.getItem(TAB_KEY) ?? "").not.toContain(A.program_name);
  });

  it("does not get results that the student before signed in for, but that could not be saved", async () => {
    await openResults();
    server.failures[`PUT ${LATEST}`] = { status: 500 };
    const copy = await siteCopy();
    await followHeaderLogIn(copy);
    await authenticate(copy, "login");
    await expectPath("/quiz");
    await waitFor(() => expect(requests("PUT")).toHaveLength(1));
    await settle();
    server.failures = {};
    server.replies["/api/auth/me"] = second;
    signIn("second-token");
    await reload("/compare");
    await settle();
    expect(requests("PUT")).toHaveLength(1);
    expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
  });

  it("sees no results of an account that signed out in another tab", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    localStorage.removeItem("access_token");
    await reload("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
  });

  it("does not get back results that were deleted after the sign-in had ended", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    localStorage.removeItem("access_token"); // as an expired sign-in: the site removes the token
    await reload("/compare");
    const remove = await waitFor(() => within(panel()).queryByRole("button", { name: ui.delete }));
    if (!remove) return; // nothing is shown, so nothing is promised
    fireEvent.click(remove);
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    await visit("/login");
    await authenticate(await siteCopy(), "login");
    await expectPath("/");
    await visit("/compare");
    await settle();
    expect(panel()).toHaveTextContent(ui.takeQuiz);
  });

  it("sees no matches on the Universities tab before the sign-in is checked", async () => {
    signIn();
    await openResults();
    await waitFor(() => expect(server.account).not.toBeNull());
    server.account = null;
    let release!: () => void;
    server.replies["/api/auth/me"] = new Promise((resolve) => (release = () => resolve(second)));
    signIn("second-token");
    await reload("/compare?tab=universities");
    fireEvent.click(await waitFor(() => slotButton(0, ui.addUniversity)));
    await screen.findByRole("dialog");
    fireEvent.click(within(dialog()).getByText(new RegExp(A.university_name)));
    const shown = await within(panel()).findByRole("article");
    expect(textOf(shown)).not.toContain(A.program_name);
    await act(async () => release());
    await waitFor(() => expect(textOf(within(panel()).getByRole("article"))).toContain(ui.quizForMatches));
  });

  it("does not get a quiz whose saving was interrupted by signing out", async () => {
    signIn();
    const saving = hold(SAVE);
    await openResults();
    act(() => signOut());
    await visit("/login");
    server.replies["/api/auth/login"] = { access_token: "second-token", refresh_token: "r", token_type: "bearer", user: second };
    await authenticate(await siteCopy(), "login");
    await expectPath("/");
    await saving.next();
    expect(server.requests(SAVE)).toHaveLength(1);
    expect(requests("PUT")).toHaveLength(1);
  });
});

describe("deleting a saved quiz", () => {
  const quick = { id: 21, quiz_type: "initial", created_at: "2026-03-05T14:30:00", main_match: "Quick match", quiz_label: "Synthetic", num_questions: 4, score_percentage: 80, matched_universities: [] };
  const copyOfIt = { id: 11, quiz_type: "initial", created_at: "2026-03-05T14:29:00", main_match_field: "Quick match", compatibility_score: 80, description: "Synthetic", matched_universities: [] };

  it("does not show the second copy when the lists cannot be loaded again", async () => {
    signIn();
    server.replies["/api/quiz/attempts"] = { quiz_attempts: [quick] };
    server.replies["/api/quiz/results"] = { quiz_results: [copyOfIt] };
    const copy = await openSite("/account");
    const openTab = async (name: string) => {
      const tab = await screen.findByRole("tab", { name });
      fireEvent.mouseDown(tab, { button: 0 });
    };
    await openTab(copy.account.tabs.history);
    const button = await screen.findByRole("button", { name: /^Delete: / });
    server.replies["DELETE /api/quiz/attempts/21"] = { deleted: true };
    server.failures["/api/quiz/attempts"] = server.failures["/api/quiz/results"] = { status: 500 };
    fireEvent.click(button);
    await waitFor(() => expect(statusText()).toContain("Quiz deleted."));
    await openTab(copy.account.tabs.aiResults);
    await settle();
    expect(screen.getByRole("tabpanel")).not.toHaveTextContent("Quick match");
  });
});

