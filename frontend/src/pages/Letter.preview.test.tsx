/**
 * "Greeting and details", the preview with the checks and the reminder, the PDFs and the writing history
 * (docs/decisions/0033-motivation-letter.md). Everything is real except HTTP and the clock. The PDFs are the files that the browser would download,
 * read back with pdf.js. The rules alone: lib/letterChecks.test.ts. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { HOME_ZONE, clock, pageText, resetClock } from "@/test/applications";
import { say } from "@/test/documents";
import { server, textOf } from "@/test/quizResults";
import { count, pdfText, readPdf, squash, type PdfPage } from "@/test/readFiles";
import {
  CV_TEXT, answering, button, catchDownloads, heading, main, page, queryButton, resetDownloads, savedPart, seconds, signedIn, type Download,
} from "@/test/training";
import {
  LETTER_TEXT, SECTIONS, addHistory, addProgram, answered, choose, detail, expectStep, goTo, historyOf, inOrder, letterApi, letterPuts, openLetter, press, savedDetails,
  savedLetter, textField, type LetterApplication, type Section,
} from "@/test/letters";

vi.setConfig({ testTimeout: 30_000 }); // some make several PDFs
let letter: LetterApplication, other: LetterApplication;
let downloads: Download[];
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  letter = addProgram("Synthetic robotics", "Example Academy");
  other = addProgram("Synthetic history", "Invented College");
  downloads = catchDownloads();
});
afterEach(() => {
  resetClock();
  resetDownloads();
  vi.unstubAllGlobals();
});

const TEXTS: Record<Section, string> = {
  opening: "Știința începe cu o întrebare.", field: "I like radios.\nI repaired two of them.", experiences: "I joined a club.", program: "I read about the course.", next: "I hope to build one.",
};
const DETAILS = {
  greeting: "Dear reader,", closing: "Yours sincerely,", name: "Ștefania Synthetic", email: "synthetic@example.com", phone: "+40 700 000 000",
  program: "Robotics", university: "Example Academy",
};
function fill(...sections: Section[]) {
  for (const each of sections) savedLetter(letter, each, { text: TEXTS[each] });
}
async function download(name: string, file: string): Promise<PdfPage[]> {
  downloads.length = 0;
  fireEvent.click(button(name));
  await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
  expect(downloads[0].name).toBe(file);
  return readPdf(new Uint8Array(await downloads[0].blob.arrayBuffer()));
}
/** The buttons of the page whose name has this text. */
const buttonsWith = (text: string) => page().queryAllByRole<HTMLButtonElement>("button").filter((each) => textOf(each).includes(text));

describe.each(LANGUAGES)("the details in %s", (language) => {
  const text = LETTER_TEXT[language];

  it("are filled in with a button, only where a field is empty", async () => {
    savedPart("contact", { name: DETAILS.name, email: DETAILS.email, phone: "" });
    savedLetter(letter, "details", { program: "My own name for it", email: "my@example.com" });
    await openLetter(letter, "details", language);
    for (const name of Object.keys(text.fields) as (keyof typeof text.fields)[]) expect(detail(name, language)).toBeInTheDocument();
    await press(text.fill);
    expect([detail("program", language).value, detail("university", language).value]).toEqual(["My own name for it", letter.university_name]);
    await press(text.fillContact);
    expect(["name", "email", "phone"].map((name) => detail(name as "name", language).value)).toEqual([DETAILS.name, "my@example.com", ""]);
    fireEvent.change(detail("greeting", language), { target: { value: DETAILS.greeting } });
    await seconds(2.1);
    await waitFor(() => expect(savedDetails(letter)).toMatchObject({ greeting: DETAILS.greeting, university: letter.university_name, name: DETAILS.name }));
  });
});

it("offers the contact details of the CV only when it has any", async () => {
  savedPart("contact", { name: " ", email: "", phone: "" });
  await openLetter(letter, "details");
  expect(queryButton(LETTER_TEXT.en.fillContact)).toBeNull();
  expect(queryButton(LETTER_TEXT.en.fill)).not.toBeNull();
});

