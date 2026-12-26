/**
 * The order of the sections, the design and the colour, in the preview and in the PDF (docs/decisions/0029-cv-for-high-school-students.md).
 * Everything is real except HTTP and the clock. How the preview itself looks: e2e/training.spec.ts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { openSite, textOf } from "@/test/quizResults";
import { pdfText, readPdf, squash, type PdfPage } from "@/test/readFiles";
import {
  CARDS, CV, CV_TEXT, LAYOUT, ORDER, allPuts, allText, alerts, answering, button, catchDownloads, cvAccount, entry, findAlert, goTo, lockedBox, main, openCards,
  openCv, page, previewText, puts, queryButton, querySteps, resetDownloads, savedContent, savedPart, screenOf, seconds, sheet, signedIn, spoken, titled, type,
  type Download, type Layout,
} from "@/test/training";

const text = CV_TEXT.en;
vi.setConfig({ testTimeout: 30_000 }); // some go through every section, or make several PDFs
let downloads: Download[];
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  downloads = catchDownloads();
});
afterEach(() => {
  resetClock();
  resetDownloads();
  vi.unstubAllGlobals();
});

const NAME = "Ștefania Synthetic", SCHOOL = "Synthetic mathematics", CLUB = "Radio club", SKILL = "Soldering";
/** Education, activities and skills. Projects, awards and languages are not written. */
function fillCv() {
  savedPart("contact", entry("contact", { name: NAME, email: "synthetic@example.com" }));
  savedPart("education", [entry("education", { title: SCHOOL, place: "Example school", start: "2023", end: "now", details: "First line\nSecond line" })]);
  savedPart("projects", []);
  savedPart("activities", titled("activities", CLUB));
  savedPart("skills", titled("skills", SKILL));
}
async function openPreview(language: Language = "en") {
  await openCv(language);
  await goTo("preview", language);
}
async function download(language: Language = "en"): Promise<PdfPage[]> {
  downloads.length = 0;
  fireEvent.click(button(CV_TEXT[language].download));
  await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
  return readPdf(new Uint8Array(await downloads[0].blob.arrayBuffer()));
}
/** The PDF of the saved CV with this layout. */
async function pdfWith(change: Partial<Layout>) {
  cleanup();
  savedPart("layout", { ...LAYOUT, ...change });
  await openPreview();
  return download();
}
const orderOf = (whole: string) => [SCHOOL, CLUB, SKILL].sort((a, b) => whole.indexOf(squash(a)) - whole.indexOf(squash(b)));
/** As a radiogroup or as a fieldset. */
const groups = (name: string) => [...page().queryAllByRole("radiogroup", { name }), ...page().queryAllByRole("group", { name })];
function group(name: string) {
  expect(groups(name), `the choice "${name}"`).toHaveLength(1);
  return groups(name)[0];
}
const radio = (name: string, choice: string) => within(group(name)).getByRole<HTMLInputElement>("radio", { name: choice });
const isChosen = (name: string, choice: string) =>
  expect(within(group(name)).getAllByRole("radio", { checked: true })).toEqual([radio(name, choice)]);
const savedLayouts = () => puts("layout").map(({ data }) => JSON.parse(data));

