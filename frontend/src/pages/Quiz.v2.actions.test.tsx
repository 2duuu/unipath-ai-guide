/**
 * What a student can do with version 2's results (docs/decisions/0018-quiz-v2-pages.md, "Actions"):
 * edit the answers, save, come back, start over and recover from a refused answer, in private.
 */
import { COST_TEXT } from "@/test/costs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  TAB_KEY, UI, address, click, expectPath, finishQuickQuiz, followHeaderLogIn, openSite, option, quizPageSays, server, stored, storedLocally, visit,
  visited,
} from "@/test/quizResults";
import {
  EXTENDED, FULL_ANSWERS, INITIAL, KINDS, PENDING, PRIVATE_TEXT, QUICK_ANSWERS, SAVE, SUBMIT_FULL, SUBMIT_QUICK, answersOf, card, complete,
  expectAnswer, findQuestion, findResults, give, goBack, goOn, nameOf, offer, openResultsV2, openV2, pageText, queryGroup, question,
  replyWith, response, sameAnswers, saved, signIn, startFull, submitted, switchTo, takeQuiz, type Kind,
} from "@/test/quizV2";
import { connectionError, v2Copy } from "@/test/quizV2Copy";

type Copy = Awaited<ReturnType<typeof takeQuiz>>;
const idsOf = (kind: Kind) => Object.keys(answersOf(kind));
const submitUrl = (kind: Kind) => (kind === "quick" ? SUBMIT_QUICK : SUBMIT_FULL);
/** The full quiz follows the quick one, and both are saved. */
const quizzesUpTo = (kind: Kind): Kind[] => (kind === "quick" ? ["quick"] : ["quick", "full"]);
const logIn = async (copy: Copy, kind: Kind) => {
  await followHeaderLogIn(copy);
  await signIn(copy, quizzesUpTo(kind).length);
};
const edit = (copy: Copy) => click(copy.comparison.editAnswers);
const title = (copy: Copy, kind: Kind) => screen.getByRole("heading", { level: 1, name: copy.quiz.title[kind === "quick" ? "initial" : "extended"] });

/** Goes from the first question to the results without changing anything; every answer must be there. */
async function walkThrough(copy: Copy, kind: Kind, language: "en" | "ro" = "en") {
  for (const [id, answer] of Object.entries(answersOf(kind))) {
    await findQuestion(id, language);
    expectAnswer(copy, id, answer, language);
    goOn(copy);
  }
  await findResults(copy, kind);
}
/** Leaves for another page and comes back. */
async function leaveAndReturn() {
  await visit("/contact");
  await expectPath("/contact");
  expect(queryGroup(question("degree").question)).toBeNull();
  await visit("/quiz");
}
async function expectNewQuiz(copy: Copy) {
  for (const id of idsOf("quick")) {
    await findQuestion(id);
    expectAnswer(copy, id, undefined);
    if (id !== idsOf("quick").at(-1)) goOn(copy);
  }
}

beforeEach(() => {
  server.replies[SAVE] = { success: true };
  server.replies["/api/feedback"] = { status: "success", message: "Synthetic" };
});

describe.each(KINDS)("editing the answers of the %s quiz", (kind) => {
  it("returns to the first question with every answer and gives new results", async () => {
    const copy = await takeQuiz(kind);
    edit(copy);
    await findQuestion(idsOf(kind)[0]);
    expect(title(copy, kind)).toHaveFocus();
    expect(screen.getByText(copy.quiz.progress(1, idsOf(kind).length))).toBeInTheDocument();

    const reply = response(kind);
    reply.matches = [reply.matches[1]];
    replyWith(kind, reply);
    await walkThrough(copy, kind);
    expect(card(reply.matches[0])).toBeInTheDocument();
    expect(pageText()).not.toContain(nameOf(response(kind).matches[0]));
    const [first, second] = submitted(kind);
    expect(second).toEqual(first);
    expect(second.answers).toEqual(sameAnswers(answersOf(kind)));
  });

  it("works after visiting another page", async () => {
    const copy = await takeQuiz(kind);
    await leaveAndReturn();
    await findResults(copy, kind);
    edit(copy);
    await walkThrough(copy, kind);
    const [first, second] = submitted(kind);
    expect(second).toEqual(first);
  });

  it("shows the questions in the language chosen on the results page", async () => {
    await takeQuiz(kind);
    const copy = await switchTo("ro");
    edit(copy);
    await walkThrough(copy, kind, "ro");
  });

  it("no longer sends an answer that was removed", async () => {
    const copy = await takeQuiz(kind);
    edit(copy);
    const [removed, value] = kind === "quick" ? ["subjects", QUICK_ANSWERS.subjects] : ["support", FULL_ANSWERS.support];
    for (const id of idsOf(kind)) {
      await findQuestion(id);
      if (id === removed) {
        give(copy, id, value); // clicking the chosen options again clears them
        expectAnswer(copy, id, undefined);
      }
      goOn(copy);
    }
    await findResults(copy, kind);
    const { [removed]: _, ...left } = answersOf(kind);
    expect(submitted(kind).at(-1)!.answers).toEqual(sameAnswers(left));
  });
});

