/**
 * The help with the recommendation letter: choosing a request, its four steps, the ready message, the preview with its checks, the PDF, and the ways
 * there (docs/decisions/0034-recommendation-letter.md). Everything is real except HTTP, the clock and the clipboard. The PDFs are the files that the
 * browser would download, read back with pdf.js. Saving and signing out: Recommendation.saving.test.tsx. All texts are invented.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  HOME_ZONE, account, addDate, addDocument, clock, deleteApplicationButton, links, openPage, pageText, pressAndAnswer, resetClock, type Application,
} from "@/test/applications";
import { DOCS, item, openCard, openDocuments, say, shownStatus } from "@/test/documents";
import { LETTER_TEXT, choose, chosen, inOrder, nameOf, offered, press, savedLetter } from "@/test/letters";
import { WAYS, address, authenticate, expectPath, openSite, server, textOf } from "@/test/quizResults";
import { count, pdfText, readPdf, squash } from "@/test/readFiles";
import {
  EMPTY, PARTS, RECOMMENDATIONS, REQUEST_TEXT, STEPS, addTarget, backToRequests, chooseRequest, expectStep, factField, goTo, messageField, openRequest, openRequests, querySteps,
  readyMessage, requestApi, requestPuts, savedOf, savedRequest, stepNames, teacherField, typeInto,
} from "@/test/recommendations";
import {
  CARDS, CV_TEXT, TRAINING, alerts, answering, button, catchDownloads, emptyCv, everything, heading, lockedBox, main, openCards, page, queryButton, resetDownloads, savedPart,
  seconds, signedIn, type Download,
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

const TEACHER = { language: "en", name: "Prof. Synthetic", subject: "Invented physics", know: "Private: saw me solder" };
const FACTS = {
  name: "Ștefania Synthetic", email: "synthetic@example.com", program: "Robotics", university: "Example Academy", needed_by: "1 March", send: "By e-mail",
  work: "I built a radio.\nI showed it in class.", achievements: "A synthetic prize.", plans: "Știința începe cu o întrebare.", mention: "My patience.",
};
const MESSAGE = "Dear Prof. Synthetic,\n\nwould you write a letter for me?";
const entryOf = (application: Application) => textOf(page().getByRole("link", { name: nameOf(application) }).closest("li")!);
/** The buttons that say what to look at again, in their order. */
const findings = () => {
  const starts = LANGUAGES.flatMap((each) => [REQUEST_TEXT[each].missing, LETTER_TEXT[each].placeholder, LETTER_TEXT[each].university]).map((text) => text.split("{")[0]);
  return page().queryAllByRole("button").filter((each) => starts.some((start) => textOf(each).includes(start)));
};
/** What the browser's clipboard does with a text. */
function clipboard(write: (text: string) => Promise<void>) {
  const writeText = vi.fn(write);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  return writeText;
}
async function downloadPdf(name: string, file: string) {
  fireEvent.click(button(name));
  await waitFor(() => expect(downloads).toHaveLength(1), { timeout: 10_000 });
  expect(downloads[0].name).toBe(file);
  return pdfText(await readPdf(new Uint8Array(await downloads[0].blob.arrayBuffer())));
}

