/**
 * Who writes the recommendation letter, and the draft that a student writes and the teacher signs: the choice, the draft's step, its preview with the
 * checks, copying it and the PDF (docs/decisions/0034-recommendation-letter.md). What both ways share is in Recommendation.test.tsx. Everything is
 * real except HTTP, the clock and the clipboard. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { HOME_ZONE, account, clock, pageText, resetClock, type Application } from "@/test/applications";
import { say } from "@/test/documents";
import { LETTER_TEXT, choose, chosen, inOrder, nameOf, offered, press } from "@/test/letters";
import { server, textOf } from "@/test/quizResults";
import { pdfText, squash, type PdfPage } from "@/test/readFiles";
import {
  DRAFT_TEXTS, EMPTY, REQUEST_TEXT, STEPS, addTarget, backToRequests, chooseRequest, chooseWay, clipboard, draftField, entryOf, expectStep, findings, goTo, messageField, openRequest,
  openRequests, pressDownload, querySteps, requestPuts, savedOf, savedRequest, stepNames, teacherField, typeInto, wayButton,
} from "@/test/recommendations";
import {
  CV_TEXT, answering, button, catchDownloads, flush, lockedBox, main, openCards, page, queryButton, resetDownloads, savedPart, seconds, signedIn, type Download,
} from "@/test/training";

vi.setConfig({ testTimeout: 30_000 });
let robotics: Application, history: Application;
let downloads: Download[];
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  robotics = addTarget("Synthetic robotics", "Example Academy");
  history = addTarget("Synthetic history", "Invented College");
  downloads = catchDownloads();
});
afterEach(() => {
  resetClock();
  resetDownloads();
  Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
});

const TEACHER = { way: "draft", language: "ro", name: "Prof. Synthetic", subject: "Invented physics", know: "Private: saw me solder" };
const DRAFT = {
  language: "en", name: "Ștefania Synthetic", position: "Physics teacher", greeting: "Dear committee,", knows: "I have taught her since 2024.\nShe joined my club.",
  example: "Ștefania built a radio.", strengths: "She asks good questions.", fit: "Știința o atrage.", closing: "Kind regards,",
};
const MESSAGE = "Would you write a letter for me?", WORK = "I soldered a synthetic lamp.";

/** Checks that there is one empty line to sign on, below this text, and right above the other one when there is one. */
function expectSignatureLine(pages: PdfPage[], above: string, below?: string) {
  const { items, shapes } = pages.at(-1)!;
  const isLine = (text: string) => /^_{5,}$/.test(squash(text));
  const baseline = (text: string) => {
    const [found] = [...new Set(items.map(({ y }) => y))].filter((y) => squash(items.filter((each) => each.y === y).map((each) => each.text).join("")).includes(squash(text)));
    expect(found, `"${text}" on the last page`).toBeDefined();
    return found;
  };
  const from = baseline(above), to = below === undefined ? 0 : baseline(below);
  const lines = [
    ...items.filter(({ text }) => isLine(text)).map(({ y }) => y),
    ...shapes.filter(({ left, right, bottom, top }) => right - left > 80 && top - bottom < 3).map(({ bottom }) => bottom),
  ];
  expect(lines.filter((y) => y < from && y > to), "lines for the signature").toHaveLength(1);
  expect(items.filter(({ text, y }) => y < from - 1 && y > to + 1 && squash(text) && !isLine(text)), "nothing is filled in").toEqual([]);
}

