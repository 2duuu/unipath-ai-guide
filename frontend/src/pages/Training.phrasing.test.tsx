/**
 * Phrasing help under "Details" and ideas for the student's own sentences (docs/decisions/0030-phrasing-help-in-the-cv.md), with the
 * rule `wish` of 0031.
 * Everything is real except HTTP and the clock. The rules themselves: lib/cvPhrasing.test.ts. With a real keyboard: e2e/training.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { phrasingOf } from "@/test/phrasing";
import { textOf } from "@/test/quizResults";
import {
  CV_TEXT, allPuts, allText, button, chooseTitles, entry, field, goTo, main, openCv, page, queryButton, savedPart, screenOf, seconds, sheet, signedIn, titled, type, typed, type Values,
} from "@/test/training";

vi.setConfig({ testTimeout: 30_000 }); // some go through every section
const HELPED = ["education", "projects", "activities", "awards", "skills"] as const;
type Helped = (typeof HELPED)[number];
type Tab = "question" | "ways" | "example";
const TABS: Tab[] = ["question", "ways", "example"];
const LIVE = "[role=status], [role=alert], [role=log], [aria-live]:not([aria-live=off])";

/** An activity with the topic sport and four ideas, in the order of the text. */
const SPORT: Record<Language, { title: string; details: string; ideas: [string, string][]; before: string; music: string; plain: string }> = {
  en: {
    title: "Football team", details: "Responsible for 2 teams. I am very motivated. Wrote etc. there",
    ideas: [["duty", "Responsible for"], ["empty", "very"], ["claim", "motivated"], ["vague", "etc"]],
    /** Has one more idea in front, for the rule "part". */
    before: "Took part in it. ", music: "Choir", plain: "Trained 12 children for the club",
  },
  ro: {
    title: "Echipa de fotbal", details: "Responsabil de 2 echipe. Eram foarte motivat. Am scris etc. acolo",
    ideas: [["duty", "Responsabil de"], ["empty", "foarte"], ["claim", "motivat"], ["vague", "etc"]],
    before: "Am participat la el. ", music: "Corul", plain: "Am antrenat 12 copii la club",
  },
};

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  screenOf(1280);
});
afterEach(resetClock);

const tab = (language: Language, name: Tab) => within(page().getByRole("tablist", { name: phrasingOf(language).label })).getByRole("tab", { name: CV_TEXT[language].phrasing.tabs[name] });
/** What a mouse does to a tab. */
async function openTab(language: Language, name: Tab) {
  const target = tab(language, name);
  fireEvent.mouseDown(target);
  act(() => target.focus());
  fireEvent.mouseUp(target);
  fireEvent.click(target);
  await waitFor(() => expectOpen(language, name));
}
/** One tab is open, and shows one part that has its name. */
function expectOpen(language: Language, name: Tab) {
  for (const each of TABS) expect(tab(language, each), each).toHaveAttribute("aria-selected", String(each === name));
  expect(page().getAllByRole("tabpanel")).toEqual([page().getByRole("tabpanel", { name: CV_TEXT[language].phrasing.tabs[name] })]);
}
const panel = () => page().getByRole("tabpanel");
/** Whether it shows the text, however it is marked up: a gap can have its own element. */
const bare = (text: string) => text.replace(/\s+/g, "");
const has = (where: Element, text: string) => bare(where.textContent!).includes(bare(text));
const missing = (text: string) => expect(pageText()).not.toContain(text);
/** The language of a text for a screen reader: that of the smallest part with it. */
function langOf(where: HTMLElement, text: string) {
  const found = [where, ...where.querySelectorAll<HTMLElement>("*")].filter((each) => has(each, text));
  expect(found, text).not.toEqual([]);
  return found.at(-1)!.closest("[lang]")!.getAttribute("lang");
}
/** The help that the open tabs show, in the language of the entry. */
async function expectHelp(language: Language, name: string, entryLanguage: Language) {
  const own = CV_TEXT[language];
  const { ways, verbs, before, after } = phrasingOf(entryLanguage).help[name];
  await openTab(language, "ways");
  for (const text of [...ways, ...verbs]) expect(langOf(panel(), text), text).toBe(entryLanguage);
  for (const text of [own.phrasing.waysHint, own.phrasing.ideas.words]) expect(langOf(panel(), text), text).toBe(language);
  await openTab(language, "example");
  for (const text of [before, after]) expect(langOf(panel(), text), text).toBe(entryLanguage);
  for (const text of [own.example, own.phrasing.before, own.phrasing.after, phrasingOf(language).why[name]]) expect(textOf(panel()), text).toContain(text);
  expect(langOf(panel(), phrasingOf(language).why[name])).toBe(language);
}

