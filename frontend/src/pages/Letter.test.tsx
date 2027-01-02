/**
 * Choosing a letter, its steps, starting from another one, deleting it, the locked page and the ways there
 * (docs/decisions/0033-motivation-letter.md, "The page" and "Other pages"). Everything is real except HTTP and the clock.
 * One section: Letter.section.test.tsx. "Your letter": Letter.whole.test.tsx. The preview, the PDFs and the history: Letter.preview.test.tsx. Saving: Letter.saving.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { HOME_ZONE, account, addDate, addDocument, clock, deleteApplicationButton, links, openPage, pageText, pressAndAnswer, resetClock } from "@/test/applications";
import { DOCS, item, openCard, openDocuments, say, shownStatus } from "@/test/documents";
import { address, expectPath, openSite, server, textOf } from "@/test/quizResults";
import {
  CARDS, CV_TEXT, TRAINING, alerts, answering, button, everything, flush, heading, lockedBox, main, openCards, page, queryButton, savedPart, screenOf, seconds,
  signedIn, titled,
} from "@/test/training";
import {
  LETTERS, LETTER_TEXT, SECTIONS, STEPS, addHistory, addProgram, answered, backToLetters, choose, chooseLetter, chosen, detail, expectStep, goTo, historyOf, letterApi, letterPuts,
  nameOf, offered, openLetter, openLetters, press, querySteps, savedDetails, savedLetter, savedPartOf, stepButtons, textField, typeText, type LetterApplication,
} from "@/test/letters";

vi.setConfig({ testTimeout: 30_000 });
let robotics: LetterApplication, history: LetterApplication;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z", HOME_ZONE, true);
  signedIn();
  robotics = addProgram("Synthetic robotics", "Example Academy");
  history = addProgram("Synthetic history", "Invented College");
});
afterEach(resetClock);

const WRITTEN = { text: "I repaired a radio." };
const picture = () => {
  const found = main().querySelectorAll<HTMLElement>("[data-testid=letter-progress]");
  expect(found).toHaveLength(1);
  return found[0];
};
/** The list entry of an application. */
const entryOf = (application: LetterApplication) => textOf(page().getByRole("link", { name: nameOf(application) }).closest("li")!);