/** The next request to `url` stays open until the returned function answers it. */
function hold(url: string) {
  let answer: (reply: unknown) => void;
  const value = new Promise((resolve) => { answer = resolve; });
  Object.defineProperty(server.replies, url, { configurable: true, enumerable: true, value });
  return (reply: unknown) => act(async () => answer(reply));
}
const questionsIn = (kind: Kind, ids: string[], language: "en" | "ro") =>
  ({ questions: ids.map((id) => question(id, language)), ...(kind === "quick" ? { quiz_version: 2 } : {}) });

/** A connection that fails once: the page says so, and "Retry" leads on without loading the site again. */
async function retryAfterFailure(copy: Copy, url: string, fail: () => unknown) {
  const before = server.requests(url).length;
  server.failures[url] = {};
  await fail();
  expect(await screen.findByText(connectionError(copy))).toBeInTheDocument();
  expect(pageText()).not.toContain("Network Error");
  expect(server.requests(url)).toHaveLength(before + 1);
  server.failures = {};
  click(copy.common.retry);
}

describe("after a failed request", () => {
  describe.each(KINDS)("the %s quiz", (kind) => {
    it.each(LANGUAGES)("keeps every answer when submitting failed, and can submit again, in %s", async (language) => {
      const ids = idsOf(kind);
      replyWith("quick", response("quick"));
      replyWith("full", response("full"));
      const copy = await openV2(idsOf("quick"), language);
      if (kind === "full") {
        await complete(copy, "quick", QUICK_ANSWERS, language);
        await startFull(copy, ids, language);
      }
      for (const id of ids) {
        await findQuestion(id, language);
        give(copy, id, answersOf(kind)[id], language);
        if (id !== ids.at(-1)) goOn(copy);
      }
      await retryAfterFailure(copy, submitUrl(kind), () => goOn(copy));

      // Back at the last question
      await findQuestion(ids.at(-1)!, language);
      await waitFor(() => expect(title(copy, kind)).toHaveFocus());
      for (const id of [...ids].reverse()) {
        await findQuestion(id, language);
        expectAnswer(copy, id, answersOf(kind)[id], language);
        if (id !== ids[0]) goBack(copy);
      }
      await walkThrough(copy, kind, language);
      const [first, second] = submitted(kind);
      expect(second).toEqual(first);
    });

    it("still has its results and every answer when the request to edit fails once", async () => {
      const copy = await takeQuiz(kind);
      await leaveAndReturn(); // so the questions are not loaded any more
      await findResults(copy, kind);
      const before = pageText();
      await retryAfterFailure(copy, kind === "quick" ? INITIAL : EXTENDED, () => edit(copy));
      const heading = await findResults(copy, kind);
      await waitFor(() => expect(heading).toHaveFocus());
      expect(pageText()).toBe(before);
      edit(copy);
      await walkThrough(copy, kind);
    });
  });

  it("still has the quick quiz's results when the full quiz did not start", async () => {
    const copy = await takeQuiz("quick");
    offer("full", idsOf("full"));
    const before = pageText();
    await retryAfterFailure(copy, EXTENDED, () => click(copy.quiz.takeExtended));
    const heading = await findResults(copy, "quick");
    await waitFor(() => expect(heading).toHaveFocus());
    expect(pageText()).toBe(before);
    click(copy.quiz.takeExtended);
    await findQuestion(idsOf("full")[0]);
  });

  it.each(LANGUAGES)("requests the first questions again in %s", async (language) => {
    offer("quick", ["degree"]);
    server.failures[INITIAL] = {};
    const copy = await openSite("/quiz", language);
    await screen.findByRole("button", { name: copy.common.retry });
    await retryAfterFailure(copy, INITIAL, () => click(copy.common.retry)); // fails a second time
    await findQuestion("degree", language);
    await waitFor(() => expect(title(copy, "quick")).toHaveFocus());
    expect(server.requests(INITIAL)).toHaveLength(3);
  });

  it("keeps the feedback when sending it failed", async () => {
    const copy = await takeQuiz("quick");
    click(copy.quiz.giveFeedback);
    click(copy.quiz.feedback.star(4));
    click(copy.quiz.feedback.yes);
    const comments = () => screen.getByLabelText<HTMLTextAreaElement>(copy.quiz.feedback.comments);
    fireEvent.change(comments(), { target: { value: "synthetic comment" } });
    await retryAfterFailure(copy, "/api/feedback", () => click(copy.quiz.feedback.submit));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: copy.quiz.feedback.title })).toHaveFocus());
    expect(comments()).toHaveValue("synthetic comment");
    click(copy.quiz.feedback.submit);
    await waitFor(() => expect(alert).toHaveBeenCalledWith(copy.quiz.feedback.thanks));
  });

  it.each(KINDS)("starts a new quiz when starting over from the %s quiz's results failed once", async (kind) => {
    const copy = await takeQuiz(kind);
    await retryAfterFailure(copy, INITIAL, () => click(copy.comparison.startOver));
    await findQuestion("degree");
    expect(screen.getByText(copy.quiz.progress(1, idsOf("quick").length))).toBeInTheDocument();
    await expectNewQuiz(copy);
    goOn(copy);
    await findResults(copy, "quick");
    expect(submitted("quick").at(-1)).toEqual({ quiz_version: 2, answers: {} });
  });

  it("says something general when the server failed, and keeps the answer", async () => {
    const copy = await openV2(["degree"]);
    give(copy, "degree", "master");
    replyWith("quick", response("quick"));
    server.failures[SUBMIT_QUICK] = { status: 500, detail: "synthetic internals" };
    goOn(copy);
    expect(await screen.findByText(copy.common.genericError)).toBeInTheDocument();
    expect(pageText()).not.toContain("synthetic internals");
    server.failures = {};
    click(copy.common.retry);
    await findQuestion("degree");
    expectAnswer(copy, "degree", "master");
    goOn(copy);
    await findResults(copy, "quick");
  });

  it.each(KINDS)("keeps the answers of version 1's %s quiz too", async (kind) => {
    const copy = await openSite("/quiz");
    const { quiz } = copy;
    await screen.findByText("Synthetic quick?");
    if (kind === "full") {
      await finishQuickQuiz(quiz);
      click(quiz.takeExtended);
    }
    const text = kind === "quick" ? "Synthetic quick?" : "Synthetic full?";
    await screen.findByText(text);
    fireEvent.click(option("SECOND"));
    await retryAfterFailure(copy, submitUrl(kind), () => click(quiz.submit));
    await screen.findByText(text);
    await waitFor(() => expect(title(copy, kind)).toHaveFocus());
    expect(option("SECOND")).toHaveClass("selected");
    click(quiz.submit);
    await screen.findByRole("heading", { level: 1, name: kind === "quick" ? quiz.universityResultsTitle : quiz.programResultsTitle });
    const [first, second] = submitted(kind);
    expect(second).toEqual(first);
  });
});