describe.each(LANGUAGES)("the preview in %s", (language) => {
  const text = LETTER_TEXT[language], cv = CV_TEXT[language];

  it.each(LANGUAGES)("and the PDF have the letter in its order, for a letter in %s", async (own) => {
    fill(...SECTIONS);
    savedLetter(letter, "details", { ...DETAILS, language: own });
    await openLetter(letter, "preview", language);
    const parts = [
      DETAILS.name, DETAILS.email, DETAILS.phone, LETTER_TEXT[own].applicationFor, "Robotics, Example Academy", DETAILS.greeting,
      ...SECTIONS.flatMap((each) => TEXTS[each].split("\n")), DETAILS.closing, DETAILS.name,
    ];
    inOrder(squash(main().textContent!), parts.map(squash));
    const pages = await download(cv.download, LETTER_TEXT[own].file);
    const pdf = pdfText(pages);
    inOrder(pdf, parts.map(squash));
    for (const absent of [...SECTIONS.map((each) => LETTER_TEXT[own].parts[each]), LETTER_TEXT[own === "en" ? "ro" : "en"].applicationFor]) expect(pdf).not.toContain(squash(absent));
    expect(pdf).not.toMatch(/unihub|2027|\bAI\b/i);
    expect([Math.round(pages[0].width), Math.round(pages[0].height)]).toEqual([595, 842]);
    expect(server.sent.filter(({ method }) => method !== "get"), "nothing is saved or sent").toEqual([]);
  });

  it("asks for a text first, and has neither a preview nor a PDF until then", async () => {
    savedLetter(letter, "opening", { text: " ", answers: answered("opening", "A radio broke.") });
    savedLetter(letter, "details", DETAILS);
    await openLetter(letter, "preview", language);
    expect(pageText()).toContain(text.empty);
    expect(queryButton(cv.download)).toBeNull();
  });

  it("says what to look at again, and opens the section", async () => {
    savedLetter(letter, "opening", { text: "I want to broaden my horizons." });
    savedLetter(letter, "field", { text: "I met [name of the teacher]." });
    savedLetter(letter, "program", { text: "I want to study at the Invented College." });
    savedLetter(letter, "next", { text: TEXTS.next });
    savedLetter(letter, "details", { min: 100 });
    await openLetter(letter, "preview", language);
    expect(pageText()).toContain(cv.lookAgain);
    for (const finding of [
      say(text.missing, { section: text.parts.experiences }), say(text.short, { n: 25, min: 100 }), say(text.placeholder, { text: "[name of the teacher]" }),
      say(text.university, { text: "Invented College" }), text.anyone.split("{")[0],
    ]) expect(pageText()).toContain(finding);
    expect(pageText()).not.toContain(text.nothing);
    expect(button(cv.download), "nothing stops the student").toBeEnabled();
    fireEvent.click(buttonsWith(say(text.missing, { section: text.parts.experiences }))[0]);
    await waitFor(() => expectStep("experiences", language));
    expect(heading(2, text.parts.experiences)[0]).toHaveFocus();
  });

  it("follows the limit that the student gives, in words or characters", async () => {
    fill(...SECTIONS);
    await openLetter(letter, "preview", language);
    expect(pageText()).toContain(text.limit);
    expect(pageText()).toContain(text.nothing);
    const limit = (name: string, value: string) => fireEvent.change(page().getByLabelText(name), { target: { value } });
    limit(text.max, "10");
    const words = SECTIONS.reduce((sum, each) => sum + TEXTS[each].split(/\s+/).length, 0);
    const characters = SECTIONS.reduce((sum, each) => sum + TEXTS[each].length, 0);
    await waitFor(() => expect(pageText()).toContain(say(text.long, { n: words, max: 10 })));
    choose(text.countedIn, text.units.characters);
    await waitFor(() => expect(pageText()).toContain(say(text.long, { n: characters, max: 10 })));
    limit(text.max, "");
    limit(text.min, "500");
    await waitFor(() => expect(pageText()).toContain(say(text.short, { n: characters, min: 500 })));
    await seconds(2.1);
    await waitFor(() => expect(savedDetails(letter)).toMatchObject({ min: 500, max: null, unit: "characters" }));
  });

  it("reminds of drafts that were not changed, and never stops the PDF", async () => {
    fill("experiences");
    savedLetter(letter, "opening", { text: TEXTS.opening, draft: TEXTS.opening });
    savedLetter(letter, "field", { text: `${TEXTS.field} Often.`, draft: TEXTS.field });
    savedLetter(letter, "next", { text: TEXTS.next.toUpperCase(), draft: TEXTS.next });
    await openLetter(letter, "preview", language);
    expect(pageText()).toContain(say(text.reminder, { sections: `${text.parts.opening}, ${text.parts.next}` }));
    expect(pageText()).toContain(text.rules);
    expect(pdfText(await download(cv.download, "Motivation letter.pdf"))).toContain(squash(TEXTS.opening));
    fireEvent.click(buttonsWith(text.parts.next).filter((each) => !each.closest("nav")).at(-1)!);
    await waitFor(() => expectStep("next", language));

    cleanup();
    fill("opening", "next");
    await openLetter(letter, "preview", language);
    expect(pageText()).not.toContain(text.reminder.split(":")[0]);
    expect(pageText()).toContain(text.rules);
  });

  it("says that general sentences are not looked for in Romanian", async () => {
    fill(...SECTIONS);
    savedLetter(letter, "next", { text: "I want to broaden my horizons." });
    await openLetter(letter, "preview", language);
    expect(pageText()).not.toContain(text.onlyEnglish);
    choose(text.languageOf, text.languages.ro);
    await waitFor(() => expect(pageText()).toContain(text.onlyEnglish));
    expect(pageText()).not.toContain(text.anyone.split("{")[0]);
  });
});

