/**
 * The preview, the PDF and deleting the CV (docs/decisions/0028-cv-and-letter-training.md, "Preview and PDF").
 * Everything is real except HTTP. The PDF is the file that the browser would download, read back with pdf.js.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { links, pageText } from "@/test/applications";
import { openSite, server, textOf } from "@/test/quizResults";
import { pdfText, readPdf, squash, type PdfPage } from "@/test/readFiles";
import {
  CV, CV_API, CV_TEXT, SECTIONS, allPuts, answering, button, catchDownloads, chooseTitles, chosenTitles, cvAccount, entry, expectStep, expectWritten,
  field, flush, goTo, heading, lockedBox, main, openCv, page, previewText, puts, queryButton, querySteps, resetDownloads, savedPart, signedIn, titled, type,
  type Download,
} from "@/test/training";

vi.setConfig({ testTimeout: 30_000 }); // some make several PDFs
let downloads: Download[];
beforeEach(() => {
  signedIn();
  downloads = catchDownloads();
});
afterEach(() => {
  resetDownloads();
  vi.unstubAllGlobals();
});

const CONTACT = { name: "Ștefania Țîrlea", email: "synthetic@example.com", phone: "+40 700 000 000" };
/** Everything but projects. */
function fillCv() {
  savedPart("contact", CONTACT);
  savedPart("education", [entry("education", { title: "Mathematics and physics", place: "Example school", start: "2023", end: "now", details: "First line\nSecond line" })]);
  savedPart("projects", [entry("projects", { title: "  " })]);
  savedPart("activities", titled("activities", "Radio club", "Garden club"));
  savedPart("languages", [entry("languages", { language: "Deutsch", level: "B2" }), entry("languages", { language: "Magyar", level: "native" }), entry("languages", { language: "Polski" })]);
  savedPart("skills", [entry("skills", { name: "Soldering", details: "In the radio club" })]);
}
async function openPreview(language: Language = "en") {
  await openCv(language);
  await goTo("preview", language);
}
async function download(language: Language = "en"): Promise<PdfPage[]> {
  downloads.length = 0;
  fireEvent.click(button(CV_TEXT[language].download));
  await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
  expect(downloads[0].name).toBe("CV.pdf");
  return readPdf(new Uint8Array(await downloads[0].blob.arrayBuffer()));
}
const inOrder = (whole: string, parts: string[]) => {
  let from = 0;
  for (const part of parts) {
    const at = whole.indexOf(part, from);
    expect(at, `"${part}" after ${from}`).toBeGreaterThanOrEqual(0);
    from = at + part.length;
  }
};
/** The CV of `fillCv` in reading order, with the titles in this language. */
const cvIn = (titles: Language) => {
  const { parts, levels } = CV_TEXT[titles];
  return [
    CONTACT.name, CONTACT.email, CONTACT.phone, parts.education, "Mathematics and physics", "Example school", "First line", "Second line",
    parts.activities, "Radio club", "Garden club", parts.languages, "Deutsch", "B2", "Magyar", levels.native, "Polski",
    parts.skills, "Soldering", "In the radio club",
  ];
};