/** The part with the ideas, or null. */
function queryIdeas(language: Language) {
  const { title } = CV_TEXT[language].phrasing.ideas;
  const [found] = page().queryAllByText((_, element) => textOf(element!) === title);
  if (!found) return null;
  let box = found;
  const isWhole = () => queryIn(box, CV_TEXT[language].phrasing.ideas.show) || textOf(box).includes(CV_TEXT[language].phrasing.ideas.none);
  while (!isWhole() && box !== main()) box = box.parentElement!;
  return box;
}
const queryIn = (box: HTMLElement, name: string) => within(box).queryByRole("button", { name });
function ideas(language: Language) {
  const found = queryIdeas(language);
  expect(found, "the ideas").not.toBeNull();
  return found!;
}
/** The part may follow the typing after a second. */
const settled = () => seconds(1.1);
function expectIdea(language: Language, n: number, total: number, rule: string, quote: string) {
  const own = CV_TEXT[language].phrasing.ideas;
  // The browser draws the marks of a <q>.
  const box = ideas(language).cloneNode(true) as HTMLElement;
  box.querySelectorAll("q").forEach((each) => each.replaceWith(`“${each.textContent}”`));
  const shown = textOf(box);
  expect(shown).toContain(say(own.count, { n, total }));
  expect(shown).toContain(phrasingOf(language).ideas.advice[rule]);
  for (const [name, advice] of Object.entries(phrasingOf(language).ideas.advice)) if (name !== rule) expect(shown, "one at a time").not.toContain(advice);
  if (quote) expect(shown).toMatch(new RegExp(`[„“"«]\\s?${quote}\\s?[”"»]`, "u"));
  else expect(shown, "nothing is quoted").not.toMatch(/[„“"«]\s*[”"»]/u);
  expect(shown).not.toContain(own.none);
  expect(queryButton(own.show)).not.toBeNull();
  expect(queryButton(own.next) !== null, "a next one").toBe(total > 1);
}
const next = (language: Language) => fireEvent.click(button(CV_TEXT[language].phrasing.ideas.next));
/** Opens the CV with this entry. */
async function openWith(part: Helped, values: Values, language: Language = "en") {
  cleanup();
  savedPart(part, [entry(part, values)]);
  await openCv(language);
  await goTo(part, language);
  await settled();
}
/** Presses "Show it in my text" and gives back what is selected, and where. */
async function shown(part: Helped, name: string, language: Language) {
  fireEvent.click(button(CV_TEXT[language].phrasing.ideas.show));
  await waitFor(() => expect(field(part, name, language)).toHaveFocus());
  const { value, selectionStart, selectionEnd } = field(part, name, language);
  return { start: selectionStart, text: value.slice(selectionStart!, selectionEnd!) };
}

