/**
 * The quiz page sends back the quiz version it received, whatever happens in between
 * (docs/decisions/0016-quiz-versions.md, rule 8). Everything is real except HTTP.
 *
 * The backend offers version 2 here, so a fixed or missing version cannot pass.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import {
  USER, address, click, comparison, expectPath, finishFullQuiz, finishQuickQuiz, openSite, option, server, visit, visited, type Copy,
} from "@/test/quizResults";

const INITIAL = "/api/questions/initial";
const SUBMIT = "/api/submit/initial";
const SAVE = "/api/quiz/save-attempt";
const PENDING = "pendingQuizSave";

const questions = (version: number, text = "Synthetic quick?") => ({
  quiz_version: version,
  questions: [{ id: "quick", type: "choice", field: "quick", question: text, options: ["first_option", "second_option"] }],
});
const bodies = (url: string) => server.requests(url).map((config) => JSON.parse(config.data));
const submitted = () => bodies(SUBMIT).map((body) => body.quiz_version);
const saved = () => bodies(SAVE).map((body) => body.quiz_version);

beforeEach(() => {
  server.replies[INITIAL] = questions(2);
  server.replies[SAVE] = { success: true };
});

async function openQuiz() {
  const copy = await openSite("/quiz");
  await screen.findByText("Synthetic quick?");
  return copy;
}

const switchTo = async (language: "en" | "ro") => {
  const { setLanguage } = await import("@/i18n");
  await act(async () => setLanguage(language));
};

/** From the sign-in page. */
async function signIn(copy: Copy) {
  await expectPath("/login");
  for (const [id, value] of [["username", USER.username], ["password", "synthetic-pass-1"]]) {
    fireEvent.change(document.getElementById(id)!, { target: { value } });
  }
  click(copy.auth.login.submit);
  await waitFor(() => expect(server.requests(SAVE)).toHaveLength(1));
}

describe("submitting the quick quiz", () => {
  it.each([1, 2])("sends back version %i", async (version) => {
    server.replies[INITIAL] = questions(version);
    const copy = await openQuiz();
    await finishQuickQuiz(copy.quiz);
    expect(submitted()).toEqual([version]);
  });

  it("sends it back after the language changed", async () => {
    await openQuiz();
    fireEvent.click(option());
    server.replies[INITIAL] = questions(2, "Întrebare sintetică?");
    await switchTo("ro");
    await screen.findByText("Întrebare sintetică?");
    const { getCopy } = await import("@/i18n");
    click(getCopy().quiz.submit);
    await screen.findByText("Synthetic quick result");
    expect(submitted()).toEqual([2]);
  });

  it("sends it back when the questions could not be loaded in the new language", async () => {
    await openQuiz();
    fireEvent.click(option());
    server.failures[INITIAL] = {};
    await switchTo("ro");
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(2));
    const { getCopy } = await import("@/i18n");
    click(getCopy().quiz.submit);
    await screen.findByText("Synthetic quick result");
    expect(submitted()).toEqual([2]);
  });

  it.each([[2, 1], [1, 2]])("keeps the version %i questions when the new language has version %i", async (shown, offered) => {
    server.replies[INITIAL] = questions(shown);
    await openQuiz();
    fireEvent.click(option("SECOND"));
    server.replies[INITIAL] = {
      quiz_version: offered,
      questions: [{ id: "other", type: "choice", field: "other", question: "Altă întrebare?", options: ["first_option"] }],
    };
    await switchTo("ro");
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(2));
    await act(async () => {});

    expect(screen.getByText("Synthetic quick?")).toBeInTheDocument();
    expect(screen.queryByText("Altă întrebare?")).not.toBeInTheDocument();
    expect(option("SECOND")).toHaveClass("selected");
    const { getCopy } = await import("@/i18n");
    click(getCopy().quiz.submit);
    await screen.findByText("Synthetic quick result");
    expect(bodies(SUBMIT)).toEqual([{ answers: [{ question_id: "quick", answer: "second_option" }], quiz_version: shown }]);
  });

  it.each([1, 2])("shows version %i in the language chosen while the first questions were loading", async (version) => {
    let deliverFirst = (_reply: unknown) => {};
    server.replies[INITIAL] = new Promise((resolve) => { deliverFirst = resolve; });
    await openSite("/quiz");
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(1));

    let deliverSecond = (_reply: unknown) => {};
    server.replies[INITIAL] = new Promise((resolve) => { deliverSecond = resolve; });
    await switchTo("ro");
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(2));
    await act(async () => deliverFirst(questions(version)));
    await screen.findByText("Synthetic quick?");
    await act(async () => deliverSecond(questions(version, "Întrebare sintetică?")));

    expect(await screen.findByText("Întrebare sintetică?")).toBeInTheDocument();
  });

  it("sends it again when an expired sign-in is retried without the token", async () => {
    localStorage.setItem("access_token", "expired-token");
    const copy = await openQuiz();
    server.failures[SUBMIT] = { status: 401 };
    fireEvent.click(option());
    click(copy.quiz.submit);
    await waitFor(() => expect(server.requests(SUBMIT)).toHaveLength(2));
    expect(submitted()).toEqual([2, 2]);
  });

  it("uses the version of the new questions after starting over", async () => {
    const copy = await openQuiz();
    await finishQuickQuiz(copy.quiz);
    server.replies[INITIAL] = questions(1);
    click(copy.comparison.startOver);
    await screen.findByText("Synthetic quick?");
    await finishQuickQuiz(copy.quiz);
    expect(submitted()).toEqual([2, 1]);
  });
});

