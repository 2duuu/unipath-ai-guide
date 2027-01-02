/**
 * One section of a motivation letter: "Your answers" with and without AI, and "Your text" with the draft and the tips
 * (docs/decisions/0033-motivation-letter.md, "The page", and "In a section" in 0041-the-whole-letter-from-the-answers.md). Everything is real except HTTP and the clock, so no AI is ever called. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { textOf } from "@/test/quizResults";
import { CV_TEXT, answering, button, canPress, cvAccount, main, page, queryButton, screenOf, seconds, signedIn } from "@/test/training";
import {
  LETTER_TEXT, SECTIONS, addProgram, answered, choose, goTo, inOrder, interviewerOf, letterPuts, openLetter, press, questionOf, savedLetter, savedPartOf, textField, topicsOf, typeText,
  type LetterApplication,
} from "@/test/letters";

vi.setConfig({ testTimeout: 30_000 });
const QUESTION = "Which radio did you repair?", ANSWER = "The one of my neighbour", MORE = "I found the broken part";
const DRAFT = "I repaired the radio of my neighbour. I found the broken part.";
const OTHER_DRAFT = "One broken part can stop a whole radio.";
const MINE = "My own beginning.";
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

const cv = (language: Language) => CV_TEXT[language].rephrase;
const answerField = (question: string) => page().queryByRole<HTMLTextAreaElement>("textbox", { name: question });
const write = (question: string, words: string) => fireEvent.change(answerField(question)!, { target: { value: words } });
async function reply(question: string, words: string, language: Language = "en") {
  write(question, words);
  await press(cv(language).continue);
}
const settled = () => seconds(2.1);
const saved = () => savedPartOf(letter, "opening");
const progress = (n: number, language: Language = "en") => say(cv(language).interview.progress, { n });
/** Opens the section with four answers and gets the draft. */
async function getDraft(language: Language = "en", paragraph = DRAFT) {
  savedLetter(letter, "opening", { ...saved(), answers: answered("opening", ANSWER, MORE, "I joined a club", "I look for causes") });
  await openLetter(letter, "opening", language);
  ai.says({ paragraph });
  await press(LETTER_TEXT[language].writeFrom);
}

