/**
 * Documents outside their own page: as dates on "My applications" and in the bell, the progress of each application, the way to the
 * checklist, and what a deleted application takes with it (docs/decisions/0024-document-checklist.md, "Due dates elsewhere").
 * Everything is real except HTTP and the clock.
 */
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, KINDS, TEXT, account, addApplication, addDate, addDocument, clock, countdown, deleteApplicationButton, doneControl, findItem,
  grouped, groups, item, links, mentions, onPage, openPage, pageText, pressAndAnswer, resetClock, signedIn, whatIsLeft, type Application,
} from "@/test/applications";
import {
  DOCS, addButton, asDate, card, expectNames, field, heading, isOpen, itemButton, kindName, openAdd, openCard, openDocuments, say, setStatus,
  submit, tick, type,
} from "@/test/documents";
import { REMINDERS, expectBell, findBell, googleLinks, leftOf, openPanel, panel, remindedOf, reminders, settle } from "@/test/reminders";
import { address, expectPath, openSite, server, stored, textOf, visit, visited } from "@/test/quizResults";

let robotics: Application;
let history: Application;
beforeEach(() => {
  clock("2027-01-10T10:00:00Z"); // 12:00 for the student
  signedIn();
  robotics = addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
  history = addApplication({ program_name: "Synthetic History", university_name: "Example College" });
});
afterEach(resetClock);

const left = (language: Language, days: number) => (language === "en" ? `In ${days} days` : `Peste ${days} zile`);
/** The links to the documents of an application, outside the list of dates. */
const programLink = (language: Language, { program_name, university_name }: Application) => {
  const found = links("/documents").filter((link) => !groups(language).some(({ items }) => items.some((each) => each.contains(link))));
  const named = screen.queryAllByRole("link", { name: `${DOCS[language].open}: ${program_name}, ${university_name}` });
  const own = found.filter((link) => named.includes(link));
  expect(own, `the link to the documents of "${program_name}"`).toHaveLength(1);
  return own[0];
};
const dateLinks = (language: Language, title: string) => within(item(language, title)).queryAllByRole<HTMLAnchorElement>("link")
  .filter((link) => link.pathname === "/documents");

