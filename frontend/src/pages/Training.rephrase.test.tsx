/**
 * "Help me rephrase" in the part for writing with AI, under the ideas for the student's sentences (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md).
 * What 0032 changed is here too: the title of the part, that it needs a title or details, and the field of two lines. The interview: Training.interview.test.tsx.
 * Everything is real except HTTP and the clock, so no AI is ever called. With a real keyboard: e2e/training.spec.ts. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { openSite, server, textOf, visited } from "@/test/quizResults";
import {
  CV, CV_TEXT, NAMED, REPHRASE, TRAINING, aiFails, aiSays, allText, askedAi, button, canPress, cvAccount, entry, everything, field, flush, goTo, heading, holdAi, main, openCv, page, puts,
  queryButton, savedContent, savedPart, screenOf, seconds, sheet, signedIn, type, typed, type Part, type Rephrased, type Values,
} from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
const SERVICE = "Synthetic Cloud";
const LIVE = "[role=status], [role=alert], [role=log], [aria-live]:not([aria-live=off])";

/** An entry, and what the AI asks and suggests for it. */
const ENTRY = {
  en: {
    title: "Programming club", details: "I enjoy programming in the club", question: "What did you build, and who used it?", second: "How often did you meet?",
    answer: "a site for the chess club, 30 members", suggestions: ["Built the chess club's website, used by 30 members.", "Programmed a site for the 30 members of the chess club."],
  },
  ro: {
    title: "Clubul de programare", details: "Îmi place să programez la club", question: "Ce ai construit și cine a folosit?", second: "Cât de des v-ați întâlnit?",
    answer: "un site pentru clubul de șah, 30 de membri", suggestions: ["Am construit site-ul clubului de șah, folosit de 30 de membri.", "Am programat un site pentru cei 30 de membri ai clubului de șah."],
  },
};

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  cvAccount.rephrase = { services: [SERVICE] };
  screenOf(1280);
});
afterEach(resetClock);

const own = (language: Language) => CV_TEXT[language].rephrase;
/** The part may follow the typing after a second. */
const settled = () => seconds(1.1);
/** Opens the CV with this entry. */
async function openWith(language: Language, values: Values = pick(language), part: Part = "activities") {
  savedPart(part, [entry(part, values)]);
  await openCv(language);
  await goTo(part, language);
  await settled();
}
const pick = (language: Language) => ({ title: ENTRY[language].title, details: ENTRY[language].details });
/** Presses as with the keyboard, which leaves the focus on the button. */
async function press(target: HTMLElement) {
  act(() => target.focus());
  fireEvent.click(target);
  await flush();
}
const start = (language: Language) => press(button(own(language).start));
const uses = (language: Language) => page().queryAllByRole<HTMLButtonElement>("button", { name: (name) => name.startsWith(own(language).use) });
const answerField = (question: string) => page().queryByRole<HTMLTextAreaElement>("textbox", { name: question });
/** "Try again" starts over: at once, or with the button to start. */
async function again(language: Language) {
  await press(button(own(language).again));
  if (canPress(own(language).start)) await start(language);
}
const isGone = (language: Language) => {
  const { question, second, suggestions } = ENTRY[language];
  for (const text of [question, second, ...suggestions, own(language).check, ...Object.values(own(language).failures)]) expect(everything()).not.toContain(text);
  expect(uses(language)).toEqual([]);
};
/** The part is there and waits for the student. */
const isAtStart = (language: Language) => {
  isGone(language);
  expect(canPress(own(language).start)).toBe(true);
};
/** The language of a text for a screen reader: that of the smallest part with it. */
function langOf(text: string) {
  const found = [...main().querySelectorAll<HTMLElement>("*")].filter((each) => textOf(each).includes(text) && !each.matches("textarea, input"));
  expect(found, text).not.toEqual([]);
  return found.at(-1)!.closest("[lang]")!.getAttribute("lang");
}
const details = (language: Language) => field("activities", "details", language);
const isMissing = (language: Language) => {
  for (const text of [own(language).title, SERVICE]) expect(pageText()).not.toContain(text);
  for (const name of [own(language).start, own(language).interview.start]) expect(queryButton(name)).toBeNull();
};
/** Everything up to the suggestions, without a question first. */
async function openSuggestions(language: Language, suggestions = ENTRY[language].suggestions) {
  await openWith(language);
  aiSays({ suggestions });
  await start(language);
  expect(uses(language)).toHaveLength(suggestions.length);
}

