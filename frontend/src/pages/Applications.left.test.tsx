/**
 * The countdown, what is left until each date, and the groups of the list on "My applications"
 * (docs/decisions/0021-applications-and-deadlines.md, "Page /applications"). Everything is real except HTTP and the clock.
 *
 * What is left with a time is checked at whole minutes, because the contract does not say how seconds are rounded.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import {
  TEXT, addApplication, addDate, clock, countdown, findItem, grouped, groups, item, later, loose, mentions, openPage, resetClock, signedIn, whatIsLeft,
} from "@/test/applications";
import { textOf } from "@/test/quizResults";

beforeEach(() => signedIn());
afterEach(resetClock);

type Row = [date: string, time: string | null, en: string, ro: string, zone?: string];
/** Opens the page with one date per row and compares what each one says. */
async function expectLeft(language: Language, rows: Row[]) {
  const titles = rows.map((_, index) => `Synthetic step ${String.fromCharCode(65 + index)}`);
  rows.forEach(([date, time, , , time_zone], index) => addDate(titles[index], date, time ? { time, ...(time_zone && { time_zone }) } : {}));
  await openPage(language);
  await findItem(language, titles[0]);
  const name = (index: number) => `${rows[index][0]} ${rows[index][1] ?? ""}`;
  const shown = Object.fromEntries(titles.map((title, index) => [name(index), whatIsLeft(textOf(item(language, title)), language)]));
  expect(shown).toEqual(Object.fromEntries(rows.map(([, , en, ro], index) => [name(index), language === "en" ? en : ro])));
}