describe.each(LANGUAGES)("a due date on the page with the dates in %s", (language) => {
  const text = DOCS[language];
  const cv = asDate(language, kindName(language, "cv"));

  it("is in the countdown, with the stopwatch from when the document was added", async () => {
    addDocument(robotics, "cv", { due_date: "2027-01-12", created_at: "2027-01-08T10:00:00Z" });
    addDate("Synthetic exam", "2027-01-20", { application_id: robotics.id });
    await openPage(language);
    await waitFor(() => expect(countdown(language, cv)).not.toBeNull());
    const shown = countdown(language, cv)!;
    expect(shown).toContain(left(language, 2));
    expect(shown).toContain("Synthetic Robotics");
    const watch = document.querySelector<HTMLElement>("[data-testid=stopwatch]")!;
    expect(watch.dataset.ring).toBe("0.444"); // 2 of 4.5 days
    expect(document.querySelectorAll("[data-testid=stopwatch]")).toHaveLength(1);
  });

  it("is in the list between the other dates, with a link instead of the controls of a date", async () => {
    addDate("Synthetic exam", "2027-01-20", { application_id: robotics.id });
    addDocument(robotics, "cv", { due_date: "2027-01-15", note: "Room S" });
    addDocument(robotics, "Synthetic portfolio", { due_date: "2027-01-09", status: "in_progress" });
    addDocument(robotics, "diploma"); // without a date
    addDate("Synthetic form", "2027-01-11");
    const portfolio = asDate(language, "Synthetic portfolio");
    const titles = [cv, portfolio, "Synthetic exam", "Synthetic form"];
    const copy = await openPage(language);
    await findItem(language, cv);
    expect(grouped(language, titles)).toEqual([["overdue", [portfolio]], ["week", ["Synthetic form", cv]], ["month", ["Synthetic exam"]]]);
    expect(mentions(asDate(language, kindName(language, "diploma")))).toEqual([]);

    const shown = textOf(item(language, cv));
    for (const part of ["Synthetic Robotics", copy.format.date(new Date(2027, 0, 15, 12))]) expect(shown).toContain(part);
    expect(whatIsLeft(shown, language)).toBe(left(language, 5));
    for (const title of [cv, portfolio]) {
      const inside = within(item(language, title));
      expect([...inside.queryAllByRole("button"), ...inside.queryAllByRole("checkbox"), ...inside.queryAllByRole("switch")]).toEqual([]);
      expect(dateLinks(language, title)).toHaveLength(1);
      expect(textOf(dateLinks(language, title)[0])).toContain(text.open);
      expect(dateLinks(language, title)[0].getAttribute("href")).toBe("/documents");
    }
    expect(dateLinks(language, "Synthetic exam")).toEqual([]);
    expect(doneControl(language, "Synthetic exam")).toBeInTheDocument();
  });

  it.each(["ready", "sent"] as const)("counts as done when the document is %s", async (status) => {
    addDocument(robotics, "cv", { due_date: "2027-01-12", status });
    addDocument(robotics, "Synthetic portfolio", { due_date: "2027-01-09", status });
    addDate("Synthetic exam", "2027-01-20");
    const portfolio = asDate(language, "Synthetic portfolio");
    await openPage(language);
    await findItem(language, cv);
    const found = grouped(language, [cv, portfolio, "Synthetic exam"]);
    expect(found.map(([group, titles]) => [group, [...titles].sort()])).toEqual([["month", ["Synthetic exam"]], ["done", [cv, portfolio].sort()]]);
    expect(whatIsLeft(textOf(item(language, cv)), language)).toBeNull();
    expect(countdown(language, cv)).toBeNull();
    expect(countdown(language, "Synthetic exam")).not.toBeNull();
    await findBell(language, 0);
  });

  it("is in the month view", async () => {
    addDocument(robotics, "cv", { due_date: "2027-01-20" });
    await openPage(language);
    await findItem(language, cv);
    const day = (number: number) => {
      const found = [...screen.queryAllByRole("button"), ...screen.queryAllByRole("gridcell")].filter((each) =>
        each.tagName === "BUTTON" && onPage(each) && !each.closest("li")
        && new RegExp(`(?<!\\d)${number}(?!\\d)`).test(each.getAttribute("aria-label") ?? textOf(each)));
      expect(found, `a button for day ${number}`).toHaveLength(1);
      return found[0];
    };
    expect(textOf(day(20))).toMatch(new RegExp(TEXT[language].dates.one, "iu"));
    expect(textOf(day(21))).not.toMatch(new RegExp(TEXT[language].dates.one, "iu"));
    fireEvent.click(day(21));
    await settle();
    const before = mentions(cv).length;
    fireEvent.click(day(20));
    await waitFor(() => expect(mentions(cv).length).toBeGreaterThan(before));
  });

  it("is a date for a student whose only dates are documents", async () => {
    const copy = await openPage(language);
    await waitFor(() => expect(pageText()).toContain(copy.applications.empty));
    addDocument(robotics, "cv", { due_date: "2027-01-20" });
    await visit("/contact");
    await visit("/applications");
    await findItem(language, cv);
    expect(pageText()).not.toContain(copy.applications.empty);
  });

  it("does not get mixed up with a date that has the same ID", async () => {
    const logged: unknown[] = [];
    vi.spyOn(console, "error").mockImplementation((...parts) => void logged.push(parts));
    addDate("Synthetic exam", "2027-01-12", { id: 900, application_id: robotics.id });
    addDocument(robotics, "cv", { id: 900, due_date: "2027-01-12" });
    await openPage(language);
    await findItem(language, cv);
    await findBell(language, 2);
    await openPanel(language);
    expect(remindedOf(language, [cv, "Synthetic exam"]).sort()).toEqual([cv, "Synthetic exam"].sort());
    fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
    fireEvent.click(doneControl(language, "Synthetic exam"));
    await waitFor(() => expect(grouped(language, [cv, "Synthetic exam"])).toEqual([["week", [cv]], ["done", ["Synthetic exam"]]]));
    expect(countdown(language, cv)).not.toBeNull();
    expect(countdown(language, "Synthetic exam")).toBeNull();
    expect(account.documents[0].status).toBe("todo");
    await findBell(language, 1);
    expect(inspect(logged)).not.toMatch(/same key/);
  });

  it("is shown without the package too", async () => {
    account.canEdit = false;
    addDocument(robotics, "cv", { due_date: "2027-01-15" });
    await openPage(language);
    await findItem(language, cv);
    expect(countdown(language, cv)).not.toBeNull();
    expect(dateLinks(language, cv)).toHaveLength(1);
    expect(within(item(language, cv)).queryAllByRole("button")).toEqual([]);
  });
});