describe.each(LANGUAGES)("the preview and the PDF in %s", (language) => {
  const text = CV_TEXT[language];

  it("show the CV with the titles in the chosen language, English at first", async () => {
    fillCv();
    await openPreview(language);
    expect(chosenTitles(language)).toBe(text.languages.en);
    for (const titles of ["en", "ro"] as const) {
      const other = CV_TEXT[titles === "en" ? "ro" : "en"];
      chooseTitles(language, titles);
      await waitFor(() => inOrder(previewText(), cvIn(titles)));
      const pdf = pdfText(await download(language));
      inOrder(pdf, cvIn(titles).map(squash));
      for (const shown of [squash(previewText().slice(previewText().indexOf(CONTACT.name))), pdf]) {
        for (const missing of [CV_TEXT[titles].parts.projects, CV_TEXT[titles].levels[""], other.parts.education, other.levels.native]) {
          expect(shown).not.toContain(squash(missing));
        }
      }
      expect(pdf).not.toMatch(/unihub|2027|2026/i);
    }
    expect(allPuts(), "nothing is saved or sent").toEqual([]);
    expect(server.fetched.filter((url) => !url.includes("/api/auth/me") && !url.includes("/api/user/"))).toEqual([]);
  });

  it("name the sections that are not written, each with a button that opens it", async () => {
    fillCv();
    delete cvAccount.cv.skills;
    await openPreview(language);
    const label = page().getByText((_, element) => textOf(element!).startsWith(text.notWritten) && ![...element!.children].some((child) => textOf(child).startsWith(text.notWritten)));
    let part = label;
    while (part.querySelectorAll("button").length === 0) part = part.parentElement!;
    expect([...part.querySelectorAll("button")].map(textOf).filter((name) => SECTIONS.some((each) => name === text.parts[each]))).toEqual([text.parts.projects, text.parts.skills]);
    expect(page().queryAllByRole("alert")).toEqual([]);
    fireEvent.click([...part.querySelectorAll("button")].find((each) => textOf(each) === text.parts.skills)!);
    await waitFor(() => expectStep(language, "skills"));
    expect(heading(2, text.parts.skills)[0]).toHaveFocus();
  });

  it("are replaced by a sentence while nothing is written", async () => {
    savedPart("education", [entry("education", { title: " " })]);
    await openPreview(language);
    expect(pageText()).toContain(text.empty);
    expect(queryButton(text.download)).toBeNull();
    await goTo("contact", language);
    type("contact", "phone", "0700", language);
    await goTo("preview", language);
    expect(pageText()).not.toContain(text.empty);
    expect(button(text.download)).toBeEnabled();
  });

  it("are gone after the CV was deleted, which is asked first", async () => {
    fillCv();
    await openPreview(language);
    expect(await answering("no", () => fireEvent.click(button(text.delete)))).toContain(text.askDelete);
    expect(server.requests(CV_API, "DELETE")).toEqual([]);
    expect(previewText()).toContain(CONTACT.name);
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(pageText()).toContain(text.deleted));
    expect(cvAccount.cv).toEqual({});
    expectWritten(language);
    expect(main().textContent).not.toContain(CONTACT.name);
    await goTo("education", language);
    expect(field("education", "title", language)).toHaveValue("");
    type("education", "title", "A new start", language);
    await goTo("skills", language);
    await waitFor(() => expect(puts("education").map(({ data }) => JSON.parse(data))).toEqual([{ content: titled("education", "A new start"), revision: null }]));
    expect(page().queryAllByRole("alert")).toEqual([]);
  });

  it("are all that is left without the package, until the CV is deleted", async () => {
    signedIn({ canEdit: false });
    fillCv();
    await openSite(CV, language);
    await waitFor(() => expect(textOf(lockedBox(language))).toContain(text.keeps));
    inOrder(previewText(), cvIn("en"));
    expect(querySteps(language)).toBeNull();
    expect(page().queryAllByRole("textbox")).toEqual([]);
    for (const name of [text.next, text.back, text.add, text.parts.projects]) expect(queryButton(name)).toBeNull();
    chooseTitles(language, "ro");
    inOrder(pdfText(await download(language)), cvIn("ro").map(squash));

    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(textOf(lockedBox(language))).not.toContain(text.keeps));
    expect(cvAccount.cv).toEqual({});
    expect(main().querySelectorAll("button, select, input")).toHaveLength(0);
    expect(main().textContent).not.toContain(CONTACT.name);
    expect(links("/packages")).toHaveLength(1);
  });
});

describe("the PDF", () => {
  it("has A4 pages with the contact details in one line and nothing outside the page", async () => {
    fillCv();
    const long = (title: string) => ({ ...entry("projects", { title }), details: `${"Synthetic words ".repeat(60)}\nThe end of ${title}` });
    savedPart("projects", Array.from({ length: 20 }, (_, index) => long(`Project ${index + 1}`)));
    savedPart("skills", titled("skills", "W".repeat(200)));
    await openPreview();
    const pages = await download();
    expect(pages.length).toBeGreaterThan(1);
    for (const { width, height, items } of pages) {
      expect([Math.round(width), Math.round(height)]).toEqual([595, 842]);
      for (const { text, x, y, width: long } of items.filter((each) => each.text.trim())) {
        expect(x, text).toBeGreaterThanOrEqual(0);
        expect(x + long, text).toBeLessThanOrEqual(width);
        expect(y, text).toBeGreaterThan(0);
        expect(y, text).toBeLessThan(height);
      }
    }
    const text = pdfText(pages);
    for (let index = 1; index <= 20; index++) expect(text).toContain(`TheendofProject${index}`);
    expect(text).toContain("W".repeat(200));
    const lineOf = (part: string) => pages[0].items.find((each) => each.text.includes(part))?.y;
    expect(lineOf(CONTACT.email)).toBeDefined();
    expect(lineOf(CONTACT.phone)).toBe(lineOf(CONTACT.email));
  });

  it("has the letters of European languages, and lists those that it cannot show before the download", async () => {
    const letters = "ăâîșț ĂÂÎȘȚ şţ äöüß éèêç ñ åøæ łżźąę čřžů őű ğı “„”–€";
    savedPart("skills", titled("skills", letters));
    await openPreview();
    expect(pageText()).not.toContain(CV_TEXT.en.unsupported);
    expect(pdfText(await download())).toContain(squash(letters));

    await goTo("skills");
    type("skills", "name", "Guitar 🎸 漢 ș");
    await goTo("preview");
    await waitFor(() => expect(pageText()).toContain(CV_TEXT.en.unsupported));
    const listed = pageText().split(CV_TEXT.en.unsupported)[1].trim().slice(0, 12);
    expect(listed).toMatch(/^\P{L}*🎸\P{L}*漢/u);
    expect(listed).not.toContain("ș");
    const text = pdfText(await download());
    expect(text).toContain("Guitar");
  });
});

it("does not count a deletion that failed", async () => {
  fillCv();
  await openPreview();
  server.failures[`DELETE ${CV_API}`] = { status: 500 };
  await answering("yes", () => fireEvent.click(button(CV_TEXT.en.delete)));
  await waitFor(() => expect(server.requests(CV_API, "DELETE")).toHaveLength(1));
  await flush();
  expect(pageText()).not.toContain(CV_TEXT.en.deleted);
  expect(previewText()).toContain(CONTACT.name);
});