describe.each(LANGUAGES)("a draft in %s", (language) => {
  const text = REQUEST_TEXT[language], cv = CV_TEXT[language], letter = LETTER_TEXT[language];
  const progress = (n: number, total: number) => say(text.progress, { n, total });

  it("is chosen, which changes the steps and the count and loses nothing", async () => {
    savedRequest(robotics, "teacher", { ...TEACHER, way: "teacher" });
    savedRequest(robotics, "facts", { work: WORK });
    savedRequest(robotics, "request", { text: MESSAGE });
    await openRequest(robotics, undefined, language);
    expect(wayButton("teacher", language)).toBeChecked();
    expect(pageText()).toContain(progress(3, 3));

    await chooseWay("draft", language);
    expect(requestPuts(robotics, "teacher").map(({ content }) => content), "saved at once").toEqual([TEACHER]);
    expect(wayButton("draft", language)).toBeChecked();
    expectStep("preview", language);
    expect(stepNames(language)).toEqual(STEPS.draft.map((step) => expect.stringContaining(text.parts[step])));
    expect(pageText()).toContain(progress(1, 2));
    await goTo("draft", language);
    typeInto(draftField("example", language), DRAFT.example);
    await waitFor(() => expect(pageText()).toContain(progress(2, 2)));

    await chooseWay("teacher", language);
    expectStep("teacher", language);
    expect(wayButton("teacher", language), "the arrow keys go on working").toHaveFocus();
    expect(stepNames(language)).toEqual(STEPS.teacher.map((step) => expect.stringContaining(text.parts[step])));
    expect(pageText()).toContain(progress(3, 3));
    await goTo("request", language);
    expect(messageField(language)).toHaveValue(MESSAGE);

    await chooseWay("draft", language);
    expectStep("teacher", language);
    await goTo("draft", language);
    expect(draftField("example", language)).toHaveValue(DRAFT.example);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "draft")).toEqual({ ...EMPTY.draft, example: DRAFT.example }));
    expect(savedOf(robotics, "teacher")).toEqual(TEACHER);
    expect([...requestPuts(robotics, "facts"), ...requestPuts(robotics, "request")]).toEqual([]);
    fireEvent.click(backToRequests(language)[0]);
    await waitFor(() => expect(offered()).toContain(nameOf(robotics)));
    expect(entryOf(robotics)).toContain(progress(2, 2));
  });

  it("counts on the card, and in the list only for the way that is chosen", async () => {
    savedRequest(robotics, "draft", { fit: DRAFT.fit });
    await openCards(language);
    expect(textOf((await page().findByRole("link", { name: text.title })).closest("li")!)).toContain(text.oneStarted);
    cleanup();
    savedRequest(history, "teacher", TEACHER);
    savedRequest(history, "facts", { work: WORK });
    savedRequest(history, "draft", { name: DRAFT.name, position: DRAFT.position, greeting: DRAFT.greeting, closing: DRAFT.closing });
    await openRequests(language);
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(entryOf(robotics)).toContain(text.notStarted);
    expect(entryOf(history), "none of these makes the draft written").toContain(progress(1, 2));
  });

  it("has its own language, first English", async () => {
    savedRequest(robotics, "teacher", TEACHER);
    await openRequest(robotics, undefined, language);
    const isThere = (name: string) => page().queryByRole("combobox", { name }) !== null;
    expect([isThere(letter.languageOf), isThere(text.languageOf)]).toEqual([true, false]);
    expect(chosen(letter.languageOf)).toBe(letter.languages.en);
    choose(letter.languageOf, letter.languages.ro);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "draft")).toEqual({ ...EMPTY.draft, language: "ro" }));
    expect(requestPuts(robotics, "teacher")).toEqual([]);
    expect(document.documentElement.lang).toBe(language);
    expect(pageText(), "a language alone makes no draft").toContain(progress(1, 2));
    await chooseWay("teacher", language);
    expect([isThere(letter.languageOf), isThere(text.languageOf)]).toEqual([false, true]);
  });

  it("is written in the teacher's voice, after a warning, with a question for each text", async () => {
    savedPart("contact", { name: DRAFT.name, email: "synthetic@example.com", phone: "" });
    savedRequest(robotics, "teacher", TEACHER);
    await openRequest(robotics, "draft", language);
    const { name, position, greeting, closing, ...four } = text.draft;
    inOrder(pageText(), [text.before, ...text.beforeRules, text.voice, name, position, greeting, ...Object.values(four), closing]);
    for (const each of DRAFT_TEXTS) expect(draftField(each, language)).toHaveAccessibleDescription(expect.stringContaining(text.questions[each]));
    expect(page().getAllByRole("textbox")).toHaveLength(8);
    // The warning is about what universities want, so it is left out here.
    expect(text.beforeRules.reduce((rest, rule) => rest.replace(rule, ""), pageText())).not.toMatch(new RegExp(cv.claims, "iu"));

    expect(queryButton(text.fillContact)).toBeNull();
    await press(text.fillName);
    expect(draftField("name", language)).toHaveValue(DRAFT.name);
    expect(queryButton(text.fillName), "only while the field is empty").toBeNull();
    for (const each of ["position", "greeting", ...DRAFT_TEXTS, "closing"] as const) typeInto(draftField(each, language), DRAFT[each]);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "draft")).toEqual(DRAFT));
  });

  it.each(LANGUAGES)("is shown, copied and made a PDF with an empty line to sign on, for a letter in %s", async (own) => {
    savedRequest(robotics, "teacher", TEACHER);
    savedRequest(robotics, "facts", { program: "Another name for it", work: WORK });
    savedRequest(robotics, "request", { text: MESSAGE });
    savedRequest(robotics, "draft", { ...DRAFT, language: own });
    const written = clipboard(async () => {});
    await openRequest(robotics, undefined, language);
    expectStep("preview", language);
    const title = say(REQUEST_TEXT[own].letterFor, { name: DRAFT.name });
    const parts = [
      title, nameOf(robotics), DRAFT.greeting, ...DRAFT.knows.split("\n"), DRAFT.example, DRAFT.strengths, DRAFT.fit, DRAFT.closing, TEACHER.name, DRAFT.position,
    ];
    const whole = squash(main().textContent!);
    inOrder(whole.slice(whole.lastIndexOf(squash(title))), parts.map(squash));
    expect(pageText()).toContain(text.draftRule);
    for (const absent of [text.rule, text.draftEmpty, MESSAGE, WORK, TEACHER.know]) expect(pageText()).not.toContain(absent);
    expect(queryButton(text.copyMessage)).toBeNull();

    await press(text.copyDraft);
    await waitFor(() => expect(pageText()).toContain(text.copied));
    expect(written).toHaveBeenCalledTimes(1);
    const copied = written.mock.calls[0][0];
    inOrder(copied, parts);
    expect(copied.split(/\n+/), "each on lines of its own").toEqual(expect.arrayContaining(parts.slice(0, -2)));
    expect(copied, "no line for the signature").not.toMatch(/_{2}|\.{4}|-{3}/);

    const { pages, about } = await pressDownload(downloads, cv.download, REQUEST_TEXT[own].draftFile);
    const pdf = pdfText(pages);
    inOrder(pdf, parts.map(squash));
    expectSignatureLine(pages, DRAFT.closing, TEACHER.name);
    const labels = LANGUAGES.flatMap((each) => DRAFT_TEXTS.map((name) => REQUEST_TEXT[each].draft[name]));
    for (const absent of [...labels, TEACHER.subject, TEACHER.know, MESSAGE, WORK, "Another name for it", REQUEST_TEXT[own === "en" ? "ro" : "en"].title]) {
      for (const each of [pdf, squash(copied)]) expect(each).not.toContain(squash(absent));
    }
    for (const each of [pdf, copied, about]) expect(each, "who wrote it is not in the file").not.toMatch(/unihub|draft|ciorn|student/i);
    expect(server.sent.filter(({ method }) => method !== "get"), "nothing is saved or sent").toEqual([]);
  });

  it("says in the preview that it is empty", async () => {
    savedRequest(robotics, "teacher", TEACHER);
    savedRequest(robotics, "facts", { work: WORK });
    savedRequest(robotics, "request", { text: MESSAGE });
    savedRequest(robotics, "draft", { name: DRAFT.name, closing: DRAFT.closing, knows: " \n" });
    await openRequest(robotics, "preview", language);
    for (const sentence of [text.draftEmpty, text.draftRule]) expect(pageText()).toContain(sentence);
    for (const name of [cv.download, text.copyDraft, text.copyMessage]) expect(queryButton(name)).toBeNull();
    expect(findings().map(textOf)).toEqual([expect.stringContaining(say(text.missing, { part: text.parts.draft }))]);
    expect(button(text.delete)).toBeEnabled();
  });

  it("says what to look at again, only in the parts of this way, and opens the step", async () => {
    savedRequest(robotics, "teacher", { way: "draft", subject: "[subject]" });
    savedRequest(robotics, "facts", { work: "[a gap in the sheet]" });
    savedRequest(robotics, "request", { text: "[a gap in the message] for the Invented College" });
    savedRequest(robotics, "draft", { knows: "Since [year] in [class].", greeting: "Dear Invented College,", closing: "Invented College!" });
    await openRequest(robotics, "preview", language);
    const { draft } = text;
    expect(pageText()).toContain(cv.lookAgain);
    expect(findings().map(textOf)).toEqual([
      say(text.missing, { part: text.parts.teacher }), ...[draft.example, draft.strengths, draft.fit, draft.name].map((name) => say(text.notWritten, { text: name })),
      say(letter.placeholder, { text: "[subject]" }), say(letter.placeholder, { text: "[year]" }), say(letter.university, { text: "Invented College" }),
    ].map((each) => expect.stringContaining(each)));
    expect(button(text.copyDraft), "nothing stops the student").toBeEnabled();
    for (const [index, step] of (["teacher", "draft", "draft", "draft", "draft", "teacher", "draft", "draft"] as const).entries()) {
      fireEvent.click(findings()[index]);
      await waitFor(() => expectStep(step, language));
      await goTo("preview", language);
    }
    savedRequest(robotics, "teacher", TEACHER);
    savedRequest(robotics, "draft", DRAFT);
    cleanup();
    await openRequest(robotics, "preview", language);
    expect(findings()).toEqual([]);
    expect(pageText()).toContain(text.nothing);
  });

  it("starts from that of another request, without what is about the other program", async () => {
    savedRequest(history, "teacher", TEACHER);
    savedRequest(history, "draft", { ...DRAFT, language: "ro" });
    savedRequest(robotics, "teacher", { way: "teacher", language: "en", subject: "My own subject" });
    savedRequest(robotics, "draft", { language: "en", position: "My own position", greeting: "My own greeting" });
    await openRequest(robotics, undefined, language);
    choose(text.other, nameOf(history));
    await press(text.copy);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "teacher")).toEqual({ ...TEACHER, subject: "My own subject" }));
    await waitFor(() => expect(savedOf(robotics, "draft")).toEqual({ ...DRAFT, language: "ro", position: "My own position", greeting: "My own greeting", fit: "" }));
    expect(wayButton("draft", language)).toBeChecked();
    expect(pageText()).toContain(progress(2, 2));
    expect(page().queryByText(text.startFrom)).toBeNull();
    expect(savedOf(history, "draft")).toEqual({ ...DRAFT, language: "ro" });
  });

  it("can still be read, copied, downloaded and deleted without the package", async () => {
    signedIn({ canEdit: false });
    const kept = addTarget("Synthetic robotics", "Example Academy");
    savedRequest(kept, "teacher", TEACHER);
    savedRequest(kept, "draft", DRAFT);
    await openRequests(language);
    await chooseRequest(kept, language);
    lockedBox(language);
    expect(pageText()).toContain(DRAFT.example);
    expect(pageText()).toContain(text.draftRule);
    for (const name of [text.copyDraft, cv.download, text.delete]) expect(button(name)).toBeEnabled();
    expect(main().querySelectorAll("input, textarea, select")).toHaveLength(0);
    expect(querySteps(language)).toBeNull();
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(account.recommendations[kept.id]).toBeUndefined());
  });
});