describe.each(LANGUAGES)("the questions in %s", (language) => {
  const text = LETTER_TEXT[language], own = cv(language);
  const first = questionOf(language, "opening", "moment"), second = questionOf(language, "opening", "interest");

  it("without AI are the site's own, one at a time, and lead to the student's own words", async () => {
    cvAccount.rephrase = false;
    await openLetter(letter, "opening", language);
    const topics = topicsOf("opening");
    for (const [index, about] of topics.entries()) {
      const question = questionOf(language, "opening", about);
      expect(answerField(question), question).toHaveValue("");
      expect(pageText()).toContain(progress(index + 1, language));
      for (const later of topics.slice(index + 1)) expect(answerField(questionOf(language, "opening", later))).toBeNull();
      if (about === "done") await press(own.skip);
      else await reply(question, `Answer ${index}`, language);
    }
    await waitFor(() => expect(pageText()).toContain(text.ownWords));
    inOrder(pageText(), [text.writingOff, text.ownWords]);
    expect(pageText()).not.toContain(text.sectionDone);
    await settled();
    expect(saved()).toEqual({
      text: "", draft: null, answers: topics.map((about, index) => ({ about, question: questionOf(language, "opening", about), answer: about === "done" ? "" : `Answer ${index}` })),
    });
    expect(textField(language)).toHaveValue("");
    expect(pageText()).not.toContain(questionOf(language, "opening", "done"));
    expect(pageText()).not.toMatch(/\bAI\b/);
    expect(ai.asked()).toEqual([]);
  });

  it("with AI start after what is sent and the note about rules, and \"Write it now\" gives a draft that is not put in by itself", async () => {
    await openLetter(letter, "opening", language);
    const start = button(own.interview.start);
    for (const before of [text.notice, text.rules]) {
      expect(page().getByText(before).compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING, before).toBeTruthy();
    }
    expect(pageText()).toContain(text.hint);
    expect(answerField(first)).toBeNull();
    expect(ai.asked()).toEqual([]);

    ai.says({ question: QUESTION, about: "moment" }, { question: null, about: "interest" }, { paragraph: DRAFT });
    await press(start);
    expect(ai.asked()).toEqual([{ section: "opening", language: "en", ask_in: language, answers: [], write: false }]);
    expect(queryButton(own.interview.write), "nothing to write from yet").toBeNull();
    await reply(QUESTION, ANSWER, language);
    const answers = [{ about: "moment", question: QUESTION, answer: ANSWER }];
    expect(ai.asked()[1]).toMatchObject({ answers, write: false });
    await waitFor(() => expect(saved()?.answers).toEqual(answers));
    expect(answerField(second), "the site's own question").toHaveValue("");
    write(second, MORE);
    await press(own.interview.write);
    expect(ai.asked()[2]).toMatchObject({ answers: [...answers, { about: "interest", question: second, answer: MORE }], write: true });

    for (const shown of [text.draft, DRAFT, text.draftNote]) expect(pageText()).toContain(shown);
    expect(canPress(own.again)).toBe(true);
    expect(textField(language)).toHaveValue("");
    await settled();
    expect(saved()).toMatchObject({ text: "", draft: null });
    await press(text.use);
    expect(textField(language)).toHaveValue(DRAFT);
    await waitFor(() => expect(saved()).toMatchObject({ text: DRAFT, draft: DRAFT }));
    expect(pageText()).toContain(text.unchanged);
  });

  it("with AI lead on to the next section after the fourth, without a paragraph or a request", async () => {
    savedLetter(letter, "opening", { answers: answered("opening", ANSWER, MORE, "") });
    await openLetter(letter, "opening", language);
    ai.says({ question: QUESTION, about: "remember" }, { paragraph: DRAFT });
    await press(text.goOn);
    await reply(QUESTION, "I look for causes", language);
    expect(pageText()).toContain(text.sectionDone);
    expect(ai.asked()).toHaveLength(1);
    expect(pageText()).not.toContain(DRAFT);
    await press(text.writeFrom);
    expect(ai.asked()).toHaveLength(2);
    expect(ai.asked()[1]).toMatchObject({ section: "opening", write: true, answers: [{ answer: ANSWER }, { answer: MORE }, { answer: "" }, { answer: "I look for causes" }] });
    for (const shown of [text.draft, DRAFT]) expect(pageText()).toContain(shown);
    expect(textField(language)).toHaveValue("");
  });

  it("with AI lead on too when it has nothing left to ask", async () => {
    await openLetter(letter, "opening", language);
    ai.says({ question: QUESTION, about: "moment" }, {});
    await press(own.interview.start);
    await reply(QUESTION, ANSWER, language);
    expect(pageText()).toContain(text.sectionDone);
    const told = [...main().querySelectorAll("[role=status], [aria-live=polite]"), document.activeElement!].map(textOf).join(" ");
    expect(told, "announced, or where the focus goes").toContain(text.sectionDone);
    expect(canPress(text.writeFrom)).toBe(true);
    expect(ai.asked().map(({ write: isWriting }) => isWriting)).toEqual([false, false]);
    expect(saved()).toMatchObject({ text: "", draft: null, answers: [{ answer: ANSWER }] });
  });

  it.each(["budget_exceeded", "disabled", "invalid_output", "provider_unavailable"] as const)("say when there is no answer, and keep the student's: %s", async (reason) => {
    savedLetter(letter, "opening", { text: MINE, answers: answered("opening", ANSWER) });
    await openLetter(letter, "opening", language);
    ai.says({ fallback_reason: reason });
    await press(text.goOn);
    await waitFor(() => expect(pageText()).toContain(own.failures[reason]));
    expect(pageText()).toContain(ANSWER);
    expect(textField(language)).toHaveValue(MINE);
    expect(saved()?.answers).toHaveLength(1);
  });

  it("are listed with their answers, which can be changed without changing the text", async () => {
    savedLetter(letter, "opening", { text: MINE, answers: answered("opening", ANSWER, "", MORE) });
    await openLetter(letter, "opening", language);
    const [asked, skipped, last] = ["moment", "interest", "done"].map((about) => questionOf("en", "opening", about));
    for (const shown of [asked, ANSWER, last, MORE]) expect(pageText()).toContain(shown);
    expect(pageText(), "it was skipped").not.toContain(skipped);
    await press(say(text.change, { question: asked }));
    const input = page().getAllByRole<HTMLTextAreaElement>("textbox").find(({ value }) => value === ANSWER)!;
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "Something else" } });
    await press(text.cancel);
    expect(pageText()).toContain(ANSWER);
    await press(say(text.change, { question: asked }));
    fireEvent.change(page().getAllByRole<HTMLTextAreaElement>("textbox").find(({ value }) => value === ANSWER)!, { target: { value: "Two radios" } });
    await press(text.save);
    await waitFor(() => expect(saved()?.answers.map(({ answer }) => answer)).toEqual(["Two radios", "", MORE]));
    expect(saved()?.text).toBe(MINE);
    expect(textField(language)).toHaveValue(MINE);
  });

  it("start again after asking, without touching the text", async () => {
    savedLetter(letter, "opening", { text: MINE, answers: answered("opening", ANSWER) });
    await openLetter(letter, "opening", language);
    expect(await answering("no", () => fireEvent.click(button(text.again)))).toContain(text.askAgain);
    expect(pageText()).toContain(ANSWER);
    await answering("yes", () => fireEvent.click(button(text.again)));
    await waitFor(() => expect(saved()).toEqual({ text: MINE, draft: null, answers: [] }));
    expect(pageText()).not.toContain(ANSWER);
    expect(canPress(own.interview.start)).toBe(true);
  });

  it("make a paragraph the student's own, one idea at a time", async () => {
    await getDraft(language);
    expect(page().queryByText(text.own)).toBeNull();
    await press(text.use);
    expect(page().getByText(text.own)).toBeInTheDocument();
    const shown = () => text.ideas.filter((idea) => pageText().includes(idea));
    const seen = new Set<string>();
    for (let turn = 0; turn < 3; turn++) {
      expect(shown()).toHaveLength(1);
      seen.add(shown()[0]);
      if (turn < 2) await press(text.another);
    }
    expect([...seen]).toEqual(text.ideas);
    typeText(`${DRAFT} It was red.`, language);
    await waitFor(() => expect(pageText()).toContain(text.changed));
    expect(pageText()).not.toContain(text.unchanged);
    typeText(" ", language);
    expect(page().queryByText(text.own)).toBeNull();
  });
});

