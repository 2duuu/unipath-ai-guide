/**
 * "Your letter": the AI writes every blank section from the student's answers, and the student makes it their own
 * (docs/decisions/0041-the-whole-letter-from-the-answers.md). Everything is real except HTTP and the clock, so no AI is ever called. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, account, clock, hold, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { server, signOut, textOf, visit } from "@/test/quizResults";
import { CV_TEXT, alerts, answering, button, canPress, cvAccount, everything, findAlert, heading, main, page, queryButton, screenOf, seconds, signedIn } from "@/test/training";
import {
  LETTER_TEXT, SECTIONS, addProgram, answered, backToLetters, expectStep, goTo, inOrder, interviewerOf, letterApi, letterPuts, openLetter, press, questionOf, savedLetter,
  savedPartOf, textField, topicsOf, type Interviewed, type LetterApplication, type Section,
} from "@/test/letters";

vi.setConfig({ testTimeout: 30_000 });
const MINE = "My own words.";
const answerTo = (which: Section) => `An answer for ${which}`;
const paragraphOf = (which: Section) => `The paragraph for ${which}.`;
let letter: LetterApplication;
let ai: ReturnType<typeof interviewerOf>;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  screenOf(1280);
  letter = addProgram("Synthetic robotics", "Example Academy");
  ai = interviewerOf(letter);
  cvAccount.rephrase = true;
});
afterEach(resetClock);

/** The student answered one question in each of these. */
const answer = (...which: readonly Section[]) => which.forEach((each) => savedLetter(letter, each, { answers: answered(each, answerTo(each)) }));
/** The AI writes the paragraph of the section that it is asked for, but these answers instead. */
function writes(instead: Partial<Record<Section, Interviewed>> = {}) {
  server.replies[`POST ${letterApi(letter, "interview")}`] = () => {
    const { section } = ai.asked().at(-1) as { section: Section };
    return { question: null, about: null, paragraph: null, fallback_reason: null, ...(instead[section] ?? { paragraph: paragraphOf(section) }) };
  };
}
const askedFor = () => ai.asked().map(({ section }) => section);
const saved = (which: Section) => savedPartOf(letter, which);
const isWritten = (which: Section) => waitFor(() => expect(saved(which)).toMatchObject({ text: paragraphOf(which), draft: paragraphOf(which) }));
const nameOf = (which: Section, language: Language = "en") => LETTER_TEXT[language].parts[which];
const fieldOf = (which: Section, language: Language = "en") => page().getByRole<HTMLTextAreaElement>("textbox", { name: nameOf(which, language) });
const announced = () => [...main().querySelectorAll("[role=status], [aria-live=polite]")].map(textOf).join(" ");
const writing = (which: Section, n: number, total: number, language: Language = "en") =>
  say(LETTER_TEXT[language].whole.writing, { section: nameOf(which, language), n, total });
/** The sections with a button that opens them, without the steps. */
const toAnswer = (language: Language) => SECTIONS.filter((which) =>
  page().queryAllByRole("button", { name: nameOf(which, language) }).some((each) => !each.closest("nav")));

