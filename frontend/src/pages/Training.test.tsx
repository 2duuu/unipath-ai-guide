/**
 * The page with the three cards, who sees what of the training, and the way there from "Documents"
 * (docs/decisions/0028-cv-and-letter-training.md and 0029-cv-for-high-school-students.md). Everything is real except HTTP.
 * The CV: Training.steps.test.tsx, Training.saving.test.tsx, Training.signOut.test.tsx and Training.pdf.test.tsx.
 */
import { describe, expect, it } from "vitest";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { DOCUMENTS, TEXT, account, addApplication, addDocument, hold, links, pageText } from "@/test/applications";
import { DOCS, item, openCard, openDocuments, say, shownStatus } from "@/test/documents";
import { WAYS, address, authenticate, expectPath, openSite, server, textOf } from "@/test/quizResults";
import {
  CARDS, CV, CV_TEXT, TRAINING, alerts, button, emptyCv, entry, expectStep, findSteps, goTo, heading, lockedBox, main, openCards, openCv, page,
  puts, querySteps, queryButton, savedPart, signedIn, spoken, titled, type,
} from "@/test/training";
import { LETTERS } from "@/test/letters";
import { RECOMMENDATIONS } from "@/test/recommendations";
import { SOON } from "@/test/services";

const cards = () => page().queryAllByRole("list").flatMap((list) => within(list).queryAllByRole("listitem")).filter((each) => within(each).queryByRole("heading", { level: 2 }));
const sheetOf = (card: HTMLElement) => {
  const found = card.querySelectorAll<HTMLElement>("[data-testid=training-sheet]");
  expect(found, "one picture in the card").toHaveLength(1);
  return found[0];
};
const above = (path: string) => links(path).filter((link) => link.compareDocumentPosition(heading(1)[0]) & Node.DOCUMENT_POSITION_FOLLOWING);

