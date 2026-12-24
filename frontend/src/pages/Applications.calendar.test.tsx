/**
 * The calendar file of "My applications" (docs/decisions/0022-reminders-and-calendar-file.md, "The calendar file"), read as a
 * calendar app reads it. And that neither it nor the bell takes what a student wrote anywhere else. Real except HTTP and the clock.
 */
import { inspect } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  SETTINGS, TEXT, account, addApplication, addDate, clock, doneControl, fill, findItem, itemButton, later, openPage, pageText, resetClock,
  signedIn, submitButton, type Days,
} from "@/test/applications";
import {
  REMINDERS, alerts, bytesOf, catchDownloads, choose, download, downloadButtons, downloadCalendar, downloads, findBell, openPanel, panel, settle,
} from "@/test/reminders";
import { all, one, parts, physicalLines, readCalendar, textIn, type Component } from "@/test/calendar";
import { address, server, stored, visited } from "@/test/quizResults";

catchDownloads();
beforeEach(() => {
  clock("2027-01-10T10:00:00Z"); // 12:00 for the student
  signedIn();
});
afterEach(resetClock);

const uid = ({ id }: { id: number }) => `application-date-${id}@unihub`;
const events = (calendar: Component) => parts(calendar, "VEVENT");
function eventOf(calendar: Component, date: { id: number }) {
  const found = events(calendar).filter((event) => one(event, "UID").value === uid(date));
  expect(found, `events of date ${date.id}`).toHaveLength(1);
  return found[0];
}
const triggers = (event: Component) => parts(event, "VALARM").map((alarm) => one(alarm, "TRIGGER").value).sort();
/** Opens the page and downloads its file. */
async function calendarOf(language: Language = "en") {
  await openPage(language);
  return downloadCalendar(language);
}

describe.each(LANGUAGES)("the button for the calendar file in %s", (language) => {
  const { downloadHint } = REMINDERS[language];

  it.each([true, false])("is there with a date to come, with the package: %s", async (canEdit) => {
    signedIn({ canEdit });
    const exam = addDate("Synthetic exam", "2027-01-20");
    const calendar = await calendarOf(language);
    expect(events(calendar).map((event) => one(event, "UID").value)).toEqual([uid(exam)]);
    expect(pageText()).toContain(downloadHint);
  });

  it("is not there without a date that is neither done nor over", async () => {
    addDate("Missed form", "2027-01-09");
    addDate("Morning call", "2027-01-10", { time: "11:59" });
    addDate("Finished essay", "2027-01-20", { done: true });
    const exam = addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    // The one date to come makes the difference.
    await waitFor(() => expect(downloadButtons(language)).toHaveLength(1));
    fireEvent.click(doneControl(language, "Synthetic exam"));
    await waitFor(() => expect(account.dates.find(({ id }) => id === exam.id)!.done).toBe(true));
    await waitFor(() => expect(downloadButtons(language)).toEqual([]));
  });

  it("makes a file with a fixed name in the browser and sends nothing", async () => {
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await settle();
    const requests = server.sent.length + server.fetched.length;
    const { name, file, address: from } = await download(language);
    await settle();
    expect(name).toBe("unihub-dates.ics");
    expect(from).toMatch(/^blob:/);
    expect(file.type).toMatch(/^text\/calendar\b/i);
    expect(server.sent.length + server.fetched.length).toBe(requests);
    expect(address()).toBe("/applications");
    expect(downloads).toHaveLength(1);
  });

  it("describes each date in the page's language", async () => {
    const text = TEXT[language];
    const application = addApplication({ program_name: "Synthetic Robotics", university_name: "Example Academy" });
    const exam = addDate("Synthetic exam", "2027-01-20", { application_id: application.id, note: "Room 5\nBring a calculator" });
    const form = addDate("Synthetic form", "2027-01-21", { application_id: application.id });
    const visit = addDate("Synthetic visit", "2027-01-22", { note: "By train" });
    const call = addDate("Synthetic call", "2027-01-23");
    const calendar = await calendarOf(language);
    const lines = (date: { id: number }) => textIn(eventOf(calendar, date), "DESCRIPTION").split("\n");
    expect(textIn(eventOf(calendar, exam), "SUMMARY")).toBe("Synthetic exam");
    expect(lines(visit)).toEqual([text.personal, "By train", text.addedByYou]);
    expect(lines(call)).toEqual([text.personal, text.addedByYou]);
    // The program and the university may share a line.
    const names = /^Synthetic Robotics\W+Example Academy$/;
    expect(lines(exam).slice(-3)).toEqual(["Room 5", "Bring a calculator", text.addedByYou]);
    expect(lines(exam).slice(0, -3).join("\n")).toMatch(names);
    expect(lines(form).at(-1)).toBe(text.addedByYou);
    expect(lines(form).slice(0, -1).join("\n")).toMatch(names);
  });

  it("writes down a time only if the browser does not know its zone", async () => {
    const text = TEXT[language];
    const unknown = { time: "09:30", time_zone: "Synthetic/Nowhere" };
    const call = addDate("Synthetic call", "2027-01-20", { ...unknown, note: "Room 5" });
    const visit = addDate("Synthetic visit", "2027-01-20", unknown);
    const exam = addDate("Synthetic exam", "2027-01-20", { time: "09:30", note: "Room 5" });
    const calendar = await calendarOf(language);
    const lines = (date: { id: number }) => textIn(eventOf(calendar, date), "DESCRIPTION").split("\n");
    expect(lines(call)).toEqual([text.personal, "09:30 (Synthetic/Nowhere)", "Room 5", text.addedByYou]);
    expect(lines(visit)).toEqual([text.personal, "09:30 (Synthetic/Nowhere)", text.addedByYou]);
    expect(lines(exam)).toEqual([text.personal, "Room 5", text.addedByYou]);
  });
});