describe.each(LANGUAGES)("rephrasing with AI in %s", (language) => {
  const text = own(language);
  const { title, details: written, question, second, answer, suggestions } = ENTRY[language];

  it("says first what is sent and to which service, and sends nothing until the student asks", async () => {
    aiSays({ suggestions });
    await openWith(language);
    type("activities", "details", `${written}.`, language);
    await seconds(5);
    expect(pageText()).toContain(text.title);
    const notice = page().getByText(say(text.notice, { service: SERVICE }));
    expect(notice.compareDocumentPosition(button(text.start)) & Node.DOCUMENT_POSITION_FOLLOWING, "before the button").toBeTruthy();
    const ideas = page().getByText(CV_TEXT[language].phrasing.ideas.title, { exact: true });
    expect(ideas.compareDocumentPosition(notice) & Node.DOCUMENT_POSITION_FOLLOWING, "under the ideas").toBeTruthy();
    expect(askedAi()).toEqual([]);
    isAtStart(language);
    await start(language);
    expect(askedAi()).toEqual([{ section: "activities", title, text: `${written}.`, language, answers: [] }]);
    const [request] = server.requests(REPHRASE);
    expect(request.headers.Authorization).toMatch(/^Bearer ./);
    expect(request.headers.Authorization).toBe(server.requests(TRAINING, "GET")[0].headers.Authorization);
  });

  it.each(NAMED[language])("names every service that may get the text before the button: %j", async (services, named) => {
    cvAccount.rephrase = { services };
    await openWith(language);
    const notice = page().getByText(say(text.notice, { service: named }));
    expect(notice.compareDocumentPosition(button(text.start)) & Node.DOCUMENT_POSITION_FOLLOWING, "before the button").toBeTruthy();
    expect(askedAi()).toEqual([]);
  });

  it("asks a question, then shows suggestions, and the student uses one", async () => {
    await openWith(language);
    aiSays({ question }, { suggestions });
    await start(language);
    expect(askedAi()).toHaveLength(1);
    const input = answerField(question)!;
    expect(input).toHaveFocus();
    expect(input.value).toBe("");
    expect(input.maxLength, "the server takes 500").toBe(500);
    expect([input.tagName, input.rows], "a field of two lines").toEqual(["TEXTAREA", 2]);
    expect(queryButton(text.skip)).not.toBeNull();
    isMissingSuggestions();

    // Only a question of an interview has these.
    for (const shown of [text.interview.write, text.interview.hint, say(text.interview.progress, { n: 1 })]) expect(pageText()).not.toContain(shown);

    fireEvent.change(input, { target: { value: answer } });
    await press(button(text.continue));
    expect(askedAi()[1]).toEqual({ section: "activities", title, text: written, language, answers: [{ question, answer }] });
    expect(answerField(question)).toBeNull();
    expect(document.activeElement).toBe(page().getByRole("heading", { name: text.title }));
    for (const suggestion of suggestions) expect(pageText()).toContain(suggestion);
    expect(pageText()).toContain(text.check);
    expect(uses(language)).toHaveLength(2);
    expect(queryButton(text.again)).not.toBeNull();
    // Nothing is in the CV yet.
    await seconds(5);
    expect(details(language)).toHaveValue(written);
    expect(puts("activities")).toEqual([]);
    for (const suggestion of suggestions) expect(allText(sheet(language))).not.toContain(suggestion);

    await press(uses(language)[1]);
    expect(typed("activities", language)).toEqual(entry("activities", { title, details: suggestions[1] }));
    expect(button(text.undo)).toHaveFocus();
    await seconds(5);
    expect(savedContent("activities")).toEqual([entry("activities", { title, details: suggestions[1] })]);
    expect(allText(sheet(language))).toContain(suggestions[1]);

    await press(button(text.undo));
    expect(typed("activities", language)).toEqual(entry("activities", { title, details: written }));
    expect(details(language)).toHaveFocus();
    expect(queryButton(text.undo)).toBeNull();
    await seconds(5);
    expect(savedContent("activities")).toEqual([entry("activities", { title, details: written })]);

    function isMissingSuggestions() {
      expect(uses(language)).toEqual([]);
      expect(pageText()).not.toContain(text.check);
    }
  });

  it("sends the answer with Enter, and makes a new line with Shift and Enter", async () => {
    await openWith(language);
    aiSays({ question }, { suggestions });
    await start(language);
    const input = answerField(question)!;
    fireEvent.change(input, { target: { value: answer } });
    expect(fireEvent.keyDown(input, { key: "Enter", shiftKey: true }), "the field makes the line itself").toBe(true);
    await flush();
    expect(askedAi()).toHaveLength(1);
    fireEvent.change(input, { target: { value: `${answer}\n2 x` } });
    expect(fireEvent.keyDown(input, { key: "Enter" }), "no new line").toBe(false);
    await flush();
    expect(askedAi()[1].answers).toEqual([{ question, answer: `${answer}\n2 x` }]);
    expect(uses(language)).toHaveLength(2);
  });

  it("goes on when questions are skipped, two at most", async () => {
    await openWith(language);
    aiSays({ question }, { question: second }, { suggestions: suggestions.slice(0, 1) });
    await start(language);
    fireEvent.change(answerField(question)!, { target: { value: "Synthetic half answer" } });
    await press(button(text.skip));
    expect(askedAi()[1].answers).toEqual([{ question, answer: "" }]);
    expect(answerField(question)).toBeNull();
    expect(answerField(second)).toHaveFocus();
    expect(answerField(second)).toHaveValue("");
    fireEvent.change(answerField(second)!, { target: { value: answer } });
    await press(button(text.continue));
    expect(askedAi()[2].answers).toEqual([{ question, answer: "" }, { question: second, answer }]);
    expect(askedAi()).toHaveLength(3);
    expect(uses(language)).toHaveLength(1);
  });

  it("says that it works, and cannot be started twice", async () => {
    await openWith(language);
    for (const next of [{ question }, { suggestions }] as Rephrased[]) {
      const release = holdAi(next);
      const before = askedAi().length;
      const name = before ? text.continue : text.start;
      if (before) fireEvent.change(answerField(question)!, { target: { value: answer } });
      const pressed = button(name);
      act(() => pressed.focus());
      fireEvent.click(pressed);
      fireEvent.click(pressed);
      await flush();
      expect(canPress(name)).toBe(false);
      expect(canPress(text.skip)).toBe(false);
      const working = page().getByText(text.working);
      expect(working.closest(LIVE), "is read out").not.toBeNull();
      if (queryButton(name)) fireEvent.click(button(name));
      await flush();
      expect(askedAi()).toHaveLength(before + 1);
      await release();
      expect(pageText()).not.toContain(text.working);
    }
    expect(uses(language)).toHaveLength(2);
  });

  it.each(LANGUAGES)("speaks the language of the page around an entry in %s", async (entryLanguage) => {
    const its = ENTRY[entryLanguage];
    await openWith(language, pick(entryLanguage));
    aiSays({ question: its.question }, { suggestions: its.suggestions });
    await start(language);
    expect(askedAi()[0].language).toBe(entryLanguage);
    expect(langOf(its.question)).toBe(entryLanguage);
    for (const shown of [text.title, text.skip, text.continue]) expect(langOf(shown), shown).toBe(language);
    await press(button(text.skip));
    for (const suggestion of its.suggestions) expect(langOf(suggestion)).toBe(entryLanguage);
    for (const shown of [text.title, text.check, text.use, text.again]) expect(langOf(shown), shown).toBe(language);
  });

  it.each([
    ["budget_exceeded", false], ["disabled", false], ["invalid_output", true], ["provider_unavailable", true],
  ] as const)("explains the failure %s", async (reason, canRepeat) => {
    await openWith(language);
    aiSays({ fallback_reason: reason });
    await start(language);
    const message = page().getByText(text.failures[reason]);
    expect(message.closest(LIVE), "is read out").not.toBeNull();
    for (const [name, each] of Object.entries(text.failures)) if (name !== reason) expect(pageText()).not.toContain(each);
    expect(queryButton(text.again) !== null, "Try again").toBe(canRepeat);
    expect(pageText()).not.toContain(text.working);
    expect(details(language)).toHaveValue(written);
    expect(pageText()).toContain(CV_TEXT[language].phrasing.ideas.title);
    if (!canRepeat) return;
    aiSays({ suggestions });
    await again(language);
    expect(uses(language)).toHaveLength(2);
    expect(pageText()).not.toContain(text.failures[reason]);
  });

  it.each([[500], [503], [403], [422], [undefined]])("explains an error with status %s, and keeps the text", async (status) => {
    await openWith(language);
    aiFails({ status });
    await start(language);
    expect(pageText()).toContain(text.failures.provider_unavailable);
    expect(pageText()).not.toContain("Synthetic detail");
    expect(details(language)).toHaveValue(written);
    aiSays({ suggestions });
    await again(language);
    expect(uses(language)).toHaveLength(2);
  });

  it("starts over without the earlier answers", async () => {
    await openWith(language);
    aiSays({ question }, { suggestions }, { question: second });
    await start(language);
    fireEvent.change(answerField(question)!, { target: { value: answer } });
    await press(button(text.continue));
    await again(language);
    expect(askedAi().at(-1)).toEqual({ ...askedAi()[0], answers: [] });
    expect(askedAi()).toHaveLength(3);
    expect(uses(language)).toEqual([]);
    expect(answerField(second)).toHaveValue("");
  });
});