describe.each(LANGUAGES)("the help under the details in %s", (language) => {
  const own = CV_TEXT[language];

  it("has three tabs in every section with details, with the question first", async () => {
    await openCv(language);
    for (const part of HELPED) {
      await goTo(part, language);
      expect(within(page().getByRole("tablist")).getAllByRole("tab").map(textOf)).toEqual(TABS.map((name) => own.phrasing.tabs[name]));
      expectOpen(language, "question");
      expect(field(part, "details", language).compareDocumentPosition(page().getByRole("tablist")) & Node.DOCUMENT_POSITION_FOLLOWING, "under the field").toBeTruthy();
      expect(textOf(panel())).toContain((own.questions as Record<string, string[]>)[part][0]);
      missing(say(own.phrasing.topic, { topic: "" }).trim());
      await expectHelp(language, part, "en"); // the titles in the PDF are English at first
      missing((own.questions as Record<string, string[]>)[part][0]);
    }
    for (const part of ["contact", "languages", "preview"] as const) {
      await goTo(part, language);
      expect(page().queryAllByRole("tab"), part).toEqual([]);
      expect(queryIdeas(language), part).toBeNull();
    }
  });

  it("opens its tabs with the arrow keys", async () => {
    await openCv(language);
    await goTo("projects", language);
    act(() => tab(language, "question").focus());
    const press = async (key: string, expected: Tab) => {
      fireEvent.keyDown(document.activeElement!, { key, code: key });
      await seconds(0.1);
      await waitFor(() => expect(tab(language, expected)).toHaveFocus());
      expectOpen(language, expected);
      expect(TABS.filter((name) => tab(language, name).tabIndex === 0), "one stop for the Tab key").toEqual([expected]);
    };
    await press("ArrowRight", "ways");
    await press("ArrowRight", "example");
    await press("ArrowRight", "question");
    await press("ArrowLeft", "example");
    await press("ArrowLeft", "ways");
  });

  it.each(["projects", "activities"] as const)("asks about the topic first, in %s", async (part) => {
    const { questions, topics } = phrasingOf(language);
    const ofSection = own.questions[part];
    const all = [...Object.values(questions).flat(), ...ofSection];
    const asked = () => all.filter((question) => textOf(panel()).includes(question));
    await openCv(language);
    await goTo(part, language);
    fireEvent.click(button(own.anotherQuestion));
    expect(asked()).toEqual([ofSection[1]]);

    type(part, "title", SPORT[language].title, language);
    await settled();
    expect(pageText()).toContain(say(own.phrasing.topic, { topic: topics.sport }));
    for (const question of [...questions.sport, ...ofSection, questions.sport[0]]) {
      expect(asked()).toEqual([question]);
      fireEvent.click(button(own.anotherQuestion));
    }
    expect(asked()).toEqual([questions.sport[1]]);
    // The same topic goes on, a new one starts again.
    type(part, "title", `${SPORT[language].title} 2`, language);
    await settled();
    expect(asked()).toEqual([questions.sport[1]]);
    type(part, "title", SPORT[language].music, language);
    await settled();
    expect(asked()).toEqual([questions.music[0]]);
    expect(pageText()).toContain(say(own.phrasing.topic, { topic: topics.music }));
    missing(say(own.phrasing.topic, { topic: topics.sport }));
    type(part, "title", "Synthetic", language);
    await settled();
    expect(asked()).toEqual([ofSection[0]]);
    missing(say(own.phrasing.topic, { topic: "" }).trim());
  });

  it("keeps the open tab when the topic changes", async () => {
    await openWith("activities", { title: SPORT[language].title, details: SPORT[language].plain }, language);
    await openTab(language, "ways");
    expect(has(panel(), phrasingOf(language).help.sport.ways[0])).toBe(true);
    type("activities", "title", SPORT[language].music, language);
    await settled();
    expectOpen(language, "ways");
    expect(has(panel(), phrasingOf(language).help.music.ways[0])).toBe(true);
    expect(has(main(), phrasingOf(language).help.sport.ways[0])).toBe(false);
  });

  it.each(LANGUAGES)("gives words in the language of an entry in %s, and speaks that of the page", async (entryLanguage) => {
    const { title, details, ideas: [[rule, quote], [without]] } = SPORT[entryLanguage];
    await openWith("activities", { title, details }, language);
    expect(textOf(panel())).toContain(phrasingOf(language).questions.sport[0]);
    expect(langOf(panel(), phrasingOf(language).questions.sport[0])).toBe(language);
    await expectHelp(language, "sport", entryLanguage);
    await openTab(language, "question");

    expectIdea(language, 1, 4, rule, quote);
    const verbs = phrasingOf(entryLanguage).help.sport.verbs;
    for (const text of [quote, ...verbs]) expect(langOf(ideas(language), text), text).toBe(entryLanguage);
    for (const text of [own.phrasing.ideas.words, phrasingOf(language).ideas.advice[rule]]) expect(langOf(ideas(language), text), text).toBe(language);
    // Only some rules have words to try.
    next(language);
    expect(textOf(ideas(language))).toContain(phrasingOf(language).ideas.advice[without]);
    missing(own.phrasing.ideas.words);
  });

  it("uses the language of the titles for an entry that shows none", async () => {
    savedPart("skills", titled("skills", "Python")); // an empty CV has no titles to choose
    await openCv(language);
    for (const titles of ["ro", "en"] as const) {
      await goTo("preview", language);
      chooseTitles(language, titles);
      await goTo("projects", language);
      await expectHelp(language, "projects", titles);
    }
  });
});