describe("the letter in the PDF", () => {
  const text = LETTER_TEXT.en, cv = CV_TEXT.en;

  it("leaves out what is empty", async () => {
    fill("field", "next");
    savedLetter(letter, "details", { name: DETAILS.name, university: "Example Academy" });
    await openLetter(letter, "preview");
    const pdf = pdfText(await download(cv.download, text.file));
    inOrder(pdf, [DETAILS.name, `${text.applicationFor}: Example Academy`, "I like radios.", TEXTS.next].map(squash));
    expect(pdf).not.toContain(",ExampleAcademy");
    expect(count(pdf, squash(DETAILS.name)), "the name below only with a closing").toBe(1);
  });

  it("is only the text without details, on more pages when it is long", async () => {
    savedLetter(letter, "opening", { text: Array.from({ length: 160 }, (_, line) => `Line ${line} ends.`).join("\n") });
    await openLetter(letter, "preview");
    const pages = await download(cv.download, text.file);
    expect(pages.length).toBeGreaterThan(1);
    const pdf = pdfText(pages);
    inOrder(pdf, ["Line0ends.", "Line80ends.", "Line159ends."]);
    expect(pdf).not.toContain(squash(text.applicationFor));
    for (const { items, width, height } of pages) {
      for (const { x, y, width: wide } of items) expect(x >= 0 && x + wide <= width && y >= 0 && y <= height, "inside the page").toBe(true);
    }
  });

  it("says which characters it cannot show", async () => {
    savedLetter(letter, "opening", { text: "I like 漢 and radios." });
    await openLetter(letter, "preview");
    expect(pageText()).toMatch(new RegExp(`${cv.unsupported}.*漢`));
    expect(pdfText(await download(cv.download, text.file))).toContain("andradios.");
  });
});

