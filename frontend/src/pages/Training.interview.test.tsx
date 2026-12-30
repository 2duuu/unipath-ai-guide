/**
 * The interview for a CV entry (docs/decisions/0032-interview-for-a-cv-entry.md), in the part "Write it with AI" of 0031.
 * Everything is real except HTTP and the clock, so no AI is ever called. With a real keyboard: e2e/training.spec.ts. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { server, textOf, visited } from "@/test/quizResults";
import {
  CV_TEXT, INTERVIEW, TRAINING, askedAi, button, canPress, cvAccount, entry, everything, field, flush, goTo, interviewer, main, openCv, page, puts, queryButton, savedContent,
  savedPart, screenOf, seconds, signedIn, type, typed, type Interviewed, type Values,
} from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
const SERVICE = "Synthetic Cloud";
const LIVE = "[role=status], [role=alert], [role=log], [aria-live]:not([aria-live=off])";
const TOPICS = ["part", "amount", "change", "learned"] as const;

/** An entry, the questions of the AI, what the student answers, and the versions. */
const ENTRY = {
  en: {
    title: "Programming club at the school", details: "I enjoy programming in the club", question: "What did you build in the club?", second: "What changed for the chess club?",
    answer: "a site for the chess club", more: "30 members use it", suggestions: ["Built a site for the chess club, used by 30 members.", "Programmed the site of the chess club."],
  },
  ro: {
    title: "Clubul de programare din școală", details: "Îmi place să programez la club", question: "Ce ai construit la club?", second: "Ce s-a schimbat pentru clubul de șah?",
    answer: "un site pentru clubul de șah", more: "îl folosesc 30 de membri", suggestions: ["Am construit un site pentru clubul de șah, folosit de 30 de membri.", "Am programat site-ul clubului de șah."],
  },
};
type Topic = (typeof TOPICS)[number];
const DONE = (language: Language): Interviewed => ({ suggestions: ENTRY[language].suggestions });
/** The site asks its own question. */
const ownAbout = (about: Topic): Interviewed => ({ about, question: null });

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  cvAccount.rephrase = { services: [SERVICE] };
  screenOf(1280);
});
afterEach(resetClock);

const own = (language: Language) => CV_TEXT[language].rephrase;
const settled = () => seconds(1.1);
const onlyTitle = (language: Language) => ({ title: ENTRY[language].title });
const withDetails = (language: Language) => ({ title: ENTRY[language].title, details: ENTRY[language].details });
async function openWith(language: Language, values: Values = onlyTitle(language)) {
  savedPart("activities", [entry("activities", values)]);
  await openCv(language);
  await goTo("activities", language);
  await settled();
}
/** Presses as with the keyboard, which leaves the focus on the button. */
async function press(target: HTMLElement) {
  act(() => target.focus());
  fireEvent.click(target);
  await flush();
}
const start = (language: Language) => press(button(own(language).interview.start));
const answerField = (question: string) => page().queryByRole<HTMLTextAreaElement>("textbox", { name: question });
const write = (question: string, words: string) => fireEvent.change(answerField(question)!, { target: { value: words } });
async function reply(language: Language, question: string, words: string) {
  write(question, words);
  await press(button(own(language).continue));
}
const uses = (language: Language) => page().queryAllByRole<HTMLButtonElement>("button", { name: (name) => name.startsWith(own(language).use) });
const asked = interviewer.asked;
const lastAsked = () => asked().at(-1);
const progress = (language: Language, n: number) => say(own(language).interview.progress, { n });
const expectProgress = (language: Language, n: number) => {
  for (const each of [1, 2, 3, 4]) expect(pageText().includes(progress(language, each)), progress(language, each)).toBe(each === n);
};
const details = (language: Language) => field("activities", "details", language);
/** Nothing of an interview is on the page. */
const isGone = (language: Language) => {
  const { question, second, suggestions } = ENTRY[language];
  const { interview, check, failures, working } = own(language);
  for (const text of [question, second, ...suggestions, ...Object.values(interview.questions), interview.answers, check, working, ...Object.values(failures)]) expect(everything()).not.toContain(text);
  expectProgress(language, 0);
  expect(uses(language)).toEqual([]);
  expect(queryButton(interview.write)).toBeNull();
};
const isAtStart = (language: Language) => {
  isGone(language);
  expect(canPress(own(language).interview.start)).toBe(true);
};
/** The language of a text for a screen reader: that of the smallest part with it. */
function langOf(text: string) {
  const found = [...main().querySelectorAll<HTMLElement>("*")].filter((each) => textOf(each).includes(text) && !each.matches("textarea, input"));
  expect(found, text).not.toEqual([]);
  return found.at(-1)!.closest("[lang]")!.getAttribute("lang");
}

