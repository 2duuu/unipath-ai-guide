/**
 * The bell in the header and its panel (docs/decisions/0022-reminders-and-google-calendar.md, "The bell"). It is part of
 * the profile button (0025); what is not about reminders: Navbar.profile.test.tsx.
 * Everything is real except HTTP and the clock. The link to Google Calendar: Applications.google.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  APPLICATIONS, SETTINGS, TEXT, account, addApplication, addDate, bodies, clock, deleteApplicationButton, doneControl,
  emptyAccount, fill, findItem, hold, itemButton, later, loose, onPage, openForm, openPage, pageHeading, pressAndAnswer, resetClock,
  signedIn, submitButton, type Days,
} from "@/test/applications";
import {
  REMINDERS, alerts, choose, chosen, expectBell, expectProfileOnly, findBell, leftOf, openPanel, pageLink, panel, queryBell, queryPanel, remindedOf, reminders, settle,
} from "@/test/reminders";
import { authenticate, expectPath, openSite, reload, server, signOut, textOf, visit, type Copy } from "@/test/quizResults";

const NOW = "2027-01-10T10:00:00Z"; // Sunday, 12:00 for the student
beforeEach(() => clock(NOW));
afterEach(resetClock);

const say = (language: Language, en: string, ro: string) => (language === "en" ? en : ro);

describe.each(LANGUAGES)("who sees the bell in %s", (language) => {
  const PAGES = ["/", "/how-it-works", "/quiz", "/packages", "/packages/checkout?package=application_prep&from=free", "/universities", "/compare",
    "/contact", "/account", "/applications", "/documents"];

  it.each(PAGES)("a student with the package sees it in the header of %s", async (path) => {
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    const copy = await openSite(path, language);
    const bell = await findBell(language, 1);
    // In the header, outside the menu that phones have to open.
    expect(onPage(bell)).toBe(false);
    expect(screen.getByRole("button", { name: copy.nav.toggleMenu })).toHaveAttribute("aria-expanded", "false");
  });

  it("nobody sees it without the package, also with dates", async () => {
    signedIn({ canEdit: false });
    addDate("Synthetic exam", "2027-01-12");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await expectProfileOnly(language, "locked");
    // Only the package makes the difference.
    account.canEdit = true;
    await visit("/contact");
    await visit("/applications");
    await findBell(language, 1);
  });

  it("a signed-out student does not see it, and nothing is asked for", async () => {
    addDate("Synthetic exam", "2027-01-12");
    await openSite("/contact", language);
    await settle();
    expect(queryBell(language)).toBeNull();
    expect(server.requests(APPLICATIONS)).toEqual([]);
    // The same visit signed in shows it.
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    await reload("/contact", language);
    await findBell(language, 1);
  });

  it("there is none while the entries load", async () => {
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    const release = hold(`GET ${APPLICATIONS}`);
    await openSite("/contact", language);
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).not.toEqual([]));
    await settle();
    await expectProfileOnly(language, "plain");
    await release();
    await findBell(language, 1);
  });

  it.each([{ status: 500 }, { status: 401 }, {}])("there is none and no message if loading fails (%o)", async (failure) => {
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    server.failures[`GET ${APPLICATIONS}`] = failure;
    await openSite("/contact", language);
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).not.toEqual([]));
    await settle();
    await expectProfileOnly(language, "plain");
    expect(alerts()).toBe("");
    // It comes once they are loaded.
    delete server.failures[`GET ${APPLICATIONS}`];
    await visit("/applications");
    await findBell(language, 1);
  });

  it.each([{ status: 500 }, {}])("it stays if a later load fails (%o)", async (failure) => {
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    await openSite("/contact", language);
    await findBell(language, 1);
    server.failures[`GET ${APPLICATIONS}`] = failure;
    const before = server.requests(APPLICATIONS, "GET").length;
    await visit("/applications");
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET").length).toBeGreaterThan(before));
    await settle();
    expectBell(language, 1);
    await openPanel(language);
    expect(remindedOf(language, ["Synthetic exam"])).toEqual(["Synthetic exam"]);
  });

  it.each(["after the entries were loaded", "while they load"])("it appears when the student gets the package, %s", async (when) => {
    signedIn({ canEdit: false });
    addDate("Synthetic exam", "2027-01-12");
    // This answer still says that the package does not include it.
    const release = hold(`GET ${APPLICATIONS}`);
    await openSite("/contact", language);
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).not.toEqual([]));
    const receive = () => act(() => {
      account.canEdit = true;
      window.dispatchEvent(new CustomEvent("packageUpdated")); // sent by the checkout and the account page
    });
    if (when === "while they load") receive();
    await release();
    await settle();
    if (when !== "while they load") {
      await expectProfileOnly(language, "locked");
      receive();
    }
    await findBell(language, 1);
  });
});

describe.each(LANGUAGES)("what needs attention in %s", (language) => {
  /** Opens the panel and returns which of the dates it shows; the bell must count the same. */
  async function shown(titles: string[]) {
    await openSite("/contact", language);
    await openPanel(language);
    const found = remindedOf(language, titles);
    expectBell(language, found.length);
    return found;
  }

  it.each([
    [7, ["long ago", "yesterday", "today", "in 1", "in 2", "in 3", "in 4", "in 7"]],
    [3, ["long ago", "yesterday", "today", "in 1", "in 2", "in 3"]],
    [1, ["long ago", "yesterday", "today", "in 1"]],
  ] as [Days, string[]][])("is overdue or comes within %i days", async (days, expected) => {
    signedIn();
    account.reminderDays = days;
    const dates = {
      "in 8": "2027-01-18", "in 7": "2027-01-17", "in 4": "2027-01-14", "in 3": "2027-01-13", "in 2": "2027-01-12", "in 1": "2027-01-11",
      today: "2027-01-10", yesterday: "2027-01-09", "long ago": "2026-01-10",
    };
    for (const [title, date] of Object.entries(dates)) addDate(title, date);
    for (const date of Object.values(dates)) addDate("finished", date, { done: true });
    expect(await shown([...Object.keys(dates), "finished"])).toEqual(expected);
  });

  it("counts a time by the student's calendar day, whatever the hour and the zone", async () => {
    signedIn();
    account.reminderDays = 3;
    addDate("late on day 3", "2027-01-13", { time: "23:59" });
    addDate("early on day 4", "2027-01-14", { time: "00:01" });
    addDate("day 3 in London", "2027-01-13", { time: "23:30", time_zone: "Europe/London" }); // 01:30 on day 4
    addDate("day 4 in Tokyo", "2027-01-14", { time: "05:00", time_zone: "Asia/Tokyo" }); // 22:00 on day 3
    const titles = ["late on day 3", "early on day 4", "day 3 in London", "day 4 in Tokyo"];
    expect(await shown(titles)).toEqual(["day 4 in Tokyo", "late on day 3"]);
  });

  it("counts days from the day where the student is", async () => {
    clock("2027-01-11T02:00:00Z", "America/New_York"); // 21:00 on 10 January; in Romania it is the 11th
    signedIn();
    account.reminderDays = 1;
    addDate("on the 9th", "2027-01-09");
    addDate("on the 11th", "2027-01-11");
    addDate("on the 12th", "2027-01-12");
    expect(await shown(["on the 9th", "on the 11th", "on the 12th"])).toEqual(["on the 9th", "on the 11th"]);
  });

  it("counts calendar days when the clocks change", async () => {
    clock("2027-03-27T21:30:00Z"); // 23:30; the night has one hour less
    signedIn();
    account.reminderDays = 1;
    addDate("tomorrow", "2027-03-28");
    addDate("the day after", "2027-03-29");
    expect(await shown(["tomorrow", "the day after"])).toEqual(["tomorrow"]);
  });

  it.each([[0], [1], [2], [20]])("is named and numbered with %i dates", async (count) => {
    signedIn();
    for (let each = 0; each < count; each++) addDate(`Synthetic step ${each}`, "2027-01-12");
    addDate("Synthetic exam", "2027-02-20");
    await openSite("/contact", language);
    await findBell(language, count);
  });
});