describe.each(LANGUAGES)("the ideas for the student's sentences in %s", (language) => {
  const own = CV_TEXT[language].phrasing.ideas;
  const { title, details, ideas: expected, before, plain } = SPORT[language];

  it("come one at a time, and select their words in the text", async () => {
    await openWith("activities", { title, details }, language);
    for (const [index, [rule, quote]] of [...expected, expected[0]].entries()) {
      expectIdea(language, (index % 4) + 1, 4, rule, quote);
      expect(await shown("activities", "details", language)).toEqual({ start: details.indexOf(quote), text: quote });
      next(language);
    }
    expect(typed("activities", language), "nothing is written").toEqual(entry("activities", { title, details }));
    await seconds(3);
    expect(allPuts()).toEqual([]);
  });

  it("go away when they are dealt with, and stay open while the student types elsewhere", async () => {
    const write = async (text: string) => {
      type("activities", "details", text, language);
      await settled();
    };
    await openWith("activities", { title, details }, language);
    next(language);
    expectIdea(language, 2, 4, ...expected[1]);
    const without = details.replace(`${expected[1][1]} `, "");
    await write(without);
    expectIdea(language, 2, 3, ...expected[2]);
    // One more idea in front: the same one stays open, at its new place.
    await write(before + without);
    expectIdea(language, 3, 4, ...expected[2]);
    expect(await shown("activities", "details", language)).toEqual({ start: (before + without).indexOf(expected[2][1]), text: expected[2][1] });
    // After the last comes the first.
    next(language);
    expectIdea(language, 4, 4, ...expected[3]);
    await write((before + without).replace("etc. ", ""));
    expectIdea(language, 1, 3, "part", before.split(" ").slice(0, 3).join(" "));
    await write(plain);
    expect(textOf(ideas(language))).toContain(own.none);
    for (const gone of [own.show, own.next]) expect(queryButton(gone)).toBeNull();
  });

  it("keep the first one open too when a new one comes before it", async () => {
    await openWith("activities", { title, details }, language);
    expectIdea(language, 1, 4, ...expected[0]);
    type("activities", "details", before + details, language);
    await settled();
    expectIdea(language, 2, 5, ...expected[0]);
  });

  it("are there only with details or something to say", async () => {
    await openWith("activities", { title }, language);
    expect(queryIdeas(language)).toBeNull();
    missing(own.none);
    type("activities", "details", plain, language);
    await settled();
    expect(textOf(ideas(language))).toContain(own.none);
    type("activities", "details", "", language);
    await settled();
    expect(queryIdeas(language)).toBeNull();
    for (const part of HELPED) {
      await openWith(part, { details: plain }, language);
      expect(textOf(ideas(language)), part).toContain(own.none);
    }
  });

  it("can be about a name, a long sentence or the whole text", async () => {
    await openWith("skills", { name: "Computer" }, language);
    expectIdea(language, 1, 1, "broad", "Computer");
    expect(await shown("skills", "name", language)).toEqual({ start: 0, text: "Computer" });

    const long = Array.from({ length: 26 }, (_, index) => `Word${index + 1}`).join(" ");
    await openWith("education", { title: "Synthetic", details: `2025. ${long}` }, language);
    expectIdea(language, 1, 1, "long", "Word1 Word2 Word3 Word4 Word5 ?…");
    expect(await shown("education", "details", language)).toEqual({ start: 6, text: long });

    const plainTeam = { en: "We built robots for the whole school", ro: "Noi am construit roboți pentru toată școala" }[language];
    await openWith("projects", { title: "Synthetic", details: plainTeam }, language);
    for (const [index, rule] of ["team", "number"].entries()) {
      expectIdea(language, index + 1, 2, rule, "");
      expect(await shown("projects", "details", language)).toEqual({ start: 0, text: plainTeam });
      next(language);
    }
  });

  it("are about the open entry", async () => {
    cleanup();
    savedPart("activities", [entry("activities", { title: "First", details: plain }), entry("activities", { title: "Second", details })]);
    await openCv(language);
    await goTo("activities", language);
    const open = async (name: string) => {
      if (typed("activities", language).title !== name) fireEvent.click(button(name));
      await settled();
    };
    await open("Second");
    expectIdea(language, 1, 4, ...expected[0]);
    await open("First");
    expect(textOf(ideas(language))).toContain(own.none);
  });
});

