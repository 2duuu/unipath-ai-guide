/**
 * The link "Add to Google Calendar" on "My applications" (docs/decisions/0022-reminders-and-google-calendar.md): its address, read
 * as Google reads it, and that nothing else takes what a student wrote anywhere. Real except HTTP and the clock.
 */
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  SETTINGS, TEXT, account, addApplication, addDate, clock, doneControl, fill, findItem, itemButton, later, openPage, pageText, resetClock,
  signedIn, submitButton,
} from "@/test/applications";
import {
  REMINDERS, alerts, choose, findBell, googleEvent, googleLink, googleLinks, inList, openPanel, panel, settle,
} from "@/test/reminders";
import { address, server, stored, textOf, visited } from "@/test/quizResults";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z"); // 12:00 for the student
  signedIn();
});
afterEach(resetClock);

/** Whether the page itself loads or prepares anything from Google Calendar. */
const loadsGoogle = () => document.querySelector(
  "link[href*='calendar.google'], [src*='calendar.google'], [srcset*='calendar.google'], [action*='calendar.google'], [ping]") !== null;

describe.each(LANGUAGES)("the link to Google Calendar in %s", (language) => {
  const text = TEXT[language];
  const texts = REMINDERS[language];

  it.each([true, false])("is on the countdown and every date to come, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    addDate("Morning call", "2027-01-10", { time: "11:59" });
    addDate("Synthetic form", "2027-01-10");
    addDate("Synthetic exam", "2027-01-20");
    addDate("Synthetic visit", "2027-05-20", { time: "09:30" });
    addDate("Missed form", "2027-01-09");
    addDate("Finished essay", "2027-01-20", { done: true });
    await openPage(language);
    await findItem(language, "Finished essay");
    await waitFor(() => expect(googleLinks(language)).toHaveLength(4));
    const toCome = ["Synthetic form", "Synthetic exam", "Synthetic visit"];
    for (const title of toCome) expect((await findItem(language, title)).contains(googleLink(language, title)), title).toBe(true);
    // The fourth one is for the next date, with the same address.
    const [countdown] = googleLinks(language).filter((link) => !inList(link));
    expect(countdown).toHaveAccessibleName(`${texts.google}: Synthetic form`);
    expect(countdown.getAttribute("href")).toBe(googleLink(language, "Synthetic form").getAttribute("href"));
    for (const link of googleLinks(language)) {
      expect(textOf(link)).toContain(texts.google);
      expect(link.target).toBe("_blank");
      expect([...link.relList].sort()).toEqual(["noopener", "noreferrer"]);
      expect(link.hasAttribute("download")).toBe(false);
    }
  });

  it("is explained once, before the list, only while there is one", async () => {
    addDate("Missed form", "2027-01-09");
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await waitFor(() => expect(pageText()).toContain(texts.googleHint));
    expect(pageText().split(texts.googleHint)).toHaveLength(2);
    expect(pageText().indexOf(texts.googleHint)).toBeLessThan(pageText().indexOf("Missed form"));
    fireEvent.click(doneControl(language, "Synthetic exam"));
    await waitFor(() => expect(googleLinks(language)).toEqual([]));
    expect(pageText()).not.toContain(texts.googleHint);
  });

  it("replaces the calendar file", async () => {
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await waitFor(() => expect(googleLinks(language)).toHaveLength(2));
    const controls = [...screen.getAllByRole("button"), ...screen.getAllByRole("link")];
    expect(controls.filter((each) => /download|descarc|\.ics/i.test(`${each.getAttribute("aria-label")} ${textOf(each)}`)).map(textOf)).toEqual([]);
    expect(document.querySelector("a[download]")).toBeNull();
  });

  it("sends title, day and program, never the note", async () => {
    const { id } = addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
    addDate("Synthetic exam", "2027-01-20", { application_id: id, note: "Secretnote" });
    addDate("Synthetic visit", "2027-01-22", { time: "09:30", note: "Secretnote" });
    await openPage(language);
    await findItem(language, "Synthetic visit");
    expect(googleEvent(googleLink(language, "Synthetic exam"))).toEqual({
      text: "Synthetic exam", dates: "20270120/20270121", details: "Synthetic Robotics, Example Academy",
    });
    expect(googleEvent(googleLink(language, "Synthetic visit"))).toEqual({
      text: "Synthetic visit", dates: "20270122T073000Z/20270122T073000Z", details: text.personal,
    });
    for (const link of googleLinks(language)) expect(link.outerHTML).not.toContain("Secretnote");
  });

  it("takes the day, and says the time as entered, if the browser does not know its zone", async () => {
    const { id } = addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
    const unknown = { time: "09:30", time_zone: "Synthetic/Nowhere", note: "Secretnote" };
    addDate("Synthetic call", "2027-01-31", { ...unknown, application_id: id });
    addDate("Synthetic visit", "2027-02-02", unknown);
    await openPage(language);
    await findItem(language, "Synthetic visit");
    expect(googleEvent(googleLink(language, "Synthetic call"))).toEqual({
      text: "Synthetic call", dates: "20270131/20270201", details: "Synthetic Robotics, Example Academy\n09:30 (Synthetic/Nowhere)",
    });
    expect(googleEvent(googleLink(language, "Synthetic visit"))).toEqual({
      text: "Synthetic visit", dates: "20270202/20270203", details: `${text.personal}\n09:30 (Synthetic/Nowhere)`,
    });
  });

  it("follows a change of the date", async () => {
    addDate("Synthetic visit", "2027-01-22");
    await openPage(language);
    await findItem(language, "Synthetic visit");
    expect(googleEvent(googleLink(language, "Synthetic visit")).dates).toBe("20270122/20270123");
    fireEvent.click(itemButton(language, "Synthetic visit", "edit"));
    fill(language, { title: "Synthetic tour", date: "2027-02-28" });
    fireEvent.click(submitButton(language, "date"));
    await findItem(language, "Synthetic tour");
    expect(googleLinks(language, "Synthetic visit")).toEqual([]);
    expect(googleLinks(language, "Synthetic tour")).toHaveLength(2);
    for (const link of googleLinks(language)) expect(googleEvent(link)).toMatchObject({ text: "Synthetic tour", dates: "20270228/20270301" });
  });

  it("goes when the date is over, and the countdown has the next one", async () => {
    clock("2027-01-10T10:00:20Z", undefined, true);
    addDate("Synthetic call", "2027-01-10", { time: "12:02" });
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic call");
    expect(googleLinks(language, "Synthetic call")).toHaveLength(2);
    await later(3);
    expect(googleLinks(language, "Synthetic call")).toEqual([]);
    expect(googleLinks(language, "Synthetic exam")).toHaveLength(2);
  });
});