describe.each(LANGUAGES)("the order of the sections in %s", (language) => {
  const own = CV_TEXT[language];
  const up = (section: "education" | "activities" | "skills") => say(own.up, { section: own.parts[section] });
  const down = (section: "education" | "activities" | "skills") => say(own.down, { section: own.parts[section] });
  const press = (name: string) => {
    button(name).focus();
    fireEvent.click(button(name));
  };
  const moves = () => page().queryAllByRole("button").map((each) => each.getAttribute("aria-label") ?? textOf(each))
    .filter((name) => [own.up, own.down].some((each) => name.startsWith(say(each, { section: "" }))));

  it("changes with buttons, which keep the focus, and leaves the sections that are not written where they are", async () => {
    screenOf(1280);
    fillCv();
    await openPreview(language);
    expect(pageText()).toContain(own.order);
    expect(pageText()).toContain(own.orderHint);
    expect(moves()).toEqual([down("education"), up("activities"), down("activities"), up("skills")]);
    expect(allPuts(), "opening it saves nothing").toEqual([]);

    press(down("education"));
    await waitFor(() => expect(button(down("education"))).toHaveFocus());
    expect(orderOf(squash(previewText()))).toEqual([CLUB, SCHOOL, SKILL]);
    await seconds(2.1);
    await waitFor(() => expect(savedLayouts()).toEqual([
      { content: { ...LAYOUT, order: ["activities", "projects", "education", "awards", "languages", "skills"] }, revision: null },
    ]));

    press(down("education"));
    await waitFor(() => expect(button(up("education")), "there is no way further down").toHaveFocus());
    expect(queryButton(down("education"))).toBeNull();
    press(up("skills"));
    await waitFor(() => expect(button(down("skills")), "nor further up").toHaveFocus());
    expect(moves()).toEqual([down("skills"), up("activities"), down("activities"), up("education")]);
    const order = [SKILL, CLUB, SCHOOL];
    expect(orderOf(squash(previewText()))).toEqual(order);
    expect(orderOf(pdfText(await download(language)))).toEqual(order);
    await seconds(2.1);
    await waitFor(() => expect(savedContent("layout")).toEqual({ ...LAYOUT, order: ["skills", "projects", "activities", "awards", "languages", "education"] }));
    await goTo("contact", language);
    expect(orderOf(squash(spoken(sheet(language))))).toEqual(order);

    cleanup(); // as a reload
    await openPreview(language);
    expect(orderOf(squash(previewText()))).toEqual(order);
  });

  it("offers each design and colour with its name, and saves the choice", async () => {
    fillCv();
    await openPreview(language);
    for (const [name, choices] of [[own.design, own.designs], [own.color, own.colors]] as const) {
      expect(within(group(name)).getAllByRole("radio")).toHaveLength(Object.keys(choices).length);
      for (const choice of Object.values(choices)) expect(radio(name, choice)).toBeInTheDocument();
    }
    isChosen(own.design, own.designs.modern);
    isChosen(own.color, own.colors.blue);
    // The small sheets show the student's CV, but a screen reader hears only the names.
    const pictures = [...group(own.design).querySelectorAll("[aria-hidden=true]")].filter((each) => !each.parentElement!.closest("[aria-hidden=true]") && allText(each).includes(NAME));
    expect(pictures).toHaveLength(3);
    expect(spoken(group(own.design))).not.toContain(NAME);

    fireEvent.click(radio(own.design, own.designs.classic));
    fireEvent.click(radio(own.color, own.colors.burgundy));
    isChosen(own.design, own.designs.classic);
    isChosen(own.color, own.colors.burgundy);
    await seconds(2.1);
    await waitFor(() => expect(savedContent("layout")).toEqual({ ...LAYOUT, design: "classic", color: "burgundy" }));
    expect(allPuts().every(({ url }) => url!.endsWith("/layout")), "no text is sent").toBe(true);

    cleanup();
    await openPreview(language);
    isChosen(own.design, own.designs.classic);
    isChosen(own.color, own.colors.burgundy);
  });

  it("is kept without the package, which offers no choice any more", async () => {
    fillCv();
    const order = ["skills", "projects", "activities", "awards", "languages", "education"];
    savedPart("layout", { order, design: "classic", color: "green" });
    signedInWithoutPackage();
    await openSite(CV, language);
    await waitFor(() => expect(textOf(lockedBox(language))).toContain(own.keeps));
    expect(orderOf(squash(previewText()))).toEqual([SKILL, CLUB, SCHOOL]);
    expect([...groups(own.design), ...groups(own.color)]).toEqual([]);
    expect(moves()).toEqual([]);
    expect(pageText()).not.toContain(own.order);
    const pages = await download(language);
    expect(orderOf(pdfText(pages))).toEqual([SKILL, CLUB, SCHOOL]);
    expect(textItem(pages, NAME).x, "the name is centred, as in the classic design").toBeGreaterThan(100);
  });
});

/** The package has ended; the account keeps what it has. */
function signedInWithoutPackage() {
  const { cv } = cvAccount;
  signedIn({ canEdit: false });
  cvAccount.cv = cv;
}
function textItem(pages: PdfPage[], part: string) {
  const found = pages.flatMap(({ items }) => items).find((each) => each.text.includes(part));
  expect(found, part).toBeDefined();
  return found!;
}

