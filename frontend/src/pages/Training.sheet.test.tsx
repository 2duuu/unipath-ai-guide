/**
 * The CV beside the form, which follows the typing (docs/decisions/0029-cv-for-high-school-students.md, "The CV beside the form").
 * Everything is real except HTTP, the clock and the width of the screen. What needs a real layout, Escape and motion: e2e/training.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { textOf } from "@/test/quizResults";
import { readPdf } from "@/test/readFiles";
import {
  CV_TEXT, LAYOUT, ORDER, allPuts, allText, answering, button, catchDownloads, chooseTitles, closedEntries, entry, expectStep, field, flush, goTo, main, openCv,
  page, pressEdit, queryButton, querySheet, resetDownloads, savedPart, screenOf, seconds, sheet, signedIn, spoken, titled, type,
  type Part,
} from "@/test/training";

const text = CV_TEXT.en;
vi.setConfig({ testTimeout: 30_000 }); // some go through every section, or make several PDFs
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  screenOf(1280);
  signedIn();
});
afterEach(() => {
  resetClock();
  resetDownloads();
  vi.unstubAllGlobals();
});

const TYPED: Record<Part, Record<string, string>> = {
  contact: { name: "Ștefania Synthetic", email: "synthetic@example.com" },
  education: { title: "Synthetic mathematics", place: "Example school", start: "2023", details: "First line" },
  projects: { title: "Weather station" },
  activities: { title: "Radio club", place: "Example club" },
  awards: { title: "Synthetic olympiad", place: "Example county", start: "2025", details: "Second stage" },
  languages: { language: "Deutsch", level: "native" },
  skills: { name: "Soldering", details: "In the radio club" },
};
/** The titles that stand on the sheet only as outlines, in the order of the sheet. */
const outlines = (language: Language = "en") => [...sheet(language).querySelectorAll<HTMLElement>("[aria-hidden=true]")]
  .filter((each) => !each.parentElement!.closest("[aria-hidden=true]")).map(allText).join(" ");

