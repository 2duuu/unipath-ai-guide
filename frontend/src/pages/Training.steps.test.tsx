/**
 * The steps of the CV, its fields and entries (docs/decisions/0028-cv-and-letter-training.md, "Page /cv-and-letter-training/cv").
 * Everything is real except HTTP and the clock. Saving: Training.saving.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import {
  CV_TEXT, SECTIONS, STEPS, allPuts, answering, button, canPress, closedEntries, entry, expectStep, expectWritten, field, fieldNames, flush, goTo, heading,
  openCv, page, puts, queryButton, queryField, savedContent, savedPart, savedTitles, seconds, signedIn, stepButtons, stepName, titled, type, typed,
} from "@/test/training";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
});
afterEach(resetClock);
const text = CV_TEXT.en;
const LONG = { name: 200, email: 200, title: 200, place: 200, language: 200, phone: 40, start: 40, end: 40, details: 1000 };

describe.each(LANGUAGES)("the steps in %s", (language) => {
  const own = CV_TEXT[language];

  it("go forward and back one at a time, and the heading of each gets the focus", async () => {
    await openCv(language);
    expectWritten(language);
    for (const [index, step] of STEPS.entries()) {
      expectStep(language, step);
      expect(heading(2).length, "one step at a time").toBeGreaterThan(0);
      if (index > 0) expect(heading(2, own.parts[step])[0]).toHaveFocus();
      expect(queryButton(own.back) !== null, `back from ${step}`).toBe(index > 0);
      expect(queryButton(own.next) !== null, `next from ${step}`).toBe(index < STEPS.length - 1);
      for (const other of STEPS.filter((each) => each !== step)) expect(heading(2, own.parts[other])).toEqual([]);
      if (index < STEPS.length - 1) fireEvent.click(button(own.next));
    }
    fireEvent.click(button(own.back));
    expectStep(language, "skills");
    fireEvent.click(stepButtons(language)[0]);
    expectStep(language, "contact");
    await waitFor(() => expect(heading(2, own.parts.contact)[0]).toHaveFocus());
    expect(allPuts(), "nothing was typed").toEqual([]);
  });

  it("have the fields, tips and an example, and claim nothing", async () => {
    await openCv(language);
    for (const step of STEPS) {
      await goTo(step, language);
      expect(pageText(), step).not.toMatch(new RegExp(own.claims, "iu"));
      const isSection = (SECTIONS as readonly string[]).includes(step);
      if (step !== "awards") expect(pageText().includes(own.example), `an example in ${step}`).toBe(isSection); // 0029 has none for awards
      if (step === "preview") continue;
      for (const name of fieldNames(step)) expect(field(step, name, language)).toHaveValue("");
      if (step === "contact") expect(pageText()).toContain(own.neverAsked);
      else if (isSection) expect(page().getByText(own.tips)).toBeInTheDocument();
      expect(page().queryAllByRole("textbox"), "no other field").toHaveLength(fieldNames(step).filter((name) => name !== "level").length);
    }
  });

  it("offer the levels of a language", async () => {
    await openCv(language);
    await goTo("languages", language);
    expect([...field("languages", "level", language).options].map(({ value, text: shown }) => [value, shown])).toEqual([
      ["", own.levels[""]], ["native", own.levels.native], ...["A1", "A2", "B1", "B2", "C1", "C2"].map((level) => [level, level])]);
  });

  it("are ticked and say so when they are written", async () => {
    savedPart("projects", titled("projects", "Synthetic robot"));
    savedPart("contact", entry("contact", { name: "Synthetic" }));
    savedPart("skills", [entry("skills", { details: "  " })]);
    await openCv(language);
    expectWritten(language, "projects");
    const [education, projects] = stepButtons(language).slice(1);
    expect(projects.querySelectorAll("svg").length, "a tick").toBeGreaterThan(education.querySelectorAll("svg").length);
    await goTo("education", language);
    type("education", "place", "Example school", language);
    await waitFor(() => expectWritten(language, "education", "projects"));
    type("education", "place", " ", language);
    await waitFor(() => expectWritten(language, "projects"));
  });

  it("note an unusual e-mail address after leaving the field, and save it all the same", async () => {
    await openCv(language);
    type("contact", "email", "synthetic", language);
    expect(pageText()).not.toContain(own.emailNote);
    fireEvent.blur(field("contact", "email", language));
    await waitFor(() => expect(pageText()).toContain(own.emailNote));
    await seconds(2.1);
    await waitFor(() => expect(savedContent("contact")).toEqual(entry("contact", { email: "synthetic" })));
    for (const fine of ["synthetic@example.com", ""]) {
      type("contact", "email", fine, language);
      fireEvent.blur(field("contact", "email", language));
      await waitFor(() => expect(pageText()).not.toContain(own.emailNote));
    }
  });
});

describe("the entries of a section", () => {
  const titles = ["Robot", "Garden", "Radio"];
  const openWith = async (...names: string[]) => {
    savedPart("projects", titled("projects", ...names));
    await openCv();
    await goTo("projects");
  };
  /** Opens this entry if it is not the open one. */
  const openEntry = (title: string) => {
    if (typed("projects").title !== title) fireEvent.click(button(title));
    expect(typed("projects").title).toBe(title);
  };
  const saves = (...expected: string[]) => waitFor(() => expect(savedTitles("projects")).toEqual(expected));

  it("are open one at a time", async () => {
    await openWith(...titles);
    for (const title of [...titles].reverse()) {
      openEntry(title);
      expect(closedEntries()).toEqual(titles.filter((each) => each !== title));
      expect(page().queryAllByLabelText(text.fields.projects.title)).toHaveLength(1);
    }
    expect(allPuts()).toEqual([]);
  });

  it("are added one after another, but not while the open one is blank", async () => {
    await openCv();
    await goTo("projects");
    expect(canPress(text.add)).toBe(false);
    type("projects", "title", "   ");
    expect(canPress(text.add)).toBe(false);
    type("projects", "place", "Example club");
    expect(canPress(text.add)).toBe(true);
    type("projects", "title", "");
    fireEvent.click(button(text.add));
    expect(typed("projects")).toEqual(entry("projects", {}));
    expect(closedEntries()).toEqual([say(text.entry, { n: 1 })]);
    expect(canPress(text.add)).toBe(false);
    type("projects", "title", "Robot");
    await seconds(2.1);
    await waitFor(() => expect(savedContent("projects")).toEqual([entry("projects", { place: "Example club" }), entry("projects", { title: "Robot" })]));
    fireEvent.click(button(say(text.entry, { n: 1 })));
    expect(typed("projects").place).toBe("Example club");
    expect(closedEntries()).toEqual(["Robot"]);
  });

  it("are not sent while they are blank", async () => {
    await openWith("Robot");
    fireEvent.click(button(text.add));
    type("projects", "details", "  ");
    await seconds(3);
    for (const { data } of puts("projects")) expect(JSON.parse(data).content).toEqual(titled("projects", "Robot"));
    expect(savedTitles("projects")).toEqual(["Robot"]);
  });

  it("are at most 20", async () => {
    await openWith(...Array.from({ length: 19 }, (_, index) => `Project ${index + 1}`));
    fireEvent.click(button(text.add));
    type("projects", "title", "Project 20");
    expect(canPress(text.add)).toBe(false);
    await goTo("skills");
    await waitFor(() => expect(savedTitles("projects")).toHaveLength(20));
  });

  it("move up, but not the first one", async () => {
    await openWith(...titles);
    openEntry("Robot");
    expect(canPress(text.moveUp)).toBe(false);
    openEntry("Radio");
    fireEvent.click(button(text.moveUp));
    expect(typed("projects").title).toBe("Radio");
    expect(closedEntries()).toEqual(["Robot", "Garden"]);
    await seconds(2.1);
    await saves("Robot", "Radio", "Garden");
    fireEvent.click(button(text.moveUp));
    expect(canPress(text.moveUp)).toBe(false);
    await seconds(2.1);
    await saves("Radio", "Robot", "Garden");
  });

  it("keep the focus on \"Move up\" while they can go further up", async () => {
    await openWith(...titles);
    openEntry("Radio");
    button(text.moveUp).focus();
    fireEvent.click(button(text.moveUp));
    await flush();
    expect(typed("projects").title).toBe("Radio");
    expect(button(text.moveUp)).toHaveFocus();
    fireEvent.click(button(text.moveUp));
    await flush();
    expect(closedEntries()).toEqual(["Robot", "Garden"]);
    await waitFor(() => expect(heading(2, text.parts.projects)[0]).toHaveFocus());
  });

  it("are deleted after a question, and the heading gets the focus", async () => {
    await openWith(...titles);
    openEntry("Garden");
    expect(await answering("no", () => fireEvent.click(button(text.deleteEntry)))).toContain(text.askEntry);
    expect(typed("projects").title).toBe("Garden");
    expect(await answering("yes", () => fireEvent.click(button(text.deleteEntry)))).toContain(text.askEntry);
    await waitFor(() => expect(heading(2, text.parts.projects)[0]).toHaveFocus());
    await seconds(2.1);
    await saves("Robot", "Radio");
    expect(page().queryByText("Garden")).toBeNull();

    // A blank one goes without a question.
    fireEvent.click(button(text.add));
    expect(await answering("no", () => fireEvent.click(button(text.deleteEntry)))).toBe("");
    await waitFor(() => expect(heading(2, text.parts.projects)[0]).toHaveFocus());
    expect([...closedEntries(), queryField("projects", "title")?.value].filter(Boolean).sort()).toEqual(["Radio", "Robot"]);
  });

  it("leave an empty section behind when the last one is deleted", async () => {
    await openWith("Robot");
    openEntry("Robot");
    await answering("yes", () => fireEvent.click(button(text.deleteEntry)));
    await seconds(2.1);
    await saves();
    expectWritten("en");
    expect(typed("projects")).toEqual(entry("projects", {}));
  });
});

