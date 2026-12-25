/**
 * Adding, changing and deleting documents on the page "Documents" (docs/decisions/0024-document-checklist.md), and that nothing a student
 * writes there leaves the page except in the request. Real except HTTP and the clock.
 */
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  DOCUMENTS, KINDS, account, addApplication, addDocument, announced, bodies, clock, errorOf, hold, pageText, pressAndAnswer, resetClock, signedIn,
  type Application, type Status,
} from "@/test/applications";
import {
  DOCS, addButton, box, cancel, card, cardButton, cardButtons, expectNames, field, folderShows, heading, isFormOpen, isOpen, item, itemButton,
  kindName, offered, openAdd, openCard, openDocuments, openEdit, openFormOf, pick, progress, queryAnother, say, setStatus, shownNames, shownStatus,
  statusSelect, submit, tick, type,
} from "@/test/documents";
import { alerts, settle } from "@/test/reminders";
import { address, server, stored, textOf, visited } from "@/test/quizResults";

let robotics: Application;
let history: Application;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z"); // 12:00 for the student
  signedIn();
  robotics = addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
  history = addApplication({ program_name: "Synthetic History", university_name: "Example College" });
});
afterEach(resetClock);

const FAILURES = [
  { name: "the server fails", failure: { status: 500 } },
  { name: "there is no connection", failure: {} },
  { name: "it is there already or the list is full", failure: { status: 409 } },
  { name: "the package has ended", failure: { status: 403, detail: "Your package does not include this feature" } },
];
/** The server's own words are not written for students, and always English. */
const SERVER_WORDS = /Synthetic detail|Your package does not include/;
const documentPath = (index = 0) => `${DOCUMENTS}/${account.documents[index].id}`;
/** As the contract sees them: what may be left out means null. */
const added = () => bodies("POST", DOCUMENTS).map(({ application_id, documents, due_date = null, ...others }) => ({ application_id, documents, due_date, ...others }));
const changes = (index = 0) => bodies("PUT", documentPath(index)).map(({ due_date = null, note = null, ...others }) => ({ due_date, note, ...others }));
const names = (language: Language) => account.documents.map((each) => each.name ?? kindName(language, each.kind!));