describe.each(LANGUAGES)("the CV beside the form in %s", (language) => {
  const own = CV_TEXT[language];

  it("shows what is typed at once, before anything is saved", async () => {
    await openCv(language);
    expect(spoken(sheet(language))).toContain(own.sheetEmpty);
    for (const [part, values] of Object.entries(TYPED) as [Part, Record<string, string>][]) {
      await goTo(part, language);
      const before = allPuts().length;
      for (const [name, value] of Object.entries(values)) {
        type(part, name, value, language);
        const shown = name === "level" ? CV_TEXT.en.levels.native : value; // the titles are English at first
        expect(spoken(sheet(language)), `${part}: ${name}`).toContain(shown);
      }
      expect(allPuts(), `nothing of ${part} is saved yet`).toHaveLength(before);
      if (part !== "contact") expect(spoken(sheet(language))).toContain(CV_TEXT.en.parts[part]);
      expect(spoken(sheet(language))).not.toContain(own.sheetEmpty);
    }
    // In the order of the CV, and again without what is deleted.
    const whole = spoken(sheet(language));
    const places = ["Ștefania Synthetic", ...ORDER.map((part) => Object.values(TYPED[part])[0])].map((each) => whole.indexOf(each));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    type("skills", "name", "", language);
    type("skills", "details", " ", language);
    expect(spoken(sheet(language))).not.toContain("Soldering");
    expect(spoken(sheet(language))).not.toContain(CV_TEXT.en.parts.skills);
  });

  it("outlines the sections that are still to come, but not awards, and hides them from a screen reader", async () => {
    savedPart("education", titled("education", "Synthetic school"));
    await openCv(language);
    const { parts } = CV_TEXT.en;
    for (const part of ["projects", "activities", "languages", "skills"] as const) {
      expect(outlines(language), part).toContain(parts[part]);
      expect(spoken(sheet(language)), part).not.toContain(parts[part]);
    }
    expect(outlines(language)).not.toContain(parts.education);
    expect(allText(sheet(language))).not.toContain(parts.awards);
    await goTo("projects", language);
    type("projects", "title", "Weather station", language);
    await waitFor(() => expect(outlines(language)).not.toContain(parts.projects));
    expect(spoken(sheet(language))).toContain(parts.projects);
  });

  it("is not in the step with the preview, and neither are the outlines", async () => {
    savedPart("education", titled("education", "Synthetic school"));
    await openCv(language);
    sheet(language);
    await goTo("preview", language);
    expect(querySheet(language)).toBeNull();
    expect(queryButton(own.showCv)).toBeNull();
    const hidden = [...main().querySelectorAll("[aria-hidden=true]")].map(allText).join(" ");
    for (const each of LANGUAGES) expect(hidden).not.toContain(CV_TEXT[each].parts.projects);
    expect(pageText()).not.toContain(own.sheetEmpty);
  });

  it("opens the entry that is chosen on it, with the focus in its first field", async () => {
    savedPart("contact", entry("contact", { email: "synthetic@example.com" }));
    savedPart("education", titled("education", "First school", "Second school"));
    savedPart("awards", titled("awards", "Synthetic olympiad"));
    savedPart("languages", [entry("languages", { language: "Deutsch" }), entry("languages", { language: "Magyar" })]);
    savedPart("skills", titled("skills", "Soldering"));
    await openCv(language);
    for (const [part, title] of [["languages", "Magyar"], ["education", "Second school"], ["education", "First school"], ["awards", "Synthetic olympiad"], ["skills", "Soldering"]] as const) {
      pressEdit(title, language);
      await waitFor(() => expectStep(language, part));
      const first = { languages: "language", skills: "name", education: "title", awards: "title" }[part];
      expect(field(part, first, language)).toHaveValue(title);
      await waitFor(() => expect(field(part, first, language)).toHaveFocus());
    }
    pressEdit(own.parts.contact, language);
    await waitFor(() => expectStep(language, "contact"));
    await waitFor(() => expect(field("contact", "name", language)).toHaveFocus());
    expect(allPuts(), "nothing was changed").toEqual([]);
  });

  it("opens in a dialog on a small screen", async () => {
    screenOf(390);
    savedPart("education", titled("education", "First school", "Second school"));
    await openCv(language);
    await goTo("projects", language);
    type("projects", "title", "Weather station", language);
    const open = () => {
      button(own.showCv).focus();
      fireEvent.click(button(own.showCv));
      return screen.findByRole("dialog");
    };
    let dialog = await open();
    for (const shown of ["First school", "Second school", "Weather station"]) expect(spoken(dialog)).toContain(shown);
    expect(dialog.contains(document.activeElement), "the focus is in it").toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: own.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(button(own.showCv)).toHaveFocus());

    dialog = await open();
    fireEvent.click(within(dialog).getByRole("button", { name: say(own.edit, { title: "Second school" }) }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expectStep(language, "education"));
    expect(field("education", "title", language)).toHaveValue("Second school");
    await waitFor(() => expect(field("education", "title", language)).toHaveFocus());
  });

  it("has the titles that were chosen for the PDF", async () => {
    savedPart("education", titled("education", "Synthetic school"));
    await openCv(language);
    await goTo("education", language);
    expect(spoken(sheet(language))).toContain(CV_TEXT.en.parts.education);
    await goTo("preview", language);
    chooseTitles(language, "ro");
    await goTo("education", language);
    expect(spoken(sheet(language))).toContain(CV_TEXT.ro.parts.education);
    expect(outlines(language)).toContain(CV_TEXT.ro.parts.projects);
  });

  it("says how many pages the PDF has", async () => {
    const downloads = catchDownloads();
    savedPart("projects", titled("projects", "Weather station"));
    await openCv(language);
    await goTo("projects", language);
    await waitFor(() => expect(pageText()).toContain(own.onePage), { timeout: 5_000 });
    const long = Array.from({ length: 12 }, (_, index) => entry("activities", { title: `Club ${index}`, details: "Synthetic words\n".repeat(12) }));
    savedPart("activities", long);
    document.dispatchEvent(new Event("visibilitychange")); // the page loads what another tab saved
    await waitFor(() => expect(spoken(sheet(language))).toContain("Club 11"));
    await waitFor(() => expect(pageText()).not.toContain(own.onePage), { timeout: 5_000 });
    await goTo("preview", language);
    fireEvent.click(button(own.download));
    await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
    const { length } = await readPdf(new Uint8Array(await downloads[0].blob.arrayBuffer()));
    expect(length).toBeGreaterThan(1);
    expect(pageText()).toContain(say(own.manyPages, { n: length }));
    await goTo("projects", language);
    await waitFor(() => expect(pageText()).toContain(say(own.pages, { n: length })), { timeout: 5_000 });
  });

  it("leaves room for the tips, which can be closed and are open while the section is not written", async () => {
    savedPart("education", titled("education", "Synthetic school"));
    await openCv(language);
    const isOpen = (expected: boolean) => {
      const tips = button(own.tips);
      expect(tips).toHaveAttribute("aria-expanded", String(expected));
      const shown = [...main().querySelectorAll("*")].some((each) => textOf(each).includes(own.example) && !each.closest("[hidden], [aria-hidden=true]"));
      expect(shown, "the example is there").toBe(expected);
    };
    await goTo("education", language);
    isOpen(false);
    fireEvent.click(button(own.tips));
    isOpen(true);
    await goTo("projects", language);
    isOpen(true);
    type("projects", "title", "Weather station", language);
    isOpen(true); // it does not go away under the hands
    fireEvent.click(button(own.tips));
    isOpen(false);
    await goTo("skills", language);
    await goTo("projects", language);
    isOpen(false);
  });
});