describe.each(LANGUAGES)("what is left in %s", (language) => {
  const text = TEXT[language];

  it("counts calendar days without a time, with the right plural", async () => {
    clock("2027-01-10T10:00:00Z");
    await expectLeft(language, [
      ["2027-01-10", null, "Today", "Astăzi"],
      ["2027-01-11", null, "Tomorrow", "Mâine"],
      ["2027-01-12", null, "In 2 days", "Peste 2 zile"],
      ["2027-01-29", null, "In 19 days", "Peste 19 zile"],
      ["2027-01-30", null, "In 20 days", "Peste 20 de zile"],
      ["2027-01-31", null, "In 21 days", "Peste 21 de zile"],
      ["2027-04-21", null, "In 101 days", "Peste 101 zile"],
      ["2027-05-10", null, "In 120 days", "Peste 120 de zile"],
      ["2027-01-09", null, "Yesterday", "Ieri"],
      ["2027-01-08", null, "2 days ago", "Acum 2 zile"],
      ["2026-12-22", null, "19 days ago", "Acum 19 zile"],
      ["2026-12-21", null, "20 days ago", "Acum 20 de zile"],
      ["2026-12-20", null, "21 days ago", "Acum 21 de zile"],
    ]);
  });

  it("counts days and hours from 24 hours on, then hours and minutes, then minutes", async () => {
    clock("2027-01-10T10:00:00Z"); // 12:00 for the student
    await expectLeft(language, [
      ["2027-01-10", "12:01", "In 1 minute", "Peste 1 minut"],
      ["2027-01-10", "12:02", "In 2 minutes", "Peste 2 minute"],
      ["2027-01-10", "12:19", "In 19 minutes", "Peste 19 minute"],
      ["2027-01-10", "12:20", "In 20 minutes", "Peste 20 de minute"],
      ["2027-01-10", "12:21", "In 21 minutes", "Peste 21 de minute"],
      ["2027-01-10", "12:59", "In 59 minutes", "Peste 59 de minute"],
      ["2027-01-10", "13:00", "In 1 hour", "Peste 1 oră"],
      ["2027-01-10", "13:01", "In 1 hour and 1 minute", "Peste 1 oră și 1 minut"],
      ["2027-01-10", "13:05", "In 1 hour and 5 minutes", "Peste 1 oră și 5 minute"],
      ["2027-01-11", "07:20", "In 19 hours and 20 minutes", "Peste 19 ore și 20 de minute"],
      ["2027-01-11", "08:21", "In 20 hours and 21 minutes", "Peste 20 de ore și 21 de minute"],
      ["2027-01-11", "11:59", "In 23 hours and 59 minutes", "Peste 23 de ore și 59 de minute"],
      ["2027-01-11", "12:00", "In 1 day", "Peste 1 zi"],
      ["2027-01-11", "13:00", "In 1 day and 1 hour", "Peste 1 zi și 1 oră"],
      ["2027-01-12", "14:00", "In 2 days and 2 hours", "Peste 2 zile și 2 ore"],
      ["2027-01-30", "08:00", "In 19 days and 20 hours", "Peste 19 zile și 20 de ore"],
      ["2027-01-31", "09:00", "In 20 days and 21 hours", "Peste 20 de zile și 21 de ore"],
    ]);
  });

  it("counts the hours that really pass when summer time starts", async () => {
    clock("2027-03-27T10:00:00Z"); // 12:00; the night after has one hour less
    await expectLeft(language, [
      ["2027-03-28", "12:00", "In 23 hours", "Peste 23 de ore"],
      ["2027-03-28", "13:00", "In 1 day", "Peste 1 zi"],
    ]);
  });

  it("counts the additional hour when summer time ends", async () => {
    clock("2027-10-30T09:00:00Z"); // 12:00; the night after has one hour more
    await expectLeft(language, [
      ["2027-10-31", "11:00", "In 1 day", "Peste 1 zi"],
      ["2027-10-31", "12:00", "In 1 day and 1 hour", "Peste 1 zi și 1 oră"],
    ]);
  });

  it.each([
    ["starts", "2027-03-27T21:30:00Z", "2027-03-28", "2027-03-29", "2027-03-26"],
    ["ends", "2027-10-30T20:30:00Z", "2027-10-31", "2027-11-01", "2027-10-29"],
  ])("still counts whole calendar days when summer time %s", async (_, now, next, second, before) => {
    clock(now); // 23:30 for the student
    await expectLeft(language, [
      [next, null, "Tomorrow", "Mâine"], [second, null, "In 2 days", "Peste 2 zile"], [before, null, "Yesterday", "Ieri"],
    ]);
  });

  it("uses the student's own calendar day for a date without a time", async () => {
    clock("2027-01-10T23:30:00Z", "America/New_York"); // already 11 January in Romania
    await expectLeft(language, [
      ["2027-01-09", null, "Yesterday", "Ieri"], ["2027-01-10", null, "Today", "Astăzi"], ["2027-01-11", null, "Tomorrow", "Mâine"],
    ]);
  });

  it("keeps the exact moment of a time in another zone and shows both times", async () => {
    clock("2027-01-10T10:00:00Z");
    addDate("Synthetic interview", "2027-01-10", { time: "18:00", time_zone: "Europe/Berlin" });
    addDate("Synthetic upload", "2027-01-20", { time: "23:30", time_zone: "Europe/London" });
    await openPage(language);
    const interview = textOf(await findItem(language, "Synthetic interview"));
    expect(whatIsLeft(interview, language)).toBe(language === "en" ? "In 7 hours" : "Peste 7 ore");
    expect(interview).toContain("18:00");
    expect(interview).toContain("19:00");
    const upload = textOf(item(language, "Synthetic upload"));
    expect(upload).toContain("23:30");
    expect(upload).toContain("01:30");
    // For the student it is the day after.
    for (const day of [20, 21]) expect(upload).toMatch(new RegExp(`(?<!\\d)${day}(?!\\d)`));
  });

  it("does not count a time in another zone as over while it is still to come", async () => {
    clock("2027-01-10T10:00:00Z"); // 12:00 for the student, 05:00 in New York
    addDate("Synthetic call", "2027-01-10", { time: "06:00", time_zone: "America/New_York" });
    addDate("Synthetic form", "2027-01-10", { time: "13:00", time_zone: "Asia/Tokyo" });
    await openPage(language);
    await findItem(language, "Synthetic call");
    expect(grouped(language, ["Synthetic call", "Synthetic form"])).toEqual([["overdue", ["Synthetic form"]], ["week", ["Synthetic call"]]]);
    expect(countdown(language, "Synthetic call")).not.toBeNull();
  });

  it("groups by what is left, in order, and leaves out empty groups", async () => {
    clock("2027-01-10T10:00:00Z");
    const dates = {
      "Step yesterday": "2027-01-09", "Step today": "2027-01-10", "Step in seven": "2027-01-17", "Step in eight": "2027-01-18",
      "Step in thirty": "2027-02-09", "Step in thirty-one": "2027-02-10",
    };
    for (const [title, date] of Object.entries(dates)) addDate(title, date);
    addDate("Finished early", "2027-01-12", { done: true });
    addDate("Finished before", "2027-01-02", { done: true });
    // Longest first, because one title is part of another.
    const titles = [...Object.keys(dates), "Finished early", "Finished before"].sort((a, b) => b.length - a.length);
    await openPage(language);
    await waitFor(() => expect(groups(language)).toHaveLength(5));
    expect(grouped(language, titles).map(([group, items]) => [group, [...items].sort()])).toEqual([
      ["overdue", ["Step yesterday"]],
      ["week", ["Step in seven", "Step today"]],
      ["month", ["Step in eight", "Step in thirty"]],
      ["later", ["Step in thirty-one"]],
      ["done", ["Finished before", "Finished early"]],
    ]);
  });

  it("shows only the groups that have dates", async () => {
    clock("2027-01-10T10:00:00Z");
    addDate("Synthetic exam", "2027-03-20");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    expect(grouped(language, ["Synthetic exam"])).toEqual([["later", ["Synthetic exam"]]]);
  });

  it("shows title, program, date, note and origin of a date, and what is left only until it is done", async () => {
    clock("2027-01-10T10:00:00Z");
    const { id } = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Synthetic exam", "2027-01-20", { application_id: id, note: "Bring a synthetic calculator" });
    addDate("Synthetic essay", "2027-01-21", { application_id: id, done: true });
    await openPage(language);
    const exam = textOf(await findItem(language, "Synthetic exam"));
    expect(exam).toContain("Synthetic Robotics");
    expect(exam).toMatch(new RegExp(`(?<!\\d)20 ${text.january} 2027`, "iu"));
    expect(exam).not.toContain("2027-01-20");
    expect(exam).toContain("Bring a synthetic calculator");
    expect(exam).toContain(text.addedByYou);
    expect(whatIsLeft(exam, language)).toBe(language === "en" ? "In 10 days" : "Peste 10 zile");
    const essay = textOf(item(language, "Synthetic essay"));
    expect(essay).toContain(text.addedByYou);
    expect(whatIsLeft(essay, language)).toBeNull();
  });

  it("counts down to the first date that is neither done nor over", async () => {
    clock("2027-01-10T10:00:00Z");
    const { id } = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Missed form", "2027-01-08");
    addDate("Morning call", "2027-01-10", { time: "11:59" });
    addDate("Finished essay", "2027-01-11", { done: true });
    addDate("Synthetic exam", "2027-01-20", { application_id: id });
    addDate("Synthetic visit", "2027-01-25");
    await openPage(language);
    await waitFor(() => expect(countdown(language, "Synthetic exam")).not.toBeNull());
    const shown = countdown(language, "Synthetic exam")!;
    expect(shown).toContain("Synthetic Robotics");
    expect(shown).toMatch(new RegExp(`(?<!\\d)20 ${text.january}`, "iu"));
    expect(whatIsLeft(shown, language)).toBe(language === "en" ? "In 10 days" : "Peste 10 zile");
    for (const title of ["Missed form", "Morning call", "Finished essay", "Synthetic visit"]) expect(countdown(language, title), title).toBeNull();
    expect(grouped(language, ["Missed form", "Morning call"])[0]).toEqual(["overdue", ["Missed form", "Morning call"]]);
  });

  it("counts down to a date without a time until its day ends", async () => {
    clock("2027-01-10T21:59:00Z"); // 23:59 for the student
    addDate("Synthetic form", "2027-01-10");
    await openPage(language);
    await waitFor(() => expect(countdown(language, "Synthetic form")).not.toBeNull());
    expect(grouped(language, ["Synthetic form"])).toEqual([["week", ["Synthetic form"]]]);
  });

  it("does not call a time over in its last minute, but right after it", async () => {
    clock("2027-01-10T10:00:30Z");
    addDate("Almost there", "2027-01-10", { time: "12:01" });
    addDate("Just over", "2027-01-10", { time: "12:00" });
    await openPage(language);
    await findItem(language, "Almost there");
    expect(grouped(language, ["Almost there", "Just over"])).toEqual([["overdue", ["Just over"]], ["week", ["Almost there"]]]);
    // It is over, so nothing is left of it.
    expect(whatIsLeft(textOf(item(language, "Just over")), language) ?? "").not.toMatch(/^(In|Peste) /);
  });

  it("counts a started minute as a whole one, up to the last", async () => {
    clock("2027-01-10T10:00:30Z");
    await expectLeft(language, [
      ["2027-01-10", "12:01", "In 1 minute", "Peste 1 minut"], ["2027-01-10", "13:00", "In 1 hour", "Peste 1 oră"],
      ["2027-01-11", "12:00", "In 1 day", "Peste 1 zi"],
    ]);
  });

  it("says that a time was earlier today, and after midnight that it was yesterday", async () => {
    clock("2027-01-10T10:00:00Z");
    addDate("Morning call", "2027-01-10", { time: "09:00" });
    addDate("Evening call", "2027-01-09", { time: "23:00" });
    await openPage(language);
    expect(textOf(await findItem(language, "Morning call"))).toMatch(loose(language, "earlierToday"));
    expect(whatIsLeft(textOf(item(language, "Evening call")), language)).toBe(language === "en" ? "Yesterday" : "Ieri");
  });

  it("groups a date with a time by the student's calendar day", async () => {
    clock("2027-01-10T10:00:00Z");
    addDate("Last of seven", "2027-01-17", { time: "23:59" });
    addDate("First after seven", "2027-01-18", { time: "00:01" });
    addDate("Last of thirty", "2027-02-09", { time: "23:59" });
    addDate("First after thirty", "2027-02-09", { time: "23:30", time_zone: "Europe/London" }); // 01:30 on the next day
    await openPage(language);
    await findItem(language, "Last of seven");
    expect(grouped(language, ["Last of seven", "First after seven", "Last of thirty", "First after thirty"])).toEqual([
      ["week", ["Last of seven"]], ["month", ["First after seven", "Last of thirty"]], ["later", ["First after thirty"]],
    ]);
  });

  it("counts an hour that the clocks repeat from its first time", async () => {
    clock("2027-10-31T00:00:00Z"); // 03:00 for the first time; an hour later the clocks go back to 03:00
    await expectLeft(language, [["2027-10-31", "03:30", "In 30 minutes", "Peste 30 de minute"]]);
  });

  it("shows no countdown when everything is done or over", async () => {
    clock("2027-01-10T10:00:00Z");
    addDate("Missed form", "2027-01-08");
    addDate("Finished exam", "2027-01-20", { done: true });
    await openPage(language);
    await findItem(language, "Missed form");
    for (const title of ["Missed form", "Finished exam"]) expect(countdown(language, title), title).toBeNull();
  });
});

