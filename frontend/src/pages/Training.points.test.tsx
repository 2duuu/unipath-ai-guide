/**
 * Questions that help, points to look at again and what is easy to forget (docs/decisions/0029-cv-for-high-school-students.md).
 * Everything is real except HTTP and the clock. The tick that is drawn: e2e/training.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { textOf } from "@/test/quizResults";
import {
  CARDS, CV_TEXT, ORDER, SECTIONS, STEPS, allPuts, allText, button, entry, expectStep, expectWritten, field, fieldNames, goTo, heading, main, openCards, openCv, page,
  previewText, queryButton, querySteps, savedPart, screenOf, seconds, sheet, signedIn, titled, type, type Values,
} from "@/test/training";

const text = CV_TEXT.en;
vi.setConfig({ testTimeout: 30_000 }); // some go through every section, or make several PDFs
type Listed = (typeof ORDER)[number];
type Rule = keyof typeof text.points;

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
});
afterEach(resetClock);

/** Two complete entries for each section. */
const GOOD: Record<Listed, Values[]> = {
  education: [entry("education", { title: "Mathematics", details: "Algebra and logic" }), entry("education", { title: "Summer school", details: "Statistics" })],
  projects: [
    entry("projects", { title: "Weather station", start: "2025", details: "Wrote the program" }), entry("projects", { title: "School paper", start: "2024", details: "Edited two pages" }),
  ],
  activities: [
    entry("activities", { title: "Radio club", start: "2024", details: "Planned the meetings" }), entry("activities", { title: "Choir", start: "2023", details: "Sang in concerts" }),
  ],
  awards: [entry("awards", { title: "Olympiad", start: "2025" }), entry("awards", { title: "Certificate", start: "2024" })],
  languages: [entry("languages", { language: "Deutsch", level: "B2" }), entry("languages", { language: "Magyar", level: "native" })],
  skills: [entry("skills", { name: "Python", details: "For the station" }), entry("skills", { name: "Soldering", details: "Radio club" })],
};
/** With other values in one entry. */
const withValues = (part: Listed, index: number, values: Values) => GOOD[part].map((each, at) => (at === index ? { ...each, ...values } : each));

/** The points that say this: each is an item of a list. */
const pointsWith = (message: string) => page().queryAllByRole("listitem").filter((each) => textOf(each).includes(message) && !within(each).queryAllByRole("listitem").length);
function expectGood(language: Language, message: string) {
  const own = CV_TEXT[language];
  expect(pointsWith(message), message).toHaveLength(1);
  const [point] = pointsWith(message);
  expect(textOf(point)).toContain(own.good);
  expect(textOf(point)).not.toContain(own.toLookAt);
  expect(point.querySelectorAll("svg").length, "a picture beside the word").toBeGreaterThan(0);
  expect(within(point).queryByRole("button")).toBeNull();
}
function expectToLookAt(language: Language, message: string) {
  const own = CV_TEXT[language];
  expect(pointsWith(message), message).toHaveLength(1);
  const [point] = pointsWith(message);
  expect(textOf(point)).toContain(own.toLookAt);
  expect(point.querySelectorAll("svg").length, "a picture beside the words").toBeGreaterThan(0);
  const pressed = within(point).getByRole("button");
  expect(textOf(pressed)).toContain(message);
  return pressed;
}
const missing = (message: string) => expect(pageText()).not.toContain(message);
/** Opens the CV as saved in the account, at this section. */
async function openWith(part: Listed, content: Values[], language: Language = "en") {
  cleanup();
  savedPart(part, content);
  await openCv(language);
  await goTo(part, language);
}

// Each rule with the sections that have it, the values that break it, and the field that it is about.
const RULES: { rule: Rule; sections: Listed[]; broken: Values; about: string }[] = [
  { rule: "name", sections: ["education", "projects", "activities", "awards"], broken: { title: " " }, about: "title" },
  { rule: "name", sections: ["languages"], broken: { language: "" }, about: "language" },
  { rule: "name", sections: ["skills"], broken: { name: "" }, about: "name" },
  { rule: "when", sections: ["projects", "activities", "awards"], broken: { start: " " }, about: "start" },
  { rule: "did", sections: ["projects", "activities"], broken: { details: " \n" }, about: "details" },
  { rule: "used", sections: ["skills"], broken: { details: "" }, about: "details" },
  { rule: "level", sections: ["languages"], broken: { level: "" }, about: "level" },
];

