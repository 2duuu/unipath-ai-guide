/**
 * Changes on the page "Documents" that meet each other: another tab, a load, another language, signing out, quick choices
 * (docs/decisions/0024-document-checklist.md). Real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, DOCUMENTS, account, addApplication, addDocument, announced, clock, hold, links, pageText, pressAndAnswer, resetClock, signedIn,
  type Application,
} from "@/test/applications";
import {
  DOCS, cancel, card, expectNames, field, folder, isFormOpen, isOpen, itemButton, kindName, offered, openAdd, openDocuments, openEdit, pick, progress,
  setStatus, shownNames, shownStatus, submit, tick, type,
} from "@/test/documents";
import { alerts, settle } from "@/test/reminders";
import { server, signOut, textOf } from "@/test/quizResults";

const PORTFOLIO = "Synthetic portfolio";
let robotics: Application;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z");
  signedIn();
  robotics = addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
  addApplication({ program_name: "Synthetic History", university_name: "Example College" });
});
afterEach(resetClock);
const path = (index = 0) => `${DOCUMENTS}/${account.documents[index].id}`;
const writes = () => server.sent.filter(({ method }) => method !== "get").map(({ method, url }) => `${method} ${url}`);

describe.each(LANGUAGES)("another tab, in %s", (language) => {
  const text = DOCS[language];
  const cv = kindName(language, "cv");

  it("deletes the document that is being changed: what was typed stays, with the reason", async () => {
    addDocument(robotics, PORTFOLIO);
    addDocument(robotics, "cv");
    await openDocuments(language);
    await openEdit(language, PORTFOLIO);
    type(field(language, "name"), "Half typed name");
    type(field(language, "note"), "Half typed note");
    server.failures[`PUT ${path()}`] = { status: 404 };
    account.documents.shift();
    submit(language);
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).toHaveLength(2)); // the page loads again
    await settle();
    expect(field(language, "name")).toHaveValue("Half typed name");
    expect(field(language, "note")).toHaveValue("Half typed note");
    expect(alerts()).not.toBe("");
    cancel(language);
    await expectNames(cv);
  });

  it.each(["adding", "changing"])("deletes the application while the student is %s a document: the page says why it did not work", async (what) => {
    addDocument(robotics, PORTFOLIO);
    await openDocuments(language);
    if (what === "adding") {
      await openAdd(language, robotics);
      type(field(language, "another"), "Half typed name");
      server.failures[`POST ${DOCUMENTS}`] = { status: 404 };
    } else {
      await openEdit(language, PORTFOLIO);
      server.failures[`PUT ${path()}`] = { status: 404 };
    }
    account.applications.shift();
    account.documents = [];
    submit(language);
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).toHaveLength(2));
    await settle();
    expect(alerts()).not.toBe("");
    expect(document.body, "the focus is somewhere on the page").not.toHaveFocus();
  });

  it("adds a document that is ticked here: the rest stays and can be sent", async () => {
    await openDocuments(language);
    await openAdd(language, robotics);
    tick(language, "cv", "diploma");
    type(field(language, "another"), PORTFOLIO);
    server.failures[`POST ${DOCUMENTS}`] = { status: 409 };
    addDocument(robotics, "cv");
    submit(language);
    await waitFor(() => expect(alerts()).toContain(text.limit));
    await waitFor(() => expect(offered(language).map(([name]) => name)).not.toContain(cv));
    expect(offered(language)).toContainEqual([kindName(language, "diploma"), true]);
    expect(field(language, "another")).toHaveValue(PORTFOLIO);
    delete server.failures[`POST ${DOCUMENTS}`];
    submit(language);
    await expectNames(cv, kindName(language, "diploma"), PORTFOLIO);
  });

  it("deletes a document whose status is chosen here: it goes, with the reason", async () => {
    addDocument(robotics, PORTFOLIO);
    addDocument(robotics, "cv");
    await openDocuments(language);
    await expectNames(PORTFOLIO, cv);
    server.failures[`PUT ${path()}`] = { status: 404 };
    account.documents.shift();
    setStatus(language, PORTFOLIO, "ready");
    await expectNames(cv);
    await waitFor(() => expect(alerts()).not.toBe(""));
    expect(alerts()).not.toContain("Synthetic detail");
    expect(textOf(card(robotics))).toContain(progress(language, 0, 1));
  });
});

describe.each(LANGUAGES)("a status that is being saved, in %s", (language) => {
  const text = DOCS[language];
  const cv = kindName(language, "cv");

  it("says so when it fails, also if the document was opened for a change in the meantime", async () => {
    addDocument(robotics, "cv");
    await openDocuments(language);
    await expectNames(cv);
    let answer = () => {};
    server.failures[`PUT ${path()}`] = { status: 500 };
    server.replies[`PUT ${path()}`] = new Promise<void>((resolve) => { answer = resolve; });
    setStatus(language, cv, "ready");
    await settle();
    await openEdit(language, cv);
    answer();
    await settle();
    const during = alerts();
    cancel(language);
    await waitFor(() => expect(isFormOpen()).toBe(false));
    expect(shownStatus(language, cv)).toBe(text.statuses.todo);
    expect(during + alerts(), "an alert in the form or after it").not.toBe("");
  });

  it("stays when the entries are loaded in the meantime", async () => {
    addDocument(robotics, "cv");
    await openDocuments(language);
    await expectNames(cv);
    const saved = hold(`PUT ${path()}`);
    const loaded = hold(`GET ${APPLICATIONS}`); // asked for before the server has the status
    act(() => void window.dispatchEvent(new CustomEvent("packageUpdated")));
    setStatus(language, cv, "ready");
    await settle();
    await loaded();
    await settle();
    expect(shownStatus(language, cv)).toBe(text.statuses.ready);
    await saved();
    await settle();
    expect(shownStatus(language, cv)).toBe(text.statuses.ready);
    expect(account.documents[0].status).toBe("ready");
    expect(alerts()).toBe("");
  });

  it("is not undone by deleting the document right after it, and the document is gone", async () => {
    addDocument(robotics, "cv");
    addDocument(robotics, PORTFOLIO);
    await openDocuments(language);
    await expectNames(cv, PORTFOLIO);
    const first = path();
    const saved = hold(`PUT ${first}`);
    setStatus(language, cv, "ready");
    await settle();
    await pressAndAnswer(language, itemButton(language, "delete", cv), "yes");
    await saved();
    await expectNames(PORTFOLIO);
    await settle();
    expect(shownNames()).toEqual([PORTFOLIO]);
    expect(writes()).toEqual([`put ${first}`, `delete ${first}`]);
    expect(announced()).toContain(text.deletedNow);
  });

  it("is replaced by the one in a form that is saved right after it", async () => {
    addDocument(robotics, "cv");
    await openDocuments(language);
    await expectNames(cv);
    const saved = hold(`PUT ${path()}`);
    setStatus(language, cv, "ready");
    await settle();
    await openEdit(language, cv);
    pick(language, field(language, "status"), "in_progress");
    submit(language);
    await settle();
    await saved();
    await waitFor(() => expect(isFormOpen()).toBe(false));
    expect(account.documents[0].status).toBe("in_progress");
    expect(shownStatus(language, cv)).toBe(text.statuses.in_progress);
  });
});

describe("signing out", () => {
  it("does not send what still waits for its turn", async () => {
    addDocument(robotics, "cv");
    addDocument(robotics, PORTFOLIO);
    await openDocuments("en");
    await expectNames("CV", PORTFOLIO);
    const first = path();
    const saved = hold(`PUT ${first}`);
    setStatus("en", "CV", "ready");
    setStatus("en", PORTFOLIO, "sent");
    await settle();
    const before = writes();
    act(() => signOut());
    await waitFor(() => expect(links("/login")).not.toEqual([]));
    await saved();
    await settle();
    expect(writes()).toEqual(before);
    expect(alerts()).toBe("");
    expect(pageText()).not.toContain(PORTFOLIO);
  });
});

describe("another language while a form is open", () => {
  const change = async (to: "en" | "ro") => {
    const { setLanguage } = await import("@/i18n");
    await act(async () => setLanguage(to));
    await settle();
  };

  it("keeps a general document general, with its name in the new language", async () => {
    addDocument(robotics, "diploma");
    await openDocuments("en");
    await openEdit("en", "Diploma");
    type(field("en", "note"), "Half typed note");
    await change("ro");
    expect(field("ro", "name")).toHaveValue(kindName("ro", "diploma"));
    expect(field("ro", "note")).toHaveValue("Half typed note");
    submit("ro");
    await expectNames(kindName("ro", "diploma"));
    expect(account.documents[0]).toMatchObject({ kind: "diploma", name: null, note: "Half typed note" });
  });

  it("keeps what is ticked and typed", async () => {
    await openDocuments("ro");
    await openAdd("ro", robotics);
    tick("ro", "diploma");
    type(field("ro", "another"), PORTFOLIO);
    await change("en");
    expect(offered("en")).toContainEqual(["Diploma", true]);
    expect(field("en", "another")).toHaveValue(PORTFOLIO);
  });
});

describe("the folder", () => {
  it.each([
    [1, 0, 0], [1, 1, 1], [6, 5, 5], [6, 6, 6], [7, 0, 0], [7, 1, 1], [7, 6, 5], [7, 7, 6], [12, 6, 3], [30, 1, 1], [30, 15, 3], [30, 29, 5], [30, 30, 6],
  ])("of %i documents with %i ready has %i filled sheets", async (total, ready, filled) => {
    for (let each = 0; each < total; each++) addDocument(robotics, `Synthetic step ${each}`, { status: each < ready ? "sent" : "todo" });
    await openDocuments("en");
    await waitFor(() => expect(folder(robotics).dataset).toMatchObject({ ready: String(ready), total: String(total), filled: String(filled) }));
  });
});

describe("the open card", () => {
  it("stays closed or open when the entries are loaded again", async () => {
    addDocument(robotics, "cv");
    await openDocuments("en");
    await expectNames("CV");
    fireEvent.click(screen.getByRole("button", { name: /Synthetic Robotics/, expanded: true }));
    await waitFor(() => expect(isOpen(robotics)).toBe(false));
    act(() => void window.dispatchEvent(new CustomEvent("packageUpdated")));
    await settle();
    expect(isOpen(robotics)).toBe(false);
  });
});