describe("saving a quiz", () => {
  const TYPES = [
    { type: "quick", button: "saveQuick", finish: finishQuickQuiz },
    { type: "full", button: "saveFull", finish: async (copy: Copy["quiz"]) => {
      await finishQuickQuiz(copy);
      await finishFullQuiz(copy);
    } },
  ] as const;

  it.each(TYPES)("sends the version with the $type quiz of a signed-in student", async ({ button, finish }) => {
    localStorage.setItem("access_token", "synthetic-token");
    const copy = await openQuiz();
    await finish(copy.quiz);
    click(copy.quiz[button]);
    await waitFor(() => expect(alert).toHaveBeenCalledWith(copy.quiz.savedAlert));
    expect(saved()).toEqual([2]);
  });

  it.each(TYPES)("keeps the version of the $type quiz through signing in", async ({ button, finish }) => {
    const copy = await openQuiz();
    await finish(copy.quiz);
    // The page must not ask again, or fall back to what new quizzes use now.
    server.replies[INITIAL] = questions(1);
    click(copy.quiz[button]);
    await signIn(copy);
    expect(saved()).toEqual([2]);
  });

  it("keeps the version when the student signs in for a download on the comparison page", async () => {
    const { ui, openCompare } = comparison();
    const copy = await openQuiz();
    await finishQuickQuiz(copy.quiz);
    await finishFullQuiz(copy.quiz);
    server.replies[INITIAL] = questions(1);
    await openCompare();
    click(ui.excel);
    fireEvent.click(within(await screen.findByRole("alert")).getByRole("link", { name: ui.signIn }));
    await signIn(copy);
    expect(saved()).toEqual([2]);
  });

  it("keeps the version of a stored quiz through a reload", async () => {
    const copy = await openQuiz();
    await finishQuickQuiz(copy.quiz);
    click(copy.quiz.saveQuick);
    await expectPath("/login");
    server.replies[INITIAL] = questions(1);
    cleanup();
    await signIn(await openSite("/login?redirect=quiz-save"));
    expect(saved()).toEqual([2]);
  });

  it("keeps the version with results that the student comes back to", async () => {
    localStorage.setItem("access_token", "synthetic-token");
    const copy = await openQuiz();
    await finishQuickQuiz(copy.quiz);
    server.replies[INITIAL] = questions(1);
    await visit("/contact");
    await visit("/quiz");
    await screen.findByText("Synthetic quick result");
    click(copy.quiz.saveQuick);
    await waitFor(() => expect(saved()).toEqual([2]));
  });

  it("saves a stored quiz without a version as version 1", async () => {
    localStorage.setItem(PENDING, JSON.stringify({
      quizType: "initial", answers: { quick: "first_option" }, profileId: 1, timestamp: Date.now(),
      matches: [{ university_name: "Example University", match_score: 80, match_type: "target" }],
    }));
    const copy = await openSite("/login?redirect=quiz-save");
    await signIn(copy);
    // The backend reads a missing version as 1 too.
    expect(saved().map((version) => version ?? 1)).toEqual([1]);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });
});

it("never puts the version in an address", async () => {
  const copy = await openQuiz();
  await finishQuickQuiz(copy.quiz);
  await finishFullQuiz(copy.quiz);
  click(copy.quiz.saveFull);
  await signIn(copy);
  expect(submitted()).toEqual([2]); // the version was in use
  const addresses = [address(), ...visited, ...server.fetched, ...server.sent.map(({ url, params }) => JSON.stringify([url, params]))];
  expect(addresses.filter((each) => /version/i.test(each))).toEqual([]);
});