describe("where rephrasing with AI is", () => {
  it.each(LANGUAGES)("is nowhere when it is off, in %s", async (language) => {
    cvAccount.rephrase = null;
    await openWith(language);
    expect(pageText()).toContain(CV_TEXT[language].phrasing.ideas.title);
    isMissing(language);
    expect(pageText()).not.toMatch(/\bAI\b/);
  });

  it("is in every section, and there is something to rephrase only with details", async () => {
    // Since 0032 the title is enough for the part, but not for this button.
    const hasNothingToRephrase = () => {
      expect(pageText()).toContain(own("en").title);
      expect(queryButton(own("en").start)).toBeNull();
    };
    aiSays({ suggestions: ["Built it for the club."] });
    for (const part of ["education", "projects", "activities", "awards", "skills"] as const) {
      const name = part === "skills" ? "name" : "title";
      cleanup();
      await openWith("en", { [name]: "" }, part);
      isMissing("en");
      type(part, name, "Synthetic");
      await settled();
      hasNothingToRephrase();
      type(part, "details", "  ");
      await settled();
      hasNothingToRephrase();
      type(part, "details", "I enjoy it at the club");
      await settled();
      await start("en");
      expect(askedAi().at(-1), part).toEqual({ section: part, title: "Synthetic", text: "I enjoy it at the club", language: "en", answers: [] });
      await press(uses("en")[0]);
      expect(field(part, "details")).toHaveValue("Built it for the club.");
      type(part, "details", "");
      await settled();
      hasNothingToRephrase();
      type(part, name, " ");
      await settled();
      isMissing("en");
    }
  });

  it("is not at the languages, the contact details and the preview", async () => {
    savedPart("languages", [entry("languages", { language: "English", level: "B2" })]);
    savedPart("contact", entry("contact", { name: "Synthetic" }));
    await openCv();
    for (const step of ["contact", "languages", "preview"] as const) {
      await goTo(step);
      await settled();
      isMissing("en");
    }
  });

  it("is not there for a student whose package cannot write", async () => {
    signedIn({ canEdit: false });
    cvAccount.rephrase = { services: [SERVICE] };
    savedPart("activities", [entry("activities", pick("en"))]);
    await openSite(CV, "en");
    await waitFor(() => expect(pageText()).toContain(ENTRY.en.title));
    await settled();
    isMissing("en");
  });
});