describe.each(LANGUAGES)("the training in %s", (language) => {
  const text = CV_TEXT[language];

  it("has three cards, and each can be opened", async () => {
    signedIn();
    await openCards(language);
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(cards().map((card) => textOf(within(card).getByRole("heading", { level: 2 })))).toEqual(text.cards);
    for (const sentence of [text.intro, text.saved, text.general]) expect(pageText()).toContain(sentence);
    expect(pageText()).not.toMatch(new RegExp(text.claims, "iu"));
    expect(above("/documents").map(textOf)).toEqual([expect.stringContaining(TEXT[language].documents)]);

    const [cv, letter, recommendation] = cards();
    for (const card of [cv, letter, recommendation]) expect(textOf(card)).toContain(text.notStarted);
    for (const card of cards()) expect(sheetOf(card)).toHaveAttribute("aria-hidden", "true");
    expect(pageText()).not.toContain(SOON[language]);
    expect(within(within(letter).getByRole("heading", { level: 2 })).getByRole("link", { name: text.cards[1] })).toHaveAttribute("href", LETTERS);
    expect(within(within(recommendation).getByRole("heading", { level: 2 })).getByRole("link", { name: text.cards[2] })).toHaveAttribute("href", RECOMMENDATIONS);
    fireEvent.click(within(within(cv).getByRole("heading", { level: 2 })).getByRole("link", { name: text.cards[0] }));
    await expectPath(CV);
    await findSteps(language);
    expect(heading(1, "CV")).toHaveLength(1);
    expect(above(CARDS)).toHaveLength(1);
    fireEvent.click(above(CARDS)[0]);
    await expectPath(CARDS);
  });

  it("counts the written sections, without the contact details and blank entries", async () => {
    signedIn();
    savedPart("contact", { name: "Synthetic", email: "", phone: "" });
    savedPart("education", titled("education", "Synthetic school"));
    savedPart("projects", []);
    savedPart("activities", [entry("activities", { details: " " })]);
    savedPart("languages", [entry("languages", { level: "B2" })]);
    await openCards(language);
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(textOf(cards()[0])).toContain(say(text.progress, { n: 2, total: 5 }));
    expect(sheetOf(cards()[0]).dataset).toMatchObject({ written: "2", total: "5" });
  });

  it.each(WAYS)("explains itself to a signed-out student, who comes back here after %s", async (way) => {
    const copy = await openCards(language);
    expect(pageText()).toContain(text.intro);
    expect(cards()).toEqual([]);
    expect(links("/packages").concat(links("/documents"))).toEqual([]);
    expect(server.requests(TRAINING)).toEqual([]);
    const [signIn, ...others] = links("/login");
    expect(others).toEqual([]);
    expect(signIn).toHaveAccessibleName(text.signIn);
    fireEvent.click(signIn);
    await expectPath("/login");
    emptyCv();
    await authenticate(copy, way);
    await expectPath(CARDS);
    await waitFor(() => expect(cards()).toHaveLength(3));
    expect(address()).toBe(CARDS);
  });

  it("says first who writes, what is never asked and that it can be deleted, to students and to parents", async () => {
    const facts = () => {
      const found = text.facts.map((fact) => page().getAllByText((_, element) => textOf(element!) === fact).at(-1)!);
      for (const each of found) {
        let part = each;
        while (!part.querySelector("svg") && part !== main()) part = part.parentElement!;
        expect(text.facts.filter((fact) => textOf(part).includes(fact)), "each with its own picture").toEqual([textOf(each)]);
      }
      expect(pageText()).not.toMatch(new RegExp(`${text.claims}|${text.score}|${text.work}`, "iu"));
    };
    await openCards(language); // signed out
    facts();
    const example = [...main().querySelectorAll<HTMLElement>("*")].filter((each) => textOf(each).includes(text.example) && !each.closest("[aria-hidden=true]")).at(-1);
    expect(example, "the example is called what it is").toBeDefined();
    const names = (["en", "ro"] as const).map((each) => CV_TEXT[each].parts);
    expect(names.some(({ education, skills }) => spoken(main()).includes(education) && spoken(main()).includes(skills)), "a CV that can be read").toBe(true);
    expect(page().queryAllByRole("button")).toEqual([]);

    cleanup();
    signedIn(); // nothing is written yet
    await openCards(language);
    await waitFor(() => expect(cards()).toHaveLength(3));
    facts();
    expect(pageText()).not.toContain(text.example);
  });

  it("is only a locked box without the package and with nothing saved, at both addresses", async () => {
    signedIn({ canEdit: false });
    await openCards(language);
    await waitFor(() => expect(textOf(lockedBox(language))).not.toContain(text.keeps));
    expect(heading(1, text.title)).toHaveLength(1);
    expect(pageText()).toContain(text.intro);
    const nothingElse = () => expect(main().querySelectorAll("ul, ol, h2, h3, button, input, textarea, select, [data-testid=training-sheet]")).toHaveLength(0);
    nothingElse();
    for (const fact of text.facts) expect(pageText()).not.toContain(fact);
    fireEvent.click(links("/packages")[0]);
    await expectPath("/packages");

    cleanup();
    await openSite(CV, language);
    await waitFor(() => expect(textOf(lockedBox(language))).not.toContain(text.keeps));
    nothingElse();
  });

  it("keeps the cards below the box for a student without the package who has a CV", async () => {
    signedIn({ canEdit: false });
    savedPart("skills", titled("skills", "Soldering"));
    await openCards(language);
    await waitFor(() => expect(cards()).toHaveLength(3));
    const box = lockedBox(language);
    expect(textOf(box)).toContain(text.keeps);
    expect(box.compareDocumentPosition(cards()[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(textOf(cards()[0])).toContain(say(text.progress, { n: 1, total: 5 }));
  });

  it.each([["the cards", CARDS], ["the CV", CV]])("claims nothing about the CV while %s load or after a failure, and tries again", async (_name, path) => {
    signedIn();
    savedPart("education", titled("education", "Synthetic school"));
    const release = hold(`GET ${TRAINING}`);
    await openSite(path, language);
    await waitFor(() => expect(server.requests(TRAINING)).not.toEqual([]));
    const nothing = () => {
      expect(cards()).toEqual([]);
      expect(querySteps(language)).toBeNull();
      for (const claim of [text.notStarted, text.notIncluded, text.empty]) expect(pageText()).not.toContain(claim);
    };
    nothing();
    expect(textOf(page().getByRole("status"))).not.toBe("");
    await release();
    await waitFor(() => expect(cards().length || querySteps(language)).toBeTruthy());

    server.failures[`GET ${TRAINING}`] = { status: 500 };
    cleanup();
    await openSite(path, language);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    nothing();
    delete server.failures[`GET ${TRAINING}`];
    fireEvent.click(button(text.tryAgain));
    await waitFor(() => expect(cards().length || querySteps(language)).toBeTruthy());
    expect(alerts()).toBe("");
  });

  it("is reached from a general document CV, and changes nothing in the checklist", async () => {
    signedIn();
    const application = addApplication();
    addDocument(application, "cv");
    addDocument(application, "motivation_letter");
    addDocument(application, "My own CV");
    await openDocuments(language);
    await openCard(application);
    const inside = (name: string) => within(item(name)).queryAllByRole("link", { name: text.fromDocuments });
    expect(inside(DOCS[language].kinds.motivation_letter).concat(inside("My own CV"))).toEqual([]);
    const [link] = inside("CV");
    expect(link).toBeDefined();
    fireEvent.click(link);
    await expectPath(CV);
    await goTo("education", language);
    type("education", "title", "Synthetic school", language);
    fireEvent.click(above(CARDS)[0]);
    await waitFor(() => expect(puts("education")).not.toEqual([]));
    await waitFor(() => expect(textOf(cards()[0])).toContain(say(text.progress, { n: 1, total: 5 })));
    fireEvent.click(above("/documents")[0]);
    await expectPath("/documents");
    await openCard(application);
    expect(shownStatus(language, "CV")).toBe(DOCS[language].statuses.todo);
    expect(account.documents.map(({ status }) => status)).toEqual(["todo", "todo", "todo"]);
    expect(server.sent.filter(({ url, method }) => url!.startsWith(DOCUMENTS) && method !== "get")).toEqual([]);
  });
});

it("offers to sign in again when the sign-in has expired while the CV loads", async () => {
  signedIn();
  server.failures[`GET ${TRAINING}`] = { status: 401 };
  await openSite(CV);
  await waitFor(() => expect(alerts()).not.toBe(""));
  expect(links("/login").length).toBeGreaterThan(0);
  expect(querySteps()).toBeNull();
});

it("shows a signed-out student no steps at the address of the CV", async () => {
  await openSite(CV);
  await waitFor(() => expect(links("/login")).not.toEqual([]));
  expect(querySteps()).toBeNull();
  expect(queryButton(CV_TEXT.en.delete)).toBeNull();
});

it("opens the CV where the student has not written yet", async () => {
  signedIn();
  await openCv();
  expectStep("en", "contact");
  savedPart("contact", { name: "Synthetic", email: "", phone: "" });
  savedPart("education", titled("education", "Synthetic school"));
  savedPart("projects", []);
  cleanup(); // as a reload
  await openCv();
  expectStep("en", "projects");
  for (const part of ["projects", "activities", "languages", "skills"] as const) savedPart(part, titled(part, "Synthetic"));
  cleanup();
  await openCv();
  expectStep("en", "preview");
});