describe("the order", () => {
  it.each([["one", ["skills"]], ["no", []]])("is not offered with %s written section", async (_, written) => {
    savedPart("contact", entry("contact", { name: NAME }));
    for (const part of written) savedPart(part as "skills", titled("skills", SKILL));
    await openPreview();
    expect(previewText()).toContain(NAME);
    expect(pageText()).not.toContain(text.order);
    expect(pageText()).not.toContain(text.orderHint);
    expect(group(text.design)).toBeInTheDocument();
  });

  it("has awards too, and a section that was written later at its place", async () => {
    savedPart("awards", titled("awards", "Synthetic olympiad"));
    savedPart("skills", titled("skills", SKILL));
    savedPart("layout", { ...LAYOUT, order: ["skills", "awards", "education", "projects", "activities", "languages"] });
    await openPreview();
    expect(previewText()).toMatch(/Soldering.*Synthetic olympiad/);
    await goTo("education");
    type("education", "title", SCHOOL);
    await goTo("preview");
    await waitFor(() => expect(previewText()).toMatch(/Soldering.*Synthetic olympiad.*Synthetic mathematics/));
    expect(button(say(text.down, { section: text.parts.awards }))).toBeInTheDocument();
  });
});

describe("a layout", () => {
  it("alone is no CV", async () => {
    savedPart("layout", { ...LAYOUT, design: "compact" });
    await openCards("en");
    await waitFor(() => expect(pageText()).toContain(text.notStarted));
    cleanup();
    await openPreview();
    expect(pageText()).toContain(text.empty);
    expect(queryButton(text.download)).toBeNull();

    cleanup();
    signedInWithoutPackage();
    for (const path of [CARDS, CV]) {
      await openSite(path);
      await waitFor(() => expect(textOf(lockedBox("en"))).not.toContain(text.keeps));
      expect(querySteps()).toBeNull();
      expect(main().querySelectorAll("button, input, [data-testid=training-sheet]")).toHaveLength(0);
      cleanup();
    }
  });

  it("goes away with the CV", async () => {
    fillCv();
    savedPart("layout", { order: [...ORDER].reverse(), design: "compact", color: "graphite" });
    await openPreview();
    isChosen(text.design, text.designs.compact);
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(cvAccount.cv).toEqual({}));
    await goTo("education");
    type("education", "title", SCHOOL);
    await goTo("skills");
    type("skills", "name", SKILL);
    await goTo("preview");
    isChosen(text.design, text.designs.modern);
    isChosen(text.color, text.colors.blue);
    await waitFor(() => expect(previewText()).toMatch(/Synthetic mathematics.*Soldering/));
    await seconds(3);
    expect(puts("layout")).toEqual([]);
  });

  it("says when it is not saved, and is tried again", async () => {
    fillCv();
    await openPreview();
    cvAccount.failure = { status: 500 };
    fireEvent.click(radio(text.design, text.designs.compact));
    await seconds(2.1);
    await findAlert(text.failed);
    isChosen(text.design, text.designs.compact);
    cvAccount.failure = null;
    fireEvent.click(button(text.tryAgain));
    await waitFor(() => expect(savedContent("layout")).toEqual({ ...LAYOUT, design: "compact" }));
    await waitFor(() => expect(alerts()).toBe(""));
  });

  it.each(LANGUAGES)("that another tab changed too waits for a choice with its own name, in %s", async (language) => {
    const own = CV_TEXT[language];
    fillCv();
    await openPreview(language);
    savedPart("layout", { ...LAYOUT, design: "compact" });
    fireEvent.click(radio(own.design, own.designs.classic));
    await seconds(2.1);
    await findAlert(own.conflict);
    expect(pageText()).toContain(own.layout);
    expect(savedContent("layout")).toEqual({ ...LAYOUT, design: "compact" });
    fireEvent.click(button(own.useOther));
    await waitFor(() => isChosen(own.design, own.designs.compact));
    expect(alerts()).toBe("");
    fireEvent.click(radio(own.color, own.colors.navy));
    await seconds(2.1);
    await waitFor(() => expect(savedContent("layout")).toEqual({ ...LAYOUT, design: "compact", color: "navy" }));
  });
});

// --- The PDF ---

const channel = (hex: string, at: number) => {
  const value = parseInt(hex.slice(at, at + 2), 16) / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
};
const contrastOnWhite = (hex: string) => 1.05 / (0.2126 * channel(hex, 1) + 0.7152 * channel(hex, 3) + 0.0722 * channel(hex, 5) + 0.05);
/** The colour of the text in which this stands. */
function colorOf(pages: PdfPage[], part: string) {
  const found = pages.flatMap(({ written }) => written).find((each) => squash(each.text).includes(squash(part)));
  expect(found, part).toBeDefined();
  return found!.color;
}
/** The file rounds the colour of a line and of a text in its own way each. */
const isNear = (one: string | null, other: string) =>
  one !== null && [1, 3, 5].every((at) => Math.abs(parseInt(one.slice(at, at + 2), 16) - parseInt(other.slice(at, at + 2), 16)) <= 2);