describe.each(LANGUAGES)("Google Calendar and documents in %s", (language) => {
  const { noGoogle } = DOCS[language];
  const { googleHint } = REMINDERS[language];
  const cv = asDate(language, kindName(language, "cv"));

  it("have no link, in the countdown and in the list, and the page says why", async () => {
    addDocument(robotics, "cv", { due_date: "2027-01-12" });
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, cv);
    expect(countdown(language, cv)).not.toBeNull();
    expect(googleLinks(language).map((link) => link.getAttribute("aria-label") ?? textOf(link))).toEqual([`${REMINDERS[language].google}: Synthetic exam`]);
    expect(pageText()).toContain(noGoogle);
    expect(pageText()).toContain(googleHint);
    expect(document.querySelector("a[href*='CV'], a[href*='Document%3A'], a[href*='Document:']")).toBeNull();
  });

  it("say nothing about links to Google when there is none", async () => {
    addDocument(robotics, "cv", { due_date: "2027-01-12" });
    addDate("Missed form", "2027-01-09");
    await openPage(language);
    await findItem(language, cv);
    expect(googleLinks(language)).toEqual([]);
    expect(pageText()).toContain(noGoogle);
    expect(pageText()).not.toContain(googleHint);
  });

  it.each([
    ["is ready", { due_date: "2027-01-12", status: "ready" }], ["is overdue", { due_date: "2027-01-09" }], ["has no due date", {}],
  ] as const)("are not mentioned when the only document %s", async (_, values) => {
    addDocument(robotics, "cv", values);
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    expect(pageText()).not.toContain(noGoogle);
    expect(pageText()).toContain(googleHint);
  });
});