describe("the answers", () => {
  const text = LETTER_TEXT.en, own = cv("en");

  it.each(SECTIONS)("have the site's own questions in %s", async (which) => {
    cvAccount.rephrase = false;
    await openLetter(letter, which);
    expect(answerField(questionOf("en", which, topicsOf(which)[0]))).not.toBeNull();
  });

  it("are asked in the language of the page for a letter in the other", async () => {
    await openLetter(letter, "opening");
    choose(text.languageOf, text.languages.ro);
    ai.says({ question: null, about: "moment" });
    await press(own.interview.start);
    expect(ai.asked()).toMatchObject([{ language: "ro", ask_in: "en" }]);
    expect(answerField(questionOf("en", "opening", "moment"))).not.toBeNull();
  });

  it("go on where the student stopped, after a reload", async () => {
    savedLetter(letter, "opening", { answers: answered("opening", ANSWER) });
    await openLetter(letter, "opening");
    ai.says({ question: QUESTION, about: "done" });
    await press(text.goOn);
    expect(ai.asked()).toMatchObject([{ answers: answered("opening", ANSWER), write: false }]);
    expect(answerField(QUESTION)).toHaveValue("");
    expect(pageText()).toContain(progress(2));

    cleanup();
    cvAccount.rephrase = false;
    await openLetter(letter, "opening");
    const next = questionOf("en", "opening", "interest");
    if (!answerField(next)) await press(text.goOn);
    expect(answerField(next)).toHaveValue("");
  });

  it("are never lost when the request fails, which can be sent again", async () => {
    await openLetter(letter, "opening");
    ai.says({ question: QUESTION, about: "moment" });
    await press(own.interview.start);
    ai.fails({ status: 500 });
    await reply(QUESTION, ANSWER);
    await waitFor(() => expect(pageText()).toContain(own.failures.provider_unavailable));
    expect(pageText()).toContain(ANSWER);
    await waitFor(() => expect(saved()?.answers).toHaveLength(1));
    ai.says({ question: null, about: "interest" });
    await press(own.again);
    expect(ai.asked().at(-1)).toMatchObject({ answers: [{ answer: ANSWER }] });
    expect(answerField(questionOf("en", "opening", "interest"))).not.toBeNull();
  });

  it("can all be skipped, and then there is nothing to write from", async () => {
    await openLetter(letter, "opening");
    ai.says(...topicsOf("opening").map((about) => ({ question: null, about })));
    await press(own.interview.start);
    for (let turn = 0; turn < 4; turn++) await press(own.skip);
    await waitFor(() => expect(pageText()).toContain(LETTER_TEXT.en.sectionDone));
    expect(ai.asked(), "nothing is asked after the fourth").toHaveLength(4);
    for (const name of [LETTER_TEXT.en.writeFrom, own.interview.write]) expect(queryButton(name)).toBeNull();
    expect(textField()).toHaveValue("");
  });

  it("have at most 500 characters", async () => {
    cvAccount.rephrase = false;
    await openLetter(letter, "opening");
    expect(answerField(questionOf("en", "opening", "moment"))).toHaveAttribute("maxlength", "500");
  });

  it("of one section are not sent with another", async () => {
    savedLetter(letter, "opening", { text: "Private beginning", answers: answered("opening", "Private answer") });
    savedLetter(letter, "details", { name: "Private Name" });
    await openLetter(letter, "field");
    typeText("Private text");
    ai.says({ question: null, about: "part" });
    await press(own.interview.start);
    expect(JSON.stringify(ai.asked())).not.toContain("Private");
  });

  it("are announced without taking the focus from the text", async () => {
    await openLetter(letter, "opening");
    const release = ai.holds({ question: QUESTION, about: "moment" });
    await press(own.interview.start);
    const isAnnounced = (words: string) => [...main().querySelectorAll("[role=status], [aria-live=polite]")].some((each) => textOf(each).includes(words));
    expect(isAnnounced(own.working)).toBe(true);
    act(() => textField().focus());
    await release();
    expect(isAnnounced(own.ready)).toBe(true);
    expect(textField()).toHaveFocus();
  });

  it("lead the keyboard to the question, and then to the next one", async () => {
    cvAccount.rephrase = false;
    await openLetter(letter);
    await reply(questionOf("en", "opening", "moment"), ANSWER);
    expect(answerField(questionOf("en", "opening", "interest"))).toHaveFocus();
  });

  it("lead there too after the student pressed the step that is already open", async () => {
    cvAccount.rephrase = false;
    await openLetter(letter);
    await goTo("opening");
    await reply(questionOf("en", "opening", "moment"), ANSWER);
    expect(answerField(questionOf("en", "opening", "interest"))).toHaveFocus();
  });
});

