/**
 * What a student can do with version 2's results (docs/decisions/0018-quiz-v2-pages.md, "Actions"):
 * edit the answers, save, come back, start over and recover from a refused answer, in private.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { address, click, expectPath, openSite, server, stored, visit, visited } from "@/test/quizResults";
import {
  FULL_ANSWERS, INITIAL, KINDS, PENDING, PRIVATE_TEXT, QUICK_ANSWERS, SAVE, SUBMIT_FULL, SUBMIT_QUICK, answersOf, card, complete,
  expectAnswer, findQuestion, findResults, give, goBack, goOn, nameOf, offer, openResultsV2, openV2, pageText, queryGroup, question,
  replyWith, response, sameAnswers, saved, signIn, startFull, submitted, switchTo, takeQuiz, type Kind,
} from "@/test/quizV2";
import { v2Copy } from "@/test/quizV2Copy";

type Copy = Awaited<ReturnType<typeof takeQuiz>>;
const idsOf = (kind: Kind) => Object.keys(answersOf(kind));
const submitUrl = (kind: Kind) => (kind === "quick" ? SUBMIT_QUICK : SUBMIT_FULL);
const saveButton = (copy: Copy, kind: Kind) => (kind === "quick" ? copy.quiz.saveQuick : copy.quiz.saveFull);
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

describe("requesting the questions again to edit the quick quiz", () => {
  /** Back on the results from another page, so the questions are not loaded any more. */
  async function returnToResults() {
    const copy = await takeQuiz("quick");
    await leaveAndReturn();
    await findResults(copy, "quick");
    return copy;
  }

  it("keeps every answer when the request fails once", async () => {
    const copy = await returnToResults();
    server.failures[INITIAL] = {}; // no connection
    edit(copy);
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(2));
    await act(async () => {});
    server.failures = {};
    // Whatever the page offers now, without loading the site again.
    const names = [copy.common.retry, copy.comparison.editAnswers];
    fireEvent.click(screen.getByRole("button", { name: (name) => names.includes(name) }));
    await walkThrough(copy, "quick");
  });

  it("shows them in the language chosen while they load", async () => {
    const copy = await returnToResults();
    let answerRequest: (reply: unknown) => void;
    Object.defineProperty(server.replies, INITIAL, {
      configurable: true, enumerable: true, value: new Promise((resolve) => { answerRequest = resolve; }),
    });
    edit(copy);
    await waitFor(() => expect(server.requests(INITIAL)).toHaveLength(2));
    offer("quick", idsOf("quick")); // later requests
    const romanian = await switchTo("ro");
    await act(async () => answerRequest({ questions: idsOf("quick").map((id) => question(id, "en")), quiz_version: 2 }));
    await walkThrough(romanian, "quick", "ro");
  });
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
  const attempt = () => {
    const { matches } = response(kind);
    return {
      quiz_type: kind === "quick" ? "initial" : "extended",
      num_questions: idsOf(kind).length,
      main_match: nameOf(matches[0]),
      score_percentage: matches[0].match_score,
      matched_universities: matches.map((match) => match.university_name),
      quiz_answers: sameAnswers(answersOf(kind)),
      quiz_version: 2,
    };
  };

  it("sends the ranked results of a signed-in student", async () => {
    localStorage.setItem("access_token", "synthetic-token");
    const copy = await takeQuiz(kind);
    click(saveButton(copy, kind));
    await waitFor(() => expect(alert).toHaveBeenCalledWith(copy.quiz.savedAlert));
    expect(saved()).toEqual([attempt()]);
    expect(localStorage.getItem(PENDING)).toBeNull();
  });

  it("sends the same after signing in, once", async () => {
    const copy = await takeQuiz(kind);
    click(saveButton(copy, kind));
    await expectPath("/login");
    expect(address()).toBe("/login?redirect=quiz-save");
    expect(saved()).toEqual([]);
    await signIn(copy);
    expect(saved()).toEqual([attempt()]);
    await waitFor(() => expect(localStorage.getItem(PENDING)).toBeNull());
  });

  it.each(["signed in", "signing in"])("sends no match and the score 0 without ranked results (%s)", async (way) => {
    if (way === "signed in") localStorage.setItem("access_token", "synthetic-token");
    const copy = await openResultsV2(kind, { ...response(kind), matches: [] });
    click(saveButton(copy, kind));
    if (way === "signed in") await waitFor(() => expect(saved()).toHaveLength(1));
    else await signIn(copy);
    expect(saved()).toEqual([{
      ...attempt(), num_questions: 0, main_match: copy.quiz.noMatch, score_percentage: 0, matched_universities: [], quiz_answers: {},
    }]);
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

    click(saveButton(copy, kind));
    await signIn(copy);
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
    await visit("/quiz");
    await findResults(copy, kind);
    expect(pageText()).toContain(before); // next to the message that the quiz was saved
  });
});

describe.each(KINDS)("starting over from the %s quiz's results", (kind) => {
  it("clears the answers, results and browser storage, also after a reload", async () => {
    const copy = await takeQuiz(kind);
    click(saveButton(copy, kind)); // leaves the copy that waits for a sign-in
    await expectPath("/login");
    expect(localStorage.getItem(PENDING)).not.toBeNull();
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

it.each(KINDS)("has the %s quiz's actions, and none for comparing", async (kind) => {
  const copy = await openResultsV2(kind);
  const names = [
    saveButton(copy, kind), ...(kind === "quick" ? [copy.quiz.takeExtended] : []), copy.quiz.giveFeedback, copy.comparison.editAnswers,
    copy.comparison.startOver,
  ];
  for (const name of names) expect(screen.getByRole("button", { name })).toBeEnabled();
  expect(screen.queryAllByRole("button", { name: (name) => name.includes(copy.comparison.add) })).toEqual([]);
  expect([...document.querySelectorAll("a[href='/compare']")].filter((link) => !link.closest("nav, footer"))).toEqual([]);

  // No comparison data and no snapshot: the comparison page asks for the full quiz.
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
    storage: stored,
  };
  for (const [place, texts] of Object.entries(places)) {
    expect(texts.filter((text) => secrets.some((secret) => text.includes(secret))), place).toEqual([]);
  }
  // Only the language and the mark that a quiz was started
  expect(stored.filter((entry) => !/^(unihub\.language|quizStarted)=/.test(entry))).toEqual([]);
  expect(submitted("full").at(-1)!.answers).toEqual(sameAnswers(FULL_ANSWERS)); // the answers were in use
  // The token that opens the student's profile travels in a header.
  expect(server.requests(SUBMIT_FULL)[0].headers.get("X-Quiz-Profile-Token")).toBe("synthetic.profile.token");
});