describe.each(LANGUAGES)("the points to look at again in %s", (language) => {
  const own = CV_TEXT[language];

  it.each(RULES)("have the rule \"$rule\" for $sections, and open the entry it is about", async ({ rule, sections, broken, about }) => {
    const [good, toLookAt] = own.points[rule];
    for (const part of sections) {
      await openWith(part, GOOD[part], language);
      expect(pageText()).toContain(own.lookAgain);
      expect(pageText()).toContain(own.onlyIdeas);
      expectGood(language, good);
      missing(toLookAt);

      await openWith(part, withValues(part, 1, broken), language);
      missing(good);
      fireEvent.click(expectToLookAt(language, toLookAt));
      await waitFor(() => expect(field(part, about, language)).toHaveFocus());
      const other = fieldNames(part).find((name) => name !== about && GOOD[part][1][name])!;
      expect(field(part, other, language), `the second entry of ${part}`).toHaveValue(GOOD[part][1][other]);
      // It becomes good while the student types.
      type(part, about, GOOD[part][1][about], language);
      await waitFor(() => expectGood(language, good));
      missing(toLookAt);
    }
  });

  it("are not there for the other sections", async () => {
    for (const part of ORDER) {
      await openWith(part, GOOD[part], language);
      for (const rule of ["when", "did", "used", "level"] as const) {
        if (RULES.some((each) => each.rule === rule && each.sections.includes(part))) continue;
        for (const message of own.points[rule]) missing(message);
      }
    }
  });

  it("know long texts and equal beginnings", async () => {
    const [short, long] = own.points.long;
    const [different, equal] = own.points.begin;
    await openWith("projects", withValues("projects", 1, { details: "x".repeat(401) }), language);
    fireEvent.click(expectToLookAt(language, long));
    await waitFor(() => expect(field("projects", "details", language)).toHaveFocus());
    expect(field("projects", "title", language)).toHaveValue("School paper");
    missing(short);

    await openWith("projects", ["One", "Two", "Three"].map((title) => entry("projects", { title, start: "2025", details: `Worked on ${title}` })), language);
    fireEvent.click(expectToLookAt(language, say(equal, { word: "Worked" })));
    await waitFor(() => expect(field("projects", "details", language)).toHaveFocus());
    expect(field("projects", "title", language)).toHaveValue("Three");
    missing(different);
    type("projects", "details", "Built it", language);
    await waitFor(() => expectGood(language, different));
  });

  it("find what is still to fill in", async () => {
    await openWith("projects", withValues("projects", 1, { place: "with [name of the club]" }), language);
    fireEvent.click(expectToLookAt(language, say(own.toFillIn, { text: "[name of the club]" })));
    await waitFor(() => expect(field("projects", "place", language)).toHaveFocus());
    expect(field("projects", "title", language)).toHaveValue("School paper");
    type("projects", "place", "with the club", language);
    await waitFor(() => missing(say(own.toFillIn, { text: "" }).slice(0, 20)));
  });

  it("are shown only for a section that is written, and what is easy to forget only before", async () => {
    await openCv(language);
    for (const part of ORDER) {
      await goTo(part, language);
      missing(own.lookAgain);
      missing(own.onlyIdeas);
      expect(pageText()).toContain(own.easy);
      expect(pageText()).toContain(own.easyExamples[part]);
      for (const other of ORDER.filter((each) => each !== part)) missing(own.easyExamples[other]);
      if (part === "awards") expect(pageText()).toContain(own.noAwards);
      else missing(own.noAwards);

      const name = fieldNames(part)[0];
      type(part, name, "Synthetic", language);
      await waitFor(() => expect(pageText()).toContain(own.lookAgain));
      if (part === "awards") expect(pageText()).toContain(own.easyExamples.awards);
      else missing(own.easyExamples[part]);
      missing(own.noAwards);
      type(part, name, " ", language);
      await waitFor(() => missing(own.lookAgain));
    }
  });

  it("have questions, one at a time, that are never saved or part of the CV", async () => {
    screenOf(1280);
    await openCv(language);
    const all = Object.values(own.questions).flat();
    const shown = () => all.filter((question) => pageText().includes(question));
    for (const step of STEPS.slice(0, -1)) {
      await goTo(step, language);
      const questions = (own.questions as Record<string, string[]>)[step];
      if (!questions) {
        expect(shown(), step).toEqual([]);
        expect(queryButton(own.anotherQuestion), step).toBeNull();
        continue;
      }
      const part = step as Listed;
      expect(page().getByRole("tab", { name: own.phrasing.tabs.question })).toHaveAttribute("aria-selected", "true"); // 0030
      expect(pageText()).toContain(own.notEvery);
      for (const question of [...questions, questions[0]]) {
        expect(shown(), step).toEqual([question]);
        const [where] = page().getAllByText((_, element) => textOf(element!) === question);
        expect(field(part, "details", language).compareDocumentPosition(where) & Node.DOCUMENT_POSITION_FOLLOWING, "it stands under the field").toBeTruthy();
        expect(field(part, "details", language)).toHaveValue("");
        fireEvent.click(button(own.anotherQuestion));
      }
      expect(allText(sheet(language))).not.toContain(questions[1]);
    }
    await seconds(3);
    expect(allPuts()).toEqual([]);
    expectWritten(language);
  });

  it("frighten nobody: no score, and nothing about jobs or recruiters", async () => {
    screenOf(1280);
    const check = (where: string) => {
      const shown = main().textContent!;
      expect(shown, where).not.toMatch(new RegExp(own.score, "iu"));
      expect(shown, where).not.toMatch(new RegExp(own.work, "iu"));
      expect(shown, where).not.toMatch(new RegExp(own.claims, "iu"));
      expect(main().querySelectorAll("progress, meter, [role=progressbar], [role=meter]"), where).toHaveLength(0);
    };
    await openCv(language);
    for (const step of STEPS) {
      await goTo(step, language);
      check(`${step}, not written`);
    }
    cleanup();
    for (const part of ORDER) savedPart(part, withValues(part, 1, { [fieldNames(part)[0]]: "" }));
    await openCv(language);
    for (const step of STEPS) {
      await goTo(step, language);
      check(`${step}, written`);
    }
    cleanup();
    await openCards(language);
    await waitFor(() => expect(pageText()).toContain(own.cards[1]));
    check(CARDS);
  });
});