describe("the text", () => {
  const text = LETTER_TEXT.en, own = cv("en");

  it.each([true, false])("can be written alone, with its number of words and the tips, with AI: %s", async (hasAi) => {
    cvAccount.rephrase = hasAi;
    await openLetter(letter, "opening");
    expect(page().queryByText(text.own), "nothing to rephrase yet").toBeNull();
    for (const [words, shown] of [["Radio", text.words[1]], ["I like radios", text.words[3]]]) {
      typeText(words);
      await waitFor(() => expect(pageText()).toContain(shown));
    }
    await settled();
    expect(letterPuts(letter, "opening").at(-1).content).toEqual({ answers: [], text: "I like radios", draft: null });
    expect(ai.asked()).toEqual([]);
    expect(page().getByText(text.own)).toBeInTheDocument();
    expect(pageText()).toContain(text.ideas[0]);
    for (const absent of [text.unchanged, text.changed]) expect(pageText()).not.toContain(absent);
    expect(textField()).toHaveAttribute("maxlength", "5000");
  });

  it("counts its words in Romanian as Romanian does", async () => {
    const { words } = LETTER_TEXT.ro;
    await openLetter(letter, "opening", "ro");
    for (const [count, shown] of [[1, words[1]], [3, words[3]], [20, words[20]]] as const) {
      typeText(Array(count).fill("radio").join(" "), "ro");
      await waitFor(() => expect(pageText()).toContain(shown));
    }
  });

  it("comes back as it was before the first draft, until the student types", async () => {
    savedLetter(letter, "opening", { text: MINE });
    await getDraft();
    await press(text.use);
    expect(textField()).toHaveValue(DRAFT);
    ai.says({ paragraph: OTHER_DRAFT });
    await press(queryButton(text.writeFrom) ?? button(own.again));
    await press(text.use);
    expect(textField()).toHaveValue(OTHER_DRAFT);
    await press(own.undo);
    expect(textField()).toHaveValue(MINE);
    await waitFor(() => expect(saved()?.text).toBe(MINE));
    expect(pageText()).not.toContain(text.unchanged);

    ai.says({ paragraph: DRAFT });
    await press(queryButton(text.writeFrom) ?? button(own.again));
    await press(text.use);
    typeText(`${DRAFT} It was red.`);
    await settled();
    expect(queryButton(own.undo)).toBeNull();
  });

  it("is still the draft when only case, spaces and lines are different", async () => {
    savedLetter(letter, "opening", { text: DRAFT, draft: DRAFT });
    await openLetter(letter, "opening");
    typeText(DRAFT.toUpperCase().replace(". ", ".\n\n  "));
    await settled();
    expect(pageText()).toContain(text.unchanged);
    typeText(MINE);
    await settled();
    expect(pageText()).toContain(text.changed);
    expect(pageText()).not.toContain(text.unchanged);
  });

  it("is looked at first for a sentence that could be in anyone's letter", async () => {
    const general = "I want to broaden my horizons.";
    savedLetter(letter, "opening", { text: `${DRAFT} ${general}`, draft: DRAFT });
    await openLetter(letter, "opening");
    expect(pageText()).toContain(general.replace(/\.$/, ""));
    expect(pageText()).toContain(text.anyone.split("{")[0]);
    await press(text.show);
    expect(textField()).toHaveFocus();
    const { selectionStart, selectionEnd, value } = textField();
    expect(value.slice(selectionStart, selectionEnd)).toContain("broaden my horizons");
    await press(text.another);
    expect(pageText()).toContain(text.ideas[0]);
  });

  it("goes on when a draft comes while the student types", async () => {
    savedLetter(letter, "opening", { answers: answered("opening", ANSWER, MORE, "a", "b") });
    await openLetter(letter, "opening");
    const release = ai.holds({ paragraph: DRAFT });
    await press(text.writeFrom);
    typeText(MINE);
    await release();
    expect(textField()).toHaveValue(MINE);
    expect(pageText()).toContain(DRAFT);
    await goTo("field");
    expect(textField()).toHaveValue("");
    expect(pageText()).not.toContain(DRAFT);
  });
});