describe.each(LANGUAGES)("the letters in %s", (language) => {
  const text = LETTER_TEXT[language], cv = CV_TEXT[language];
  const progress = (n: number) => say(text.progress, { n });

  it("are opened from their card, one for each application in their order", async () => {
    savedLetter(history, "field", WRITTEN);
    savedLetter(history, "next", WRITTEN);
    savedLetter(history, "opening", { text: " " });
    await openCards(language);
    fireEvent.click(await page().findByRole("link", { name: text.title }));
    await expectPath(LETTERS);
    expect(heading(1, text.title)).toHaveLength(1);
    expect(pageText()).toContain(text.choose);
    expect(links(CARDS).map(textOf)).toEqual([expect.stringContaining(cv.title)]);
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(entryOf(robotics)).toContain(text.notStarted);
    expect(entryOf(history)).toContain(progress(2));
  });

  it("are counted on the card when a section has a text", async () => {
    const card = async () => {
      cleanup();
      await openCards(language);
      return textOf((await page().findByRole("link", { name: text.title })).closest("li")!);
    };
    savedLetter(robotics, "details", { greeting: "Hello" });
    savedLetter(robotics, "opening", { answers: answered("opening", "A radio broke.") });
    expect(await card()).toContain(text.notStarted);
    savedLetter(robotics, "opening", WRITTEN);
    expect(await card()).toContain(text.oneStarted);
    savedLetter(history, "next", WRITTEN);
    expect(await card()).toContain(say(text.started, { n: 2 }));
  });

  it("need an application first", async () => {
    account.applications = [];
    await openLetters(language);
    await waitFor(() => expect(pageText()).toContain(text.noApplications));
    expect(offered()).toEqual([]);
    expect(links("/applications").map(textOf)).toEqual([expect.stringContaining(text.myApplications)]);
  });

  it("open with their steps and progress, and lead back to all letters", async () => {
    savedLetter(robotics, "opening", WRITTEN);
    savedLetter(robotics, "experiences", WRITTEN);
    await openLetter(robotics, undefined, language);
    expect(heading(1, text.title)).toHaveLength(1);
    expectStep("field", language);
    expect(stepButtons(language).map((each) => each.getAttribute("aria-label") ?? textOf(each))).toEqual(STEPS.map((step) => expect.stringContaining(text.parts[step])));
    expect(pageText()).toContain(progress(2));
    expect(picture()).toHaveAttribute("aria-hidden", "true");
    expect(picture().dataset).toMatchObject({ written: "2", total: "5" });
    typeText("I read about radios.", language);
    await waitFor(() => expect(picture().dataset.written).toBe("3"));
    expect(pageText()).toContain(progress(3));
    for (const step of STEPS) {
      await goTo(step, language);
      expect(heading(2, text.parts[step])[0]).toHaveFocus();
    }
    expect(address()).toBe(LETTERS);
    fireEvent.click(backToLetters(language)[0]);
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(entryOf(robotics)).toContain(progress(3));
  });

  it("have a language of their own, which does not change the page's", async () => {
    await openLetter(robotics, undefined, language);
    expect(chosen(text.languageOf)).toBe(text.languages.en);
    choose(text.languageOf, text.languages.ro);
    await waitFor(() => expect(savedDetails(robotics)?.language).toBe("ro"));
    expect(chosen(text.languageOf)).toBe(text.languages.ro);
    expect(document.documentElement.lang).toBe(language);
    expect(heading(2, text.parts.opening)).toHaveLength(1);
  });

  it("can start from another one, without \"Why this program\"", async () => {
    savedLetter(history, "opening", { text: "I repaired a radio.", answers: answered("opening", "A radio broke.") });
    savedLetter(history, "program", { text: "I read about the archive." });
    savedLetter(history, "details", { name: "Synthetic Student", closing: "Yours" });
    const third = addProgram("Synthetic botany", "Example Academy");
    await openLetter(robotics, undefined, language);
    expect(page().getByText(text.startFrom)).toBeInTheDocument();
    expect(pageText()).toContain(text.copyHint);
    const choice = page().queryAllByRole("combobox").find((each) => textOf(each).includes(nameOf(history)));
    expect((choice ? textOf(choice) : pageText()), "only letters with something to copy").not.toContain(nameOf(third));
    await press(text.copy);
    expect(server.requests(letterApi(robotics, "copy"), "POST").map(({ data }) => JSON.parse(data))).toEqual([{ from: history.id }]);
    await waitFor(() => expect(page().queryByText(text.startFrom)).toBeNull());
    expect(pageText()).toContain(progress(1));
    await goTo("opening", language);
    expect(textField(language)).toHaveValue("I repaired a radio.");
    expect(pageText()).toContain("A radio broke.");
    await goTo("program", language);
    expect(textField(language)).toHaveValue("");
    await goTo("details", language);
    expect(detail("name", language)).toHaveValue("Synthetic Student");
    expect(alerts()).toBe("");
  });

  it("are deleted after a question, with the history, and no other one", async () => {
    savedLetter(robotics, "opening", WRITTEN);
    savedLetter(history, "opening", WRITTEN);
    addHistory(robotics, { section: "opening", kind: "version", ...WRITTEN });
    await openLetter(robotics, "preview", language);
    expect(await answering("no", () => fireEvent.click(button(text.delete)))).toContain(text.askDelete);
    expect(account.letters[robotics.id]).toBeDefined();
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
    expect(pageText()).toContain(cv.deleted);
    expect(entryOf(robotics)).toContain(text.notStarted);
    expect([account.letters[robotics.id], historyOf(robotics)]).toEqual([undefined, []]);
    expect(savedPartOf(history, "opening")?.text).toBe(WRITTEN.text);
    expect(document.activeElement).not.toBe(document.body);
  });

  it("are only a locked box without the package and with nothing saved", async () => {
    account.canEdit = false;
    signedIn({ canEdit: false });
    addProgram("Synthetic robotics", "Example Academy");
    await openSite(LETTERS, language);
    await waitFor(() => expect(textOf(lockedBox(language))).not.toContain(cv.keeps));
    expect(main().querySelectorAll("h2, button, input, textarea, select")).toHaveLength(0);
    expect(pageText()).not.toContain("Synthetic robotics");
  });

  it("can still be read, downloaded and deleted without the package", async () => {
    signedIn({ canEdit: false });
    const kept = addProgram("Synthetic robotics", "Example Academy");
    addProgram("Synthetic history", "Invented College");
    savedLetter(kept, "opening", WRITTEN);
    await openLetters(language);
    await waitFor(() => expect(offered()).toContain(nameOf(kept)));
    expect(textOf(lockedBox(language))).toContain(cv.keeps);
    expect(page().queryByRole("link", { name: "Synthetic history, Invented College" }), "it has no letter").toBeNull();
    await chooseLetter(kept, language);
    expect(pageText()).toContain(WRITTEN.text);
    expect(button(cv.download)).toBeEnabled();
    expect(button(text.delete)).toBeEnabled();
    expect(pageText()).toContain(text.history);
    expect(page().queryAllByRole("textbox")).toEqual([]);
    expect(querySteps(language)).toBeNull();
    for (const name of [text.copy, cv.rephrase.interview.start, text.fill]) expect(queryButton(name)).toBeNull();
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(account.letters[kept.id]).toBeUndefined());
  });

  it("claim nothing while they load or after a failure, and are loaded again", async () => {
    savedLetter(robotics, "opening", WRITTEN);
    server.failures[`GET ${TRAINING}`] = { status: 500 };
    await openSite(LETTERS, language);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    for (const claim of [text.notStarted, text.noApplications, cv.notIncluded]) expect(pageText()).not.toContain(claim);
    delete server.failures[`GET ${TRAINING}`];
    fireEvent.click(button(cv.tryAgain));
    await waitFor(() => expect(offered()).toEqual([nameOf(robotics), nameOf(history)]));
  });

  it("are reached from the general document of their application, and change nothing in the checklist", async () => {
    addDocument(history, "motivation_letter");
    addDocument(history, "cv");
    addDocument(history, "My motivation letter");
    await openDocuments(language);
    await openCard(history);
    const inside = (name: string) => within(item(name)).queryAllByRole("link", { name: text.fromDocuments });
    expect(inside("CV").concat(inside("My motivation letter"))).toEqual([]);
    fireEvent.click(inside(DOCS[language].kinds.motivation_letter)[0]);
    await expectPath(LETTERS);
    expect(address()).toBe(LETTERS);
    await waitFor(() => expectStep("opening", language));
    expect(pageText()).toContain(say(text.for, { program: history.program_name, university: history.university_name }));
    typeText(WRITTEN.text, language);
    await seconds(2.1);
    await waitFor(() => expect(savedPartOf(history, "opening")?.text).toBe(WRITTEN.text));
    cleanup();
    await openDocuments(language);
    await openCard(history);
    expect(shownStatus(language, DOCS[language].kinds.motivation_letter)).toBe(DOCS[language].statuses.todo);
  });

  it("are named in the question before their application is deleted", async () => {
    const words = { en: "motivation letter", ro: "scrisoarea ei de motivație" }[language];
    for (let each = 0; each < 2; each++) addDate(`Synthetic step ${each}`, "2027-03-20", { application_id: robotics.id });
    for (let each = 0; each < 3; each++) addDocument(robotics, `Synthetic paper ${each}`);
    savedLetter(robotics, "opening", WRITTEN);
    await openPage(language);
    await waitFor(() => expect(pageText()).toContain(history.program_name));
    const question = await pressAndAnswer(language, deleteApplicationButton(language, robotics), "no");
    if (language === "en") expect(question).toContain("2 dates, 3 documents and its motivation letter are deleted with it.");
    else expect(question).toContain(words);
    expect(await pressAndAnswer(language, deleteApplicationButton(language, history), "no")).not.toContain(words);
  });
});