describe.each(LANGUAGES)("adding documents in %s", (language) => {
  const text = DOCS[language];

  it("offers the general documents that are not there yet, none ticked, and explains the list", async () => {
    addDocument(robotics, "cv");
    addDocument(robotics, kindName(language, "diploma")); // typed, not the general one
    addDocument(history, "identity");
    await openDocuments(language);
    await openAdd(language, robotics);
    const rest = KINDS.filter((kind) => kind !== "cv").map((kind) => [kindName(language, kind), false]);
    expect(offered(language)).toEqual(rest);
    for (const each of [text.choose, text.general]) expect(pageText()).toContain(each);
    expect(field(language, "another")).toHaveValue("");
    expect(field(language, "dueForAll")).toHaveValue("");
    expect(card(robotics).contains(field(language, "another"))).toBe(true);
    expect(document.querySelector("input[type=file]")).toBeNull();
  });

  it("adds what was ticked and typed in one request, with the due date for all", async () => {
    addDocument(history, "Synthetic portfolio");
    await openDocuments(language);
    await openAdd(language, history);
    tick(language, "motivation_letter", "diploma", "cv");
    tick(language, "cv"); // not that one
    type(field(language, "another"), "  Synthetic essay ");
    type(field(language, "dueForAll"), "2027-01-15");
    submit(language);
    await waitFor(() => expect(account.documents).toHaveLength(4));
    const [sent] = added();
    expect({ ...sent, documents: undefined }).toEqual({ application_id: history.id, documents: undefined, due_date: "2027-01-15" });
    const trimmed = sent.documents.map((each: { name?: string }) => (each.name ? { ...each, name: each.name.trim() } : each));
    expect(trimmed).toHaveLength(3);
    expect(trimmed).toEqual(expect.arrayContaining([{ kind: "diploma" }, { kind: "motivation_letter" }, { name: "Synthetic essay" }]));

    await expectNames(...names(language));
    expect(textOf(card(history))).toContain(progress(language, 0, 4));
    expect(folderShows(history)).toEqual(["0", "4"]);
    expect(isFormOpen()).toBe(false);
    expect(announced()).toContain(text.savedNow);
    expect(addButton(language)).toHaveFocus();
    // The form is empty again and offers only what is left.
    await openAdd(language);
    expect(offered(language).map(([name]) => name)).toEqual(["identity", "language_certificate", "cv", "recommendation_letter"].map((kind) => kindName(language, kind as "cv")));
    expect(field(language, "another")).toHaveValue("");
    expect(field(language, "dueForAll")).toHaveValue("");
  });

  it("starts an empty checklist, and the focus stays on the button that opened the form", async () => {
    await openDocuments(language);
    await openAdd(language, robotics);
    tick(language, "cv");
    submit(language);
    await expectNames(kindName(language, "cv"));
    expect(added()).toEqual([{ application_id: robotics.id, documents: [{ kind: "cv" }], due_date: null }]);
    await waitFor(() => expect(addButton(language)).toHaveFocus());
    expect(pageText()).not.toContain(text.empty);
  });

  it("still takes a typed name when all general documents are there", async () => {
    KINDS.forEach((kind) => addDocument(robotics, kind));
    await openDocuments(language);
    await openAdd(language, robotics);
    expect(offered(language)).toEqual([]);
    type(field(language, "another"), "Synthetic essay");
    submit(language);
    await waitFor(() => expect(added()).toEqual([{ application_id: robotics.id, documents: [{ name: "Synthetic essay" }], due_date: null }]));
  });

  it.each(["", "   "])("asks for a document when nothing is chosen and %j is typed", async (typed) => {
    await openDocuments(language);
    await openAdd(language, robotics);
    type(field(language, "another"), typed);
    submit(language);
    await waitFor(() => expect(errorOf(field(language, "another"))).toContain(text.chooseError));
    expect(field(language, "another")).toHaveFocus();
    expect(errorOf(field(language, "dueForAll"))).toBe("");
    tick(language, "cv");
    submit(language);
    await expectNames(kindName(language, "cv"));
    expect(server.requests(DOCUMENTS, "POST")).toHaveLength(1);
  });

  it.each(["1999-12-31", "2101-01-01", "incomplete"])("refuses the due date %s", async (date) => {
    await openDocuments(language);
    await openAdd(language, robotics);
    tick(language, "cv");
    const due = field(language, "dueForAll");
    if (date === "incomplete") Object.defineProperty(due, "validity", { configurable: true, value: { badInput: true, valid: false } });
    else type(due, date);
    submit(language);
    await waitFor(() => expect(errorOf(field(language, "dueForAll"))).toContain(text.dateError));
    expect(field(language, "dueForAll")).toHaveFocus();
    expect(errorOf(field(language, "another"))).toBe("");
    expect(offered(language)).toContainEqual([kindName(language, "cv"), true]);
    expect(server.requests(DOCUMENTS, "POST")).toEqual([]);
  });

  it("does not take a name of more than 200 characters", async () => {
    await openDocuments(language);
    await openAdd(language, robotics);
    if (field(language, "another").maxLength === 200) return; // the field itself takes no more
    type(field(language, "another"), "x".repeat(201));
    submit(language);
    await waitFor(() => expect(errorOf(field(language, "another"))).not.toBe(""));
    expect(server.requests(DOCUMENTS, "POST")).toEqual([]);
  });

  it.each(FAILURES)("keeps what was chosen and typed when $name", async ({ failure }) => {
    await openDocuments(language);
    await openAdd(language, robotics);
    tick(language, "cv", "identity");
    type(field(language, "another"), "Synthetic essay");
    type(field(language, "dueForAll"), "2027-01-15");
    server.failures[`POST ${DOCUMENTS}`] = failure;
    submit(language);
    await waitFor(() => expect(alerts()).not.toBe(""));
    if (failure.status === 409) expect(alerts()).toContain(text.limit);
    else expect(alerts()).not.toContain(text.limit);
    expect(alerts()).not.toMatch(SERVER_WORDS);
    expect(offered(language).filter(([, ticked]) => ticked)).toEqual([[kindName(language, "identity"), true], [kindName(language, "cv"), true]]);
    expect(field(language, "another")).toHaveValue("Synthetic essay");
    expect(field(language, "dueForAll")).toHaveValue("2027-01-15");
    delete server.failures[`POST ${DOCUMENTS}`];
    submit(language);
    await waitFor(() => expect(shownNames()).toHaveLength(3));
    expect(account.documents).toHaveLength(3);
    expect(alerts()).toBe("");
  });

  it("sends one request for a double click", async () => {
    await openDocuments(language);
    await openAdd(language, robotics);
    tick(language, "cv");
    const release = hold(`POST ${DOCUMENTS}`);
    submit(language);
    submit(language);
    await settle();
    expect(server.requests(DOCUMENTS, "POST")).toHaveLength(1);
    await release();
    await expectNames(kindName(language, "cv"));
    expect(server.requests(DOCUMENTS, "POST")).toHaveLength(1);
  });

  it("sends nothing after cancelling, and forgets what was typed", async () => {
    await openDocuments(language);
    await openAdd(language, robotics);
    tick(language, "cv");
    type(field(language, "another"), "Synthetic essay");
    cancel(language);
    await waitFor(() => expect(isFormOpen()).toBe(false));
    expect(addButton(language)).toHaveFocus();
    expect(server.requests(DOCUMENTS, "POST")).toEqual([]);
    await openAdd(language);
    expect(offered(language).every(([, ticked]) => !ticked)).toBe(true);
    expect(field(language, "another")).toHaveValue("");
  });
});