describe.each(LANGUAGES)("the bell follows in %s", (language) => {
  const texts = REMINDERS[language];

  it("what the student does on the page, at once", async () => {
    signedIn();
    const application = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Synthetic exam", "2027-01-12");
    addDate("Synthetic form", "2027-01-13");
    addDate("Synthetic essay", "2027-01-14", { application_id: application.id });
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await findBell(language, 3);
    const loads = server.requests(APPLICATIONS, "GET").length;

    fireEvent.click(doneControl(language, "Synthetic exam"));
    await findBell(language, 2);
    fireEvent.click(doneControl(language, "Synthetic exam"));
    await findBell(language, 3);
    fireEvent.click(itemButton(language, "Synthetic form", "delete"));
    const question = screen.queryByRole("alertdialog") ?? screen.queryByRole("dialog");
    if (question) fireEvent.click([...question.querySelectorAll("button")].find((each) => loose(language, "yes").test(textOf(each)))!);
    await findBell(language, 2);
    await pressAndAnswer(language, deleteApplicationButton(language, application), "yes");
    await findBell(language, 1);
    await openForm(language, "date");
    fill(language, { title: "Synthetic visit", date: "2027-01-17" });
    fireEvent.click(submitButton(language, "date"));
    await findBell(language, 2);
    // From what the page already knows, not by asking for everything again.
    expect(server.requests(APPLICATIONS, "GET")).toHaveLength(loads);
  });

  it("the time, at midnight and within a day, also in the open panel, without announcing it", async () => {
    clock("2027-01-10T21:57:20Z", undefined, true); // 23:57 for the student
    signedIn();
    account.reminderDays = 1;
    addDate("Synthetic call", "2027-01-11", { time: "00:30" });
    addDate("Synthetic exam", "2027-01-12");
    const titles = ["Synthetic call", "Synthetic exam"];
    await openSite("/contact", language);
    await findBell(language, 1);
    await openPanel(language);
    expect(leftOf(language, titles)).toEqual([["Synthetic call", say(language, "In 33 minutes", "Peste 33 de minute")]]);

    await later(1);
    expect(leftOf(language, titles)).toEqual([["Synthetic call", say(language, "In 32 minutes", "Peste 32 de minute")]]);
    await later(3); // 00:01
    expectBell(language, 2);
    expect(leftOf(language, titles)[1]).toEqual(["Synthetic exam", say(language, "Tomorrow", "Mâine")]);
    await later(31);
    expectBell(language, 2);
    expect(leftOf(language, titles)[0]).toEqual(["Synthetic call", "earlier today"]);

    const LIVE = "[aria-live=polite], [aria-live=assertive], [role=status], [role=alert], [role=log], [role=timer], output";
    expect(queryBell(language)!.closest(LIVE)).toBeNull();
    expect(panel(language).closest(LIVE)).toBeNull();
    const announced = [...document.querySelectorAll(LIVE)].map(textOf).join(" ");
    for (const text of [texts.title, ...titles]) expect(announced).not.toContain(text);
  });
});