describe("questions that arrive after the language changed", () => {
  it("are shown in the new language when the quiz opens", async () => {
    const answer = hold(INITIAL);
    await openSite("/quiz");
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(1));
    offer("quick", idsOf("quick"));
    await switchTo("ro");
    await answer(questionsIn("quick", idsOf("quick"), "en"));
    await findQuestion("degree", "ro");
  });

  it("are shown in the new language when the full quiz starts", async () => {
    const copy = await takeQuiz("quick");
    const answer = hold(EXTENDED);
    click(copy.quiz.takeExtended);
    await waitFor(() => expect(server.requests(EXTENDED)).toHaveLength(1));
    offer("full", idsOf("full"));
    await switchTo("ro");
    await answer(questionsIn("full", idsOf("full"), "en"));
    await findQuestion(idsOf("full")[0], "ro");
  });

  it.each(KINDS)("are shown in the new language when the %s quiz is edited", async (kind) => {
    const copy = await takeQuiz(kind);
    await leaveAndReturn(); // so the questions are not loaded any more
    await findResults(copy, kind);
    const url = kind === "quick" ? INITIAL : EXTENDED;
    const answer = hold(url);
    const before = server.requests(url).length;
    edit(copy);
    await waitFor(() => expect(server.requests(url)).toHaveLength(before + 1));
    offer(kind, idsOf(kind));
    const romanian = await switchTo("ro");
    await answer(questionsIn(kind, idsOf(kind), "en"));
    await walkThrough(romanian, kind, "ro");
  });
});