describe("what no longer fits goes away", () => {
  const { question, second, suggestions, answer } = ENTRY.en;
  const states: [string, Rephrased][] = [["a question", { question }], ["suggestions", { suggestions }], ["a failure", { fallback_reason: "invalid_output" }]];

  it.each(states.slice(0, 2).flatMap(([name, reply]) => (["title", "details"] as const).map((changed) => [name, changed, reply] as const)))(
    "%s, when the %s changes", async (_, changed, reply) => {
      await openWith("en");
      aiSays(reply);
      await start("en");
      expect(everything()).toContain(reply.question ?? reply.suggestions![0]);
      type("activities", changed, `${ENTRY.en[changed]} and more`);
      await settled();
      isAtStart("en");
      expect(askedAi(), "nothing is sent by itself").toHaveLength(1);
      await start("en");
      expect(askedAi()[1]).toMatchObject({ [changed === "title" ? "title" : "text"]: `${ENTRY.en[changed]} and more`, answers: [] });
    });

  it.each(states.slice(0, 2))("%s stays when a field changes that was not sent", async (_, reply) => {
    await openWith("en");
    aiSays(reply);
    await start("en");
    type("activities", "start", "2025");
    await settled();
    expect(everything()).toContain(reply.question ?? reply.suggestions![0]);
  });

  it.each(["title", "details"] as const)("an answer that comes after a change of the %s", async (changed) => {
    await openWith("en");
    for (const [, reply] of states) {
      const release = holdAi(reply);
      await start("en");
      type("activities", changed, `${field("activities", changed).value} x`);
      act(() => field("activities", changed).focus());
      await settled();
      await release();
      await settled();
      isAtStart("en");
      expect(pageText()).not.toContain(CV_TEXT.en.rephrase.working);
      expect(field("activities", changed), "the focus stays").toHaveFocus();
    }
    aiSays({ suggestions });
    await start("en");
    expect(uses("en")).toHaveLength(2);
  });

  it("a late answer does not take the place of a newer one", async () => {
    await openWith("en");
    const late = holdAi({ suggestions: [suggestions[0]] });
    await start("en");
    type("activities", "details", "I enjoy the club");
    await settled();
    const newer = holdAi({ question: second });
    await start("en");
    await late();
    expect(pageText()).not.toContain(suggestions[0]);
    expect(pageText(), "still waits for the newer one").toContain(CV_TEXT.en.rephrase.working);
    await newer();
    expect(answerField(second)).not.toBeNull();
    expect(uses("en")).toEqual([]);
  });

  describe("in another entry or step", () => {
    const SECOND = "Second synthetic entry";
    async function openTwo() {
      savedPart("activities", [entry("activities", { title: SECOND, details: "I like the choir" }), entry("activities", pick("en"))]);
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
      ["another entry", async () => { await open(SECOND); }],
      ["another step", async () => { await goTo("projects"); await settled(); }],
    ];

    it.each(ways.flatMap(([name, leave]) => states.map(([state, reply]) => [state, name, leave, reply] as const)))("%s, after %s was opened", async (_, __, leave, reply) => {
      await openTwo();
      aiSays(reply);
      await start("en");
      await leave();
      isGone("en");
      await goTo("activities");
      await open(ENTRY.en.title);
      isAtStart("en");
    });

    it.each(ways)("an answer that comes after %s was opened", async (_, leave) => {
      await openTwo();
      const release = holdAi({ suggestions });
      await start("en");
      await leave();
      await release();
      await settled();
      isGone("en");
      expect(pageText()).not.toContain(CV_TEXT.en.rephrase.working);
      await goTo("activities");
      for (const name of [SECOND, ENTRY.en.title]) {
        await open(name);
        isAtStart("en");
      }
    });

    it.each(ways)("the way back to the own text, after %s was opened", async (_, leave) => {
      await openTwo();
      aiSays({ suggestions });
      await start("en");
      await press(uses("en")[0]);
      expect(queryButton(CV_TEXT.en.rephrase.undo)).not.toBeNull();
      await leave();
      expect(queryButton(CV_TEXT.en.rephrase.undo)).toBeNull();
      await goTo("activities");
      await open(SECOND);
      expect(field("activities", "details")).toHaveValue("I like the choir");
      await open(ENTRY.en.title);
      expect(queryButton(CV_TEXT.en.rephrase.undo)).toBeNull();
      expect(field("activities", "details")).toHaveValue(suggestions[0]);
    });
  });

  it("the way back stays while the student types elsewhere, and goes when they type in the details", async () => {
    await openSuggestions("en");
    await press(uses("en")[0]);
    type("activities", "title", "New title");
    type("activities", "start", "2025");
    await settled();
    await press(button(CV_TEXT.en.rephrase.undo));
    expect(typed("activities")).toEqual(entry("activities", { title: "New title", start: "2025", details: ENTRY.en.details }));

    await start("en");
    await press(uses("en")[0]);
    type("activities", "details", `${suggestions[0]} Often.`);
    await settled();
    expect(queryButton(CV_TEXT.en.rephrase.undo)).toBeNull();
    await seconds(5);
    expect(savedContent("activities")).toEqual([entry("activities", { title: "New title", start: "2025", details: `${suggestions[0]} Often.` })]);
  });

  it("an answer in the field of a question that went away", async () => {
    await openWith("en");
    aiSays({ question });
    await start("en");
    fireEvent.change(answerField(question)!, { target: { value: answer } });
    type("activities", "details", "I enjoy the club");
    await settled();
    await start("en");
    expect(answerField(question)).toHaveValue("");
    expect(askedAi()[1].answers).toEqual([]);
  });
});