describe.each(LANGUAGES)("the panel in %s", (language) => {
  const text = TEXT[language];
  const texts = REMINDERS[language];

  it("lists title, program and what is left, first to end first", async () => {
    signedIn();
    const { id } = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Synthetic visit", "2027-01-17");
    addDate("All of today", "2027-01-10");
    addDate("Synthetic exam", "2027-01-13", { application_id: id });
    addDate("Evening call", "2027-01-10", { time: "17:05", application_id: id });
    addDate("Morning call", "2027-01-10", { time: "09:00" });
    addDate("Missed form", "2027-01-08", { application_id: id });
    addDate("Synthetic essay", "2027-01-20", { application_id: id });
    const titles = account.dates.map(({ title }) => title);
    await openSite("/contact", language);
    await openPanel(language);
    expect(leftOf(language, titles)).toEqual([
      ["Missed form", say(language, "2 days ago", "Acum 2 zile")],
      ["Morning call", "earlier today"],
      ["Evening call", say(language, "In 5 hours and 5 minutes", "Peste 5 ore și 5 minute")],
      ["All of today", say(language, "Today", "Astăzi")],
      ["Synthetic exam", say(language, "In 3 days", "Peste 3 zile")],
      ["Synthetic visit", say(language, "In 7 days", "Peste 7 zile")],
    ]);
    for (const { title, text: row } of reminders(language, titles)) {
      const isPersonal = !account.dates.find((date) => date.title === title)!.application_id;
      expect(row.includes("Synthetic Robotics"), `the program of "${title}"`).toBe(!isPersonal);
      expect(new RegExp(`(?<!\\p{L})${text.personal}(?!\\p{L})`, "u").test(row), `"${text.personal}" for "${title}"`).toBe(isPersonal);
    }
    const all = textOf(panel(language));
    expect(all).toContain(texts.onlyHere);
    for (const nothing of Object.values(texts.none)) expect(all).not.toContain(nothing);
  });

  it.each([7, 3, 1] as const)("says that nothing needs attention within %i days", async (days) => {
    signedIn();
    account.reminderDays = days;
    addDate("Synthetic exam", "2027-02-20");
    addDate("Missed form", "2027-01-08", { done: true });
    await openSite("/contact", language);
    await openPanel(language);
    expect(textOf(panel(language))).toContain(texts.none[days]);
    expect(remindedOf(language, ["Synthetic exam", "Missed form"])).toEqual([]);
    expect(chosen(language)).toBe(days);
    expect(textOf(panel(language))).toContain(texts.onlyHere);
  });

  it("says so too for a student without any date", async () => {
    signedIn();
    await openSite("/contact", language);
    await openPanel(language);
    expect(textOf(panel(language))).toContain(texts.none[7]);
  });

  it.each(["the bell", "the link in it"])("closes with Escape from %s, and focus is on the bell", async (from) => {
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    await openSite("/contact", language);
    const bell = await findBell(language, 1);
    expect(bell).toHaveAttribute("aria-expanded", "false");
    await openPanel(language);
    expect(queryBell(language)).toHaveAttribute("aria-expanded", "true");
    act(() => (from === "the bell" ? queryBell(language)! : pageLink(language)).focus());
    fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(queryPanel(language)).toBeNull());
    await waitFor(() => expect(queryBell(language)).toHaveFocus());
    expect(queryBell(language)).toHaveAttribute("aria-expanded", "false");
    // It opens again.
    await openPanel(language);
  });

  it.each(["/contact", "/applications"])("links to the page from %s, and closes", async (path) => {
    signedIn();
    addDate("Synthetic exam", "2027-01-12");
    await openSite(path, language);
    await openPanel(language);
    fireEvent.click(pageLink(language));
    await expectPath("/applications");
    await pageHeading(language);
    await waitFor(() => expect(queryPanel(language)).toBeNull());
    await findBell(language, 1);
  });
});

