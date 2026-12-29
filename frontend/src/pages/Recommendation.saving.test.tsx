/**
 * How a request for a recommendation letter is saved, what happens when it cannot be, and what is forgotten at sign-out
 * (docs/decisions/0034-recommendation-letter.md, "The page" and "Privacy"). It shares its store with the CV and the motivation letter, whose whole
 * matrix is in Training.saving.test.tsx and Letter.saving.test.tsx. Everything is real except HTTP and the clock. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { HOME_ZONE, account, clock, hold, pageText, resetClock, type Application } from "@/test/applications";
import { say } from "@/test/documents";
import { LETTER_TEXT, press, watchConsole } from "@/test/letters";
import { authenticate, server, stored, textOf, visit, visited } from "@/test/quizResults";
import {
  EMPTY, RECOMMENDATIONS, REQUEST_TEXT, addTarget, backToRequests, chooseRequest, factField, goTo, messageField, openRequest, openRequests, requestApi, requestPuts, savedOf,
  savedRequest, teacherField, typeInto,
} from "@/test/recommendations";
import { accessToken } from "@/test/tokens";
import { CV_TEXT, alerts, answering, button, cvAccount, everything, findAlert, page, saveState, seconds, signedIn } from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
const MINE = "Private synthetic message", THEIRS = "Written on another device";
let target: Application;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  target = addTarget("Synthetic robotics", "Example Academy");
});
afterEach(resetClock);
const settled = () => seconds(2.1);
const isSaved = (text = MINE) => waitFor(() => expect(savedOf(target, "request")?.text).toBe(text));

describe.each(LANGUAGES)("saving in %s", (language) => {
  const cv = CV_TEXT[language];

  it("happens by itself, part by part, with the known revision", async () => {
    await openRequest(target, "request", language);
    const release = hold(`PUT ${requestApi(target, "request")}`);
    typeInto(messageField(language), MINE);
    await settled();
    expect(requestPuts(target, "request")).toEqual([{ content: { text: MINE }, revision: null }]);
    expect(saveState(language)).toBe(cv.saving);
    await release();
    await waitFor(() => expect(saveState(language)).toBe(cv.savedNow));
    const { revision } = account.recommendations[target.id].request;
    typeInto(messageField(language), THEIRS);
    await goTo("teacher", language);
    await isSaved(THEIRS);
    expect(requestPuts(target, "request")[1]).toEqual({ content: { text: THEIRS }, revision });
    typeInto(teacherField("name", language), "Prof. Synthetic");
    await settled();
    await waitFor(() => expect(requestPuts(target, "teacher")).toEqual([{ content: { ...EMPTY.teacher, name: "Prof. Synthetic" }, revision: null }]));
    expect(requestPuts(target, "facts")).toEqual([]);
  });

  it("is tried again after a failure, with the text kept", async () => {
    await openRequest(target, "request", language);
    cvAccount.failure = { status: 500 };
    typeInto(messageField(language), MINE);
    await settled();
    await findAlert(cv.failed);
    expect(alerts()).not.toContain("Synthetic detail");
    expect(messageField(language)).toHaveValue(MINE);
    cvAccount.failure = null;
    fireEvent.click(button(cv.tryAgain));
    await isSaved();
    await waitFor(() => expect(alerts()).toBe(""));
  });

  it.each([[401, "expired"], [403, "ended"]] as const)("says why after an answer %i, and keeps the text", async (status, name) => {
    await openRequest(target, "request", language);
    cvAccount.failure = { status };
    typeInto(messageField(language), MINE);
    await settled();
    await findAlert(cv[name]);
    expect(everything()).toContain(MINE);
  });

  it("stops when the application was deleted in another tab, and leaves the text to be copied", async () => {
    await openRequest(target, "facts", language);
    server.failures[`PUT ${requestApi(target, "facts")}`] = { status: 404 };
    account.applications = [];
    typeInto(factField("work", language), MINE);
    await settled();
    await findAlert(LETTER_TEXT[language].gone);
    expect(everything()).toContain(MINE);
    await seconds(65);
    expect(requestPuts(target, "facts"), "it is not sent again").toHaveLength(1);
  });

  it.each(["keepMine", "useOther"] as const)("asks which version to keep after another tab changed the part: %s", async (choice) => {
    const other = addTarget("Synthetic history", "Invented College");
    await openRequest(target, "request", language);
    savedRequest(target, "request", { text: THEIRS });
    typeInto(messageField(language), MINE);
    await settled();
    await findAlert(cv.conflict);
    expect(pageText()).toContain(THEIRS);
    expect(messageField(language)).toHaveValue(MINE);
    expect(savedOf(target, "request")?.text).toBe(THEIRS);
    // It also says so, and for which application, while another request is open.
    fireEvent.click(backToRequests(language)[0]);
    await chooseRequest(other, language);
    const box = textOf(page().getByRole("button", { name: cv[choice] }).closest("section")!);
    expect(box).toContain(say(LETTER_TEXT[language].for, { program: target.program_name, university: target.university_name }));
    expect(box).toContain(REQUEST_TEXT[language].parts.request);
    await press(cv[choice]);
    await isSaved(choice === "keepMine" ? MINE : THEIRS);
    fireEvent.click(backToRequests(language)[0]);
    await chooseRequest(target, language);
    await goTo("request", language);
    expect(messageField(language)).toHaveValue(choice === "keepMine" ? MINE : THEIRS);
  });
});

it("finds everything again after a reload", async () => {
  await openRequest(target, "facts");
  typeInto(factField("needed_by"), "1 March");
  await settled();
  await waitFor(() => expect(savedOf(target, "facts")).toEqual({ ...EMPTY.facts, needed_by: "1 March" }));
  cleanup();
  await openRequest(target, "facts");
  expect(factField("needed_by")).toHaveValue("1 March");
});

it("puts nothing that was written into addresses, the history, storage, the title or the console", async () => {
  const logged = watchConsole();
  savedRequest(target, "teacher", { name: "Private teacher", know: "Private help" });
  savedRequest(target, "facts", { work: "Private work" });
  await openRequest(target, "request");
  cvAccount.failure = { status: 500 };
  typeInto(messageField(), MINE);
  await settled();
  await findAlert(CV_TEXT.en.failed);
  cvAccount.failure = null;
  await goTo("preview");
  fireEvent.click(backToRequests()[0]);
  await isSaved();
  const outside = [...stored, ...visited, ...server.sent.map(({ url }) => url), ...server.fetched, document.title, ...logged()];
  expect(outside.filter((each) => /Private/.test(each!))).toEqual([]);
  expect([window.location.pathname, window.location.search, window.location.hash]).toEqual([RECOMMENDATIONS, "", ""]);
});

describe("signing out", () => {
  const logOut = async (copy: Awaited<ReturnType<typeof openRequest>>, answer: "yes" | "no" = "yes") => {
    await visit("/account");
    const found = await screen.findByRole("button", { name: copy.account.logOut });
    return answering(answer, () => fireEvent.click(found));
  };

  it("forgets the request, and the next student sees only their own", async () => {
    const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
    savedRequest(target, "teacher", { name: "Private teacher" });
    const copy = await openRequest(target, "request");
    typeInto(messageField(), MINE);
    await settled();
    await isSaved();
    expect(await logOut(copy)).toBe("");
    await waitFor(() => expect(localStorage.getItem("access_token")).toBeNull());
    expect(everything()).not.toContain("Private");

    account.applications = [];
    account.recommendations = {};
    const theirs = addTarget("Synthetic botany", "Invented College");
    server.replies["/api/auth/login"] = { access_token: accessToken(OTHER.id), refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
    await visit("/login");
    await authenticate(copy, "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
    await visit(RECOMMENDATIONS);
    await chooseRequest(theirs);
    await goTo("request");
    await seconds(35);
    expect(everything()).not.toContain("Private");
    expect(account.recommendations).toEqual({});
  });

  it("asks first when something is not saved", async () => {
    const copy = await openRequest(target, "request");
    cvAccount.failure = { status: 500 };
    typeInto(messageField(), MINE);
    await settled();
    await findAlert(CV_TEXT.en.failed);
    expect(await logOut(copy, "no")).toContain(CV_TEXT.en.askSignOut);
    expect(localStorage.getItem("access_token")).not.toBeNull();
  });
});

it("moves the focus to the heading when a request is opened from the list, and on the way back", async () => {
  await openRequests();
  await chooseRequest(target);
  await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
  await act(async () => void fireEvent.click(backToRequests()[0]));
  await waitFor(() => expect(backToRequests()).toEqual([]));
  await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
});
