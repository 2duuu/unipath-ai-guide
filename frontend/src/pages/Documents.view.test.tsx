/**
 * What the page "Documents" shows: who sees what, the cards, the folder and the documents
 * (docs/decisions/0024-document-checklist.md, "Page /documents"). Everything is real except HTTP and the clock.
 * Adding and changing: Documents.forms.test.tsx. Signing out: Documents.signOut.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, KINDS, TEXT, account, addApplication, addDocument, announced, buttons, clock, emptyAccount, hold, links, loose, pageText,
  pressAndAnswer, resetClock, signedIn, whatIsLeft, type Application, type Status,
} from "@/test/applications";
import {
  DOCS, card, cardButton, cardButtons, expectNames, findHeading, folder, folderShows, heading, isFormOpen, isOpen, item, itemButton, kindName,
  openAdd, openCard, openDocuments, openEdit, progress, say, shownNames, shownStatus,
} from "@/test/documents";
import { WAYS, address, authenticate, expectPath, server, textOf } from "@/test/quizResults";

beforeEach(() => clock("2027-01-10T10:00:00Z")); // 12:00 for the student
afterEach(resetClock);

const addButtons = (language: Language) => buttons(DOCS[language].add);
const ofPage = (name: string, path: string) => links(path).filter((link) => textOf(link) === name);
const robotics = () => addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
const history = () => addApplication({ program_name: "Synthetic History", university_name: "Example College" });

describe.each(LANGUAGES)("who sees what on the page for documents in %s", (language) => {
  const text = DOCS[language];

  it.each(WAYS)("explains the checklist to a signed-out student, who comes back here after %s", async (way) => {
    const copy = await openDocuments(language);
    expect(pageText()).toContain(text.intro);
    expect(pageText()).toContain(text.saved);
    expect(server.requests(APPLICATIONS)).toEqual([]);
    expect(addButtons(language)).toEqual([]);
    expect(links("/packages").concat(links("/applications"))).toEqual([]);
    const signIn = ofPage(text.signIn, "/login");
    expect(signIn).toHaveLength(1);
    fireEvent.click(signIn[0]);
    await expectPath("/login");
    emptyAccount();
    addDocument(robotics(), "cv");
    await authenticate(copy, way);
    await expectPath("/documents");
    await findHeading(language);
    await expectNames(kindName(language, "cv"));
    expect(address()).toBe("/documents");
  });

  it.each([true, false])("leads a signed-in student to the applications from above the heading, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    robotics();
    await openDocuments(language);
    await waitFor(() => expect(cardButtons()).toHaveLength(1));
    expect(pageText()).toContain(text.intro);
    const above = links("/applications").filter((link) => link.compareDocumentPosition(heading()) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(above).toHaveLength(1);
    expect(above[0]).toHaveAccessibleName(TEXT[language].title);
    fireEvent.click(above[0]);
    await expectPath("/applications");
  });

  it("explains the package to a student without it, who has saved nothing", async () => {
    signedIn({ canEdit: false });
    await openDocuments(language);
    await waitFor(() => expect(pageText()).toContain(text.notIncluded));
    expect(ofPage(text.seePackages, "/packages")).toHaveLength(1);
    expect(addButtons(language)).toEqual([]);
    expect(pageText()).not.toContain(text.noApplications);
    expect(cardButtons()).toEqual([]);
  });

  it("shows saved documents without the package, with their status as text, and lets the student delete them", async () => {
    signedIn({ canEdit: false });
    const [first, second] = [robotics(), history()];
    const statuses = ["todo", "in_progress", "ready", "sent"] as Status[];
    statuses.forEach((status, index) => addDocument(first, KINDS[index], { status, note: "Synthetic note" }));
    addDocument(second, "Synthetic portfolio", { due_date: "2027-01-15" });
    await openDocuments(language);
    await expectNames(...KINDS.slice(0, 4).map((kind) => kindName(language, kind)));
    expect(pageText()).toContain(text.notIncluded);
    expect(ofPage(text.seePackages, "/packages")).toHaveLength(1);
    expect(document.querySelectorAll("main svg.lucide-lock")).toHaveLength(1);
    expect(textOf(card(first))).toContain(progress(language, 2, 4));
    statuses.forEach((status, index) => {
      const shown = textOf(item(kindName(language, KINDS[index])));
      for (const other of statuses) expect(shown.includes(text.statuses[other]), `${KINDS[index]}: ${other}`).toBe(other === status);
    });

    const expectReadOnly = () => {
      expect(addButtons(language).concat(buttons(loose(language, "edit")))).toEqual([]);
      expect([...document.querySelectorAll("main select, main input, main textarea")]).toEqual([]);
      expect(pageText()).not.toContain(text.empty);
    };
    expectReadOnly();
    await openCard(second);
    await expectNames("Synthetic portfolio");
    expectReadOnly();
    await pressAndAnswer(language, itemButton(language, "delete", "Synthetic portfolio"), "yes");
    await waitFor(() => expect(account.documents).toHaveLength(4));
    await expectNames();
    await waitFor(() => expect(textOf(card(second))).toContain(text.noDocuments));
    expectReadOnly();
  });

  it("explains the first step to a student without an application", async () => {
    signedIn();
    await openDocuments(language);
    await waitFor(() => expect(pageText()).toContain(text.noApplications));
    // One above the heading and one with the explanation.
    expect(links("/applications")).toHaveLength(2);
    expect(addButtons(language)).toEqual([]);
    expect(links("/packages")).toEqual([]);
    expect(pageText()).not.toContain(text.notIncluded);
  });

  it("says nothing about the checklist while it loads", async () => {
    signedIn();
    addDocument(robotics(), "cv");
    const release = hold(`GET ${APPLICATIONS}`);
    await openDocuments(language);
    expect(announced()).not.toBe("");
    for (const claim of [text.noApplications, text.noDocuments, text.empty, text.notIncluded]) expect(pageText()).not.toContain(claim);
    await release();
    await expectNames(kindName(language, "cv"));
  });

  it("does not claim that there is nothing when loading fails, and tries again", async () => {
    signedIn();
    addDocument(robotics(), "cv");
    server.failures[`GET ${APPLICATIONS}`] = { status: 500 };
    await openDocuments(language);
    await waitFor(() => expect(screen.queryAllByRole("alert")).not.toEqual([]));
    expect(announced()).not.toContain("Synthetic detail");
    for (const claim of [text.noApplications, text.noDocuments, text.empty, text.notIncluded]) expect(pageText()).not.toContain(claim);
    delete server.failures[`GET ${APPLICATIONS}`];
    const [again] = buttons(loose(language, "retry"));
    expect(again).toBeDefined();
    fireEvent.click(again);
    await expectNames(kindName(language, "cv"));
  });

  it("offers to sign in again when the sign-in has expired", async () => {
    signedIn();
    server.failures[`GET ${APPLICATIONS}`] = { status: 401 };
    await openDocuments(language);
    await waitFor(() => expect(screen.queryAllByRole("alert")).not.toEqual([]));
    expect(links("/login")).not.toEqual([]);
  });
});

describe.each(LANGUAGES)("the cards in %s", (language) => {
  const text = DOCS[language];
  let applications: Application[];
  beforeEach(() => {
    signedIn();
    applications = [robotics(), history(), addApplication({ program_name: "Synthetic Biology", university_name: "Example Academy" })];
    addDocument(applications[1], "cv", { status: "ready" });
    addDocument(applications[0], "diploma");
    addDocument(applications[0], "Synthetic portfolio");
  });
  const open = () => applications.map(isOpen);

  it("are one for each application, in order, and only the first is open", async () => {
    await openDocuments(language);
    await waitFor(() => expect(cardButtons()).toHaveLength(3));
    expect(cardButtons()).toEqual(applications.map(cardButton));
    expect(open()).toEqual([true, false, false]);
    expect(shownNames()).toEqual([kindName(language, "diploma"), "Synthetic portfolio"]);
    expect(addButtons(language)).toHaveLength(1);
  });

  it("open one at a time, and the open one closes too", async () => {
    await openDocuments(language);
    await waitFor(() => cardButton(applications[1]));
    fireEvent.click(cardButton(applications[1]));
    await waitFor(() => expect(open()).toEqual([false, true, false]));
    expect(shownNames()).toEqual([kindName(language, "cv")]);
    fireEvent.click(cardButton(applications[2]));
    await waitFor(() => expect(open()).toEqual([false, false, true]));
    expect(shownNames()).toEqual([]);
    expect(addButtons(language)).toHaveLength(1);
    fireEvent.click(cardButton(applications[2]));
    await waitFor(() => expect(open()).toEqual([false, false, false]));
    expect(addButtons(language)).toEqual([]);
    fireEvent.click(cardButton(applications[0]));
    await waitFor(() => expect(open()).toEqual([true, false, false]));
  });

  it("say how many documents are ready, open or closed", async () => {
    await openDocuments(language);
    await waitFor(() => cardButton(applications[1]));
    const expected = [progress(language, 0, 2), progress(language, 1, 1), text.noDocuments];
    for (const opened of [0, 1, 2]) {
      await openCard(applications[opened]);
      applications.forEach((application, index) => {
        for (const each of expected) expect(textOf(card(application)).includes(each), `${application.program_name}: ${each}`).toBe(each === expected[index]);
      });
    }
  });

  it("explain the first step without documents", async () => {
    await openDocuments(language);
    await openCard(applications[2]);
    expect(textOf(card(applications[2]))).toContain(text.empty);
    expect(card(applications[2]).contains(addButtons(language)[0])).toBe(true);
    await openCard(applications[0]);
    expect(pageText()).not.toContain(text.empty);
  });

  it("have headings without a gap in their levels, also with an open form", async () => {
    const expectLevels = () => {
      const levels = screen.getAllByRole("heading").filter((each) => heading().closest("main")!.contains(each)).map((each) => Number(each.tagName[1]));
      expect(levels.filter((level) => level === 1)).toHaveLength(1);
      levels.reduce((before, level) => {
        expect(level, levels.join(" ")).toBeLessThanOrEqual(before + 1);
        return level;
      }, 0);
    };
    await openDocuments(language);
    await waitFor(() => expect(shownNames()).toHaveLength(2));
    expectLevels();
    await openEdit(language, "Synthetic portfolio");
    expectLevels();
  });
});

describe.each(LANGUAGES)("the open card in %s", (language) => {
  const text = DOCS[language];
  let application: Application;
  beforeEach(() => {
    signedIn();
    application = robotics();
  });

  it.each([
    [["todo", "in_progress"], 0], [["ready", "todo", "sent"], 2], [["ready", "sent"], 2], [["sent", "todo", "in_progress", "ready", "ready", "todo"], 3],
  ] as [Status[], number][])("has a folder and text that say the same for %j", async (statuses, ready) => {
    statuses.forEach((status, index) => addDocument(application, KINDS[index], { status }));
    await openDocuments(language);
    await waitFor(() => expect(folderShows(application)).toEqual([String(ready), String(statuses.length)]));
    expect(textOf(card(application))).toContain(progress(language, ready, statuses.length));
    expect(folder(application)).toHaveAttribute("aria-hidden", "true");
    expect(folder(application).querySelector("a, button, input, select, [tabindex]")).toBeNull();
  });

  it.each([[7, 0], [7, 1], [7, 6], [7, 7], [12, 1], [12, 11], [12, 12], [30, 1], [30, 29], [30, 30]])(
    "with %i documents, of which %i are ready, is full only when all are ready and never empty once one is", async (total, ready) => {
      for (let each = 0; each < total; each++) addDocument(application, `Synthetic step ${each}`, { status: each < ready ? "ready" : "todo" });
      await openDocuments(language);
      await waitFor(() => folder(application));
      const [filled, all] = folderShows(application).map(Number);
      // Of all documents, or of the 6 sheets that stand for them.
      expect([6, total]).toContain(all);
      expect(filled > 0).toBe(ready > 0);
      expect(filled === all).toBe(ready === total);
      expect(filled).toBeLessThanOrEqual(all);
      expect(textOf(card(application))).toContain(progress(language, ready, total));
    });

  it("names the unfinished document that is due first", async () => {
    addDocument(application, "diploma", { due_date: "2027-01-11", status: "ready" });
    addDocument(application, "identity", { due_date: "2027-01-20" });
    addDocument(application, "cv", { due_date: "2027-01-15", status: "in_progress" });
    addDocument(application, "Synthetic portfolio", { due_date: "2027-01-12", status: "sent" });
    addDocument(application, "motivation_letter");
    await openDocuments(language);
    await waitFor(() => expect(shownNames()).toHaveLength(5));
    const left = language === "en" ? "In 5 days" : "Peste 5 zile";
    expect(textOf(card(application))).toContain(say(text.next, { document: kindName(language, "cv"), left }));
  });

  it("names nothing as next when no unfinished document has a due date", async () => {
    addDocument(application, "diploma", { due_date: "2027-01-11", status: "ready" });
    addDocument(application, "cv");
    await openDocuments(language);
    await waitFor(() => expect(shownNames()).toHaveLength(2));
    expect(textOf(card(application))).not.toContain(text.next.split("{")[0].trim());
  });

  it("shows each document with its origin, due date, what is left and note", async () => {
    const rows = [
      ["diploma", 9, "Yesterday", "Ieri"], ["identity", 10, "Today", "Astăzi"], ["cv", 11, "Tomorrow", "Mâine"],
      ["Synthetic portfolio", 13, "In 3 days", "Peste 3 zile"], ["motivation_letter", 30, "In 20 days", "Peste 20 de zile"],
    ] as const;
    rows.forEach(([which, number]) =>
      addDocument(application, which, { due_date: `2027-01-${String(number).padStart(2, "0")}`, note: `Note of the ${number}th` }));
    addDocument(application, "Synthetic essay");
    const copy = await openDocuments(language);
    const day = (number: number) => say(text.dueOn, { date: copy.format.date(new Date(2027, 0, number, 12)) });
    await waitFor(() => expect(shownNames()).toHaveLength(6));
    account.documents.slice(0, 5).forEach((each, index) => {
      const [, number, en, ro] = rows[index];
      const shown = textOf(item(each.name ?? kindName(language, each.kind!)));
      for (const part of [TEXT[language].addedByYou, day(number), `Note of the ${number}th`]) expect(shown).toContain(part);
      expect(whatIsLeft(shown, language)).toBe(language === "en" ? en : ro);
      expect(shown).not.toContain(each.due_date!);
    });
    const without = textOf(item("Synthetic essay"));
    expect(without).toContain(TEXT[language].addedByYou);
    expect(whatIsLeft(without, language)).toBeNull();
    expect(without).not.toContain(text.dueOn.split("{")[0].trim());
    for (const name of shownNames()) expect(shownStatus(language, name)).toBe(text.statuses.todo);
  });

  it.each(["ready", "sent"] as const)("does not count down for a document that is %s", async (status) => {
    addDocument(application, "cv", { due_date: "2027-01-15", status, note: "Synthetic note" });
    await openDocuments(language);
    await expectNames(kindName(language, "cv"));
    expect(whatIsLeft(textOf(item(kindName(language, "cv"))), language)).toBeNull();
    expect(textOf(item(kindName(language, "cv")))).toContain("Synthetic note");
    expect(shownStatus(language, kindName(language, "cv"))).toBe(text.statuses[status]);
  });

  it("names general documents in this language and others as typed, in the order in which they were added", async () => {
    const added = ["cv", "Synthetic Z", "recommendation_letter", "diploma", "Synthetic A", "motivation_letter", "language_certificate", "identity"];
    added.forEach((which, index) => addDocument(application, which, { due_date: index % 2 ? "2027-01-12" : null, status: index % 3 ? "todo" : "sent" }));
    await openDocuments(language);
    await expectNames(...added.map((which) => (text.kinds as Record<string, string>)[which] ?? which));
  });

  it("offers every status by its name, on a select that names the document", async () => {
    addDocument(application, "cv");
    await openDocuments(language);
    await expectNames(kindName(language, "cv"));
    const select = screen.getByRole<HTMLSelectElement>("combobox", { name: `${text.status}: ${kindName(language, "cv")}` });
    expect([...select.options].map(textOf)).toEqual(Object.values(text.statuses));
    for (const action of ["edit", "delete"] as const) {
      expect(textOf(itemButton(language, action, kindName(language, "cv")))).toContain(text[action]);
    }
  });
});

describe.each(LANGUAGES)("what the page never says in %s", (language) => {
  const text = DOCS[language];
  const expectNoClaim = () => {
    expect(pageText()).not.toMatch(new RegExp(text.claims, "iu"));
    // Names for assistive technology too.
    const labels = [...document.querySelectorAll("main [aria-label], main [title], main [placeholder]")]
      .map((each) => ["aria-label", "title", "placeholder"].map((name) => each.getAttribute(name) ?? "").join(" ")).join(" ");
    expect(labels).not.toMatch(new RegExp(text.claims, "iu"));
  };

  it("is that a university requires a document", async () => {
    await openDocuments(language);
    expect(pageText()).toContain(text.intro);
    expectNoClaim();
  });

  it("is that a university requires a document, in the checklist and its forms", async () => {
    signedIn();
    const [first, second] = [robotics(), history()];
    addDocument(first, "cv", { due_date: "2027-01-15" });
    await openDocuments(language);
    await expectNames(kindName(language, "cv"));
    expectNoClaim();
    await openEdit(language, kindName(language, "cv"));
    expectNoClaim();
    fireEvent.click(within(document.querySelector("main form") as HTMLElement).getByRole("button", { name: text.cancel }));
    await waitFor(() => expect(isFormOpen()).toBe(false));
    await openAdd(language, second);
    expect(pageText()).toContain(text.general);
    expectNoClaim();
    // Nothing is there that the student did not choose.
    await act(async () => {});
    expect(account.documents).toHaveLength(1);
    expect(server.sent.filter(({ method }) => method !== "get")).toEqual([]);
  });
});
