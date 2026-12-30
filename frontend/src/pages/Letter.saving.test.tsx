/**
 * How a letter is saved, what happens when it cannot be, and what is forgotten at sign-out (docs/decisions/0033-motivation-letter.md, "The page" and
 * "Privacy"). The rules are those of the CV, so its whole matrix is in Training.saving.test.tsx. Everything is real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { HOME_ZONE, account, clock, hold, links, pageText, resetClock } from "@/test/applications";
import { authenticate, server, signOut, stored, textOf, visit, visited } from "@/test/quizResults";
import { say } from "@/test/documents";
import { accessToken } from "@/test/tokens";
import {
  CV_TEXT, alerts, answering, button, cvAccount, everything, findAlert, page, saveState, seconds, signedIn,
} from "@/test/training";
import {
  LETTERS, LETTER_TEXT, addHistory, addProgram, answered, backToLetters, chooseLetter, goTo, interviewerOf, letterApi, letterPuts, openLetter, openLetters, press, questionOf, savedLetter,
  savedPartOf, section, textField, typeText, watchConsole, type LetterApplication,
} from "@/test/letters";

vi.setConfig({ testTimeout: 30_000 });
const MINE = "Private synthetic beginning", THEIRS = "Written on another device";
let letter: LetterApplication;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  letter = addProgram("Synthetic robotics", "Example Academy");
});
afterEach(resetClock);
const settled = () => seconds(2.1);
const isSaved = (text = MINE) => waitFor(() => expect(savedPartOf(letter, "opening")?.text).toBe(text));

describe.each(LANGUAGES)("saving in %s", (language) => {
  const cv = CV_TEXT[language], text = LETTER_TEXT[language];

  it("happens by itself, part by part, with the known revision", async () => {
    await openLetter(letter, "opening", language);
    const release = hold(`PUT ${letterApi(letter, "opening")}`);
    typeText(MINE, language);
    await settled();
    expect(letterPuts(letter, "opening")).toEqual([{ content: section({ text: MINE }), revision: null }]);
    expect(saveState(language)).toBe(cv.saving);
    await release();
    await waitFor(() => expect(saveState(language)).toBe(cv.savedNow));
    const { revision } = account.letters[letter.id].opening;
    typeText(THEIRS, language);
    await goTo("field", language);
    await isSaved(THEIRS);
    expect(letterPuts(letter, "opening")[1]).toEqual({ content: section({ text: THEIRS }), revision });
    expect(letterPuts(letter, "field")).toEqual([]);
  });

  it("is tried again after a failure, with the text kept", async () => {
    await openLetter(letter, "opening", language);
    cvAccount.failure = { status: 500 };
    typeText(MINE, language);
    await settled();
    await findAlert(cv.failed);
    expect(alerts()).not.toContain("Synthetic detail");
    expect(textField(language)).toHaveValue(MINE);
    cvAccount.failure = null;
    fireEvent.click(button(cv.tryAgain));
    await isSaved();
    await waitFor(() => expect(alerts()).toBe(""));
  });

  it.each([[401, "expired"], [403, "ended"]] as const)("says why after an answer %i, and keeps the text", async (status, name) => {
    await openLetter(letter, "opening", language);
    cvAccount.failure = { status };
    typeText(MINE, language);
    await settled();
    await findAlert(cv[name]);
    expect(everything()).toContain(MINE);
  });

  it("stops when the application was deleted in another tab, and leaves the text to be copied", async () => {
    await openLetter(letter, "opening", language);
    server.failures[`PUT ${letterApi(letter, "opening")}`] = { status: 404 };
    account.applications = [];
    typeText(MINE, language);
    await settled();
    await findAlert(text.gone);
    expect(everything()).toContain(MINE);
    const sent = letterPuts(letter, "opening").length;
    await seconds(65);
    expect(letterPuts(letter, "opening"), "it is not sent again").toHaveLength(sent);
  });

  it.each(["keepMine", "useOther"] as const)("asks which version to keep after another tab changed the section: %s", async (choice) => {
    await openLetter(letter, "opening", language);
    savedLetter(letter, "opening", { text: THEIRS });
    typeText(MINE, language);
    await settled();
    await findAlert(cv.conflict);
    expect(pageText()).toContain(THEIRS);
    expect(textField(language)).toHaveValue(MINE);
    expect(savedPartOf(letter, "opening")?.text).toBe(THEIRS);
    await press(cv[choice]);
    await isSaved(choice === "keepMine" ? MINE : THEIRS);
    await waitFor(() => expect(textField(language)).toHaveValue(choice === "keepMine" ? MINE : THEIRS));
    expect(document.activeElement?.tagName, "the keyboard goes on at a heading").toMatch(/^H[1-6]$/);
  });
});

it("still says that the application was deleted when the student comes back to the tab", async () => {
  savedLetter(letter, "opening", { text: "Saved before" });
  await openLetter(letter, "opening");
  server.failures[`PUT ${letterApi(letter, "opening")}`] = { status: 404 };
  account.applications = [];
  account.letters = {};
  typeText(MINE);
  await settled();
  await findAlert(LETTER_TEXT.en.gone);
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
  await settled();
  expect(alerts()).toContain(LETTER_TEXT.en.gone);
  expect(alerts(), "there is no other version to choose").not.toContain(CV_TEXT.en.conflict);
  expect(everything()).toContain(MINE);
  expect(letterPuts(letter, "opening")).toHaveLength(1);
});

it("finds everything again after a reload", async () => {
  await openLetter(letter, "opening");
  typeText(MINE);
  await settled();
  await isSaved();
  cleanup();
  await openLetter(letter, "opening");
  expect(textField()).toHaveValue(MINE);
});

it("loses nothing on the way to the other letters and back", async () => {
  const other = addProgram("Synthetic history", "Invented College");
  await openLetter(letter, "opening");
  typeText(MINE);
  fireEvent.click(backToLetters()[0]);
  await isSaved();
  await chooseLetter(other);
  fireEvent.click(backToLetters()[0]);
  await chooseLetter(letter);
  await goTo("opening");
  expect(textField()).toHaveValue(MINE);
});

it("keeps an answer that was typed but not sent, on the way to the other letters and back", async () => {
  const other = addProgram("Synthetic history", "Invented College");
  await openLetter(letter);
  fireEvent.change(page().getByRole("textbox", { name: questionOf("en", "opening", "moment") }), { target: { value: "Private answer" } });
  fireEvent.click(backToLetters()[0]);
  await chooseLetter(other);
  expect(everything(), "each letter has its own").not.toContain("Private answer");
  fireEvent.click(backToLetters()[0]);
  await chooseLetter(letter);
  expect(everything(), "in its field or in the list").toContain("Private answer");
});

it("says for which letter two versions wait, also while another letter is open", async () => {
  const other = addProgram("Synthetic history", "Invented College");
  await openLetter(letter, "opening");
  savedLetter(letter, "opening", { text: THEIRS });
  typeText(MINE);
  await settled();
  await findAlert(CV_TEXT.en.conflict);
  fireEvent.click(backToLetters()[0]);
  await chooseLetter(other);
  const box = page().getByRole("button", { name: CV_TEXT.en.keepMine }).closest("section")!;
  expect(textOf(box)).toContain(say(LETTER_TEXT.en.for, { program: letter.program_name, university: letter.university_name }));
  expect(textOf(box)).not.toContain(other.program_name);
  await press(CV_TEXT.en.keepMine);
  await isSaved();
});

describe("an answer that was opened and changed, but not saved", () => {
  const OLD = "The old answer", NEW = "Private new answer";
  const first = questionOf("en", "opening", "moment");
  const savedAnswers = () => savedPartOf(letter, "opening")?.answers.map(({ answer }) => answer);
  const change = async () => {
    await press(say(LETTER_TEXT.en.change, { question: first }));
    fireEvent.change(page().getByRole("textbox", { name: first }), { target: { value: NEW } });
  };
  beforeEach(async () => {
    savedLetter(letter, "opening", { text: THEIRS, answers: answered("opening", OLD) });
    await openLetter(letter, "opening");
    await change();
  });

  it.each([["another step", () => goTo("field")], ["all letters", async () => void fireEvent.click(backToLetters()[0])]])("is saved on the way to %s", async (_, leave) => {
    await leave();
    await waitFor(() => expect(savedAnswers()).toEqual([NEW]));
    expect(savedPartOf(letter, "opening")?.text, "the text stays").toBe(THEIRS);
  });

  it("is not saved after \"Cancel\"", async () => {
    await press(LETTER_TEXT.en.cancel);
    await goTo("field");
    await settled();
    expect(savedAnswers()).toEqual([OLD]);
    expect(letterPuts(letter, "opening")).toEqual([]);
  });

  it("is forgotten by a sign-out on the same page", async () => {
    await act(async () => signOut());
    await waitFor(() => expect(localStorage.getItem("access_token")).toBeNull());
    await settled();
    expect(everything()).not.toContain(NEW);
    expect(savedAnswers()).toEqual([OLD]);
    expect(letterPuts(letter, "opening")).toEqual([]);
  });

  it("does not come back after the questions were started again", async () => {
    await answering("yes", () => fireEvent.click(button(LETTER_TEXT.en.again)));
    fireEvent.change(page().getByRole("textbox", { name: first }), { target: { value: "A fresh answer" } });
    await press(CV_TEXT.en.rephrase.continue);
    await goTo("field");
    await waitFor(() => expect(savedAnswers()).toEqual(["A fresh answer"]));
  });
});

it("asks the next question with an empty field after the student pressed the step that is already open", async () => {
  const [first, second] = ["moment", "interest"].map((about) => questionOf("en", "opening", about));
  await openLetter(letter);
  fireEvent.change(page().getByRole("textbox", { name: first }), { target: { value: "Private answer" } });
  await goTo("opening");
  const next = page().queryByRole("textbox", { name: second });
  if (next) expect(next).toHaveValue("");
  await goTo("field");
  await waitFor(() => expect(savedPartOf(letter, "opening")?.answers.map(({ about, answer }) => [about, answer])).toEqual([["moment", "Private answer"]]));
});

it("puts nothing that was written into addresses, the history, storage, the title or the console", async () => {
  const logged = watchConsole();
  savedLetter(letter, "field", { answers: answered("field", "Private answer") });
  addHistory(letter, { section: "field", kind: "ai_draft", text: "Private draft" });
  cvAccount.rephrase = { services: ["Synthetic Cloud"] };
  interviewerOf(letter).says({ question: "Private question?", about: "noticed" });
  await openLetter(letter, "field");
  await press(LETTER_TEXT.en.goOn);
  await goTo("opening");
  cvAccount.failure = { status: 500 };
  typeText(MINE);
  await settled();
  await findAlert(CV_TEXT.en.failed);
  cvAccount.failure = null;
  await goTo("preview");
  fireEvent.click(backToLetters()[0]);
  await isSaved();
  const outside = [...stored, ...visited, ...server.sent.map(({ url }) => url), ...server.fetched, document.title, ...logged()];
  expect(outside.filter((each) => /Private/.test(each!))).toEqual([]);
  expect([window.location.pathname, window.location.search, window.location.hash]).toEqual([LETTERS, "", ""]);
});

describe("signing out", () => {
  const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
  const logOut = async (copy: Awaited<ReturnType<typeof openLetter>>, answer: "yes" | "no" = "yes") => {
    await visit("/account");
    const found = await screen.findByRole("button", { name: copy.account.logOut });
    return answering(answer, () => fireEvent.click(found));
  };

  it("forgets the letter, and the next student sees only their own", async () => {
    savedLetter(letter, "field", { text: "Private field", answers: answered("field", "Private answer") });
    const copy = await openLetter(letter, "opening");
    typeText(MINE);
    await settled();
    await isSaved();
    expect(await logOut(copy)).toBe("");
    await waitFor(() => expect(localStorage.getItem("access_token")).toBeNull());
    expect(everything()).not.toContain("Private");

    account.applications = [];
    account.letters = {};
    const theirs = addProgram("Synthetic botany", "Example Academy");
    server.replies["/api/auth/login"] = { access_token: accessToken(OTHER.id), refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
    await visit("/login");
    await authenticate(copy, "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
    await visit(LETTERS);
    await chooseLetter(theirs);
    await goTo("opening");
    await seconds(35);
    expect(everything()).not.toContain("Private");
    expect(account.letters).toEqual({});
  });

  it("forgets an answer that was typed but not sent, and sends nothing after it", async () => {
    const copy = await openLetter(letter);
    fireEvent.change(page().getByRole("textbox", { name: questionOf("en", "opening", "moment") }), { target: { value: "Private answer" } });
    await logOut(copy);
    await waitFor(() => expect(localStorage.getItem("access_token")).toBeNull());
    expect(everything()).not.toContain("Private answer");
    const sent = letterPuts(letter, "opening").length;
    account.letters = {};
    server.replies["/api/auth/login"] = { access_token: accessToken(OTHER.id), refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
    await visit("/login");
    await authenticate(copy, "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
    await visit(LETTERS);
    await chooseLetter(letter);
    await seconds(35);
    expect(everything()).not.toContain("Private answer");
    expect(letterPuts(letter, "opening")).toHaveLength(sent);
    expect(account.letters).toEqual({});
  });

  it("asks first when something is not saved", async () => {
    const copy = await openLetter(letter, "opening");
    cvAccount.failure = { status: 500 };
    typeText(MINE);
    await settled();
    await findAlert(CV_TEXT.en.failed);
    expect(await logOut(copy, "no")).toContain(CV_TEXT.en.askSignOut);
    expect(localStorage.getItem("access_token")).not.toBeNull();
  });
});

it("moves the focus to the heading when a letter is opened from the list, and on the way back", async () => {
  await openLetters();
  await chooseLetter(letter);
  await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
  fireEvent.click(backToLetters()[0]);
  await waitFor(() => expect(links(LETTERS)).toHaveLength(1));
  await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
});
