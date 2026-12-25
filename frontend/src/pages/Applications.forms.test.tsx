/**
 * Adding, editing, finishing and deleting on "My applications" (docs/decisions/0021-applications-and-deadlines.md, "API" and
 * "Page /applications"), and that nothing a student types leaves the page except in the request. Real except HTTP and the clock.
 */
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, DATES, HOME_ZONE, TEXT, account, addApplication, addDate, announced, bodies, buttons, clock, countdown, deleteApplicationButton,
  doneControl, errorOf, field, fill, findItem, grouped, hold, item, itemButton, mentions, openForm, openPage, pressAndAnswer, queryField, resetClock, signedIn,
  submitButton, whatIsLeft,
} from "@/test/applications";
import { address, server, stored, textOf, visited } from "@/test/quizResults";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z");
  signedIn();
});
afterEach(resetClock);

const FAILURES = [
  { name: "the server fails", failure: { status: 500 } },
  { name: "there is no connection", failure: {} },
  { name: "the limit is reached", failure: { status: 409 } },
  { name: "the package has ended", failure: { status: 403, detail: "Your package does not include this feature" } },
];
/** Lets a request and its answer pass. */
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

describe.each(LANGUAGES)("adding an application in %s", (language) => {
  const names = { program: "Synthetic Robotics", university: "Example Academy" };
  const send = () => fireEvent.click(submitButton(language, "application"));

  it("sends the two names and offers the application for dates", async () => {
    await openPage(language);
    await openForm(language, "application");
    fill(language, { program: `  ${names.program} `, university: names.university });
    send();
    await waitFor(() => expect(account.applications).toHaveLength(1));
    const [sent] = bodies("POST", APPLICATIONS);
    expect(Object.keys(sent).sort()).toEqual(["program_name", "university_name"]);
    expect([sent.program_name.trim(), sent.university_name.trim()]).toEqual([names.program, names.university]);
    await waitFor(() => expect(mentions(names.program)).not.toEqual([]));
    await openForm(language, "date");
    expect(textOf(field(language, "application"))).toContain(names.program);
  });

  it("marks what is missing, goes to the first error and sends nothing", async () => {
    await openPage(language);
    await openForm(language, "application");
    fill(language, { program: "   " });
    send();
    await waitFor(() => expect(errorOf(field(language, "program"))).not.toBe(""));
    expect(errorOf(field(language, "university"))).not.toBe("");
    expect(field(language, "program")).toHaveFocus();

    fill(language, { program: names.program });
    send();
    await waitFor(() => expect(field(language, "university")).toHaveFocus());
    expect(errorOf(field(language, "university"))).not.toBe("");
    expect(errorOf(field(language, "program"))).toBe("");
    expect(server.requests(APPLICATIONS, "POST")).toEqual([]);
  });

  it("does not take a name of more than 200 characters", async () => {
    await openPage(language);
    await openForm(language, "application");
    const program = field(language, "program") as HTMLInputElement;
    if (program.maxLength === 200) return; // the field itself takes no more
    fill(language, { program: "x".repeat(201), university: names.university });
    send();
    await waitFor(() => expect(errorOf(field(language, "program"))).not.toBe(""));
    expect(server.requests(APPLICATIONS, "POST")).toEqual([]);
  });

  it.each(FAILURES)("keeps what was typed when $name", async ({ failure }) => {
    await openPage(language);
    await openForm(language, "application");
    fill(language, names);
    server.failures[`POST ${APPLICATIONS}`] = failure;
    send();
    await waitFor(() => expect(announced()).not.toBe(""));
    expect(field(language, "program")).toHaveValue(names.program);
    expect(field(language, "university")).toHaveValue(names.university);
    // The server's own words are not written for students, and always English.
    expect(announced()).not.toMatch(/Synthetic detail|Your package does not include/);
    delete server.failures[`POST ${APPLICATIONS}`];
    send();
    await waitFor(() => expect(account.applications).toHaveLength(1));
  });

  it("sends one request for a double click", async () => {
    await openPage(language);
    await openForm(language, "application");
    fill(language, names);
    const release = hold(`POST ${APPLICATIONS}`);
    const button = submitButton(language, "application");
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(server.requests(APPLICATIONS, "POST")).toHaveLength(1);
    await release();
    await waitFor(() => expect(mentions(names.program)).not.toEqual([]));
    expect(server.requests(APPLICATIONS, "POST")).toHaveLength(1);
  });
});