describe("the points", () => {
  const [short, long] = text.points.long;
  const [different, equal] = text.points.begin;

  it.each(["education", "projects", "activities", "awards", "skills"] as const)("call a text of 400 characters short and one of 401 long, in %s", async (part) => {
    await openWith(part, withValues(part, 0, { details: "x".repeat(400) }));
    expectGood("en", short);
    await openWith(part, withValues(part, 0, { details: "x".repeat(401) }));
    expectToLookAt("en", long);
  });

  it("say nothing about texts that are not there", async () => {
    await openWith("awards", GOOD.awards);
    for (const message of [short, long, different]) missing(message);
    await openWith("awards", withValues("awards", 0, { details: "Second stage" }));
    expectGood("en", short);
    missing(different); // one line alone
    await openWith("awards", withValues("awards", 0, { details: "Second stage\nPrepared alone" }));
    expectGood("en", different);
  });

  /** Entries with these details. */
  const begins = (...details: string[]) => details.map((each, index) => entry("education", { title: `Entry ${index + 1}`, details: each }));
  it.each([
    ["two equal beginnings", ["Worked here", "Worked there", "Built it"]],
    ["beginnings that only look alike", ["Work here", "Worked there", "Working on it"]],
    ["words of two letters", ["Am scris", "Am citit", "Am cântat"]],
    ["equal words later in the text", ["One worked", "Two worked", "Three worked"]],
  ])("accept %s", async (_, details) => {
    await openWith("education", begins(...details));
    expectGood("en", different);
  });
  it.each([
    ["three entries, in any case", ["worked here", "Worked there", "WORKED again"], "WORKED", "Entry 3"],
    ["words of three letters", ["Led it", "Led them", "Led us"], "Led", "Entry 3"],
    ["letters with accents", ["Învățat singur", "învățat aici", "Învățat acolo"], "Învățat", "Entry 3"],
    ["three lines of one entry", ["Built one\nBuilt two\nBuilt three", "Other"], "Built", "Entry 1"],
    ["lines of two entries, with others between them", ["Built one\nOther\n\nBuilt two", "New\nBuilt three"], "Built", "Entry 2"],
    ["more than three", ["Built 1", "Built 2", "Built 3", "Built 4"], "Built", "Entry 3"],
  ])("see %s", async (_, details, word, title) => {
    await openWith("education", begins(...details));
    fireEvent.click(expectToLookAt("en", say(equal, { word })));
    await waitFor(() => expect(field("education", "details")).toHaveFocus());
    expect(field("education", "title")).toHaveValue(title);
  });

  it.each([
    ["details", "...", "..."], ["details", "First line\n…\nThird line", "…"], ["place", "...", "..."], ["title", "xxx", "xxx"],
    ["details", "At XXXX school", "XXXX"], ["details", "TODO: the result", "TODO"], ["start", "[year]", "[year]"],
    ["details", "Lorem ipsum dolor", "Lorem ipsum"],
  ])("find something to fill in, in %s: %j", async (name, value, found) => {
    await openWith("projects", withValues("projects", 1, { [name]: value }));
    fireEvent.click(expectToLookAt("en", say(text.toFillIn, { text: found })));
    await waitFor(() => expect(field("projects", name)).toHaveFocus());
    expect(field("projects", name)).toHaveValue(value);
  });
  it.each(["And so on...", "Wait… then go", "Size xx", "foxxxy", "todo lists for the class", "a ] and [", "Ipsum"])("find nothing to fill in, in %j", async (value) => {
    await openWith("projects", withValues("projects", 1, { details: value }));
    expect(pageText()).toContain(text.lookAgain);
    missing(say(text.toFillIn, { text: "" }).slice(0, 20));
  });

  it("open the first entry that a rule is about", async () => {
    await openWith("projects", [entry("projects", { title: "Good", start: "2025", details: "Did it" }), entry("projects", { title: "First" }), entry("projects", { title: "Second" })]);
    fireEvent.click(expectToLookAt("en", text.points.when[1]));
    await waitFor(() => expect(field("projects", "start")).toHaveFocus());
    expect(field("projects", "title")).toHaveValue("First");
  });

  it("do not count a new entry that is still blank", async () => {
    await openWith("projects", GOOD.projects);
    fireEvent.click(button(text.add));
    for (const rule of ["name", "when", "did"] as const) expectGood("en", text.points[rule][0]);
  });

  it("are not read out while the student types, and stop nobody", async () => {
    await openWith("projects", withValues("projects", 0, { start: "" }));
    const list = expectToLookAt("en", text.points.when[1]).closest("ul, ol")!;
    expect(list.closest("[role=status], [role=alert], [aria-live]:not([aria-live=off])")).toBeNull();
    expect(list.querySelector("[role=status], [role=alert], [aria-live]:not([aria-live=off])")).toBeNull();
    fireEvent.click(button(text.next));
    await waitFor(() => expectStep("en", "activities"));
    await goTo("preview");
    expect(button(text.download)).toBeEnabled();
    missing(text.lookAgain);
  });
});