it("moves focus to the heading when \"Previous\" reaches the first question, where it is disabled", async () => {
  const copy = await openV2(["degree", "fields", "budget"]);
  goOn(copy);
  await findQuestion("fields");
  goOn(copy);
  await findQuestion("budget");
  const previous = () => screen.getByRole("button", { name: copy.quiz.previous });
  previous().focus();
  goBack(copy);
  await findQuestion("fields");
  expect(previous()).toHaveFocus(); // still enabled
  goBack(copy);
  await findQuestion("degree");
  expect(previous()).toBeDisabled();
  await waitFor(() => expect(title(copy, "quick")).toHaveFocus());
});

describe("editing after the quiz version changed", () => {
  it.each([
    ["another page", async (_copy: Copy) => { await leaveAndReturn(); return _copy; }],
    ["another language", async () => switchTo("ro")],
  ])("starts over with the new questions and without the answers (%s)", async (_, change) => {
    const first = await takeQuiz("quick");
    offer("quick", ["budget", "degree"], 3);
    const copy = await change(first);
    const language = copy === first ? "en" : "ro";
    await findResults(copy, "quick");
    edit(copy);
    await findQuestion("budget", language);
    expectAnswer(copy, "budget", undefined, language);
    goOn(copy);
    await findQuestion("degree", language);
    expectAnswer(copy, "degree", undefined, language);
    give(copy, "degree", "master", language);

    // The old results are gone too.
    await visit("/contact");
    await visit("/quiz");
    await findQuestion("budget", language);
    goOn(copy);
    await findQuestion("degree", language);
    expectAnswer(copy, "degree", undefined, language);
    give(copy, "degree", "master", language);
    goOn(copy);
    await findResults(copy, "quick");
    expect(submitted("quick").at(-1)).toEqual({ quiz_version: 3, answers: { degree: "master" } });
  });
});

describe.each(KINDS)("saving the %s quiz", (kind) => {
  const attempt = (of: Kind) => {
    const { matches } = response(of);
    return {
      quiz_type: of === "quick" ? "initial" : "extended",
      num_questions: idsOf(of).length,
      main_match: nameOf(matches[0]),
      score_percentage: matches[0].match_score,
      matched_universities: matches.map((match) => match.university_name),
      quiz_answers: sameAnswers(answersOf(of)),
      quiz_version: 2,
    };
  };
  const attempts = quizzesUpTo(kind).map(attempt);

  it("sends the ranked results of a signed-in student, once", async () => {
    localStorage.setItem("access_token", "synthetic-token");
    await takeQuiz(kind);
    await waitFor(() => expect(saved()).toHaveLength(attempts.length));
    await quizPageSays(UI.en.quizSaved);
    await leaveAndReturn();
    await quizPageSays(UI.en.quizSaved);
    expect(saved()).toEqual(attempts);
    expect(alert).not.toHaveBeenCalled();
    expect(stored.join()).not.toContain(PENDING);
  });

  it("sends the same after signing in, once", async () => {
    const copy = await takeQuiz(kind);
    await quizPageSays(UI.en.quizSignedOut);
    await followHeaderLogIn(copy);
    expect(address()).toBe("/login");
    expect(saved()).toEqual([]);
    await signIn(copy, attempts.length);
    await expectPath("/quiz");
    await quizPageSays(UI.en.quizSaved);
    expect(saved()).toEqual(attempts);
    expect(stored.join()).not.toContain(PENDING);
  });

  it.each(["signed in", "signing in"])("sends no match and the score 0 without ranked results (%s)", async (way) => {
    if (way === "signed in") localStorage.setItem("access_token", "synthetic-token");
    const copy = await openResultsV2(kind, { ...response(kind), matches: [] });
    if (way === "signing in") await logIn(copy, kind);
    await quizPageSays(UI.en.quizSaved);
    const skipped = { num_questions: 0, quiz_answers: {} };
    expect(saved()).toEqual(attempts.map((each, index) => (index < attempts.length - 1
      ? { ...each, ...skipped } // the quick quiz before it has ranked results
      : { ...each, ...skipped, main_match: copy.quiz.noMatch, score_percentage: 0, matched_universities: [] })));
  });
});