describe.each(LANGUAGES)("a sentence that says what the student likes, in %s", (language) => {
  const own = CV_TEXT[language].phrasing;
  const WISH = { en: { details: "I enjoy playing in the club", quote: "I enjoy" }, ro: { details: "Îmi place să joc la club", quote: "Îmi place" } };

  it.each(LANGUAGES)("shows two ways to say it for an entry in %s", async (entryLanguage) => {
    const { details, quote } = WISH[entryLanguage];
    const { help } = phrasingOf(entryLanguage);
    const cases: [Helped, Values, string][] = [
      ["activities", { title: SPORT[entryLanguage].title, details }, "sport"], ["projects", { title: "Synthetic", details }, "projects"],
      ["education", { title: SPORT[entryLanguage].title, details }, "education"], ["awards", { details }, "awards"], ["skills", { details }, "skills"],
    ];
    for (const [part, values, name] of cases) {
      await openWith(part, values, language);
      expect(textOf(ideas(language)), part).toContain(own.wish);
      expect(langOf(ideas(language), quote), part).toBe(entryLanguage);
      const [first, ...lastTwo] = help[name].ways;
      expect(has(ideas(language), first), "only the last two").toBe(false);
      for (const way of lastTwo) expect(langOf(ideas(language), way), way).toBe(entryLanguage);
      expect(langOf(ideas(language), own.tabs.ways)).toBe(language);
      expect(textOf(ideas(language)), "no single words").not.toContain(own.ideas.words);
      expect(typed(part, language).details, "nothing is written").toBe(details);
    }
  });

  it("shows them for no other idea", async () => {
    const { title, details, ideas: expected } = SPORT[language];
    await openWith("activities", { title, details }, language);
    for (const [index, [rule, quote]] of expected.entries()) {
      expectIdea(language, index + 1, 4, rule, quote);
      expect(textOf(ideas(language))).not.toContain(own.tabs.ways);
      for (const way of phrasingOf(language).help.sport.ways) expect(has(ideas(language), way)).toBe(false);
      next(language);
    }
  });
});