describe.each(LANGUAGES)("an interview in %s", (language) => {
  const text = own(language);
  const { title, details: written, question, second, answer, more, suggestions } = ENTRY[language];
  const request = { section: "activities", title, text: "", language, ask_in: language, answers: [] as object[], write: false };
  const first = { about: "part", question, answer };

  it("is offered for a title alone, after what is sent, and sends nothing until the student asks", async () => {
    interviewer.says({ about: "part", question });
    await openWith(language);
    expect(page().getByRole("heading", { name: text.title })).toBeInTheDocument();
    const inOrder = [page().getByText(say(text.notice, { service: SERVICE })), page().getByText(text.interview.hint), button(text.interview.start)];
    inOrder.slice(1).forEach((each, index) =>
      expect(inOrder[index].compareDocumentPosition(each) & Node.DOCUMENT_POSITION_FOLLOWING, `${textOf(each)}`).toBeTruthy());
    expect(queryButton(text.start), "there is nothing to rephrase").toBeNull();
    await seconds(5);
    isAtStart(language);
    expect(asked()).toEqual([]);
    await start(language);
    expect(asked()).toEqual([request]);
    const [sent] = server.requests(INTERVIEW);
    expect(sent.headers.Authorization).toMatch(/^Bearer ./);
    expect(sent.headers.Authorization).toBe(server.requests(TRAINING, "GET")[0].headers.Authorization);
  });

  it("is beside the rephrasing when there are details", async () => {
    interviewer.says({ about: "change", question: second });
    await openWith(language, withDetails(language));
    expect(canPress(text.start)).toBe(true);
    await start(language);
    expect(asked()).toEqual([{ ...request, text: written }]);
    expect(askedAi(), "one interview, no rephrasing").toEqual([]);
    expect(queryButton(text.start)).toBeNull();
    expect(queryButton(text.interview.start)).toBeNull();
    expect(canPress(text.interview.write), "there are details to write from").toBe(true);
    await press(button(text.interview.write));
    expect(lastAsked()).toMatchObject({ text: written, write: true });
    expect(lastAsked().answers.filter((each: { answer: string }) => each.answer)).toEqual([]);
  });

  it("asks one question after another, then fills in the version that the student chooses", async () => {
    await openWith(language);
    const { amount, learned } = text.interview.questions;
    interviewer.says({ about: "part", question }, ownAbout("amount"), { about: "change", question: second }, ownAbout("learned"), DONE(language));
    await start(language);
    const input = answerField(question)!;
    expect(input).toHaveFocus();
    expect(input).toHaveValue("");
    expect([input.tagName, input.rows], "a field of two lines").toEqual(["TEXTAREA", 2]);
    expect(input.maxLength, "the server takes 500").toBe(500);
    expectProgress(language, 1);
    expect(canPress(text.continue), "waits for an answer").toBe(false);
    expect(canPress(text.skip)).toBe(true);
    expect(queryButton(text.interview.write), "nothing to write from yet").toBeNull();
    await reply(language, question, ` ${answer} `);
    const second_ = { about: "amount", question: amount, answer: "" };
    expect(asked()[1]).toEqual({ ...request, answers: [first] });

    expect(answerField(question)).toBeNull();
    expect(answerField(amount), "the site's own question").toHaveFocus();
    expect(answerField(amount)).toHaveValue("");
    expectProgress(language, 2);
    expect(canPress(text.interview.write)).toBe(true);
    write(amount, "Synthetic half answer");
    await press(button(text.skip));
    expect(asked()[2]).toEqual({ ...request, answers: [first, second_] });

    expect(answerField(second)).toHaveFocus();
    expect(answerField(second)).toHaveValue("");
    expectProgress(language, 3);
    await reply(language, second, more);
    const third = { about: "change", question: second, answer: more };
    expect(asked()[3]).toEqual({ ...request, answers: [first, second_, third] });

    expect(answerField(learned)).toHaveFocus();
    expectProgress(language, 4);
    await press(button(text.skip));
    expect(lastAsked()).toMatchObject({ ...request, answers: [first, second_, third, { about: "learned", question: learned, answer: "" }], write: expect.any(Boolean) });
    expect(asked()).toHaveLength(5);

    expectProgress(language, 0);
    expect(document.activeElement).toBe(page().getByRole("heading", { name: text.title }));
    for (const shown of [...suggestions, text.check]) expect(pageText()).toContain(shown);
    expect(uses(language)).toHaveLength(2);
    await seconds(5);
    expect(details(language), "nothing is in the CV yet").toHaveValue("");
    expect(puts("activities")).toEqual([]);

    await press(uses(language)[0]);
    expect(typed("activities", language)).toEqual(entry("activities", { title, details: suggestions[0] }));
    expect(button(text.undo)).toHaveFocus();
    await seconds(5);
    expect(savedContent("activities")).toEqual([entry("activities", { title, details: suggestions[0] })]);
    await press(button(text.undo));
    expect(details(language)).toHaveValue("");
    expect(details(language)).toHaveFocus();
    expect(queryButton(text.undo)).toBeNull();
    await seconds(5);
    expect(savedContent("activities")).toEqual([entry("activities", { title })]);
    isAtStart(language);
  });

  it("says with the field which question it is, because the focus goes past the line above it", async () => {
    await openWith(language);
    interviewer.says({ about: "part", question });
    await start(language);
    const input = answerField(question)!;
    expect(input).toHaveFocus();
    const group = input.closest("[role=group], fieldset");
    const told = group ? textOf(group) : (input.getAttribute("aria-describedby") ?? "").split(" ").map((id) => document.getElementById(id)?.textContent).join(" ");
    expect(told).toContain(progress(language, 1));
  });

  it("sends the answer with Enter, and makes a new line with Shift and Enter", async () => {
    await openWith(language);
    interviewer.says({ about: "part", question }, ownAbout("amount"));
    await start(language);
    const input = answerField(question)!;
    fireEvent.keyDown(input, { key: "Enter" });
    write(question, "  ");
    fireEvent.keyDown(input, { key: "Enter" });
    await flush();
    expect(asked(), "an empty answer is not sent").toHaveLength(1);
    write(question, answer);
    expect(fireEvent.keyDown(input, { key: "Enter", shiftKey: true }), "the field makes the line itself").toBe(true);
    await flush();
    expect(asked()).toHaveLength(1);
    write(question, `${answer}\n${more}`);
    expect(fireEvent.keyDown(input, { key: "Enter" }), "no new line").toBe(false);
    await flush();
    expect(asked()).toHaveLength(2);
    expect(lastAsked()).toEqual({ ...request, answers: [{ ...first, answer: `${answer}\n${more}` }] });
    expect(answerField(text.interview.questions.amount)).toHaveFocus();
  });

  it("writes now, also from what is typed in the open field", async () => {
    await openWith(language);
    const { amount, change } = text.interview.questions;
    interviewer.says({ about: "part", question }, ownAbout("amount"), ownAbout("change"), DONE(language));
    await start(language);
    await press(button(text.skip));
    expect(queryButton(text.interview.write), "a skipped question gives nothing to write from").toBeNull();
    await reply(language, amount, more);
    write(change, `${answer} `);
    await press(button(text.interview.write));
    const answers = [{ ...first, answer: "" }, { about: "amount", question: amount, answer: more }, { about: "change", question: change, answer }];
    expect(lastAsked()).toEqual({ ...request, answers, write: true });
    expect(asked()).toHaveLength(4);
    expect(uses(language)).toHaveLength(2);

    // New versions from the same answers, without another question.
    interviewer.says({ suggestions: [suggestions[1]] });
    await press(button(text.again));
    expect(asked()).toHaveLength(5);
    expect(lastAsked()).toEqual({ ...request, answers, write: true });
    expect(uses(language)).toHaveLength(1);
    expect(pageText()).not.toContain(suggestions[0]);
  });

  it("asks for new versions, not for another question, when the AI had enough early", async () => {
    await openWith(language);
    interviewer.says({ about: "part", question }, DONE(language));
    await start(language);
    await reply(language, question, answer);
    expect(uses(language)).toHaveLength(2);
    await press(button(text.again));
    expect(asked()).toHaveLength(3);
    expect(lastAsked()).toEqual({ ...request, answers: [first], write: true });
  });

  it("says that it works, and cannot be pressed twice", async () => {
    await openWith(language, withDetails(language));
    const steps: [string, Interviewed][] = [
      [text.interview.start, { about: "part", question }], [text.continue, ownAbout("amount")], [text.skip, ownAbout("change")], [text.interview.write, DONE(language)],
    ];
    for (const [index, [name, next]] of steps.entries()) {
      const release = interviewer.holds(next);
      if (name === text.continue) write(question, answer);
      const pressed = button(name);
      act(() => pressed.focus());
      fireEvent.click(pressed);
      fireEvent.click(pressed);
      await flush();
      for (const each of [text.interview.start, text.start, text.continue, text.skip, text.interview.write]) expect(canPress(each), each).toBe(false);
      expect(page().getByText(text.working).closest(LIVE), "is read out").not.toBeNull();
      for (const open of page().queryAllByRole("textbox")) if (open.matches("textarea") && open !== details(language)) fireEvent.keyDown(open, { key: "Enter" });
      await flush();
      expect(asked()).toHaveLength(index + 1);
      await release();
      expect(pageText()).not.toContain(text.working);
    }
    expect(uses(language)).toHaveLength(2);
  });

  it.each(LANGUAGES)("asks in the language of the page about an entry in %s", async (entryLanguage) => {
    const its = ENTRY[entryLanguage];
    await openWith(language, withDetails(entryLanguage));
    interviewer.says({ about: "part", question }, ownAbout("amount"), DONE(entryLanguage));
    await start(language);
    expect(lastAsked()).toMatchObject({ title: its.title, text: its.details, language: entryLanguage, ask_in: language });
    expect(langOf(question)).toBe(language);
    await reply(language, question, answer);
    expect(langOf(text.interview.questions.amount)).toBe(language);
    expect(langOf(progress(language, 2))).toBe(language);
    await press(button(text.interview.write));
    expect(lastAsked()).toMatchObject({ language: entryLanguage, ask_in: language, answers: [first], write: true });
    for (const suggestion of its.suggestions) expect(langOf(suggestion)).toBe(entryLanguage);
    for (const shown of [text.title, text.check, text.use, text.again]) expect(langOf(shown), shown).toBe(language);
  });

  it.each([
    ["budget_exceeded", false], ["disabled", false], ["invalid_output", true], ["provider_unavailable", true],
  ] as const)("keeps the answers after the failure %s", async (reason, canRepeat) => {
    await openWith(language);
    interviewer.says({ about: "part", question }, { fallback_reason: reason });
    await start(language);
    await reply(language, question, answer);
    expect(page().getByText(text.failures[reason]).closest(LIVE), "is read out").not.toBeNull();
    for (const [name, each] of Object.entries(text.failures)) if (name !== reason) expect(pageText()).not.toContain(each);
    expect(pageText()).not.toContain(text.working);
    expect(queryButton(text.again) !== null, "Try again").toBe(canRepeat);
    if (!canRepeat) return;
    interviewer.says(ownAbout("amount"), { fallback_reason: reason }, DONE(language));
    await press(button(text.again));
    expect(asked()[2]).toEqual(asked()[1]);
    expect(asked()[2].answers).toEqual([first]);
    expect(pageText()).not.toContain(text.failures[reason]);
    expect(answerField(text.interview.questions.amount)).toHaveFocus();
    expectProgress(language, 2);

    write(text.interview.questions.amount, more);
    await press(button(text.interview.write));
    expect(pageText()).toContain(text.failures[reason]);
    await press(button(text.again));
    expect(asked()).toHaveLength(5);
    expect(asked()[4]).toEqual(asked()[3]);
    expect(asked()[4]).toMatchObject({ answers: [first, { about: "amount", answer: more }], write: true });
    expect(uses(language)).toHaveLength(2);
  });

  it.each(["budget_exceeded", "disabled"] as const)("lists the answers when it ends with %s, and starts over after a change of the entry", async (reason) => {
    await openWith(language, withDetails(language));
    const { amount, change } = text.interview.questions;
    interviewer.says({ about: "part", question }, ownAbout("amount"), ownAbout("change"), { fallback_reason: reason });
    await start(language);
    await reply(language, question, `${answer} <b>`);
    await press(button(text.skip));
    expect(pageText(), "only at the end").not.toContain(text.interview.answers);
    write(change, more);
    await press(button(text.interview.write));
    const intro = page().getByText(text.interview.answers);
    expect(page().getByText(text.failures[reason]).compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const list = page().getAllByRole("list").filter((each) => textOf(each).includes(answer)).at(-1)!;
    expect([...list.children].map(textOf), "without the skipped one").toEqual([`${answer} <b>`, more]);
    expect(answerField(amount)).toBeNull();
    expect(queryButton(text.again)).toBeNull();
    expect(details(language)).toHaveValue(written);

    type("activities", "start", "2025", language);
    await settled();
    expect(pageText(), "this field was not sent").toContain(text.interview.answers);
    type("activities", "details", `${answer}, ${more}`, language);
    await settled();
    expect(pageText()).not.toContain(text.interview.answers);
    isAtStart(language);
    interviewer.says({ about: "part", question });
    await start(language);
    expect(lastAsked()).toEqual({ ...request, text: `${answer}, ${more}` });
  });

  it("lists nothing when there are no answers, or when they can be sent again", async () => {
    await openWith(language);
    interviewer.says({ about: "part", question }, { fallback_reason: "budget_exceeded" });
    await start(language);
    await press(button(text.skip));
    expect(pageText()).toContain(text.failures.budget_exceeded);
    expect(pageText()).not.toContain(text.interview.answers);
    type("activities", "title", `${title} 2`, language);
    await settled();
    interviewer.says({ about: "part", question }, { fallback_reason: "provider_unavailable" });
    await start(language);
    await reply(language, question, answer);
    expect(pageText()).toContain(text.failures.provider_unavailable);
    expect(pageText()).not.toContain(text.interview.answers);
  });

  it("waits up to 60 seconds, because the server may ask the AI twice", async () => {
    await openWith(language);
    interviewer.says({ about: "part", question });
    await start(language);
    expect(server.requests(INTERVIEW)[0].timeout).toBe(60_000);
  });

  it.each([[500], [403], [422], [undefined]])("explains an error with status %s, and sends the same again", async (status) => {
    await openWith(language);
    interviewer.fails({ status });
    await start(language);
    expect(pageText()).toContain(text.failures.provider_unavailable);
    expect(pageText()).not.toContain("Synthetic detail");
    interviewer.says({ about: "part", question });
    await press(button(text.again));
    expect(asked()).toEqual([request, request]);
    expect(answerField(question)).not.toBeNull();
  });

  it("asks for at least one answer when all were skipped, and then starts over", async () => {
    await openWith(language);
    interviewer.says(...TOPICS.map(ownAbout), { fallback_reason: "no_facts" }, { about: "part", question });
    await start(language);
    for (const about of TOPICS) {
      expect(answerField(text.interview.questions[about])).toHaveFocus();
      await press(button(text.skip));
    }
    expect(lastAsked().answers).toEqual(TOPICS.map((about) => ({ about, question: text.interview.questions[about], answer: "" })));
    expect(page().getByText(text.failures.no_facts).closest(LIVE), "is read out").not.toBeNull();
    expect(uses(language)).toEqual([]);
    await press(button(text.again));
    expect(lastAsked()).toEqual(request);
    expect(asked()).toHaveLength(6);
    expect(answerField(question)).toHaveFocus();
    expect(pageText()).not.toContain(text.failures.no_facts);
    expectProgress(language, 1);
  });

  it("says that the AI has answered while the student is in another field", async () => {
    await openWith(language);
    const place = field("activities", "place", language);
    const live = page().getByRole("heading", { name: text.title }).closest("section")!.querySelector("[role=status]")!;
    for (const [name, next] of [[text.interview.start, { about: "part", question }], [text.skip, DONE(language)]] as [string, Interviewed][]) {
      const release = interviewer.holds(next);
      await press(button(name));
      expect(live).toHaveTextContent(text.working);
      act(() => place.focus());
      await release();
      expect(live, "the same live region, so that the change is read").toHaveTextContent(text.ready);
      expect(place).toHaveFocus();
    }
    expect(uses(language)).toHaveLength(2);
  });
});

describe("when the entry changes", () => {
  const text = own("en");
  const { question, answer, more, suggestions } = ENTRY.en;
  const { amount } = text.interview.questions;
  const NEW = { title: "Robotics club", details: "I like the robots" };

  it.each(["title", "details"] as const)("an open question stays with what is typed, and the next request has the new %s", async (changed) => {
    await openWith("en", withDetails("en"));
    interviewer.says({ about: "part", question }, ownAbout("amount"));
    await start("en");
    write(question, answer);
    act(() => field("activities", changed).focus());
    type("activities", changed, NEW[changed]);
    await settled();
    expect(answerField(question)).toHaveValue(answer);
    expect(field("activities", changed), "the focus stays").toHaveFocus();
    expect(asked(), "nothing is sent by itself").toHaveLength(1);
    await press(button(text.continue));
    const sent = { title: ENTRY.en.title, text: ENTRY.en.details, [changed === "title" ? "title" : "text"]: NEW[changed] };
    expect(lastAsked()).toMatchObject({ ...sent, answers: [{ about: "part", question, answer }], write: false });
    expect(answerField(amount)).not.toBeNull();
    expectProgress("en", 2);
  });

  it("a question that comes after the change is shown too", async () => {
    await openWith("en");
    const release = interviewer.holds({ about: "part", question });
    await start("en");
    act(() => field("activities", "title").focus());
    type("activities", "title", NEW.title);
    await settled();
    await release();
    expect(answerField(question)).toHaveValue("");
    expect(field("activities", "title")).toHaveFocus();
    expect(asked()).toHaveLength(1);
  });

  it("the details that a student types in an interview are enough to write now", async () => {
    await openWith("en");
    interviewer.says({ about: "part", question }, DONE("en"));
    await start("en");
    expect(queryButton(text.interview.write)).toBeNull();
    type("activities", "details", NEW.details);
    await settled();
    await press(button(text.interview.write));
    expect(lastAsked()).toMatchObject({ text: NEW.details, write: true });
    expect(uses("en")).toHaveLength(2);
  });

  it("a failure keeps the answers, and the next request has the new title", async () => {
    await openWith("en");
    interviewer.says({ about: "part", question }, { fallback_reason: "provider_unavailable" }, ownAbout("amount"));
    await start("en");
    await reply("en", question, answer);
    type("activities", "title", NEW.title);
    await settled();
    await press(button(text.again));
    expect(lastAsked()).toMatchObject({ title: NEW.title, answers: [{ about: "part", question, answer }] });
    expect(answerField(amount)).not.toBeNull();
  });

  it.each(["title", "details"] as const)("versions go away when the %s changes, and a new interview starts empty", async (changed) => {
    await openWith("en");
    interviewer.says({ about: "part", question }, DONE("en"), { about: "part", question });
    await start("en");
    await reply("en", question, answer);
    expect(pageText()).toContain(suggestions[0]);
    type("activities", "start", "2025");
    await settled();
    expect(pageText(), "this field was not sent").toContain(suggestions[0]);
    type("activities", changed, NEW[changed]);
    await settled();
    isAtStart("en");
    await start("en");
    expect(asked()).toHaveLength(3);
    expect(lastAsked()).toMatchObject({ answers: [], write: false });
    expect(answerField(question)).toHaveValue("");
  });

  it("versions can be used in an entry with details, and the student's text comes back", async () => {
    await openWith("en", withDetails("en"));
    interviewer.says({ about: "part", question }, DONE("en"));
    await start("en");
    write(question, more);
    await press(button(text.interview.write));
    await press(uses("en")[1]);
    expect(field("activities", "details")).toHaveValue(suggestions[1]);
    await press(button(text.undo));
    expect(field("activities", "details")).toHaveValue(ENTRY.en.details);
  });

  it("versions that come after the change are shown, and the newest text comes back", async () => {
    await openWith("en", withDetails("en"));
    const release = interviewer.holds(DONE("en"));
    await start("en");
    act(() => field("activities", "details").focus());
    type("activities", "details", NEW.details);
    await settled();
    await release();
    expect(field("activities", "details")).toHaveValue(NEW.details);
    expect(field("activities", "details"), "the focus stays").toHaveFocus();
    await press(uses("en")[0]);
    expect(field("activities", "details")).toHaveValue(suggestions[0]);
    await press(button(text.undo));
    expect(field("activities", "details")).toHaveValue(NEW.details);
  });

  it("an entry with neither title nor details ends the interview", async () => {
    await openWith("en");
    interviewer.says({ about: "part", question });
    await start("en");
    expect(queryButton(text.interview.write)).toBeNull();
    write(question, answer);
    expect(canPress(text.interview.write), "what is typed counts").toBe(true);
    type("activities", "title", " ");
    await settled();
    expect(pageText()).not.toContain(text.title);
    type("activities", "title", NEW.title);
    await settled();
    isAtStart("en");
  });

  const SECOND = "Second synthetic entry";
  async function openTwo() {
    savedPart("activities", [entry("activities", { title: SECOND }), entry("activities", onlyTitle("en"))]);
    await openCv();
    await goTo("activities");
    await open(ENTRY.en.title);
  }
  async function open(name: string) {
    if (typed("activities").title !== name) fireEvent.click(button(name));
    await settled();
    expect(field("activities", "title")).toHaveValue(name);
  }
  const ways: [string, () => Promise<void>][] = [
    ["another entry", () => open(SECOND)],
    ["another step", async () => { await goTo("projects"); await settled(); }],
  ];
  const states: [string, Interviewed][] = [["a question", ownAbout("amount")], ["versions", DONE("en")], ["a failure", { fallback_reason: "invalid_output" }]];

  it.each(ways.flatMap(([name, leave]) => states.map(([state, next]) => [state, name, leave, next] as const)))("%s is forgotten after %s was opened", async (_, __, leave, next) => {
    await openTwo();
    interviewer.says({ about: "part", question }, next, { about: "part", question });
    await start("en");
    await reply("en", question, answer);
    if (next.about) write(amount, more);
    await leave();
    isGone("en");
    await goTo("activities");
    await open(ENTRY.en.title);
    isAtStart("en");
    await start("en");
    expect(lastAsked()).toMatchObject({ title: ENTRY.en.title, answers: [], write: false });
    expect(answerField(question)).toHaveValue("");
    expectProgress("en", 1);
  });

  it.each(ways.flatMap(([name, leave]) => states.map(([state, next]) => [state, name, leave, next] as const)))("%s that comes after %s was opened is ignored", async (_, __, leave, next) => {
    await openTwo();
    const release = interviewer.holds(next);
    await start("en");
    await leave();
    await release();
    await settled();
    isGone("en");
    await goTo("activities");
    for (const name of [SECOND, ENTRY.en.title]) {
      await open(name);
      isAtStart("en");
    }
    expect(asked()).toHaveLength(1);
  });
});

it("tabs become spaces in an answer, and nothing of an interview is kept in the browser", async () => {
  const text = own("en");
  await openWith("en");
  const question = "Who used <img src=x onerror=alert(1)> it?";
  interviewer.says({ about: "part", question }, { suggestions: ["Zzkept <img src=x onerror=alert(1)> it."] });
  await start("en");
  expect(textOf(main())).toContain(question);
  await reply("en", question, "zzanswer\tof the club");
  expect(lastAsked().answers).toEqual([{ about: "part", question, answer: "zzanswer of the club" }]);
  expect(main().querySelector("img")).toBeNull();
  await press(uses("en")[0]);
  expect(field("activities", "details")).toHaveValue("Zzkept <img src=x onerror=alert(1)> it.");
  const kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, visited, window.location.href, document.title]);
  expect(kept).not.toMatch(/zzkept|zzanswer|onerror|programming/iu);
  expect(server.sent.map(({ url }) => url).join(" ")).not.toMatch(/zz|programming/iu);
  expect(queryButton(text.undo)).not.toBeNull();
});