describe("a letter", () => {
  const text = LETTER_TEXT.en;

  it("opens at the preview when every section is written", async () => {
    for (const each of SECTIONS) savedLetter(robotics, each, WRITTEN);
    await openLetter(robotics);
    expectStep("preview");
    const names = stepButtons().map((each) => each.getAttribute("aria-label") ?? textOf(each));
    expect(names.filter((name) => name.includes(text.parts.letter)), "\"Your letter\" is never marked as written").toEqual([expect.stringMatching(new RegExp(`${text.parts.letter}$`))]);
  });

  it("of one application is not that of another", async () => {
    await openLetter(robotics, "opening");
    typeText("Only for robotics.");
    await seconds(2.1);
    await waitFor(() => expect(savedPartOf(robotics, "opening")?.text).toBe("Only for robotics."));
    fireEvent.click(backToLetters()[0]);
    await chooseLetter(history);
    await goTo("opening");
    expect(everything()).not.toContain("Only for robotics.");
    typeText("Only for history.");
    await seconds(2.1);
    await waitFor(() => expect(savedPartOf(history, "opening")?.text).toBe("Only for history."));
    expect(savedPartOf(robotics, "opening")?.text).toBe("Only for robotics.");
  });

  it("offers another one only while it has neither a text nor an answer", async () => {
    const isOffered = () => page().queryByText(text.startFrom) !== null;
    await openLetter(robotics);
    expect(isOffered(), "there is nothing to copy").toBe(false);
    cleanup();
    savedLetter(history, "program", WRITTEN);
    await openLetter(robotics);
    expect(isOffered(), "\"Why this program\" is not copied").toBe(false);
    cleanup();
    savedLetter(history, "field", { answers: answered("field", "Radios") });
    await openLetter(robotics);
    expect(isOffered()).toBe(true);
    typeText("Mine");
    await flush();
    expect(isOffered()).toBe(false);
    cleanup();
    savedLetter(robotics, "opening", { answers: answered("opening", "Mine") });
    await openLetter(robotics);
    expect(isOffered()).toBe(false);
  });

  it("stays as it is when copying fails", async () => {
    savedLetter(history, "field", WRITTEN);
    await openLetter(robotics);
    server.failures[`POST ${letterApi(robotics, "copy")}`] = { status: 500 };
    await press(text.copy);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    expect(queryButton(text.copy)).not.toBeNull();
  });

  it("stays when deleting fails", async () => {
    savedLetter(robotics, "opening", WRITTEN);
    await openLetter(robotics, "preview");
    server.failures[`DELETE ${letterApi(robotics)}`] = { status: 500 };
    await answering("yes", () => fireEvent.click(button(text.delete)));
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(pageText()).toContain(WRITTEN.text);
  });

  it("is not opened from an address alone, nor for an application that is not there", async () => {
    await openSite(LETTERS);
    await waitFor(() => expect(offered()).toHaveLength(2));
    expect(querySteps()).toBeNull();
    cleanup();
    account.applications = [history];
    addDocument(robotics, "motivation_letter");
    await openLetters();
    await waitFor(() => expect(offered()).toEqual([nameOf(history)]));
  });

  it("is shown on a narrow screen too, with the same parts", async () => {
    screenOf(320);
    savedLetter(robotics, "opening", { answers: answered("opening", "A radio broke.") });
    await openLetter(robotics, "opening");
    expect(textField()).toHaveValue("");
    expect(pageText()).toContain("A radio broke.");
  });
});

it("asks a signed-out student to sign in and loads nothing", async () => {
  localStorage.removeItem("access_token");
  await openSite(LETTERS);
  await waitFor(() => expect(links("/login")).not.toEqual([]));
  expect(server.requests(TRAINING)).toEqual([]);
  expect(offered()).not.toContain(nameOf(robotics));
});

it("sends nothing for a letter that is only read", async () => {
  savedLetter(robotics, "opening", WRITTEN);
  savedPart("skills", titled("skills", "Soldering"));
  await openLetter(robotics, "opening");
  for (const step of STEPS) await goTo(step);
  await seconds(5);
  expect([...SECTIONS, "details" as const].flatMap((each) => letterPuts(robotics, each))).toEqual([]);
});