it("nothing of the help is written into the fields, saved or shown in the CV", async () => {
  for (const language of LANGUAGES) {
    const { title, details } = SPORT[language];
    await openWith("activities", { title, details }, language);
    // The number of pages comes a moment after the CV itself.
    await waitFor(() => expect(allText(sheet(language))).toContain(CV_TEXT[language].onePage), { timeout: 5_000 });
    const cv = allText(sheet(language));
    for (const name of TABS) {
      await openTab(language, name);
      const { ways, verbs, before, after } = phrasingOf(language).help.sport;
      for (const text of [...ways, ...verbs, before, after]) for (const each of [...panel().querySelectorAll("*")].filter((part) => has(part, text))) fireEvent.click(each);
    }
    next(language);
    fireEvent.click(button(CV_TEXT[language].phrasing.ideas.show));
    await seconds(3);
    expect(typed("activities", language)).toEqual(entry("activities", { title, details }));
    expect(allText(sheet(language))).toBe(cv);
    expect(allPuts()).toEqual([]);
    expect(JSON.stringify([{ ...localStorage }, { ...sessionStorage }, window.location.href])).not.toMatch(/Responsib|Responsabil|sport|football/iu);
  }
});

it("nothing is read out while the student types, whatever the topic and the ideas become", async () => {
  await openCv();
  await goTo("activities");
  const read: string[] = [];
  const observer = new MutationObserver((changes) => {
    for (const { target, addedNodes } of changes) {
      const element = target instanceof Element ? target : target.parentElement;
      const live = [element?.closest(LIVE), ...[...addedNodes].flatMap((node) => (node instanceof Element ? [node.matches(LIVE) ? node : null, ...node.querySelectorAll(LIVE)] : []))];
      read.push(...live.map((each) => (each ? textOf(each) : "")).filter(Boolean));
    }
  });
  observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  type("activities", "title", SPORT.en.title);
  await settled();
  for (const text of ["Responsible for", "Responsible for things", SPORT.en.details, SPORT.en.plain]) {
    type("activities", "details", text);
    await settled();
  }
  type("activities", "title", SPORT.en.music);
  await settled();
  observer.disconnect();
  expect(textOf(panel())).toContain(phrasingOf("en").questions.music[0]);
  expect(textOf(ideas("en"))).toContain(CV_TEXT.en.phrasing.ideas.none);
  expect(read).toEqual([]);
});

it.each(LANGUAGES)("the help gives no score, and speaks of no AI, jobs or mistakes, in %s", async (language) => {
  const own = CV_TEXT[language];
  const { title, details, ideas: expected, plain } = SPORT[language];
  const check = () => {
    const seen = main().textContent!;
    for (const pattern of [own.claims, own.score, own.work, { en: "mistake|\\berrors?\\b|perfect", ro: "greșeal|eroare|erori|perfect" }[language]]) expect(seen).not.toMatch(new RegExp(pattern, "iu"));
    expect(main().querySelectorAll("progress, meter, [role=progressbar], [role=meter]")).toHaveLength(0);
  };
  await openWith("activities", { title, details }, language);
  for (const name of TABS) {
    await openTab(language, name);
    check();
  }
  for (const [rule] of expected) {
    expect(textOf(ideas(language))).toContain(phrasingOf(language).ideas.advice[rule]);
    check();
    next(language);
  }
  type("activities", "details", plain, language);
  await settled();
  expect(textOf(ideas(language))).toContain(own.phrasing.ideas.none);
  check();
});

it("a gap that is left in the text is a point to look at again", async () => {
  await openCv();
  await goTo("activities");
  type("activities", "title", "Synthetic");
  const [way] = phrasingOf("en").help.activities.ways;
  type("activities", "details", way);
  await settled();
  expect(pageText()).toContain(say(CV_TEXT.en.toFillIn, { text: /\[[^\]]*\]/.exec(way)![0] }));
});

it("a new entry has the help of the section, and no ideas yet", async () => {
  savedPart("activities", titled("activities", SPORT.en.title));
  await openCv();
  await goTo("activities");
  fireEvent.click(button(CV_TEXT.en.add));
  await settled();
  expect(textOf(panel())).toContain(CV_TEXT.en.questions.activities[0]);
  missing(say(CV_TEXT.en.phrasing.topic, { topic: "" }).trim());
  expect(queryIdeas("en")).toBeNull();
});