it("keeps the texts exactly as typed, and turns a pasted control character into a space", async () => {
  await openCv();
  await goTo("education");
  const typedText = { title: "  Științe & <b>arte</b>  ", place: "\"Example\" ", start: "September 2023", end: "now", details: " First\n\n  Second " };
  for (const [name, value] of Object.entries(typedText)) type("education", name, value);
  expect(typed("education")).toEqual(typedText);
  await seconds(2.1);
  await waitFor(() => expect(savedContent("education")).toEqual([typedText]));
  type("education", "title", "One\ttwo");
  type("education", "details", "One\ttwo\nthree");
  await seconds(2.1);
  await waitFor(() => expect(savedContent("education")).toEqual([{ ...typedText, title: "One two", details: "One two\nthree" }]));
});

it("never sends a text that is longer than the server takes", async () => {
  await openCv();
  for (const step of STEPS.slice(0, -1) as Exclude<(typeof STEPS)[number], "preview">[]) {
    await goTo(step);
    for (const name of fieldNames(step).filter((each) => each !== "level")) {
      const limit = LONG[name as keyof typeof LONG];
      const control = field(step, name);
      if (control.maxLength === limit) continue; // the browser stops there
      type(step, name, "x".repeat(limit + 1));
      expect(field(step, name).value.length, `${stepName("en", step)}: ${name}`).toBe(limit);
    }
  }
});