describe.each(LANGUAGES)("the open page in %s", (language) => {
  const says = (title: string) => whatIsLeft(countdown(language, title) ?? "", language);

  it("updates what is left every minute without announcing it", async () => {
    clock("2027-01-10T10:00:20Z", undefined, true);
    addDate("Synthetic exam", "2027-01-10", { time: "14:05" });
    await openPage(language);
    await findItem(language, "Synthetic exam");
    const before = says("Synthetic exam");
    expect(before).not.toBeNull();
    await later(1);
    const after = says("Synthetic exam");
    expect(after).not.toBeNull();
    expect(after).not.toBe(before);
    await later(60);
    expect(says("Synthetic exam")).toMatch(/^\S+ 1 \S+ \S+ (de )?\d+ /);
    expect(whatIsLeft(textOf(item(language, "Synthetic exam")), language)).toBe(says("Synthetic exam"));
    for (const element of mentions("Synthetic exam")) {
      expect(element.closest("[aria-live=polite], [aria-live=assertive], [role=status], [role=alert], [role=log]")).toBeNull();
    }
  });

  it("moves on to the next date when one is over", async () => {
    clock("2027-01-10T10:00:20Z", undefined, true);
    addDate("Synthetic call", "2027-01-10", { time: "12:02" });
    addDate("Synthetic exam", "2027-01-20");
    await openPage(language);
    await findItem(language, "Synthetic call");
    expect(countdown(language, "Synthetic call")).not.toBeNull();
    await later(3);
    expect(countdown(language, "Synthetic call")).toBeNull();
    expect(countdown(language, "Synthetic exam")).not.toBeNull();
    expect(grouped(language, ["Synthetic call", "Synthetic exam"])).toEqual([["overdue", ["Synthetic call"]], ["month", ["Synthetic exam"]]]);
  });

  it("starts a new day at the student's midnight", async () => {
    clock("2027-01-10T21:58:20Z", undefined, true); // 23:58 for the student
    addDate("Synthetic form", "2027-01-10");
    addDate("Synthetic exam", "2027-01-11");
    await openPage(language);
    await findItem(language, "Synthetic exam");
    const day = (title: string) => whatIsLeft(textOf(item(language, title)), language);
    expect([day("Synthetic form"), day("Synthetic exam")]).toEqual(language === "en" ? ["Today", "Tomorrow"] : ["Astăzi", "Mâine"]);
    await later(3);
    expect([day("Synthetic form"), day("Synthetic exam")]).toEqual(language === "en" ? ["Yesterday", "Today"] : ["Ieri", "Astăzi"]);
    expect(countdown(language, "Synthetic exam")).not.toBeNull();
  });
});