describe("the calendar file", () => {
  it("has what RFC 5545 and the contract ask for, and nothing invented", async () => {
    const day = addDate("Synthetic exam", "2027-01-20");
    const moment = addDate("Synthetic call", "2027-01-21", { time: "09:30" });
    const calendar = await calendarOf();
    expect(one(calendar, "VERSION").value).toBe("2.0");
    expect(one(calendar, "PRODID").value).not.toBe("");
    expect(events(calendar)).toHaveLength(2);
    for (const date of [day, moment]) {
      const event = eventOf(calendar, date);
      expect(one(event, "DTSTAMP").value).toBe("20270110T100000Z");
      expect(one(event, "TRANSP").value).toBe("TRANSPARENT");
      // No end, length, place, person or repetition: the student entered none.
      for (const name of ["DTEND", "DURATION", "LOCATION", "ORGANIZER", "ATTENDEE", "RRULE"]) expect(all(event, name), name).toEqual([]);
      for (const alarm of parts(event, "VALARM")) {
        expect(one(alarm, "ACTION").value).toBe("DISPLAY");
        expect(textIn(alarm, "DESCRIPTION")).not.toBe("");
        for (const name of ["REPEAT", "DURATION"]) expect(all(alarm, name), name).toEqual([]);
      }
    }
  });

  it("has the dates that are neither done nor over", async () => {
    const to_come = [
      addDate("All of today", "2027-01-10"), addDate("Later today", "2027-01-10", { time: "12:01" }),
      addDate("In New York", "2027-01-10", { time: "06:00", time_zone: "America/New_York" }), // 13:00 for the student
      addDate("Next year", "2028-02-29"),
    ];
    addDate("Yesterday", "2027-01-09");
    addDate("Earlier today", "2027-01-10", { time: "11:59" });
    addDate("In Tokyo", "2027-01-10", { time: "13:00", time_zone: "Asia/Tokyo" }); // 06:00 for the student
    addDate("Done", "2027-01-20", { done: true });
    const calendar = await calendarOf();
    expect(events(calendar).map((event) => one(event, "UID").value).sort()).toEqual(to_come.map(uid).sort());
  });

  it("leaves out a date that is over by the time of the download", async () => {
    clock("2027-01-10T10:00:20Z", undefined, true);
    addDate("Synthetic call", "2027-01-10", { time: "12:02" });
    const exam = addDate("Synthetic exam", "2027-01-20");
    await openPage("en");
    await findItem("en", "Synthetic exam");
    await later(3);
    expect(events(await downloadCalendar("en")).map((event) => one(event, "UID").value)).toEqual([uid(exam)]);
  });

  it.each(["Europe/Bucharest", "America/New_York", "Pacific/Auckland"])("keeps the written day of a date without a time for a student in %s", async (zone) => {
    clock("2027-01-10T10:00:00Z", zone);
    const winter = addDate("Synthetic exam", "2027-01-20");
    const change = addDate("Synthetic form", "2027-03-28");
    const calendar = await calendarOf();
    expect(one(eventOf(calendar, winter), "DTSTART")).toEqual({ name: "DTSTART", params: { VALUE: "DATE" }, value: "20270120" });
    expect(one(eventOf(calendar, change), "DTSTART")).toEqual({ name: "DTSTART", params: { VALUE: "DATE" }, value: "20270328" });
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
  ])("gives a time in UTC: %s", async (_, date, time, time_zone, expected) => {
    const made = addDate("Synthetic call", date, { time, time_zone });
    const start = one(eventOf(await calendarOf(), made), "DTSTART");
    expect(start.value).toBe(expected);
    expect(start.params.TZID).toBeUndefined();
    expect(start.params.VALUE ?? "DATE-TIME").toBe("DATE-TIME");
  });

  it("takes only the day of a time in a zone that the browser does not know", async () => {
    const made = addDate("Synthetic call", "2027-01-20", { time: "09:30", time_zone: "Synthetic/Nowhere" });
    const event = eventOf(await calendarOf(), made);
    expect(one(event, "DTSTART")).toEqual({ name: "DTSTART", params: { VALUE: "DATE" }, value: "20270120" });
    expect(triggers(event)).toEqual(["-PT159H", "-PT15H", "-PT63H"]);
  });

  it.each([
    [7, ["-P1D", "-P3D", "-P7D"], ["-PT159H", "-PT15H", "-PT63H"]],
    [3, ["-P1D", "-P3D"], ["-PT15H", "-PT63H"]],
    [1, ["-P1D"], ["-PT15H"]],
  ] as [Days, string[], string[]][])("has the alarms for the choice of %i days", async (days, withTime, withoutTime) => {
    account.reminderDays = days;
    const day = addDate("Synthetic exam", "2027-01-20");
    const moment = addDate("Synthetic call", "2027-01-20", { time: "09:30" });
    const calendar = await calendarOf();
    expect(triggers(eventOf(calendar, moment))).toEqual(withTime);
    expect(triggers(eventOf(calendar, day))).toEqual(withoutTime);
  });

  it("leaves out alarms whose moment has passed, but not the date", async () => {
    // 12:00 for the student. Without a time an alarm is at 9:00.
    const cases: [string, string | null, string[]][] = [
      ["2027-01-10", null, []], ["2027-01-11", null, []], ["2027-01-12", null, ["-PT15H"]], ["2027-01-13", null, ["-PT15H"]],
      ["2027-01-14", null, ["-PT15H", "-PT63H"]], ["2027-01-17", null, ["-PT15H", "-PT63H"]],
      ["2027-01-18", null, ["-PT159H", "-PT15H", "-PT63H"]],
      ["2027-01-11", "11:59", []], ["2027-01-11", "12:01", ["-P1D"]], ["2027-01-13", "11:59", ["-P1D"]],
      ["2027-01-13", "12:01", ["-P1D", "-P3D"]], ["2027-01-17", "11:59", ["-P1D", "-P3D"]], ["2027-01-17", "12:01", ["-P1D", "-P3D", "-P7D"]],
    ];
    const dates = cases.map(([date, time], index) => addDate(`Synthetic step ${index}`, date, { time }));
    const calendar = await calendarOf();
    const found = dates.map((date, index) => [cases[index][0], cases[index][1], triggers(eventOf(calendar, date))]);
    expect(found).toEqual(cases);
  });

  it.each([
    ["before 9:00 where the student is", "2027-01-10T13:58:00Z", ["-PT15H"]], ["after it", "2027-01-10T14:02:00Z", []],
  ])("takes 9:00 of the student's own day for a date without a time: %s", async (_, now, expected) => {
    clock(now, "America/New_York");
    const exam = addDate("Synthetic exam", "2027-01-11");
    expect(triggers(eventOf(await calendarOf(), exam))).toEqual(expected);
  });

  it("follows a choice that the student has just made in the panel", async () => {
    const day = addDate("Synthetic exam", "2027-01-20");
    await openPage("en");
    await openPanel("en");
    choose("en", 1);
    await waitFor(() => expect(account.reminderDays).toBe(1));
    fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
    expect(triggers(eventOf(await downloadCalendar("en"), day))).toEqual(["-PT15H"]);
  });

  it("keeps the UID of a date that was changed, so that a calendar can replace it", async () => {
    const exam = addDate("Synthetic exam", "2027-01-20");
    const twin = addDate("Synthetic exam", "2027-01-20"); // the same words, another date
    const visit = addDate("Synthetic visit", "2027-01-22");
    await openPage("en");
    const before = await downloadCalendar("en");
    expect(textIn(eventOf(before, exam), "SUMMARY")).toBe(textIn(eventOf(before, twin), "SUMMARY"));
    act(() => vi.setSystemTime(new Date("2027-01-10T10:05:00Z")));
    fireEvent.click(itemButton("en", "Synthetic visit", "edit"));
    fill("en", { title: "Synthetic tour", date: "2027-02-01" });
    fireEvent.click(submitButton("en", "date"));
    await findItem("en", "Synthetic tour");
    const after = await downloadCalendar("en");
    expect(textIn(eventOf(after, visit), "SUMMARY")).toBe("Synthetic tour");
    expect(one(eventOf(after, visit), "DTSTART").value).toBe("20270201");
    expect(one(eventOf(after, exam), "DTSTAMP").value > one(eventOf(before, exam), "DTSTAMP").value).toBe(true);
    expect(events(after)).toHaveLength(3);
  });
});