describe("the address for Google", () => {
  it.each(["Europe/Bucharest", "America/New_York", "Pacific/Auckland"])("has the written day and the next one for a student in %s", async (zone) => {
    clock("2027-01-10T10:00:00Z", zone);
    const days = [
      ["2027-01-20", "20270120/20270121"], ["2027-01-31", "20270131/20270201"], ["2027-02-28", "20270228/20270301"],
      ["2028-02-28", "20280228/20280229"], ["2028-02-29", "20280229/20280301"], ["2027-12-31", "20271231/20280101"],
      ["2100-12-31", "21001231/21010101"],
      // The clocks change on or after these days, in one of the zones.
      ["2027-03-13", "20270313/20270314"], ["2027-03-14", "20270314/20270315"], ["2027-03-28", "20270328/20270329"], ["2027-04-04", "20270404/20270405"],
      ["2027-09-26", "20270926/20270927"], ["2027-10-31", "20271031/20271101"], ["2027-11-07", "20271107/20271108"],
    ];
    days.forEach(([date], index) => addDate(`Synthetic step ${index}.`, date));
    await openPage("en");
    await findItem("en", "Synthetic step 0.");
    expect(days.map(([date], index) => [date, googleEvent(googleLink("en", `Synthetic step ${index}.`)).dates])).toEqual(days);
  });

  it.each([
    ["in winter", "2027-01-20", "09:30", "Europe/Bucharest", "20270120T073000Z"],
    ["in summer", "2027-07-20", "09:30", "Europe/Bucharest", "20270720T063000Z"],
    ["the day before summer time starts", "2027-03-27", "12:00", "Europe/Bucharest", "20270327T100000Z"],
    ["the day on which it starts", "2027-03-28", "12:00", "Europe/Bucharest", "20270328T090000Z"],
    ["the day before it ends", "2027-10-30", "12:00", "Europe/Bucharest", "20271030T090000Z"],
    ["the day on which it ends", "2027-10-31", "12:00", "Europe/Bucharest", "20271031T100000Z"],
    ["an hour that comes twice, from its first time", "2027-10-31", "03:30", "Europe/Bucharest", "20271031T003000Z"],
    ["when only the other zone has summer time", "2027-03-20", "09:00", "America/New_York", "20270320T130000Z"],
    ["on the next day in UTC", "2027-01-20", "23:30", "America/New_York", "20270121T043000Z"],
    ["on the day before in UTC", "2027-02-01", "00:15", "Europe/Bucharest", "20270131T221500Z"],
  ])("has a time in UTC, twice: %s", async (_, date, time, time_zone, moment) => {
    addDate("Synthetic call", date, { time, time_zone });
    await openPage("en");
    await findItem("en", "Synthetic call");
    expect(googleEvent(googleLink("en", "Synthetic call")).dates).toBe(`${moment}/${moment}`);
  });

  it.each([
    ["the signs of an address", "A&B #1 = 50% + 2? a/b;c %26 &dates=x&add=y"],
    ["quotes and brackets", "\"Exam\" 'one' <b>two</b> \\n"],
    ["Romanian letters", "Înscriere și examen: ȘȚĂÎÂ șțăîâ"],
    ["emoji", "Exam 🎓 👩🏽‍🎓 🇷🇴"],
    ["200 characters", "ș".repeat(200)],
  ])("gives back what the student wrote: %s", async (_, title) => {
    const names = { program_name: `${title} P`, university_name: `${title} U` };
    addDate(title, "2027-01-20", { application_id: addApplication(names).id, note: "First line\nSecond & third" });
    await openPage("en");
    await findItem("en", title);
    await waitFor(() => expect(googleLinks("en")).toHaveLength(2));
    for (const link of googleLinks("en")) {
      expect(googleEvent(link)).toEqual({ text: title, dates: "20270120/20270121", details: `${names.program_name}, ${names.university_name}` });
      expect(link.outerHTML).not.toMatch(/First line|Second/);
    }
  });
});