describe.each(LANGUAGES)("the bell and documents in %s", (language) => {
  const cv = asDate(language, kindName(language, "cv"));
  const portfolio = asDate(language, "Synthetic portfolio");

  it("lists them like dates, with program and what is left", async () => {
    addDocument(robotics, "cv", { due_date: "2027-01-13" });
    addDocument(history, "Synthetic portfolio", { due_date: "2027-01-09", status: "in_progress" });
    addDate("Synthetic exam", "2027-01-11");
    addDocument(robotics, "diploma", { due_date: "2027-01-12", status: "ready" });
    addDocument(robotics, "identity", { due_date: "2027-01-12", status: "sent" });
    addDocument(robotics, "motivation_letter");
    addDocument(robotics, "recommendation_letter", { due_date: "2027-02-20" });
    const titles = [portfolio, "Synthetic exam", cv, ...["diploma", "identity", "motivation_letter", "recommendation_letter"].map((kind) => asDate(language, kindName(language, kind as "cv")))];
    await openSite("/contact", language);
    await findBell(language, 3);
    await openPanel(language);
    expect(leftOf(language, titles)).toEqual([
      [portfolio, language === "en" ? "Yesterday" : "Ieri"], ["Synthetic exam", language === "en" ? "Tomorrow" : "Mâine"], [cv, left(language, 3)],
    ]);
    const rows = Object.fromEntries(reminders(language, titles).map(({ title, text }) => [title, text]));
    expect(rows[cv]).toContain("Synthetic Robotics");
    expect(rows[portfolio]).toContain("Synthetic History");
    expect(textOf(panel(language))).not.toContain(kindName(language, "diploma"));
  });

  it("follows the page for documents at once", async () => {
    addDocument(robotics, "cv", { due_date: "2027-01-13" });
    await openDocuments(language);
    await expectNames(kindName(language, "cv"));
    await findBell(language, 1);
    const loads = server.requests(APPLICATIONS, "GET").length;
    setStatus(language, kindName(language, "cv"), "ready");
    await findBell(language, 0);
    setStatus(language, kindName(language, "cv"), "todo");
    await findBell(language, 1);
    await openAdd(language);
    tick(language, "diploma", "identity");
    type(field(language, "dueForAll"), "2027-01-14");
    submit(language);
    await findBell(language, 3);
    await pressAndAnswer(language, itemButton(language, "delete", kindName(language, "diploma")), "yes");
    await findBell(language, 2);
    expect(server.requests(APPLICATIONS, "GET")).toHaveLength(loads);
  });

  it("is right again when a status cannot be saved", async () => {
    const { id } = addDocument(robotics, "cv", { due_date: "2027-01-13" });
    await openDocuments(language);
    await findBell(language, 1);
    await expectNames(kindName(language, "cv"));
    server.failures[`PUT /api/application-documents/${id}`] = { status: 500 };
    setStatus(language, kindName(language, "cv"), "sent");
    await waitFor(() => expect(screen.queryAllByRole("alert")).not.toEqual([]));
    expectBell(language, 1);
  });
});

describe.each(LANGUAGES)("the documents of each application in %s", (language) => {
  const text = DOCS[language];
  const program = (application: Application) => programLink(language, application).closest("li")!;

  it("are counted on the page of the applications", async () => {
    (["ready", "todo", "sent", "in_progress", "ready", "todo"] as const).forEach((status, index) => addDocument(robotics, KINDS[index], { status }));
    await openPage(language);
    await waitFor(() => programLink(language, robotics));
    expect(textOf(program(robotics))).toContain(say(text.line, { n: 3, total: 6 }));
    expect(textOf(program(robotics))).not.toContain(text.lineNone);
    expect(textOf(program(history))).toContain(text.lineNone);
    expect(document.querySelector("main button[aria-expanded]")).toBeNull(); // the checklist itself is on its own page
  });

  it("open from there, with focus on the heading and no ID in the address", async () => {
    addDocument(robotics, "cv");
    addDocument(history, "diploma");
    await openPage(language);
    await waitFor(() => programLink(language, history));
    const { length } = visited;
    expect(programLink(language, history).getAttribute("href")).toBe("/documents");
    fireEvent.click(programLink(language, history));
    await expectPath("/documents");
    await expectNames(kindName(language, "diploma"));
    expect([isOpen(robotics), isOpen(history)]).toEqual([false, true]);
    expect(heading()).toHaveFocus();
    expect(address()).toBe("/documents");
    for (const each of visited.slice(length).concat(stored)) expect(each).not.toMatch(/Synthetic|Example|diploma|todo/);

    // The other one afterwards, and by itself the page opens the first.
    await visit("/applications");
    await waitFor(() => programLink(language, robotics));
    fireEvent.click(programLink(language, robotics));
    await expectNames(kindName(language, "cv"));
    expect(isOpen(history)).toBe(false);
  });

  it("open from a due date in the list too", async () => {
    addDocument(robotics, "cv");
    addDocument(history, "Synthetic portfolio", { due_date: "2027-01-15" });
    await openPage(language);
    const portfolio = asDate(language, "Synthetic portfolio");
    await findItem(language, portfolio);
    fireEvent.click(dateLinks(language, portfolio)[0]);
    await expectPath("/documents");
    await expectNames("Synthetic portfolio");
    expect(address()).toBe("/documents");
  });

  it("can be started from there without any", async () => {
    await openPage(language);
    await waitFor(() => programLink(language, history));
    fireEvent.click(programLink(language, history));
    await expectPath("/documents");
    await waitFor(() => expect(isOpen(history)).toBe(true));
    expect(card(history).contains(addButton(language))).toBe(true);
    await openCard(robotics);
    expect(isOpen(history)).toBe(false);
  });
});