it("opens the right one of two entries with the same name", async () => {
  savedPart("activities", [entry("activities", { title: "Radio club", place: "First" }), entry("activities", { title: "Radio club", place: "Second" })]);
  await openCv();
  const edits = () => within(sheet()).getAllByRole("button", { name: say(text.edit, { title: "Radio club" }) });
  for (const [index, place] of [[1, "Second"], [0, "First"]] as const) {
    fireEvent.click(edits()[index]);
    await waitFor(() => expectStep("en", "activities"));
    await waitFor(() => expect(field("activities", "place")).toHaveValue(place));
  }
});

it("keeps what is not saved yet when another entry is opened from it", async () => {
  savedPart("skills", titled("skills", "Soldering"));
  await openCv();
  await goTo("projects");
  type("projects", "title", "Weather station");
  pressEdit("Soldering");
  await waitFor(() => expectStep("en", "skills"));
  pressEdit("Weather station");
  await waitFor(() => expectStep("en", "projects"));
  expect(field("projects", "title")).toHaveValue("Weather station");
  fireEvent.click(button(text.add));
  type("projects", "title", "Second station");
  pressEdit("Weather station");
  await waitFor(() => expect(field("projects", "title")).toHaveValue("Weather station"));
  expect(closedEntries()).toEqual(["Second station"]);
});

it("has the order that the student chose", async () => {
  savedPart("education", titled("education", "Synthetic school"));
  savedPart("skills", titled("skills", "Soldering"));
  savedPart("layout", { ...LAYOUT, order: [...ORDER].reverse() });
  await openCv();
  await waitFor(() => expect(spoken(sheet())).toMatch(/Soldering.*Synthetic school/));
});

it("is empty again after the CV was deleted", async () => {
  savedPart("education", titled("education", "Synthetic school"));
  await openCv();
  await goTo("preview");
  await answering("yes", () => fireEvent.click(button(text.delete)));
  await flush();
  await goTo("education");
  expect(spoken(sheet())).toContain(text.sheetEmpty);
  expect(spoken(sheet())).not.toContain("Synthetic school");
});

it("is not read out while the student types", async () => {
  await openCv();
  await goTo("education");
  type("education", "title", "Synthetic school");
  await seconds(1);
  expect(sheet().closest("[role=status], [role=alert], [aria-live]:not([aria-live=off])")).toBeNull();
  expect(sheet().querySelector("[role=status], [role=alert], [aria-live]:not([aria-live=off])")).toBeNull();
  expect(page().queryAllByRole("status").map(textOf).join("")).not.toContain("Synthetic school");
});