describe.each(KINDS)("coming back to the %s quiz's results", (kind) => {
  it("shows everything again without a request, after another page and after signing in", async () => {
    const reply = response(kind);
    const copy = await openResultsV2(kind, reply);
    const before = pageText();
    for (const text of [v2Copy(copy).unrankedTitle, v2Copy(copy).filteredTitle, v2Copy(copy).sampleNotice]) expect(before).toContain(text);
    const requests = server.sent.length;
    await leaveAndReturn();
    await findResults(copy, kind);
    expect(pageText()).toBe(before);
    expect(server.sent).toHaveLength(requests);

    await logIn(copy, kind);
    await expectPath("/quiz");
    await findResults(copy, kind);
    await quizPageSays(UI.en.quizSaved);
    const signedOut = `${UI.en.quizSignedOut} ${UI.en.signIn}`;
    expect(before).toContain(signedOut);
    // Every program can be taken to the cost calculator now (0040).
    const after = pageText().split(` ${COST_TEXT.en.estimate}`).join("");
    expect(after).toContain(before.replace(signedOut, UI.en.quizSaved)); // next to the message after signing in
  });
});

describe.each(KINDS)("starting over from the %s quiz's results", (kind) => {
  it("clears the answers, results and browser storage, also after a reload", async () => {
    const copy = await takeQuiz(kind);
    await followHeaderLogIn(copy); // the quiz waits for a sign-in, in the page's memory only
    expect(stored.join()).not.toContain(PENDING);
    await visit("/quiz");
    await findResults(copy, kind);

    click(copy.comparison.startOver);
    await expectNewQuiz(copy);
    expect(Object.keys(localStorage)).toEqual(["unihub.language"]);
    expect(sessionStorage).toHaveLength(0);

    await leaveAndReturn();
    await expectNewQuiz(copy);
    cleanup();
    await expectNewQuiz(await openSite("/quiz"));
    expect(submitted("quick")).toHaveLength(1);
  });
});