it("a used version can be rephrased again, and the way back still leads to the student's own text", async () => {
  await openSuggestions("en");
  await press(uses("en")[0]);
  await settled();
  aiSays({ suggestions: [ENTRY.en.suggestions[1]] });
  if (queryButton(CV_TEXT.en.rephrase.start)) await start("en");
  else await again("en");
  expect(askedAi().at(-1)).toMatchObject({ text: ENTRY.en.suggestions[0], answers: [] });
  await press(uses("en")[0]);
  expect(field("activities", "details")).toHaveValue(ENTRY.en.suggestions[1]);
  await press(button(CV_TEXT.en.rephrase.undo));
  expect(field("activities", "details")).toHaveValue(ENTRY.en.details);
  expect(queryButton(CV_TEXT.en.rephrase.undo)).toBeNull();
});

it("what the AI says is only text, and is kept nowhere in the browser", async () => {
  const code = "Built <img src=x onerror=alert(1)> the site.";
  await openWith("en");
  aiSays({ question: `${code.slice(0, -1)}, who used it?` }, { suggestions: [code, "Zzkept in the club."] });
  await start("en");
  expect(main().querySelector("img")).toBeNull();
  fireEvent.change(main().querySelector("textarea:focus")!, { target: { value: "zzanswer" } });
  await press(button(CV_TEXT.en.rephrase.continue));
  expect(main().querySelector("img")).toBeNull();
  expect(textOf(main())).toContain(code);
  await press(uses("en")[0]);
  expect(field("activities", "details")).toHaveValue(code);
  const kept = JSON.stringify([{ ...localStorage }, { ...sessionStorage }, visited, window.location.href, document.title]);
  expect(kept).not.toMatch(/zzkept|zzanswer|onerror|programming/iu);
  expect(server.sent.map(({ url }) => url).join(" ")).not.toMatch(/zz|programming/iu);
  expect(heading(1)).toHaveLength(1);
});