describe.each(LANGUAGES)("the requests in %s", (language) => {
  const text = REQUEST_TEXT[language], cv = CV_TEXT[language], letter = LETTER_TEXT[language];
  const progress = (n: number) => say(text.progress, { n });

  it("are opened from their card, one for each application in their order", async () => {
    savedRequest(history, "teacher", TEACHER);
    savedRequest(history, "facts", { work: FACTS.work });
    savedRequest(robotics, "request", { text: " \n" });
    await openCards(language);
    fireEvent.click(await page().findByRole("link", { name: text.title }));
    await expectPath(RECOMMENDATIONS);
    expect(heading(1, text.title)).toHaveLength(1);
    expect(pageText()).toContain(text.choose);
    expect(links(CARDS).map(textOf)).toEqual([expect.stringContaining(cv.title)]);
    expect(backToRequests(language), "only with one open").toEqual([]);
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(entryOf(robotics)).toContain(text.notStarted);
    expect(entryOf(history)).toContain(progress(2));
  });

  it("are counted on the card when a part is written", async () => {
    const card = async () => {
      cleanup();
      await openCards(language);
      return textOf((await page().findByRole("link", { name: text.title })).closest("li")!);
    };
    savedRequest(robotics, "teacher", { language: "en", subject: "Physics", know: "Something" });
    const { name, email, program, university, needed_by, send } = FACTS;
    savedRequest(robotics, "facts", { name, email, program, university, needed_by, send });
    expect(await card(), "none of these makes a part written").toContain(text.notStarted);
    savedRequest(robotics, "facts", { mention: FACTS.mention });
    expect(await card()).toContain(text.oneStarted);
    savedRequest(history, "request", { text: MESSAGE });
    expect(await card()).toContain(say(text.started, { n: 2 }));
    for (let each = 0; each < 18; each++) savedRequest(addTarget(`Synthetic program ${each}`, "Example Academy"), "teacher", { name: "Synthetic" });
    expect(await card()).toContain(text.twenty);
  });

  it("need an application first", async () => {
    account.applications = [];
    await openRequests(language);
    await waitFor(() => expect(pageText()).toContain(text.noApplications));
    expect(offered()).toEqual([]);
    expect(links("/applications").map(textOf)).toEqual([expect.stringContaining(letter.myApplications)]);
  });

  it("open with their four steps and lead back to all requests", async () => {
    savedRequest(robotics, "teacher", TEACHER);
    await openRequest(robotics, undefined, language);
    expect(heading(1, text.title)).toHaveLength(1);
    expectStep("facts", language);
    expect(stepNames(language)).toEqual(STEPS.map((step) => expect.stringContaining(text.parts[step])));
    expect(stepNames(language)[0]).toBe(say(cv.written, { step: text.parts.teacher }));
    expect(pageText()).toContain(progress(1));
    typeInto(factField("plans", language), FACTS.plans);
    await waitFor(() => expect(pageText()).toContain(progress(2)));
    for (const step of STEPS) {
      await goTo(step, language);
      expect(heading(2, text.parts[step])[0]).toHaveFocus();
      expect(pageText()).not.toMatch(new RegExp(cv.claims, "iu"));
    }
    await goTo("teacher", language);
    fireEvent.click(button(cv.next));
    await waitFor(() => expectStep("facts", language));
    expect(address()).toBe(RECOMMENDATIONS);
    fireEvent.click(backToRequests(language)[0]);
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(entryOf(robotics)).toContain(progress(2));
  });

  it("have a language for the teacher, first Romanian, which does not change the page's", async () => {
    await openRequest(robotics, undefined, language);
    expect(chosen(text.languageOf)).toBe(letter.languages.ro);
    choose(text.languageOf, letter.languages.en);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "teacher")).toEqual({ ...EMPTY.teacher, language: "en" }));
    expect(chosen(text.languageOf)).toBe(letter.languages.en);
    expect(document.documentElement.lang).toBe(language);
    expect(heading(2, text.parts.teacher)).toHaveLength(1);
    expect(pageText(), "a language alone makes no part ready").not.toContain(progress(1));
  });

  it("help with choosing whom to ask", async () => {
    await openRequest(robotics, "teacher", language);
    inOrder(pageText(), [text.goodChoice, ...text.choices]);
    expect(pageText()).toContain(text.onlyForYou);
    typeInto(teacherField("name", language), TEACHER.name);
    typeInto(teacherField("subject", language), TEACHER.subject);
    typeInto(teacherField("know", language), "First\nSecond");
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "teacher")).toEqual({ language: "ro", name: TEACHER.name, subject: TEACHER.subject, know: "First\nSecond" }));
    expect(page().queryAllByRole("textbox"), "nothing else about the teacher is asked for").toHaveLength(3);
    expect(pageText()).toContain(progress(1));
  });

  it("have a fact sheet, filled in with buttons only where a field is empty", async () => {
    savedPart("contact", { name: FACTS.name, email: FACTS.email, phone: "+40 700 000 000" });
    savedRequest(robotics, "facts", { program: "My own name for it", email: "my@example.com" });
    await openRequest(robotics, "facts", language);
    for (const sentence of [text.factsPurpose, text.factsHint]) expect(pageText()).toContain(sentence);
    for (const name of Object.keys(text.facts) as (keyof typeof text.facts)[]) expect(factField(name, language)).toBeInTheDocument();
    await press(letter.fill);
    await press(text.fillContact);
    typeInto(factField("work", language), FACTS.work);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "facts")).toEqual({
      ...EMPTY.facts, program: "My own name for it", email: "my@example.com", university: robotics.university_name, name: FACTS.name, work: FACTS.work,
    }));
  });

  it.each(LANGUAGES)("can start the message from a ready one in %s, with a gap for what is missing", async (own) => {
    savedRequest(robotics, "teacher", { language: own });
    await openRequest(robotics, "request", language);
    for (const sentence of [text.requestPurpose, text.readyHint, ...text.tips]) expect(pageText()).toContain(sentence);
    await press(text.ready);
    const withGaps = readyMessage(own, { program: robotics.program_name, university: robotics.university_name });
    expect(withGaps).toContain(REQUEST_TEXT[own].why);
    expect(messageField(language)).toHaveValue(withGaps);
    expect(messageField(language)).toHaveFocus();
    expect(queryButton(text.ready), "only while the field is blank").toBeNull();
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "request")).toEqual({ text: withGaps }));

    cleanup();
    savedRequest(robotics, "request", { text: " " });
    savedRequest(robotics, "teacher", { language: own, name: TEACHER.name });
    savedRequest(robotics, "facts", { name: FACTS.name, needed_by: FACTS.needed_by, program: "My own name for it" });
    await openRequest(robotics, "request", language);
    await press(text.ready);
    const filled = readyMessage(own, {
      teacher: TEACHER.name, name: FACTS.name, needed_by: FACTS.needed_by, program: "My own name for it", university: robotics.university_name,
    });
    expect(messageField(language)).toHaveValue(filled);
    expect(filled.match(/\[[^\]]*\]/g), "the reason is always the student's").toEqual([REQUEST_TEXT[own].why]);
  });

  it("count the words of the message", async () => {
    savedRequest(robotics, "request", { text: "one two three" });
    await openRequest(robotics, "request", language);
    expect(pageText()).toContain(letter.words["3"]);
    typeInto(messageField(language), "one");
    await waitFor(() => expect(pageText()).toContain(letter.words["1"]));
    typeInto(messageField(language), "word ".repeat(20));
    await waitFor(() => expect(pageText()).toContain(letter.words["20"]));
    typeInto(messageField(language), "");
    await waitFor(() => expect(queryButton(text.ready)).not.toBeNull());
  });

  it("can start from another one, without its message and its program", async () => {
    const third = addTarget("Synthetic botany", "Example Academy");
    savedRequest(third, "teacher", { name: "Another teacher" });
    savedRequest(history, "teacher", TEACHER);
    savedRequest(history, "facts", { ...FACTS, program: "History", university: "Invented College" });
    savedRequest(history, "request", { text: MESSAGE });
    savedRequest(robotics, "facts", { program: "My own name for it", needed_by: "1 May" });
    await openRequest(robotics, undefined, language);
    expect(page().getByText(text.startFrom)).toBeInTheDocument();
    expect(pageText()).toContain(text.copyHint);
    choose(text.other, nameOf(history));
    await press(text.copy);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(robotics, "teacher")).toEqual(TEACHER));
    const { name, email, work, achievements, mention } = FACTS;
    await waitFor(() => expect(savedOf(robotics, "facts")).toEqual({
      ...EMPTY.facts, name, email, work, achievements, mention, program: "My own name for it", needed_by: "1 May",
    }));
    expect(page().queryByText(text.startFrom)).toBeNull();
    expect(pageText()).toContain(progress(2));
    expect(document.activeElement, "the keyboard goes on somewhere").not.toBe(document.body);
    await goTo("request", language);
    expect(messageField(language)).toHaveValue("");
    expect(requestPuts(robotics, "request")).toEqual([]);
    expect(savedOf(history, "request")).toEqual({ text: MESSAGE });
    expect(alerts()).toBe("");
  });

  it.each(LANGUAGES)("show the message and the sheet, and make a PDF for a teacher who reads %s", async (own) => {
    savedRequest(robotics, "teacher", { ...TEACHER, language: own });
    savedRequest(robotics, "facts", FACTS);
    savedRequest(robotics, "request", { text: MESSAGE });
    await openRequest(robotics, undefined, language);
    expectStep("preview", language);
    const { title, for: about, ...titles } = REQUEST_TEXT[own].sheet;
    const parts = [
      title, FACTS.name, FACTS.email, about, `${FACTS.program}, ${FACTS.university}`, titles.needed_by, FACTS.needed_by, titles.send, FACTS.send,
      titles.work, ...FACTS.work.split("\n"), titles.achievements, FACTS.achievements, titles.plans, FACTS.plans, titles.mention, FACTS.mention,
    ].map(squash);
    const whole = squash(main().textContent!);
    expect(whole).toContain(squash(MESSAGE));
    expect(whole).toContain(squash(text.rule));
    const shown = whole.slice(whole.lastIndexOf(squash(title)));
    inOrder(shown, parts);
    const pdf = await downloadPdf(cv.download, REQUEST_TEXT[own].file);
    inOrder(pdf, parts);
    const other = REQUEST_TEXT[own === "en" ? "ro" : "en"].sheet;
    for (const absent of [TEACHER.name, TEACHER.subject, TEACHER.know, MESSAGE, other.title, other.work, other.needed_by]) expect(pdf).not.toContain(squash(absent));
    expect(shown).not.toContain(squash(TEACHER.know));
    expect(pdf).not.toMatch(/unihub/i);
    expect(server.sent.filter(({ method }) => method !== "get"), "nothing is saved or sent").toEqual([]);
  });

  it("say in the preview that there is nothing yet", async () => {
    savedRequest(robotics, "teacher", TEACHER);
    savedRequest(robotics, "facts", { name: FACTS.name, needed_by: FACTS.needed_by });
    savedRequest(robotics, "request", { text: "  " });
    await openRequest(robotics, "preview", language);
    expect(pageText()).toContain(text.empty);
    expect(pageText()).toContain(text.rule);
    for (const name of [cv.download, text.copyMessage]) expect(queryButton(name)).toBeNull();
    for (const each of LANGUAGES) expect(pageText()).not.toContain(REQUEST_TEXT[each].sheet.title);
  });

  it("say what to look at again, and open its step", async () => {
    savedRequest(robotics, "teacher", { name: "[name of the teacher]", know: "The Invented College was our topic." });
    savedRequest(robotics, "facts", { program: "History", university: "Invented College" });
    savedRequest(robotics, "request", { text: "I need it by [date] at [time] for the Invented College. Invented College!" });
    await openRequest(robotics, "preview", language);
    expect(pageText()).toContain(cv.lookAgain);
    const placeholder = (quote: string) => say(letter.placeholder, { text: quote }), university = say(letter.university, { text: "Invented College" });
    expect(findings().map(textOf)).toEqual([
      say(text.missing, { part: text.parts.facts }), placeholder("[name of the teacher]"), placeholder("[date]"), university, university,
    ].map((each) => expect.stringContaining(each)));
    expect(pageText()).not.toContain(text.nothing);
    expect(button(text.copyMessage), "nothing stops the student").toBeEnabled();
    for (const [index, step] of (["facts", "teacher", "request", "facts", "request"] as const).entries()) {
      fireEvent.click(findings()[index]);
      await waitFor(() => expectStep(step, language));
      expect(heading(2, text.parts[step])[0]).toHaveFocus();
      await goTo("preview", language);
    }
  });

  it("say so when there is nothing to look at again", async () => {
    savedRequest(robotics, "teacher", TEACHER);
    savedRequest(robotics, "facts", FACTS);
    savedRequest(robotics, "request", { text: "I need it for the Example Academy." });
    await openRequest(robotics, "preview", language);
    expect(findings()).toEqual([]);
    expect(pageText()).toContain(text.nothing);
  });

  it("copy the message, or say that it did not work", async () => {
    const typed = ` ${MESSAGE}\n`;
    savedRequest(robotics, "request", { text: typed });
    const written = clipboard(async () => {});
    await openRequest(robotics, "preview", language);
    expect(pageText()).not.toContain(text.copied);
    await press(text.copyMessage);
    await waitFor(() => expect(pageText()).toContain(text.copied));
    expect(written.mock.calls.map(([copied]) => copied.trim())).toEqual([MESSAGE]);
    clipboard(() => Promise.reject(new DOMException("Synthetic detail", "NotAllowedError")));
    await press(text.copyMessage);
    await waitFor(() => expect(pageText()).toContain(text.copyFailed));
    expect(pageText()).not.toContain(text.copied);
    expect(pageText()).not.toContain("Synthetic detail");
    expect(squash(pageText())).toContain(squash(MESSAGE));
  });

  it("are deleted after a question, and nothing else is", async () => {
    savedRequest(robotics, "facts", FACTS);
    savedRequest(history, "request", { text: MESSAGE });
    savedLetter(robotics, "opening", { text: "Synthetic letter" });
    await openRequest(robotics, "preview", language);
    expect(await answering("no", () => fireEvent.click(button(text.delete)))).toContain(text.askDelete);
    expect(savedOf(robotics, "facts")).toEqual(FACTS);
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(pageText()).toContain(cv.deleted);
    expect(entryOf(robotics)).toContain(text.notStarted);
    expect(account.recommendations[robotics.id]).toBeUndefined();
    expect(savedOf(history, "request")).toEqual({ text: MESSAGE });
    expect(Object.keys(account.letters)).toEqual([String(robotics.id)]);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("are only a locked box without the package and with nothing saved", async () => {
    signedIn({ canEdit: false });
    addTarget("Synthetic robotics", "Example Academy");
    await openSite(RECOMMENDATIONS, language);
    await waitFor(() => expect(textOf(lockedBox(language))).not.toContain(cv.keeps));
    expect(main().querySelectorAll("h2, button, input, textarea, select")).toHaveLength(0);
    expect(pageText()).not.toContain("Synthetic robotics");
  });

  it("can still be read, copied, downloaded and deleted without the package", async () => {
    signedIn({ canEdit: false });
    const kept = addTarget("Synthetic robotics", "Example Academy"), without = addTarget("Synthetic history", "Invented College");
    savedRequest(kept, "teacher", TEACHER);
    savedRequest(kept, "facts", FACTS);
    savedRequest(kept, "request", { text: MESSAGE });
    savedLetter(without, "opening", { text: "Synthetic letter" });
    await openRequests(language);
    await waitFor(() => expect(offered()).toContain(nameOf(kept)));
    expect(textOf(lockedBox(language))).toContain(cv.keeps);
    expect(page().queryByRole("link", { name: nameOf(without) }), "it has no request").toBeNull();
    await chooseRequest(kept, language);
    expect(squash(pageText())).toContain(squash(MESSAGE));
    expect(pageText()).toContain(FACTS.achievements);
    for (const name of [text.copyMessage, cv.download, text.delete]) expect(button(name)).toBeEnabled();
    expect(page().queryAllByRole("textbox").concat(page().queryAllByRole("combobox"), page().queryAllByRole("radio"))).toEqual([]);
    expect(querySteps(language)).toBeNull();
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(account.recommendations[kept.id]).toBeUndefined());
  });

  it("claim nothing while they cannot be loaded, and are loaded again", async () => {
    savedRequest(robotics, "request", { text: MESSAGE });
    server.failures[`GET ${TRAINING}`] = { status: 500 };
    await openSite(RECOMMENDATIONS, language);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    for (const claim of [text.notStarted, text.noApplications, cv.notIncluded]) expect(pageText()).not.toContain(claim);
    delete server.failures[`GET ${TRAINING}`];
    fireEvent.click(button(cv.tryAgain));
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
  });

  it.each(WAYS)("ask a signed-out student to sign in, load nothing, and come back after %s", async (way) => {
    localStorage.removeItem("access_token");
    const copy = await openSite(RECOMMENDATIONS, language);
    await waitFor(() => expect(links("/login")).toHaveLength(1));
    expect(heading(1, text.title)).toHaveLength(1);
    expect(server.requests(TRAINING)).toEqual([]);
    expect(offered()).not.toContain(nameOf(robotics));
    fireEvent.click(links("/login")[0]);
    await expectPath("/login");
    emptyCv();
    await authenticate(copy, way);
    await expectPath(RECOMMENDATIONS);
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(address()).toBe(RECOMMENDATIONS);
  });

  it("are reached from the general document of their application, and change nothing in the checklist", async () => {
    for (const each of ["recommendation_letter", "motivation_letter", "cv", "My recommendation letter"]) addDocument(history, each);
    await openDocuments(language);
    await openCard(history);
    const inside = (name: string) => within(item(name)).queryAllByRole("link", { name: text.fromDocuments });
    const { kinds, statuses } = DOCS[language];
    expect([kinds.motivation_letter, "CV", "My recommendation letter"].flatMap(inside)).toEqual([]);
    fireEvent.click(inside(kinds.recommendation_letter)[0]);
    await expectPath(RECOMMENDATIONS);
    expect(address()).toBe(RECOMMENDATIONS);
    await waitFor(() => expectStep("teacher", language));
    expect(pageText()).toContain(say(letter.for, { program: history.program_name, university: history.university_name }));
    typeInto(teacherField("name", language), TEACHER.name);
    await seconds(2.1);
    await waitFor(() => expect(savedOf(history, "teacher")?.name).toBe(TEACHER.name));
    cleanup();
    await openDocuments(language);
    await openCard(history);
    expect(shownStatus(language, kinds.recommendation_letter)).toBe(statuses.todo);
  });

  it("are named in the question before their application is deleted", async () => {
    const words = { en: /its request for a recommendation letter/, ro: /cererea ei\b.*scrisoare de recomandare/ }[language];
    const letterWords = { en: "its motivation letter", ro: "scrisoarea ei de motivație" }[language];
    for (let each = 0; each < 2; each++) addDate(`Synthetic step ${each}`, "2027-03-20", { application_id: robotics.id });
    for (let each = 0; each < 3; each++) addDocument(robotics, `Synthetic paper ${each}`);
    const third = addTarget("Synthetic botany", "Example Academy");
    savedRequest(robotics, "teacher", TEACHER);
    savedLetter(robotics, "opening", { text: "Synthetic letter" });
    savedRequest(third, "teacher", TEACHER);
    await openPage(language);
    await waitFor(() => expect(pageText()).toContain(history.program_name));
    const both = await pressAndAnswer(language, deleteApplicationButton(language, robotics), "no");
    expect(both).toMatch(words);
    expect(both).toContain(letterWords);
    if (language === "en") {
      expect(both).toContain("2 dates, 3 documents, its motivation letter and its request for a recommendation letter are deleted with it.");
    }
    const one = await pressAndAnswer(language, deleteApplicationButton(language, third), "no");
    expect(one).toMatch(words);
    expect(one).not.toContain(letterWords);
    if (language === "en") expect(one).toContain("request for a recommendation letter is deleted with it.");
    expect(await pressAndAnswer(language, deleteApplicationButton(language, history), "no")).not.toMatch(words);
  });
});