describe.each(LANGUAGES)("the choice in the panel in %s", (language) => {
  const titles = ["Synthetic form", "Synthetic exam", "Synthetic visit"];
  beforeEach(() => {
    signedIn();
    ["2027-01-11", "2027-01-13", "2027-01-17"].forEach((date, index) => addDate(titles[index], date));
  });

  it("applies before the server has answered, and is kept in the account", async () => {
    await openSite("/contact", language);
    await openPanel(language);
    expect(chosen(language)).toBe(7);
    const release = hold(`PUT ${SETTINGS}`);
    choose(language, 3);
    await waitFor(() => expect(remindedOf(language, titles)).toEqual(titles.slice(0, 2)));
    expectBell(language, 2);
    expect(chosen(language)).toBe(3);
    await release();
    await settle();
    expect(chosen(language)).toBe(3);
    expect(bodies("PUT", SETTINGS)).toEqual([{ reminder_days: 3 }]);
    expect(alerts()).toBe("");

    choose(language, 1);
    await waitFor(() => expect(remindedOf(language, titles)).toEqual(titles.slice(0, 1)));
    await waitFor(() => expect(account.reminderDays).toBe(1));
    choose(language, 7);
    await waitFor(() => expect(remindedOf(language, titles)).toEqual(titles));
    await waitFor(() => expect(account.reminderDays).toBe(7));
    expect(bodies("PUT", SETTINGS).at(-1)).toEqual({ reminder_days: 7 });
  });

  it.each([{ status: 500 }, { status: 403, detail: "Your package does not include this feature" }, {}])(
    "comes back with an alert if saving fails (%o), and can be made again", async (failure) => {
      account.reminderDays = 3;
      await openSite("/contact", language);
      await openPanel(language);
      server.failures[`PUT ${SETTINGS}`] = failure;
      choose(language, 1);
      await waitFor(() => expect(alerts()).not.toBe(""));
      // The server's own words are not written for students, and always English.
      expect(alerts()).not.toMatch(/Synthetic detail|Your package does not include/);
      expect(chosen(language)).toBe(3);
      expect(remindedOf(language, titles)).toEqual(titles.slice(0, 2));
      expectBell(language, 2);
      delete server.failures[`PUT ${SETTINGS}`];
      choose(language, 1);
      await waitFor(() => expect(remindedOf(language, titles)).toEqual(titles.slice(0, 1)));
      await waitFor(() => expect(alerts()).toBe(""));
      expect(account.reminderDays).toBe(1);
    });

  it.each([[[3, 1]], [[3, 7]], [[1, 3, 1]]] as [Days[]][])("ends with the last of several quick choices: %j", async (days) => {
    // The server saves a choice only when it answers, and answers the newest request first.
    const waiting: (() => void)[] = [];
    server.replies[`PUT ${SETTINGS}`] = () => {
      const { reminder_days } = JSON.parse(server.sent.at(-1)!.data);
      return new Promise((answer) => waiting.push(() => {
        account.reminderDays = reminder_days;
        answer({ reminder_days });
      }));
    };
    await openSite("/contact", language);
    await openPanel(language);
    for (const each of days) {
      choose(language, each);
      await settle();
      expect(chosen(language)).toBe(each);
    }
    expect(waiting).not.toEqual([]);
    while (waiting.length) {
      waiting.pop()!();
      await settle();
    }
    const last = days.at(-1)!;
    expect(account.reminderDays, "the choice in the account").toBe(last);
    expect(chosen(language)).toBe(last);
    expectBell(language, { 7: 3, 3: 2, 1: 1 }[last]);
    expect(alerts()).toBe("");
  });

  it.each([
    { failing: 3, possible: [1], name: "an earlier one" },
    // A choice that another one followed at once need not have been sent.
    { failing: 1, possible: [3, 7], name: "the last one" },
  ] as { failing: Days; possible: Days[]; name: string }[])("ends as the account has it if only $name fails", async ({ failing, possible }) => {
    await openSite("/contact", language);
    await openPanel(language);
    server.failures[`PUT ${SETTINGS}`] = ({ data }) => (JSON.parse(data).reminder_days === failing ? { status: 500 } : undefined);
    const release = hold(`PUT ${SETTINGS}`);
    choose(language, 3);
    await settle();
    choose(language, 1);
    await settle();
    await release();
    await settle();
    expect(possible).toContain(account.reminderDays);
    expect(chosen(language)).toBe(account.reminderDays);
    if (failing === 1) expect(alerts()).not.toBe("");
  });

  it("is not undone by entries that were asked for before it", async () => {
    await openSite("/contact", language);
    await findBell(language, 3);
    const release = hold(`GET ${APPLICATIONS}`);
    await visit("/applications");
    await pageHeading(language);
    await openPanel(language);
    choose(language, 1);
    await waitFor(() => expect(account.reminderDays).toBe(1));
    await release();
    await settle();
    expect(chosen(language)).toBe(1);
    expectBell(language, 1);
  });
});