describe.each(LANGUAGES)("the whole letter in %s", (language) => {
  const text = LETTER_TEXT[language], { whole } = text, ai_ = CV_TEXT[language].rephrase;

  it("asks for the answers of every section first", async () => {
    savedLetter(letter, "opening", { text: MINE });
    answer("field");
    savedLetter(letter, "experiences", { answers: answered("experiences", "", "", "", "") });
    savedLetter(letter, "program", { answers: answered("program", "", "") });
    await openLetter(letter, "letter", language);
    for (const shown of [whole.first, whole.toAnswer]) expect(pageText()).toContain(shown);
    expect(toAnswer(language)).toEqual(["program", "next"]);
    expect(queryButton(whole.write)).toBeNull();
    expect(pageText()).not.toContain(whole.notice);
    await press(page().getAllByRole("button", { name: nameOf("program", language) }).find((each) => !each.closest("nav"))!);
    expectStep("program", language);
    expect(heading(2, nameOf("program", language))[0]).toHaveFocus();
    expect(ai.asked()).toEqual([]);
  });

  it("is written in one go, in its order, only where there is no text and an answer", async () => {
    const other = language === "en" ? "ro" : "en";
    savedLetter(letter, "details", { language: other, name: "Private name" });
    savedLetter(letter, "opening", { text: MINE, answers: answered("opening", "Private answer") });
    savedLetter(letter, "experiences", { answers: answered("experiences", "", "", "", "") });
    savedLetter(letter, "program", { text: " \n ", answers: answered("program", answerTo("program")) });
    answer("field", "next");
    const answersOf = (which: Section) => saved(which)!.answers;
    const expected = (["field", "program", "next"] as const).map((section) => ({ section, language: other, ask_in: language, answers: answersOf(section), write: true }));
    await openLetter(letter, "letter", language);
    for (const before of [whole.notice, text.rules]) {
      expect(page().getByText(before).compareDocumentPosition(button(whole.write)) & Node.DOCUMENT_POSITION_FOLLOWING, before).toBeTruthy();
    }
    expect(pageText()).not.toContain(whole.first);
    expect(ai.asked()).toEqual([]);

    const first = ai.holds({ paragraph: paragraphOf("field") });
    await press(whole.write);
    expect(announced()).toContain(writing("field", 1, 3, language));
    expect(canPress(whole.write), "not twice").toBe(false);
    const second = ai.holds({ paragraph: paragraphOf("program") });
    await first();
    expect(fieldOf("field", language), "at once").toHaveValue(paragraphOf("field"));
    await isWritten("field");
    expect(announced()).toContain(writing("program", 2, 3, language));
    expect(askedFor(), "one after another").toEqual(["field", "program"]);
    writes();
    await second();
    await waitFor(() => expect(announced()).toContain(whole.ready));
    expect(ai.asked()).toEqual(expected);
    for (const which of ["field", "program", "next"] as const) await isWritten(which);
    expect(saved("field")?.answers, "the answers stay").toEqual(expected[0].answers);

    expect(heading(3).map(textOf).filter((name) => SECTIONS.some((which) => name === nameOf(which, language)))).toEqual(SECTIONS.map((which) => nameOf(which, language)));
    expect(heading(3, nameOf("field", language))[0]).toHaveFocus();
    expect(page().getAllByText(text.unchanged)).toHaveLength(3);
    expect(fieldOf("opening", language)).toHaveValue(MINE);
    expect(letterPuts(letter, "opening")).toEqual([]);
    expect(fieldOf("experiences", language)).toHaveValue("");
    expect(queryButton(whole.write), "there is nothing left to write from").toBeNull();
    expect(alerts()).toBe("");
  });

  it("says which parts are not written, and writes only those the next time", async () => {
    answer(...SECTIONS);
    await openLetter(letter, "letter", language);
    writes({ field: { fallback_reason: "invalid_output" }, program: { fallback_reason: "no_facts" } });
    await press(whole.write);
    await findAlert(say(whole.notWritten, { sections: `${nameOf("field", language)}, ${nameOf("program", language)}` }));
    expect(askedFor()).toEqual(SECTIONS);
    for (const which of ["opening", "experiences", "next"] as const) await isWritten(which);
    expect([saved("field")?.text, saved("program")?.text]).toEqual(["", ""]);
    expect(announced()).not.toContain(whole.ready);
    writes();
    await press(whole.write);
    expect(askedFor().slice(5)).toEqual(["field", "program"]);
    await waitFor(() => expect(announced()).toContain(whole.ready));
    expect(alerts()).toBe("");
  });

  it("without AI shows the answers under each blank part", async () => {
    cvAccount.rephrase = false;
    savedLetter(letter, "opening", { text: MINE, answers: answered("opening", answerTo("opening")) });
    savedLetter(letter, "field", { answers: answered("field", answerTo("field"), "", "Another answer") });
    answer("experiences");
    await openLetter(letter, "letter", language);
    const [part, noticed, tried] = topicsOf("field").map((about) => questionOf("en", "field", about));
    inOrder(pageText(), [
      whole.off, nameOf("opening", language), nameOf("field", language), part, answerTo("field"), tried, "Another answer",
      nameOf("experiences", language), answerTo("experiences"), nameOf("program", language), nameOf("next", language),
    ]);
    for (const absent of [noticed, answerTo("opening"), whole.first, whole.notice, text.rules]) expect(pageText()).not.toContain(absent);
    expect(queryButton(whole.write)).toBeNull();
    expect(ai.asked()).toEqual([]);
  });

  it.each([true, false])("can be written alone, with tips under every text, with AI: %s", async (hasAi) => {
    cvAccount.rephrase = hasAi;
    await openLetter(letter, "letter", language);
    expect(page().queryAllByText(text.own)).toEqual([]);
    fireEvent.change(fieldOf("field", language), { target: { value: "I like radios" } });
    fireEvent.change(fieldOf("next", language), { target: { value: MINE } });
    await waitFor(() => expect(page().getAllByText(text.own)).toHaveLength(2));
    expect(pageText()).toContain(text.ideas[0]);
    expect(page().getAllByText(text.words[3])).toHaveLength(2);
    await seconds(2.1);
    await waitFor(() => expect([saved("field"), saved("next")]).toEqual([{ answers: [], text: "I like radios", draft: null }, { answers: [], text: MINE, draft: null }]));
    await goTo("field", language);
    expect(textField(language), "the same text").toHaveValue("I like radios");
  });

  it("stops when the AI does, says why and keeps what was written", async () => {
    answer(...SECTIONS);
    await openLetter(letter, "letter", language);
    writes({ field: { fallback_reason: "budget_exceeded" } });
    await press(whole.write);
    await findAlert(ai_.failures.budget_exceeded);
    expect(askedFor()).toEqual(["opening", "field"]);
    await isWritten("opening");
    expect(announced()).not.toContain(whole.ready);
    expect(queryButton(whole.write)).toBeNull();
    cleanup();
    await openLetter(letter, "letter", language);
    expect(canPress(whole.write), "after the page was opened again").toBe(true);
  });
});