describe("text in the calendar file", () => {
  it.each([
    ["punctuation", 'Exam; part 1, "A": a\\b \\n c;, \\;'],
    ["Romanian letters", "Înscriere și examen, sâmbătă: ȘȚĂÎÂ șțăîâ"],
    ["emoji", "Exam 🎓 👩🏽‍🎓 🇷🇴"],
    ["the words of a calendar", "END:VEVENT"],
  ])("comes back as written: %s", async (_, title) => {
    const names = { program_name: `${title} P`, university_name: `${title} U` };
    const note = `${title}\nEND:VEVENT\nBEGIN:VEVENT\n\n ${title}`;
    const made = addDate(title, "2027-01-20", { application_id: addApplication(names).id, note });
    const calendar = await calendarOf();
    expect(events(calendar)).toHaveLength(1);
    const event = eventOf(calendar, made);
    expect(textIn(event, "SUMMARY")).toBe(title);
    const description = textIn(event, "DESCRIPTION");
    expect(description.startsWith(names.program_name)).toBe(true);
    expect(description).toContain(names.university_name);
    expect(description.endsWith(`\n${note}\nAdded by you`)).toBe(true);
  });

  it("is folded at 75 bytes and never within a character", async () => {
    // Each start moves the characters of 2, 3 and 4 bytes to other places in the line.
    const long = ["", "x", "xx", "xxx", "xxxx"].map((start) => ({
      title: start + "ș".repeat(190), note: start + "🎓ț€".repeat(200), date: "2027-01-20",
    }));
    const dates = long.map(({ title, date, note }) => addDate(title, date, { note }));
    dates.push(addDate("x".repeat(200), "2027-01-20", { note: "x".repeat(1000) }));
    await openPage("en");
    const bytes = await bytesOf((await download("en")).file);
    const calendar = readCalendar(bytes);
    for (const { id, title, note } of dates) {
      expect(textIn(eventOf(calendar, { id }), "SUMMARY")).toBe(title);
      expect(textIn(eventOf(calendar, { id }), "DESCRIPTION")).toContain(note);
    }
    // Folded, not cut into many short lines.
    const longest = physicalLines(bytes).map((line) => new TextEncoder().encode(line).length);
    expect(Math.max(...longest)).toBeGreaterThanOrEqual(72);
  });
});

describe("what a student wrote", () => {
  it("is in no address, history entry, storage or console message because of the bell or the file", async () => {
    const logged: unknown[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) {
      vi.spyOn(console, method).mockImplementation((...sent) => void logged.push(sent));
    }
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
    const { name, address: from } = await download("en");
    await settle();

    const places = {
      stored, visited, requested: [...server.sent.map(({ url, params }) => `${url} ${JSON.stringify(params ?? "")}`), ...server.fetched],
      address: address(), title: document.title, file: `${name} ${from}`, logged: inspect(logged, { depth: 12, maxStringLength: null }),
    };
    for (const [place, content] of Object.entries(places)) {
      for (const secret of secrets) expect(String(content).includes(secret), `${secret} in ${place}`).toBe(false);
    }
    // The choice is in the account, not in this browser.
    expect(stored.filter((each) => /remind/i.test(each))).toEqual([]);
  });
});