describe.each(LANGUAGES)("adding and editing a date in %s", (language) => {
  const text = TEXT[language];
  const send = () => fireEvent.click(submitButton(language, "date"));

  it("proposes no title and no date, and presets the student's own time zone", async () => {
    await openPage(language);
    await openForm(language, "date");
    expect(field(language, "title")).toHaveValue("");
    expect(field(language, "date")).toHaveValue("");
    expect(field(language, "time")).toHaveValue("");
    expect(field(language, "note")).toHaveValue("");
    fill(language, { time: "10:00" }); // the zone may only appear with a time
    await waitFor(() => expect(field(language, "zone")).toHaveValue(HOME_ZONE));
  });

  it("adds a personal date without a time", async () => {
    await openPage(language);
    await openForm(language, "date");
    fill(language, { application: text.personal, title: "Synthetic course", date: "2027-01-20" });
    send();
    await findItem(language, "Synthetic course");
    expect(bodies("POST", DATES)).toEqual([
      { application_id: null, title: "Synthetic course", date: "2027-01-20", time: null, time_zone: null, note: null },
    ]);
    expect(countdown(language, "Synthetic course")).not.toBeNull();
  });

  it("adds a date of an application with time, time zone and note", async () => {
    const { id } = addApplication({ program_name: "Synthetic Robotics" });
    addApplication({ program_name: "Synthetic History" });
    await openPage(language);
    await openForm(language, "date");
    fill(language, { application: "Synthetic Robotics", title: "Synthetic exam", date: "2027-01-20", time: "10:30", note: "Room S" });
    fill(language, { zone: "Europe/Berlin" });
    send();
    const added = textOf(await findItem(language, "Synthetic exam"));
    expect(bodies("POST", DATES)).toEqual([
      { application_id: id, title: "Synthetic exam", date: "2027-01-20", time: "10:30", time_zone: "Europe/Berlin", note: "Room S" },
    ]);
    for (const part of ["Synthetic Robotics", "10:30", "11:30", "Room S", text.addedByYou]) expect(added).toContain(part);
  });

  it.each([
    { name: "title", wrong: { title: " ", date: "2027-01-20" }, first: "title", right: ["date"] },
    { name: "date", wrong: { title: "Synthetic exam" }, first: "date", right: ["title"] },
    { name: "title and date", wrong: {}, first: "title", right: [] },
    { name: "date before 2000", wrong: { title: "Synthetic exam", date: "1999-12-31" }, first: "date", right: ["title"] },
    { name: "date after 2100", wrong: { title: "Synthetic exam", date: "2101-01-01" }, first: "date", right: ["title"] },
  ] as const)("marks a missing or impossible $name and sends nothing", async ({ wrong, first, right }) => {
    await openPage(language);
    await openForm(language, "date");
    fill(language, wrong);
    send();
    await waitFor(() => expect(errorOf(field(language, first))).not.toBe(""));
    expect(field(language, first)).toHaveFocus();
    for (const name of right) expect(errorOf(field(language, name)), name).toBe("");
    expect(server.requests(DATES, "POST")).toEqual([]);
  });

  it.each(FAILURES)("keeps what was typed when $name", async ({ failure }) => {
    await openPage(language);
    await openForm(language, "date");
    const typed = { title: "Synthetic exam", date: "2027-01-20", time: "10:30", note: "Room S" };
    fill(language, typed);
    server.failures[`POST ${DATES}`] = failure;
    send();
    await waitFor(() => expect(announced()).not.toBe(""));
    for (const [name, value] of Object.entries(typed)) expect(field(language, name as "title")).toHaveValue(value);
    expect(announced()).not.toMatch(/Synthetic detail|Your package does not include/);
    delete server.failures[`POST ${DATES}`];
    send();
    await findItem(language, "Synthetic exam");
    expect(account.dates).toHaveLength(1);
  });

  it("sends one request for a double click", async () => {
    await openPage(language);
    await openForm(language, "date");
    fill(language, { title: "Synthetic exam", date: "2027-01-20" });
    const release = hold(`POST ${DATES}`);
    const button = submitButton(language, "date");
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    await release();
    await findItem(language, "Synthetic exam");
    expect(server.requests(DATES, "POST")).toHaveLength(1);
  });

  it("edits a date in a form with its values and keeps it done", async () => {
    const { id: application_id } = addApplication();
    const { id } = addDate("Synthetic exam", "2027-01-20", {
      application_id, time: "10:30", time_zone: "Europe/Berlin", note: "Room S", done: true,
    });
    await openPage(language);
    await findItem(language, "Synthetic exam");
    fireEvent.click(itemButton(language, "Synthetic exam", "edit"));
    await waitFor(() => expect(field(language, "title")).toHaveValue("Synthetic exam"));
    for (const [name, value] of [["date", "2027-01-20"], ["time", "10:30"], ["zone", "Europe/Berlin"], ["note", "Room S"]] as const) {
      expect(field(language, name)).toHaveValue(value);
    }
    fill(language, { title: "Synthetic oral", date: "2027-02-01", time: "", note: "" });
    send();
    await findItem(language, "Synthetic oral");
    expect(bodies("PUT", `${DATES}/${id}`)).toEqual([
      { application_id, title: "Synthetic oral", date: "2027-02-01", time: null, time_zone: null, note: null, done: true },
    ]);
    expect(mentions("Synthetic exam")).toEqual([]);
    expect(grouped(language, ["Synthetic oral"])).toEqual([["done", ["Synthetic oral"]]]);
  });

  it("keeps the changes when saving them fails", async () => {
    const { id } = addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    fireEvent.click(itemButton(language, "Synthetic exam", "edit"));
    await waitFor(() => expect(field(language, "title")).toHaveValue("Synthetic exam"));
    fill(language, { title: "Synthetic oral" });
    server.failures[`PUT ${DATES}/${id}`] = { status: 500 };
    send();
    await waitFor(() => expect(announced()).not.toBe(""));
    expect(field(language, "title")).toHaveValue("Synthetic oral");
  });
});