describe.each(LANGUAGES)("signing out in %s", (language) => {
  const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
  /** Another student signs in through the page, without a reload. */
  async function signInAsOther(copy: Copy) {
    server.replies["/api/auth/login"] = { access_token: "another-token", refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
    await visit("/login");
    await authenticate(copy, "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
  }
  const own = ["Synthetic exam", "Synthetic Robotics"];
  beforeEach(() => {
    signedIn();
    account.reminderDays = 1;
    const { id } = addApplication({ program_name: own[1] });
    addDate(own[0], "2027-01-11", { application_id: id });
  });
  const expectForgotten = () => {
    expect(queryPanel(language)).toBeNull();
    for (const each of own) expect(document.body.textContent).not.toContain(each);
  };

  it("takes away the bell and the open panel, and the next student gets their own", async () => {
    const copy = await openSite("/contact", language);
    await openPanel(language);
    expect(remindedOf(language, own.slice(0, 1))).toEqual(own.slice(0, 1));
    act(() => signOut());
    expect(queryBell(language)).toBeNull();
    expectForgotten();

    emptyAccount();
    account.reminderDays = 3;
    addDate("Visit of another", "2027-01-13");
    addDate("Call of another", "2027-01-12");
    const release = hold(`GET ${APPLICATIONS}`);
    await signInAsOther(copy);
    await settle();
    await expectProfileOnly(language, "plain", OTHER.username);
    expectForgotten();
    await release();
    await findBell(language, 2);
    expect(queryPanel(language), "a panel that nobody opened").toBeNull();
    await openPanel(language);
    expect(remindedOf(language, ["Visit of another", "Call of another", own[0]])).toEqual(["Call of another", "Visit of another"]);
    expect(chosen(language)).toBe(3);
  });

  it("shows no bell to a next student without the package", async () => {
    const copy = await openSite("/contact", language);
    await findBell(language, 1);
    act(() => signOut());
    emptyAccount(false);
    addDate("Visit of another", "2027-01-12");
    const before = server.requests(APPLICATIONS, "GET").length;
    await signInAsOther(copy);
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET").length).toBeGreaterThan(before));
    await settle();
    await expectProfileOnly(language, "locked", OTHER.username);
  });

  it("ignores the answer to a choice that arrives after it", async () => {
    const copy = await openSite("/contact", language);
    await openPanel(language);
    const release = hold(`PUT ${SETTINGS}`);
    choose(language, 3);
    await waitFor(() => expect(server.requests(SETTINGS, "PUT")).toHaveLength(1));
    act(() => signOut());
    emptyAccount();
    addDate("Visit of another", "2027-01-17");
    await signInAsOther(copy);
    await findBell(language, 1);
    await release();
    await settle();
    expectBell(language, 1);
    await openPanel(language);
    expect(chosen(language)).toBe(7);
    expect(alerts()).toBe("");
  });
});