describe("a request", () => {
  const text = REQUEST_TEXT.en, cv = CV_TEXT.en;

  it("opens at the first part that is not written", async () => {
    for (const [index, part] of PARTS.entries()) {
      await openRequest(robotics);
      expectStep(part);
      cleanup();
      if (index === 0) savedRequest(robotics, "teacher", TEACHER);
      if (index === 1) savedRequest(robotics, "facts", { achievements: FACTS.achievements });
    }
  });

  it("offers another one only while nothing here is written, and only one with a teacher or facts", async () => {
    const isOffered = async () => {
      cleanup();
      await openRequest(robotics);
      return page().queryByText(text.startFrom) !== null;
    };
    expect(await isOffered(), "there is no other").toBe(false);
    savedRequest(history, "request", { text: MESSAGE });
    savedRequest(history, "teacher", { language: "en", subject: "Physics" });
    expect(await isOffered(), "a message is never copied").toBe(false);
    savedRequest(history, "facts", { mention: FACTS.mention });
    savedRequest(robotics, "teacher", { language: "en" });
    expect(await isOffered(), "a chosen language is not written yet").toBe(true);
    typeInto(teacherField("name"), "Mine");
    await waitFor(() => expect(page().queryByText(text.startFrom)).toBeNull());
    savedRequest(robotics, "teacher", { language: "en" });
    savedRequest(robotics, "request", { text: "Mine" });
    expect(await isOffered()).toBe(false);
  });

  it("offers the name and e-mail of the CV only when it has one of them", async () => {
    savedPart("contact", { name: " ", email: "", phone: "+40 700 000 000" });
    await openRequest(robotics, "facts");
    expect(queryButton(text.fillContact)).toBeNull();
    expect(queryButton(LETTER_TEXT.en.fill)).not.toBeNull();
    cleanup();
    savedPart("contact", { name: "", email: FACTS.email, phone: "" });
    await openRequest(robotics, "facts");
    await press(text.fillContact);
    expect([factField("name"), factField("email")].map(({ value }) => value)).toEqual(["", FACTS.email]);
  });

  it("leaves out of the sheet what is empty", async () => {
    savedRequest(robotics, "teacher", { language: "en" });
    savedRequest(robotics, "facts", { university: "Example Academy", work: FACTS.work, send: " " });
    await openRequest(robotics, "preview");
    expect(queryButton(text.copyMessage), "there is no message").toBeNull();
    const pdf = await downloadPdf(cv.download, text.file);
    inOrder(pdf, [text.sheet.title, text.sheet.for, "Example Academy", text.sheet.work, "I built a radio."].map(squash));
    for (const absent of [text.sheet.needed_by, text.sheet.send, text.sheet.achievements, text.sheet.plans, text.sheet.mention, ", Example Academy"]) {
      expect(pdf).not.toContain(squash(absent));
    }
    const shown = squash(main().textContent!);
    expect(count(shown.slice(shown.lastIndexOf(squash(text.sheet.title))), squash(text.sheet.mention))).toBe(0);
  });

  it("has no PDF without facts, and the message alone can be copied", async () => {
    savedRequest(robotics, "request", { text: MESSAGE });
    await openRequest(robotics, "preview");
    expect(button(text.copyMessage)).toBeEnabled();
    expect(queryButton(cv.download)).toBeNull();
    expect(pageText()).not.toContain(text.empty);
  });

  it("says which characters the PDF cannot show", async () => {
    savedRequest(robotics, "facts", { work: "I like 漢 and radios." });
    await openRequest(robotics, "preview");
    expect(pageText()).toMatch(new RegExp(`${cv.unsupported}.*漢`));
  });

  it("of one application is not that of another", async () => {
    await openRequest(robotics, "request");
    typeInto(messageField(), "Only for robotics.");
    fireEvent.click(backToRequests()[0]);
    await chooseRequest(history);
    await goTo("request");
    expect(everything()).not.toContain("Only for robotics.");
    await waitFor(() => expect(savedOf(robotics, "request")?.text).toBe("Only for robotics."));
    expect(savedOf(history, "request")).toBeUndefined();
  });

  it("stays when deleting fails", async () => {
    savedRequest(robotics, "request", { text: MESSAGE });
    await openRequest(robotics, "preview");
    server.failures[`DELETE ${requestApi(robotics)}`] = { status: 500 };
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    expect(squash(pageText())).toContain(squash(MESSAGE));
  });

  it("is not opened from an address alone, nor for an application that is not there", async () => {
    await openRequests();
    await waitFor(() => expect(offered()).toHaveLength(2));
    expect(querySteps()).toBeNull();
    fireEvent.click(await page().findByRole("link", { name: nameOf(robotics) }));
    await waitFor(() => expect(querySteps()).not.toBeNull());
    account.applications = [history];
    cleanup();
    await openRequests();
    await waitFor(() => expect(offered()).toEqual([nameOf(history)]));
  });

  it("sends nothing when it is only read", async () => {
    savedRequest(robotics, "facts", FACTS);
    await openRequest(robotics, "teacher");
    for (const step of STEPS) await goTo(step);
    await seconds(5);
    expect(PARTS.flatMap((part) => requestPuts(robotics, part))).toEqual([]);
  });
});