describe.each(LANGUAGES)("an open form in %s", (language) => {
  const text = TEXT[language];

  it("is not replaced by another one, so that nothing typed is lost", async () => {
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await openForm(language, "application");
    fill(language, { program: "Half typed program" });
    for (const other of [...buttons(text.addDate), itemButton(language, "Synthetic exam", "edit")]) fireEvent.click(other);
    await settle();
    expect(field(language, "program")).toHaveValue("Half typed program");
    expect(queryField(language, "title")).toBeNull();
  });
});

describe.each(LANGUAGES)("a form for an application that another tab deletes in %s", (language) => {
  it("sends the choice that it shows when it is tried again", async () => {
    const gone = addApplication({ program_name: "Synthetic Robotics" });
    const left = addApplication({ program_name: "Synthetic History" });
    await openPage(language);
    await openForm(language, "date");
    fill(language, { application: "Synthetic Robotics", title: "Synthetic exam", date: "2027-01-20" });
    account.applications = [left];
    server.failures[`POST ${DATES}`] = ({ data }) => (JSON.parse(data).application_id === gone.id ? { status: 404 } : undefined);
    fireEvent.click(submitButton(language, "date"));
    await waitFor(() => expect(announced()).not.toBe(""));
    const choice = () => field(language, "application") as HTMLSelectElement;
    await waitFor(() => expect(textOf(choice())).not.toContain("Synthetic Robotics"));

    const shown = Number(choice().selectedOptions[0].value) || null;
    fireEvent.click(submitButton(language, "date"));
    await waitFor(() => expect(bodies("POST", DATES)).toHaveLength(2));
    expect(bodies("POST", DATES)[1].application_id).toBe(shown);
  });
});