describe.each(LANGUAGES)("the writing history in %s", (language: Language) => {
  const text = LETTER_TEXT[language];
  const AI = "The broken part was small. I found it.";
  const open = async () => {
    const toggle = page().queryAllByRole("button", { expanded: false }).find((each) => textOf(each).includes(text.history));
    if (toggle) await press(toggle);
    else fireEvent.click([...main().querySelectorAll("summary")].find((each) => textOf(each).includes(text.history))!);
    await waitFor(() => expect(pageText()).toContain(text.historyNote));
  };
  beforeEach(() => {
    fill("opening");
    addHistory(letter,
      { section: "field", kind: "copied", text: "I copied this.", copied_from: "Synthetic history, Invented College" },
      { section: "opening", kind: "ai_draft", text: AI, answers: answered("opening", "A small part broke.") },
      { section: "opening", kind: "version", text: "The broken part was small. It was mine.", draft: AI },
    );
  });

  it("is newest first, with where each text came from", async () => {
    await openLetter(letter, "preview", language);
    await open();
    const whole = main().textContent!;
    const shown = whole.slice(whole.indexOf(text.historyNote));
    inOrder(shown, [text.version, "It was mine.", AI, "I copied this."]);
    const isShown = squash(pageText());
    for (const each of [text.draft, say(text.copiedFrom, { letter: "Synthetic history, Invented College" }), "A small part broke.", text.parts.field]) expect(isShown).toContain(squash(each));
    for (const time of [1, 2, 3]) expect(shown, `the time of row ${time}`).toContain("12:15");
    // One sentence of the student's version is the AI's. The draft itself needs no mark.
    expect(count(shown, text.fromAi)).toBe(1);
    expect(shown.indexOf(text.fromAi)).toBeLessThan(shown.indexOf(AI));
  });

  it("marks the AI's sentence itself, not the same words inside the student's own", async () => {
    addHistory(letter, { section: "field", kind: "version", text: "My friend said I did it. I did it.", draft: "I did it." });
    await openLetter(letter, "preview", language);
    await open();
    expect(squash(main().textContent!)).toContain(squash(`My friend said I did it. ${text.fromAi} I did it.`));
  });

  it("can be downloaded in the language of the page", async () => {
    savedLetter(letter, "details", { language: language === "en" ? "ro" : "en" });
    await openLetter(letter, "preview", language);
    await open();
    const pdf = pdfText(await download(text.downloadHistory, text.historyFile));
    inOrder(pdf, ["It was mine.", AI, "I copied this."].map(squash));
    for (const each of [text.version, text.draft, text.fromAi, say(text.copiedFrom, { letter: "Synthetic history, Invented College" }), "A small part broke.", "12:15"]) expect(pdf).toContain(squash(each));
  });

  it("is deleted after a question, and the letter stays", async () => {
    await openLetter(letter, "preview", language);
    await open();
    expect(await answering("no", () => fireEvent.click(button(text.deleteHistory)))).toContain(text.askHistory);
    expect(historyOf(letter)).toHaveLength(3);
    await answering("yes", () => fireEvent.click(button(text.deleteHistory)));
    await waitFor(() => expect(pageText()).not.toContain("I copied this."));
    expect(historyOf(letter)).toEqual([]);
    expect(pageText()).toContain(TEXTS.opening);
  });
});

it("says when the history cannot be loaded, and the letter stays usable", async () => {
  fill("opening");
  server.failures[`GET ${letterApi(letter, "history")}`] = { status: 500 };
  await openLetter(letter, "preview");
  const toggle = page().queryAllByRole("button", { expanded: false }).find((each) => textOf(each).includes(LETTER_TEXT.en.history));
  if (toggle) await press(toggle);
  await waitFor(() => expect(page().queryAllByRole("alert").map(textOf).join(" ")).not.toBe(""));
  expect(pageText()).not.toContain("Synthetic detail");
  expect(button(CV_TEXT.en.download)).toBeEnabled();
});

it("does not take the student's own university for another one", async () => {
  savedLetter(letter, "opening", { text: "I want to study at the Example Academy." });
  savedLetter(other, "opening", { text: "I want to study at the Invented College." });
  await openLetter(letter, "preview");
  expect(pageText()).not.toContain(LETTER_TEXT.en.university.split("{")[0]);
  expect(letterPuts(letter, "opening")).toEqual([]);
  await goTo("opening");
  expect(textField()).toHaveValue("I want to study at the Example Academy.");
});