describe.each(KINDS)("an answer that the backend refuses in the %s quiz", (kind) => {
  const ids = idsOf(kind);
  const REFUSED = 2; // in the middle of both quizzes

  /** Answers everything and submits; the backend refuses the answer to `questionId`. */
  async function submitRefused(questionId: string, language: "en" | "ro" = "en") {
    replyWith("quick", response("quick"));
    replyWith("full", response("full"));
    const copy = await openV2(idsOf("quick"), language);
    if (kind === "full") {
      await complete(copy, "quick", QUICK_ANSWERS, language);
      await startFull(copy, ids, language);
    }
    for (const id of ids) {
      await findQuestion(id, language);
      give(copy, id, answersOf(kind)[id], language);
      if (id !== ids.at(-1)) goOn(copy);
    }
    const detail = { message: "This answer is not valid", question_id: questionId };
    server.failures[submitUrl(kind)] = { status: 422, detail: detail as unknown as string };
    goOn(copy);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(v2Copy(copy).invalidAnswer);
    await waitFor(() => expect(alert).toHaveFocus());
    expect(pageText()).not.toMatch(/\[object|This answer is not valid/);
    server.failures = {};
    return copy;
  }
  async function expectShown(copy: Copy, position: number, language: "en" | "ro" = "en") {
    await findQuestion(ids[position], language);
    expect(screen.getByText(copy.quiz.progress(position + 1, ids.length))).toBeInTheDocument();
    expectAnswer(copy, ids[position], answersOf(kind)[ids[position]], language);
  }
  /** Goes on from this question and submits the same answers again. */
  async function submitAgain(copy: Copy, position: number, language: "en" | "ro" = "en") {
    for (let at = position; at < ids.length; at++) {
      await expectShown(copy, at, language);
      goOn(copy);
      expect(screen.queryByText(v2Copy(copy).invalidAnswer)).not.toBeInTheDocument();
    }
    await findResults(copy, kind);
    const [first, second] = submitted(kind);
    expect(second).toEqual(first);
    expect(second.answers).toEqual(sameAnswers(answersOf(kind)));
  }

  it.each(LANGUAGES)("opens its question in %s with every answer, until the student moves on", async (language) => {
    const copy = await submitRefused(ids[REFUSED], language);
    await submitAgain(copy, REFUSED, language);
  });

  it("stays on the current question if the refused one is not in the quiz", async () => {
    const copy = await submitRefused("unknown_question");
    await submitAgain(copy, ids.length - 1);
  });

  it("no longer says so after going back", async () => {
    const copy = await submitRefused(ids[REFUSED]);
    goBack(copy);
    await expectShown(copy, REFUSED - 1);
    expect(screen.queryByText(v2Copy(copy).invalidAnswer)).not.toBeInTheDocument();
  });

  it("no longer says so after the answer changes, and sends the new one", async () => {
    const copy = await submitRefused(ids[REFUSED]);
    const changed = kind === "quick" ? { subjects: ["mathematics", "physics", "music"] } : { interest_text: "another synthetic wish" };
    give(copy, ids[REFUSED], kind === "quick" ? ["music"] : "another synthetic wish");
    expect(screen.queryByText(v2Copy(copy).invalidAnswer)).not.toBeInTheDocument();
    for (let at = REFUSED; at < ids.length; at++) {
      await findQuestion(ids[at]);
      goOn(copy);
    }
    await findResults(copy, kind);
    expect(submitted(kind).at(-1)!.answers).toEqual(sameAnswers({ ...answersOf(kind), ...changed }));
  });
});

it.each(KINDS)("has the %s quiz's actions", async (kind) => {
  const copy = await openResultsV2(kind);
  const names = [
    ...(kind === "quick" ? [copy.quiz.takeExtended] : []), copy.quiz.giveFeedback, copy.comparison.editAnswers,
    copy.comparison.startOver,
  ];
  for (const name of names) expect(screen.getByRole("button", { name })).toBeEnabled();
  expect(screen.queryAllByRole("button", { name: /save|profile/i })).toEqual([]);
});

// Comparing is tested in Quiz.v2.comparison.test.tsx.
it("asks for the full quiz on the comparison page after the quick quiz alone", async () => {
  const copy = await openResultsV2("quick");
  await visit("/compare");
  expect(await screen.findByRole("heading", { level: 1, name: copy.comparison.page.title })).toBeInTheDocument();
  expect(screen.getAllByText(copy.comparison.page.noResults).length).toBeGreaterThan(0);
});

it.each(KINDS)("sends feedback about the %s quiz and starts over", async (kind) => {
  const copy = await takeQuiz(kind);
  click(copy.quiz.giveFeedback);
  click(copy.quiz.feedback.star(4));
  click(copy.quiz.feedback.yes);
  click(copy.quiz.feedback.submit);
  await waitFor(() => expect(alert).toHaveBeenCalledWith(copy.quiz.feedback.thanks));
  await expectNewQuiz(copy);
});

it("keeps every answer out of addresses, the console and browser storage", async () => {
  const written = (["log", "info", "debug", "warn", "error"] as const).map((method) => vi.spyOn(console, method).mockImplementation(() => {}));
  const copy = await takeQuiz("full");
  edit(copy);
  await findQuestion(idsOf("full")[0]);
  await act(async () => {});
  await walkThrough(copy, "full");

  const secrets = [PRIVATE_TEXT, "up_to_10000", "ro_bac", "9_9.49", "engineering", "laboratory", "Cluj-Napoca", "synthetic.profile.token"];
  const places = {
    addresses: [address(), ...visited, ...server.fetched, ...server.sent.map(({ url, params }) => JSON.stringify([url, params]))],
    console: written.flatMap((spy) => spy.mock.calls.map((call) => call.map((each) => (each instanceof Error ? each.stack : JSON.stringify(each))).join(" "))),
    // The comparison names each program's field, which can be the same word as an answer. It must not hold any other.
    storage: stored.map((entry) => (entry.startsWith(`${TAB_KEY}=`) ? entry.replace(/"field":"engineering"/g, "") : entry)),
  };
  for (const [place, texts] of Object.entries(places)) {
    expect(texts.filter((text) => secrets.some((secret) => text.includes(secret))), place).toEqual([]);
  }
  // Only the language, the mark that a quiz was started and the comparison, which stays in this tab
  expect(stored.filter((entry) => !/^(unihub\.language|quizStarted|comparisonResults)=/.test(entry))).toEqual([]);
  expect(storedLocally.join()).not.toContain(TAB_KEY);
  expect(submitted("full").at(-1)!.answers).toEqual(sameAnswers(FULL_ANSWERS)); // the answers were in use
  // The token that opens the student's profile travels in a header.
  expect(server.requests(SUBMIT_FULL)[0].headers.get("X-Quiz-Profile-Token")).toBe("synthetic.profile.token");
});