describe.each(LANGUAGES)("finishing and deleting in %s", (language) => {
  const text = TEXT[language];

  it("marks a date as done and not done, and the rest stays as it is", async () => {
    const { id } = addDate("Synthetic exam", "2027-01-15", { time: "10:30", time_zone: "Europe/Berlin", note: "Room S" });
    addDate("Synthetic visit", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    fireEvent.click(doneControl(language, "Synthetic exam"));
    await waitFor(() => expect(grouped(language, ["Synthetic exam", "Synthetic visit"])).toEqual([
      ["month", ["Synthetic visit"]], ["done", ["Synthetic exam"]],
    ]));
    expect(whatIsLeft(textOf(item(language, "Synthetic exam")), language)).toBeNull();
    expect(countdown(language, "Synthetic exam")).toBeNull();
    expect(countdown(language, "Synthetic visit")).not.toBeNull();

    fireEvent.click(doneControl(language, "Synthetic exam"));
    await waitFor(() => expect(countdown(language, "Synthetic exam")).not.toBeNull());
    const same = { application_id: null, title: "Synthetic exam", date: "2027-01-15", time: "10:30", time_zone: "Europe/Berlin", note: "Room S" };
    expect(bodies("PUT", `${DATES}/${id}`)).toEqual([{ ...same, done: true }, { ...same, done: false }]);
  });

  it("says so when marking as done fails, and the date stays unfinished", async () => {
    const { id } = addDate("Synthetic exam", "2027-01-15");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    server.failures[`PUT ${DATES}/${id}`] = { status: 500 };
    fireEvent.click(doneControl(language, "Synthetic exam"));
    await waitFor(() => expect(announced()).not.toBe(""));
    expect(grouped(language, ["Synthetic exam"])).toEqual([["week", ["Synthetic exam"]]]);
  });

  it.each([[1, "one"], [3, "three"], [20, "twenty"]] as const)("asks before deleting an application with %i dates", async (count, words) => {
    const application = addApplication({ program_name: "Synthetic Robotics" });
    for (let each = 0; each < count; each++) {
      addDate(`Synthetic step ${String.fromCharCode(65 + each)}`, "2027-01-20", { application_id: application.id, done: each === 0 });
    }
    addDate("Personal course", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic step A");
    const path = `${APPLICATIONS}/${application.id}`;
    const press = (answer: "yes" | "no") => pressAndAnswer(language, deleteApplicationButton(language, application), answer);
    expect(await press("no")).toMatch(new RegExp(text.dates[words], "iu"));
    await settle();
    expect(server.requests(path, "DELETE")).toEqual([]);
    expect(mentions("Synthetic Robotics")).not.toEqual([]);

    await press("yes");
    await waitFor(() => expect(mentions("Synthetic step A").concat(mentions("Synthetic Robotics"))).toEqual([]));
    expect(server.requests(path, "DELETE")).toHaveLength(1);
    expect(item(language, "Personal course")).toBeInTheDocument();
    expect(document.body).not.toHaveFocus();
  });

  it("keeps the application when deleting it fails", async () => {
    const application = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Synthetic exam", "2027-01-20", { application_id: application.id });
    await openPage(language);
    await findItem(language, "Synthetic exam");
    server.failures[`DELETE ${APPLICATIONS}/${application.id}`] = { status: 500 };
    await pressAndAnswer(language, deleteApplicationButton(language, application), "yes");
    await waitFor(() => expect(announced()).not.toBe(""));
    expect(item(language, "Synthetic exam")).toBeInTheDocument();
    expect(mentions("Synthetic Robotics")).not.toEqual([]);
  });

  it("deletes one application once, also when the answer is slow", async () => {
    const application = addApplication({ program_name: "Synthetic Robotics" });
    await openPage(language);
    await waitFor(() => deleteApplicationButton(language, application));
    const release = hold(`DELETE ${APPLICATIONS}/${application.id}`);
    const button = deleteApplicationButton(language, application);
    await pressAndAnswer(language, button, "yes");
    if (button.isConnected) fireEvent.click(button);
    await settle();
    expect(server.requests(`${APPLICATIONS}/${application.id}`, "DELETE")).toHaveLength(1);
    await release();
    await waitFor(() => expect(mentions("Synthetic Robotics")).toEqual([]));
  });
});

describe("what a student typed", () => {
  it("is in no address, history entry, storage or console message, also when requests fail", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...parts) => void logged.push(parts));
    }
    const secrets = ["Secretprogram", "Secretschool", "Secretexam", "Secretnote"];
    await openPage("en");
    await openForm("en", "application");
    fill("en", { program: secrets[0], university: secrets[1] });
    server.failures[`POST ${APPLICATIONS}`] = { status: 500 };
    fireEvent.click(submitButton("en", "application"));
    await waitFor(() => expect(announced()).not.toBe(""));
    delete server.failures[`POST ${APPLICATIONS}`];
    fireEvent.click(submitButton("en", "application"));
    await waitFor(() => expect(account.applications).toHaveLength(1));

    await openForm("en", "date");
    fill("en", { title: secrets[2], date: "2027-01-20", note: secrets[3] });
    server.failures[`POST ${DATES}`] = {};
    fireEvent.click(submitButton("en", "date"));
    await settle();
    delete server.failures[`POST ${DATES}`];
    fireEvent.click(submitButton("en", "date"));
    await findItem("en", secrets[2]);
    server.failures[`PUT ${DATES}/${account.dates[0].id}`] = { status: 500 };
    fireEvent.click(doneControl("en", secrets[2]));
    await settle();

    const places = {
      stored, visited, requested: [...server.sent.map(({ url, params }) => `${url} ${JSON.stringify(params ?? "")}`), ...server.fetched],
      address: address(), title: document.title, logged: inspect(logged, { depth: 12, maxStringLength: null }),
    };
    for (const [place, content] of Object.entries(places)) {
      for (const secret of secrets) expect(String(content).includes(secret), `${secret} in ${place}`).toBe(false);
    }
    cleanup();
    expect(screen.queryByText(secrets[2])).toBeNull();
    // Nothing kept it for the next page: a reload shows it because the account has it.
    await openPage("en");
    await findItem("en", secrets[2]);
  });
});