describe.each(LANGUAGES)("deleting an application with documents in %s", (language) => {
  const { deletedWith, withIt } = DOCS[language];

  it.each(["0,0", ...Object.keys(deletedWith)])("says how many dates and documents go with it: %s", async (key) => {
    const [dates, documents] = key.split(",").map(Number);
    for (let each = 0; each < dates; each++) addDate(`Synthetic step ${each}`, "2027-03-20", { application_id: robotics.id, done: each === 0 });
    for (let each = 0; each < documents; each++) {
      addDocument(robotics, `Synthetic paper ${each}`, { status: each % 2 ? "ready" : "todo", due_date: each % 3 ? null : "2027-03-20" });
    }
    addDate("Personal course", "2027-03-20");
    addDocument(history, "cv", { due_date: "2027-03-20" });
    await openPage(language);
    await waitFor(() => programLink(language, robotics));
    const question = await pressAndAnswer(language, deleteApplicationButton(language, robotics), "no");
    const expected = (deletedWith as Record<string, string>)[key];
    if (expected) expect(question).toContain(expected);
    else expect(question.toLowerCase()).not.toContain(withIt);
    // What there is none of is left out.
    const counts = question.replace(/["„][^"”]*["”]/g, "");
    expect(/document/i.test(counts)).toBe(documents > 0);
    expect(/\bdates?\b|\bdat[eaă](?!\p{L})/iu.test(counts)).toBe(dates > 0);
  });

  it("takes its documents out of the dates, the bell and the checklist, and no others", async () => {
    addDocument(robotics, "Synthetic paper", { due_date: "2027-01-12" });
    addDocument(robotics, "diploma");
    addDocument(history, "cv", { due_date: "2027-01-13" });
    await openPage(language);
    await findItem(language, asDate(language, "Synthetic paper"));
    await findBell(language, 2);
    await pressAndAnswer(language, deleteApplicationButton(language, robotics), "yes");
    await findBell(language, 1);
    expect(mentions("Synthetic paper")).toEqual([]);
    expect(countdown(language, asDate(language, kindName(language, "cv")))).not.toBeNull();
    await visit("/documents");
    await expectNames(kindName(language, "cv"));
    expect(textOf(document.body)).not.toContain("Synthetic Robotics");
  });
});

describe("what a student wrote about a document", () => {
  it("is in no address, history entry, storage or console message on the way through the site", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...parts) => void logged.push(parts));
    }
    const secrets = ["Secretdocument", "Secretnote", "in_progress"];
    addDocument(robotics, secrets[0], { note: secrets[1], due_date: "2027-01-12", status: "in_progress" });
    await openPage("en");
    await findItem("en", secrets[0]);
    await openPanel("en");
    expect(textOf(panel("en"))).toContain(secrets[0]);
    fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
    const addresses = () => [...document.querySelectorAll("[href], [src]")].map((each) => `${each.getAttribute("href")} ${each.getAttribute("src")}`);
    const seen = addresses();
    fireEvent.click(dateLinks("en", secrets[0])[0]);
    await expectNames(secrets[0]);
    await act(async () => {});
    const places = {
      stored, visited, requested: [...server.sent.map(({ url, params }) => `${url} ${JSON.stringify(params ?? "")}`), ...server.fetched],
      links: seen.concat(addresses()), address: address(), title: document.title, state: JSON.stringify(window.history.state),
      logged: inspect(logged, { depth: 12, maxStringLength: null }),
    };
    for (const [place, content] of Object.entries(places)) {
      for (const secret of secrets) expect(String(content).includes(secret), `${secret} in ${place}`).toBe(false);
    }
  });
});