describe("what a student wrote", () => {
  it("is in no address but these links, and in no history entry, storage, request or console message", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...sent) => void logged.push(sent));
    }
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const secrets = ["Secretprogram", "Secretschool", "Secretexam", "Secretnote"];
    const { id } = addApplication({ program_name: secrets[0], university_name: secrets[1] });
    addDate(secrets[2], "2027-01-12", { application_id: id, note: secrets[3] });
    await openPage("en");
    await findBell("en", 1);
    await openPanel("en");
    expect(panel("en")).toHaveTextContent(secrets[2]);
    server.failures[`PUT ${SETTINGS}`] = { status: 500 };
    choose("en", 3);
    await waitFor(() => expect(alerts()).not.toBe(""));
    delete server.failures[`PUT ${SETTINGS}`];
    choose("en", 3);
    await waitFor(() => expect(account.reminderDays).toBe(3));
    fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
    await waitFor(() => expect(googleLinks("en")).toHaveLength(2));

    // Following a link is left to the browser: the page itself sends, opens and prepares nothing.
    const requests = server.sent.length + server.fetched.length;
    const beacon = vi.fn();
    vi.stubGlobal("navigator", Object.assign(Object.create(navigator), { sendBeacon: beacon }));
    let isLeftToBrowser: boolean | null = null;
    const stop = (event: Event) => {
      isLeftToBrowser = !event.defaultPrevented;
      event.preventDefault(); // so that jsdom goes nowhere
    };
    window.addEventListener("click", stop);
    for (const link of googleLinks("en")) {
      fireEvent.mouseOver(link);
      fireEvent.focus(link);
      expect(loadsGoogle()).toBe(false);
      isLeftToBrowser = null;
      fireEvent.click(link);
      expect(isLeftToBrowser).toBe(true);
    }
    window.removeEventListener("click", stop);
    await settle();
    expect(loadsGoogle()).toBe(false);
    expect(open).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    expect(server.sent.length + server.fetched.length).toBe(requests);
    expect(address()).toBe("/applications");

    const allowed = googleLinks("en");
    const addresses = [...document.querySelectorAll("[href], [src], [action], [formaction]")].filter((each) => !allowed.includes(each as HTMLAnchorElement))
      .flatMap((each) => ["href", "src", "action", "formaction"].map((name) => each.getAttribute(name) ?? ""));
    const places = {
      stored, visited, requested: [...server.sent.map(({ url, params }) => `${url} ${JSON.stringify(params ?? "")}`), ...server.fetched],
      address: address(), title: document.title, "other addresses on the page": addresses, logged: inspect(logged, { depth: 12, maxStringLength: null }),
    };
    for (const [place, content] of Object.entries(places)) {
      for (const secret of secrets) expect(String(content).includes(secret), `${secret} in ${place}`).toBe(false);
    }
    // The choice is in the account, not in this browser.
    expect(stored.filter((each) => /remind/i.test(each))).toEqual([]);
  });
});