const linesOf = (pages: PdfPage[]) => [...new Set(pages.flatMap(({ shapes }) => shapes.map(({ stroke, fill }) => stroke ?? fill)))];
const middleOf = (pages: PdfPage[], part: string) => {
  const { x, width } = textItem(pages, part);
  return x + width / 2;
};
const { education, activities, skills } = text.parts;

describe("the PDF", () => {
  beforeEach(fillCv);

  it("has another colour for the titles with each choice, dark enough on white, and nothing else changes", async () => {
    const colors: string[] = [];
    let before = "";
    for (const color of Object.keys(text.colors)) {
      const pages = await pdfWith({ color });
      const accent = colorOf(pages, education);
      expect(colorOf(pages, skills)).toBe(accent);
      expect(contrastOnWhite(accent), `${color}: ${accent}`).toBeGreaterThanOrEqual(4.5);
      for (const part of [SCHOOL, "First line"]) expect(contrastOnWhite(colorOf(pages, part)), part).toBeGreaterThanOrEqual(7);
      const others = JSON.stringify([NAME, SCHOOL, "Example school", "First line", SKILL].map((part) => colorOf(pages, part)));
      expect(others, color).toBe(before || others);
      before = others;
      colors.push(accent);
    }
    expect(new Set(colors).size, colors.join()).toBe(5);
    expect(isNear(colors[0], "#1d5fa8"), `blue is as before: ${colors[0]}`).toBe(true);
  });

  it("has the same text in the same order in every design, with the titles where the design puts them", async () => {
    const designs = { modern: await pdfWith({ color: "green" }), classic: await pdfWith({ design: "classic", color: "green" }), compact: await pdfWith({ design: "compact", color: "green" }) };
    const { modern, classic, compact } = designs;
    expect(pdfText(classic)).toBe(pdfText(modern));
    expect(pdfText(compact)).toBe(pdfText(modern));
    const accent = colorOf(modern, education);

    for (const pages of [modern, compact]) {
      expect(colorOf(pages, education)).toBe(accent);
      for (const title of [education, activities, skills]) expect(textItem(pages, title).x).toBeCloseTo(textItem(pages, SCHOOL).x, 0);
    }
    const centre = classic[0].width / 2;
    for (const part of [NAME, "synthetic@example.com", education, activities, skills]) expect(Math.abs(middleOf(classic, part) - centre), part).toBeLessThan(3);
    expect(isNear(colorOf(classic, education), accent), "dark titles").toBe(false);
    expect(contrastOnWhite(colorOf(classic, education))).toBeGreaterThanOrEqual(7);
    expect(linesOf(classic).some((color) => isNear(color, accent)), `lines in the accent colour: ${linesOf(classic).join()}`).toBe(true);
    const title = textItem(classic, education);
    const lines = classic[0].shapes.filter(({ stroke, fill, left, right }) => [stroke, fill].some((color) => isNear(color, accent)) && right - left > 100);
    expect(lines.some(({ bottom }) => bottom > title.y && bottom < title.y + 40), "a line above the title").toBe(true);
    expect(lines.some(({ top }) => top < title.y && top > title.y - 20), "and one below it").toBe(true);
    expect(colorOf(await pdfWith({ design: "classic", color: "burgundy" }), education)).toBe(colorOf(classic, education));

    for (const part of [NAME, education, SCHOOL, "First line"]) expect(textItem(compact, part).size, part).toBeLessThan(textItem(modern, part).size);
    expect(textItem(compact, SKILL).y, "it ends higher on the page").toBeGreaterThan(textItem(modern, SKILL).y);
  });

  it.each(LANGUAGES)("has a tip in the preview only when it has more than one page, in %s", async (language) => {
    const own = CV_TEXT[language];
    const tip = own.manyPages.split("{n}")[1].trim();
    await openPreview(language);
    await download(language);
    expect(pageText()).not.toContain(tip);
    cleanup();
    savedPart("projects", Array.from({ length: 20 }, (_, index) => entry("projects", { title: `Project ${index}`, details: "Synthetic words\n".repeat(6) })));
    const counts: number[] = [];
    for (const design of ["modern", "compact"]) {
      cleanup();
      savedPart("layout", { ...LAYOUT, design });
      await openPreview(language);
      const { length } = await download(language);
      expect(length).toBeGreaterThan(1);
      await waitFor(() => expect(pageText()).toContain(say(own.manyPages, { n: length })), { timeout: 5_000 });
      expect(alerts(), "it is no error").toBe("");
      counts.push(length);
    }
    expect(counts[1], "the compact one is shorter").toBeLessThan(counts[0]);
  });
});