describe("the whole letter", () => {
  const { whole } = LETTER_TEXT.en, { failures } = CV_TEXT.en.rephrase;

  it.each([["disabled", false], ["provider_unavailable", true], ["a failed request", true]] as const)("stops after %s, and can be tried again: %s", async (reason, canTry) => {
    answer(...SECTIONS);
    await openLetter(letter, "letter");
    const isFailure = reason === "a failed request";
    const release = ai.holds({ paragraph: paragraphOf("opening") });
    await press(whole.write);
    if (isFailure) ai.fails({ status: 500 });
    else ai.says({ fallback_reason: reason });
    await release();
    await findAlert(failures[isFailure ? "provider_unavailable" : reason]);
    expect(askedFor()).toEqual(["opening", "field"]);
    await isWritten("opening");
    expect(canPress(whole.write)).toBe(canTry);
  });

  it.each(["opening", "field"] as const)("never replaces what the student types while the AI writes: %s", async (typed) => {
    answer(...SECTIONS);
    await openLetter(letter, "letter");
    const release = ai.holds({ paragraph: paragraphOf("opening") });
    await press(whole.write);
    act(() => fieldOf(typed).focus());
    fireEvent.change(fieldOf(typed), { target: { value: MINE } });
    writes();
    await release();
    for (const which of SECTIONS) if (which !== typed) await isWritten(which);
    expect(fieldOf(typed)).toHaveValue(MINE);
    expect(fieldOf(typed), "the focus stays where the student writes").toHaveFocus();
    await seconds(2.1);
    await waitFor(() => expect(saved(typed)).toMatchObject({ text: MINE, draft: null }));
  });

  it("goes on while the student opens another step", async () => {
    answer("opening", "field", "experiences", "program", "next");
    await openLetter(letter, "letter");
    const first = ai.holds({ paragraph: paragraphOf("opening") });
    await press(whole.write);
    await goTo("field");
    const second = ai.holds({ paragraph: paragraphOf("field") });
    await first();
    await goTo("letter");
    expect(canPress(whole.write), "it still writes").toBe(false);
    expect(announced()).toContain(writing("field", 2, 5));
    await goTo("details");
    writes();
    await second();
    for (const which of SECTIONS) await isWritten(which);
    expectStep("details");
    expect(askedFor()).toEqual(SECTIONS);
  });

  it.each([
    ["going to all letters", async () => void fireEvent.click(backToLetters()[0])],
    ["going to another page", () => visit("/account")],
    ["signing out", async () => act(async () => signOut())],
  ])("asks for nothing more and puts nothing in after %s", async (_, leave) => {
    answer(...SECTIONS);
    await openLetter(letter, "letter");
    const first = ai.holds({ paragraph: paragraphOf("opening") });
    await press(whole.write);
    const second = ai.holds({ paragraph: paragraphOf("field") });
    await first();
    await isWritten("opening");
    expect(askedFor()).toEqual(["opening", "field"]);
    await leave();
    await second();
    await seconds(5);
    expect(askedFor()).toEqual(["opening", "field"]);
    expect(saved("field")?.text).toBe("");
    expect(letterPuts(letter, "field")).toEqual([]);
    expect(everything()).not.toContain(paragraphOf("field"));
  });

  it("does not come back when a paragraph arrives while the letter is being deleted", async () => {
    answer(...SECTIONS);
    savedLetter(letter, "next", { text: MINE });
    await openLetter(letter, "letter");
    const arrive = ai.holds({ paragraph: paragraphOf("opening") });
    await press(whole.write);
    await goTo("preview");
    const finish = hold(`DELETE ${letterApi(letter)}`);
    await answering("yes", () => fireEvent.click(button(LETTER_TEXT.en.delete)));
    await arrive();
    await finish();
    await seconds(10);
    expect(account.letters[letter.id]).toBeUndefined();
  });

  it.each(["disabled", "budget_exceeded"])("keeps the keyboard on the page when the button goes away: %s", async (reason) => {
    answer(...SECTIONS);
    await openLetter(letter, "letter");
    ai.says({ fallback_reason: reason });
    await press(whole.write);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(queryButton(whole.write)).toBeNull();
    expect(document.activeElement).not.toBe(document.body);
  });

  it("is where a letter opens when every section has a text or an answer, and one has no text", async () => {
    answer("opening", "experiences", "program", "next");
    savedLetter(letter, "field", { text: MINE });
    await openLetter(letter);
    expectStep("letter");
    cleanup();
    savedLetter(letter, "program", { answers: answered("program", "", "", "", "") });
    await openLetter(letter);
    expectStep("opening");
  });
});