describe.each(LANGUAGES)("changing a document in %s", (language) => {
  const text = DOCS[language];
  const portfolio = "Synthetic portfolio";
  beforeEach(() => {
    addDocument(robotics, "cv", { status: "in_progress", due_date: "2027-01-15", note: "Room S" });
    addDocument(robotics, portfolio);
    addDocument(robotics, "diploma");
  });
  const cv = () => kindName(language, "cv");

  it("has its values in a form that takes its place", async () => {
    await openDocuments(language);
    await openEdit(language, portfolio);
    expect(openFormOf(language).getByText(text.change)).toBeInTheDocument();
    expect(field(language, "name")).toHaveValue(portfolio);
    expect(shownNames()).toEqual([cv(), kindName(language, "diploma")]);
    const form = field(language, "name").form!;
    expect(item(cv()).compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(item(kindName(language, "diploma")).compareDocumentPosition(form) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    cancel(language);
    await expectNames(cv(), portfolio, kindName(language, "diploma"));
    expect(itemButton(language, "edit", portfolio)).toHaveFocus();
    expect(server.sent.filter(({ method }) => method === "put")).toEqual([]);

    await openEdit(language, cv());
    expect(field(language, "name")).toHaveValue(cv());
    expect(textOf(field(language, "status").selectedOptions[0])).toBe(text.statuses.in_progress);
    expect([...field(language, "status").options].map(textOf)).toEqual(Object.values(text.statuses));
    expect(field(language, "due")).toHaveValue("2027-01-15");
    expect(field(language, "note")).toHaveValue("Room S");
  });

  it("keeps a general document general unless its name changes", async () => {
    await openDocuments(language);
    await openEdit(language, cv());
    pick(language, field(language, "status"), "ready");
    type(field(language, "due"), "2027-02-01");
    type(field(language, "note"), " Room T ");
    submit(language);
    await waitFor(() => expect(changes()).toHaveLength(1));
    expect({ ...changes()[0], note: changes()[0].note.trim() }).toEqual({ kind: "cv", status: "ready", due_date: "2027-02-01", note: "Room T" });
    await waitFor(() => expect(isFormOpen()).toBe(false));
    expect(shownNames()).toEqual([cv(), portfolio, kindName(language, "diploma")]);
    expect(textOf(item(cv()))).toContain("Room T");
    expect(shownStatus(language, cv())).toBe(text.statuses.ready);
    expect(textOf(card(robotics))).toContain(progress(language, 1, 3));
    expect(folderShows(robotics)).toEqual(["1", "3"]);
    expect(announced()).toContain(text.savedNow);
    expect(itemButton(language, "edit", cv())).toHaveFocus();
  });

  it("makes a renamed general document a typed one, and what is emptied is gone", async () => {
    await openDocuments(language);
    await openEdit(language, cv());
    type(field(language, "name"), "Synthetic CV");
    type(field(language, "due"), "");
    type(field(language, "note"), "  ");
    submit(language);
    await expectNames("Synthetic CV", portfolio, kindName(language, "diploma"));
    expect(changes().map((each) => ({ ...each, note: each.note?.trim() || null }))).toEqual([{ name: "Synthetic CV", status: "in_progress", due_date: null, note: null }]);
    expect(textOf(item("Synthetic CV"))).not.toContain("Room S");
    expect(itemButton(language, "edit", "Synthetic CV")).toHaveFocus();
    // The general one can be added again.
    await openAdd(language);
    expect(offered(language)).toContainEqual([cv(), false]);
  });

  it("asks for a name and refuses a wrong date, with focus on the first error", async () => {
    await openDocuments(language);
    await openEdit(language, portfolio);
    type(field(language, "name"), " ");
    type(field(language, "due"), "2101-01-01");
    submit(language);
    await waitFor(() => expect(errorOf(field(language, "name"))).toContain(text.nameError));
    expect(errorOf(field(language, "due"))).toContain(text.dateError);
    expect(field(language, "name")).toHaveFocus();
    type(field(language, "name"), portfolio);
    submit(language);
    await waitFor(() => expect(field(language, "due")).toHaveFocus());
    expect(errorOf(field(language, "name"))).toBe("");
    type(field(language, "due"), "2027-01-15");
    Object.defineProperty(field(language, "due"), "validity", { configurable: true, value: { badInput: true, valid: false } });
    submit(language);
    await settle();
    expect(errorOf(field(language, "due"))).toContain(text.dateError);
    expect(server.requests(documentPath(1), "PUT")).toEqual([]);
  });

  it.each(FAILURES)("keeps the changes when $name", async ({ failure }) => {
    await openDocuments(language);
    await openEdit(language, portfolio);
    type(field(language, "name"), "Synthetic essay");
    type(field(language, "note"), "Room T");
    pick(language, field(language, "status"), "sent");
    server.failures[`PUT ${documentPath(1)}`] = failure;
    submit(language);
    await waitFor(() => expect(alerts()).not.toBe(""));
    if (failure.status === 409) expect(alerts()).toContain(text.limit);
    expect(alerts()).not.toMatch(SERVER_WORDS);
    expect(field(language, "name")).toHaveValue("Synthetic essay");
    expect(field(language, "note")).toHaveValue("Room T");
    expect(textOf(field(language, "status").selectedOptions[0])).toBe(text.statuses.sent);
    delete server.failures[`PUT ${documentPath(1)}`];
    submit(language);
    await expectNames(cv(), "Synthetic essay", kindName(language, "diploma"));
  });

  it("sends one request for a double click", async () => {
    await openDocuments(language);
    await openEdit(language, portfolio);
    type(field(language, "note"), "Room T");
    const release = hold(`PUT ${documentPath(1)}`);
    submit(language);
    submit(language);
    await settle();
    await release();
    await waitFor(() => expect(isFormOpen()).toBe(false));
    expect(server.requests(documentPath(1), "PUT")).toHaveLength(1);
  });
});

describe.each(LANGUAGES)("an open form in %s", (language) => {
  it.each(["add", "edit"])("(%s) is not replaced by another form or card, so that nothing typed is lost", async (kind) => {
    addDocument(robotics, "cv");
    addDocument(robotics, "diploma");
    await openDocuments(language);
    if (kind === "add") await openAdd(language, robotics);
    else await openEdit(language, kindName(language, "cv"));
    const typed = () => field(language, kind === "add" ? "another" : "name");
    type(typed(), "Half typed");
    fireEvent.click(itemButton(language, "edit", kindName(language, "diploma")));
    for (const button of screen.queryAllByRole("button", { name: DOCS[language].add })) if (!button.closest("form")) fireEvent.click(button);
    await settle();
    expect(typed()).toHaveValue("Half typed");
    expect(queryAnother(language) === null).toBe(kind === "edit");
    fireEvent.click(cardButton(history));
    await settle();
    expect(isOpen(history)).toBe(false);
    expect(typed()).toHaveValue("Half typed");
    // Nor does the button of its own card take it away.
    fireEvent.click(cardButton(robotics));
    await settle();
    expect(typed()).toHaveValue("Half typed");

    cancel(language);
    await waitFor(() => expect(isFormOpen()).toBe(false));
    await openCard(history);
    expect(cardButtons().filter((button) => button.getAttribute("aria-expanded") === "true")).toHaveLength(1);
  });
});

describe.each(LANGUAGES)("choosing a status in %s", (language) => {
  const text = DOCS[language];
  const cv = kindName(language, "cv");
  const portfolio = "Synthetic portfolio";
  beforeEach(() => {
    addDocument(robotics, "cv", { due_date: "2027-01-12", note: "Room S" });
    addDocument(robotics, portfolio, { due_date: "2027-01-15" });
  });
  const inAccount = () => account.documents.map(({ status }) => status);

  it("shows at once, everywhere in the card, and saves the whole document", async () => {
    await openDocuments(language);
    await expectNames(cv, portfolio);
    const release = hold(`PUT ${documentPath()}`);
    setStatus(language, cv, "ready");
    await waitFor(() => expect(shownStatus(language, cv)).toBe(text.statuses.ready));
    expect(textOf(card(robotics))).toContain(progress(language, 1, 2));
    expect(folderShows(robotics)).toEqual(["1", "2"]);
    expect(textOf(card(robotics))).toContain(say(text.next, { document: portfolio, left: language === "en" ? "In 5 days" : "Peste 5 zile" }));
    await release();
    await settle();
    expect(changes()).toEqual([{ kind: "cv", status: "ready", due_date: "2027-01-12", note: "Room S" }]);
    expect(shownStatus(language, cv)).toBe(text.statuses.ready);
    expect(alerts()).toBe("");

    setStatus(language, portfolio, "sent");
    await waitFor(() => expect(inAccount()).toEqual(["ready", "sent"]));
    expect(changes(1)).toEqual([{ name: portfolio, status: "sent", due_date: "2027-01-15", note: null }]);
    expect(textOf(card(robotics))).toContain(progress(language, 2, 2));
    // The order stays, and so does the focus of someone who uses the keyboard.
    expect(shownNames()).toEqual([cv, portfolio]);
  });

  it("does not take the focus from the select", async () => {
    await openDocuments(language);
    await expectNames(cv, portfolio);
    act(() => statusSelect(language, cv).focus());
    setStatus(language, cv, "ready");
    await waitFor(() => expect(inAccount()[0]).toBe("ready"));
    await settle();
    expect(statusSelect(language, cv)).toHaveFocus();
  });

  it.each([{ status: 500 }, {}, { status: 403, detail: "Your package does not include this feature" }])(
    "comes back with an alert if saving fails (%o), and can be made again", async (failure) => {
      account.documents[0].status = "in_progress";
      await openDocuments(language);
      await expectNames(cv, portfolio);
      server.failures[`PUT ${documentPath()}`] = failure;
      setStatus(language, cv, "sent");
      await waitFor(() => expect(alerts()).not.toBe(""));
      expect(alerts()).not.toMatch(SERVER_WORDS);
      expect(shownStatus(language, cv)).toBe(text.statuses.in_progress);
      expect(textOf(card(robotics))).toContain(progress(language, 0, 2));
      expect(folderShows(robotics)).toEqual(["0", "2"]);
      delete server.failures[`PUT ${documentPath()}`];
      setStatus(language, cv, "sent");
      await waitFor(() => expect(inAccount()[0]).toBe("sent"));
      await waitFor(() => expect(alerts()).toBe(""));
      expect(shownStatus(language, cv)).toBe(text.statuses.sent);
    });

  /** The server saves a change only when it answers. Returns the changes that wait for that. */
  function slowly(index: number) {
    const waiting: (() => void)[] = [];
    const save = server.replies[`PUT ${documentPath(index)}`] as () => unknown;
    server.replies[`PUT ${documentPath(index)}`] = () => {
      const request = server.sent.at(-1)!;
      return new Promise((answer) => waiting.push(() => {
        server.sent.push(request); // the reply reads the newest request
        const saved = save();
        server.sent.pop();
        answer(saved);
      }));
    };
    return waiting;
  }

  it.each([[["ready", "sent"]], [["ready", "todo"]], [["sent", "ready", "in_progress", "ready"]]] as [Status[]][])(
    "ends with the last of several quick choices: %j", async (statuses) => {
      // It answers the newest request first.
      const waiting = slowly(0);
      await openDocuments(language);
      await expectNames(cv, portfolio);
      for (const status of statuses) {
        setStatus(language, cv, status);
        await settle();
        expect(shownStatus(language, cv)).toBe(text.statuses[status]);
      }
      expect(waiting).not.toEqual([]);
      while (waiting.length) {
        waiting.pop()!();
        await settle();
        expect(shownStatus(language, cv), "no earlier choice shows up again").toBe(text.statuses[statuses.at(-1)!]);
      }
      expect(inAccount()[0]).toBe(statuses.at(-1));
      expect(alerts()).toBe("");
    });

  it("ends as the account has it, with an alert, if the last of several quick choices fails", async () => {
    server.failures[`PUT ${documentPath()}`] = ({ data }) => (JSON.parse(data).status === "sent" ? { status: 500 } : undefined);
    await openDocuments(language);
    await expectNames(cv, portfolio);
    const release = hold(`PUT ${documentPath()}`);
    setStatus(language, cv, "ready");
    await settle();
    setStatus(language, cv, "sent");
    await settle();
    await release();
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(shownStatus(language, cv)).toBe(text.statuses[inAccount()[0]]);
    expect(inAccount()[0]).not.toBe("sent");
  });

  it("saves quick choices for two documents both", async () => {
    const [first, second] = [slowly(0), slowly(1)];
    await openDocuments(language);
    await expectNames(cv, portfolio);
    setStatus(language, cv, "ready");
    setStatus(language, portfolio, "in_progress");
    await waitFor(() => expect(textOf(card(robotics))).toContain(progress(language, 1, 2)));
    for (let turn = 0; turn < 4; turn++) {
      await settle();
      (second.pop() ?? first.pop())?.();
    }
    await waitFor(() => expect(inAccount()).toEqual(["ready", "in_progress"]));
    await settle();
    expect([cv, portfolio].map((name) => shownStatus(language, name))).toEqual([text.statuses.ready, text.statuses.in_progress]);
  });

  it("is not lost when the document is changed right after it", async () => {
    await openDocuments(language);
    await expectNames(cv, portfolio);
    const release = hold(`PUT ${documentPath()}`);
    setStatus(language, cv, "ready");
    await settle();
    await openEdit(language, cv);
    expect(textOf(field(language, "status").selectedOptions[0])).toBe(text.statuses.ready);
    type(field(language, "note"), "Room T");
    submit(language);
    await settle();
    await release();
    await waitFor(() => expect(isFormOpen()).toBe(false));
    await settle();
    expect(account.documents[0]).toMatchObject({ kind: "cv", status: "ready", due_date: "2027-01-12", note: "Room T" });
    expect(shownStatus(language, cv)).toBe(text.statuses.ready);
    expect(textOf(item(cv))).toContain("Room T");
  });
});

describe.each(LANGUAGES)("deleting a document in %s", (language) => {
  const text = DOCS[language];
  const cv = kindName(language, "cv");
  beforeEach(() => {
    addDocument(robotics, "cv", { status: "ready" });
    addDocument(robotics, "Synthetic portfolio");
  });

  it("asks first, and focus goes to the page's heading", async () => {
    await openDocuments(language);
    await expectNames(cv, "Synthetic portfolio");
    const press = (answer: "yes" | "no") => pressAndAnswer(language, itemButton(language, "delete", cv), answer);
    expect(await press("no")).toContain(say(text.question, { name: cv }));
    await settle();
    expect(server.sent.filter(({ method }) => method === "delete")).toEqual([]);
    expect(shownNames()).toEqual([cv, "Synthetic portfolio"]);

    const path = documentPath();
    await press("yes");
    await expectNames("Synthetic portfolio");
    expect(server.requests(path, "DELETE")).toHaveLength(1);
    await waitFor(() => expect(heading()).toHaveFocus());
    expect(announced()).toContain(text.deletedNow);
    expect(textOf(card(robotics))).toContain(progress(language, 0, 1));
    expect(folderShows(robotics)).toEqual(["0", "1"]);
    expect(isOpen(robotics)).toBe(true);
    // It can be added again.
    await openAdd(language);
    expect(box(language, "cv")).toBeInTheDocument();
  });

  it("leaves the empty checklist after the last one", async () => {
    account.documents.pop();
    await openDocuments(language);
    await expectNames(cv);
    await pressAndAnswer(language, itemButton(language, "delete", cv), "yes");
    await waitFor(() => expect(textOf(card(robotics))).toContain(text.noDocuments));
    expect(textOf(card(robotics))).toContain(text.empty);
    expect(addButton(language)).toBeEnabled();
  });

  it("keeps the document and says so when it fails", async () => {
    await openDocuments(language);
    await expectNames(cv, "Synthetic portfolio");
    server.failures[`DELETE ${documentPath()}`] = { status: 500 };
    await pressAndAnswer(language, itemButton(language, "delete", cv), "yes");
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toMatch(SERVER_WORDS);
    expect(shownNames()).toEqual([cv, "Synthetic portfolio"]);
  });

  it("sends one request, also when the answer is slow", async () => {
    await openDocuments(language);
    await expectNames(cv, "Synthetic portfolio");
    const path = documentPath();
    const release = hold(`DELETE ${path}`);
    const button = itemButton(language, "delete", cv);
    await pressAndAnswer(language, button, "yes");
    if (button.isConnected) fireEvent.click(button);
    await settle();
    expect(server.requests(path, "DELETE")).toHaveLength(1);
    await release();
    await expectNames("Synthetic portfolio");
  });
});

describe("what a student writes about documents", () => {
  it("is in no address, history entry, storage or console message, also when requests fail", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...parts) => void logged.push(parts));
    }
    const secrets = ["Secretdocument", "Secretnote", "Secretrenamed", "in_progress"];
    await openDocuments("en");
    await openAdd("en", robotics);
    type(field("en", "another"), secrets[0]);
    server.failures[`POST ${DOCUMENTS}`] = { status: 500 };
    submit("en");
    await waitFor(() => expect(alerts()).not.toBe(""));
    delete server.failures[`POST ${DOCUMENTS}`];
    submit("en");
    await expectNames(secrets[0]);

    await openEdit("en", secrets[0]);
    type(field("en", "name"), secrets[2]);
    type(field("en", "note"), secrets[1]);
    type(field("en", "due"), "2027-01-15");
    server.failures[`PUT ${documentPath()}`] = {};
    submit("en");
    await waitFor(() => expect(alerts()).not.toBe(""));
    delete server.failures[`PUT ${documentPath()}`];
    submit("en");
    await expectNames(secrets[2]);
    server.failures[`PUT ${documentPath()}`] = { status: 500 };
    setStatus("en", secrets[2], "in_progress");
    await waitFor(() => expect(alerts()).not.toBe(""));
    delete server.failures[`PUT ${documentPath()}`];
    setStatus("en", secrets[2], "in_progress");
    await waitFor(() => expect(account.documents[0].status).toBe("in_progress"));
    await settle();

    const places = {
      stored, visited, requested: [...server.sent.map(({ url, params }) => `${url} ${JSON.stringify(params ?? "")}`), ...server.fetched],
      address: address(), title: document.title, logged: inspect(logged, { depth: 12, maxStringLength: null }),
      links: [...document.querySelectorAll("[href], [src]")].map((each) => `${each.getAttribute("href")} ${each.getAttribute("src")}`),
    };
    for (const [place, content] of Object.entries(places)) {
      for (const secret of secrets) expect(String(content).includes(secret), `${secret} in ${place}`).toBe(false);
    }
    cleanup();
    // Nothing kept it for the next page: a reload shows it because the account has it.
    await openDocuments("en");
    await expectNames(secrets[2]);
  });
});