describe("a draft", () => {
  const text = REQUEST_TEXT.en, cv = CV_TEXT.en;

  it("opens at the first part that is not written", async () => {
    savedRequest(robotics, "teacher", { way: "draft" });
    await openRequest(robotics);
    expectStep("teacher");
    typeInto(teacherField("name"), TEACHER.name);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "teacher")?.name).toBe(TEACHER.name));
    cleanup();
    await openRequest(robotics);
    expectStep("draft");
  });

  it("goes to whom to ask when the other way has no such step", async () => {
    savedRequest(robotics, "teacher", { ...TEACHER, way: "teacher" });
    await openRequest(robotics, "facts");
    await chooseWay("draft");
    expectStep("teacher");
    await goTo("draft");
    await chooseWay("teacher");
    expectStep("teacher");
  });

  it("offers the name of the CV only when there is one and the field is empty", async () => {
    savedRequest(robotics, "teacher", TEACHER);
    savedPart("contact", { name: " ", email: "synthetic@example.com", phone: "" });
    await openRequest(robotics, "draft");
    expect(queryButton(text.fillName)).toBeNull();
    cleanup();
    savedPart("contact", { name: DRAFT.name, email: "", phone: "" });
    savedRequest(robotics, "draft", { name: "My own name" });
    await openRequest(robotics, "draft");
    expect(queryButton(text.fillName)).toBeNull();
    typeInto(draftField("name"), "");
    await waitFor(() => expect(queryButton(text.fillName)).not.toBeNull());
  });

  it("leaves out what is empty, but never the line to sign on", async () => {
    savedRequest(robotics, "teacher", { way: "draft" });
    savedRequest(robotics, "draft", { fit: DRAFT.fit, position: " " });
    await openRequest(robotics, "preview");
    const { pages } = await pressDownload(downloads, cv.download, text.draftFile);
    expect(pdfText(pages).replace(/_/g, "")).toBe(squash([text.title, nameOf(robotics), DRAFT.fit].join("")));
    expectSignatureLine(pages, DRAFT.fit);
  });

  it("says when copying did not work, and which characters the PDF cannot show", async () => {
    clipboard(() => Promise.reject(new DOMException("Synthetic detail", "NotAllowedError")));
    savedRequest(robotics, "teacher", TEACHER);
    savedRequest(robotics, "draft", { ...DRAFT, example: "She likes 漢 and radios." });
    await openRequest(robotics, "preview");
    expect(pageText()).toMatch(new RegExp(`${cv.unsupported}.*漢`));
    await press(text.copyDraft);
    await flush();
    await waitFor(() => expect(pageText()).toContain(text.copyFailed));
    expect(pageText()).not.toContain(text.copied);
    expect(pageText()).not.toContain("Synthetic detail");
  });
});