describe("awards", () => {
  it("are never missing: they do not count, and the CV opens at another section", async () => {
    savedPart("awards", titled("awards", "Synthetic olympiad"));
    await openCards("en");
    await waitFor(() => expect(pageText()).toContain(text.notStarted));
    expect(main().querySelector<HTMLElement>("[data-testid=training-sheet][data-total]")!.dataset).toMatchObject({ written: "0", total: "5" });
    cleanup();
    await openCv();
    expectStep("en", "education");
    expectWritten("en", "awards"); // but the step is ticked
    await goTo("preview");
    expect(previewText()).toContain("Synthetic olympiad");
    expect(button(text.download)).toBeEnabled();

    cleanup();
    savedPart("awards", []);
    for (const part of SECTIONS) savedPart(part, GOOD[part]);
    await openCards("en");
    await waitFor(() => expect(pageText()).toContain(say(text.progress, { n: 5, total: 5 })));
    cleanup();
    await openCv();
    expectStep("en", "preview");
    missing(text.notWritten);
    // With another section missing, the line in the preview names only that one.
    cleanup();
    savedPart("skills", []);
    await openCv();
    await goTo("preview");
    expect(pageText()).toContain(text.notWritten);
    const inPreview = (part: "awards" | "skills") => page().queryAllByRole("button", { name: text.parts[part] }).filter((each) => !querySteps()!.contains(each));
    expect(inPreview("skills")).toHaveLength(1);
    expect(inPreview("awards")).toEqual([]);
    expect(heading(3, text.parts.awards)).toEqual([]);
  });

  it("are saved like the other sections", async () => {
    await openCv();
    await goTo("awards");
    const award = entry("awards", { title: "Synthetic olympiad", place: "Example county", start: "2025", details: "Second stage" });
    for (const [name, value] of Object.entries(award)) type("awards", name, value);
    await seconds(2.1);
    await waitFor(() => expect(allPuts().map(({ url, data }) => [url, JSON.parse(data)])).toEqual([["/api/training/cv/awards", { content: [award], revision: null }]]));
  });
});
