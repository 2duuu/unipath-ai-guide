/**
 * The stopwatch in the countdown of "My applications" (docs/decisions/0021-applications-and-deadlines.md, "Stopwatch in the countdown").
 * Whether it stands still is checked in a browser: e2e/reminders.spec.ts. Real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import {
  addDate, clock, doneControl, fill, findItem, itemButton, later, openPage, resetClock, signedIn, submitButton,
} from "@/test/applications";
import { settle } from "@/test/reminders";
import { textOf } from "@/test/quizResults";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z"); // 12:00 for the student
  signedIn();
});
afterEach(resetClock);

const stopwatches = () => [...document.querySelectorAll<HTMLElement>("[data-testid=stopwatch]")];
/** The share of the ring, then what is on the dial with its unit: only one number at a time. */
function dial() {
  expect(stopwatches(), "one stopwatch").toHaveLength(1);
  const [watch] = stopwatches();
  return [watch.dataset.ring, ...[...watch.querySelectorAll<HTMLElement>("[data-part]")]
    .map((part) => `${part.dataset.part}: ${part.textContent!.replace(/\s+/g, " ").trim()}`)];
}
const expectDial = (...expected: string[]) => waitFor(() => expect(dial()).toEqual(expected));
const expectNumber = (expected: string) => waitFor(() => expect(dial().slice(1)).toEqual([expected]));
/** What assistive technology reads in the countdown. */
const spoken = () => textOf(stopwatches()[0].closest("section")!);

type Row = [date: string, time: string | null, ring: string, en: string, ro: string, spokenEn: string, spokenRo: string];
/** For a date that was added two days ago. */
const ADDED = "2027-01-08T10:00:00Z";
const ROWS: Row[] = [
  ["2027-01-10", null, "0.800", "word: Today", "word: Astăzi", "Today", "Astăzi"],
  ["2027-01-11", null, "0.571", "word: Tomorrow", "word: Mâine", "Tomorrow", "Mâine"],
  ["2027-01-15", null, "0.267", "days: 5 days", "days: 5 zile", "In 5 days", "Peste 5 zile"],
  ["2027-02-09", null, "0.062", "days: 30 days", "days: 30 de zile", "In 30 days", "Peste 30 de zile"],
  ["2027-04-21", null, "0.019", "days: 101 days", "days: 101 zile", "In 101 days", "Peste 101 zile"],
  ["2027-01-10", "12:01", "1.000", "minutes: 1 minute", "minutes: 1 minut", "In 1 minute", "Peste 1 minut"],
  ["2027-01-10", "12:12", "0.996", "minutes: 12 minutes", "minutes: 12 minute", "In 12 minutes", "Peste 12 minute"],
  ["2027-01-10", "12:59", "0.980", "minutes: 59 minutes", "minutes: 59 de minute", "In 59 minutes", "Peste 59 de minute"],
  ["2027-01-10", "13:00", "0.980", "hours: 1 hour", "hours: 1 oră", "In 1 hour", "Peste 1 oră"],
  ["2027-01-10", "13:01", "0.979", "hours: 1 hour", "hours: 1 oră", "In 1 hour and 1 minute", "Peste 1 oră și 1 minut"],
  ["2027-01-10", "17:12", "0.902", "hours: 5 hours", "hours: 5 ore", "In 5 hours and 12 minutes", "Peste 5 ore și 12 minute"],
  ["2027-01-11", "11:59", "0.667", "hours: 23 hours", "hours: 23 de ore",
    "In 23 hours and 59 minutes", "Peste 23 de ore și 59 de minute"],
  ["2027-01-11", "12:00", "0.667", "days: 1 day", "days: 1 zi", "In 1 day", "Peste 1 zi"],
  ["2027-01-11", "12:59", "0.658", "days: 1 day", "days: 1 zi", "In 1 day", "Peste 1 zi"],
  ["2027-01-11", "13:00", "0.658", "days: 1 day", "days: 1 zi", "In 1 day and 1 hour", "Peste 1 zi și 1 oră"],
  ["2027-01-12", "12:00", "0.500", "days: 2 days", "days: 2 zile", "In 2 days", "Peste 2 zile"],
  ["2027-01-12", "17:00", "0.475", "days: 2 days", "days: 2 zile", "In 2 days and 5 hours", "Peste 2 zile și 5 ore"],
  ["2027-01-31", "11:00", "0.087", "days: 20 days", "days: 20 de zile", "In 20 days and 23 hours", "Peste 20 de zile și 23 de ore"],
];

describe.each(LANGUAGES)("the stopwatch in %s", (language) => {
  it.each(ROWS)("on %s at %s has its ring at %s", async (date, time, ring, en, ro, spokenEn, spokenRo) => {
    addDate("Synthetic exam", date, { time, created_at: ADDED });
    await openPage(language);
    await expectDial(ring, language === "en" ? en : ro);
    // The same words as before, once, for assistive technology.
    const words = language === "en" ? spokenEn : spokenRo;
    expect(spoken().split(words)).toHaveLength(2);
    if (!/ (and|și) /.test(words)) expect(spoken()).not.toMatch(new RegExp(`${words} (and|și) `));
  });

  it("is a decoration that assistive technology does not meet", async () => {
    addDate("Synthetic exam", "2027-01-12", { time: "17:00" });
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await waitFor(() => expect(stopwatches()).toHaveLength(1));
    const [watch] = stopwatches();
    expect(watch).toHaveAttribute("aria-hidden", "true");
    expect([...watch.querySelectorAll("a, button, input, [tabindex], [role=img], [role=timer], [aria-live]")]).toEqual([]);
    const section = watch.closest("section")!;
    expect(section.querySelector("[aria-live], [role=timer], [role=status]")).toBeNull();
    const text = textOf(section);
    expect(text).toContain("Synthetic exam");
    watch.remove();
    expect(textOf(section)).toBe(text);
  });
});

describe("the ring of the stopwatch", () => {
  const ring = () => Number(dial()[0]);

  it.each([
    ["just added", "2027-01-10T10:00:00Z", "0.000"], ["after 6 hours", "2027-01-10T16:00:00Z", "0.250"],
    ["after 12 hours", "2027-01-10T22:00:00Z", "0.500"], ["after 18 hours", "2027-01-11T04:00:00Z", "0.750"],
    ["a minute before its end", "2027-01-11T09:59:00Z", "0.999"], ["a second before its end", "2027-01-11T09:59:59Z", "1.000"],
  ])("is the share of the time since the date was added, for tomorrow at this time: %s", async (_, now, expected) => {
    clock(now);
    addDate("Synthetic call", "2027-01-11", { time: "12:00", created_at: "2027-01-10T10:00:00.000000Z" });
    await openPage("en");
    await waitFor(() => expect(dial()[0]).toBe(expected));
  });

  it.each([
    ["a moment", "2027-01-10T10:00:01.250000Z"], ["3 minutes", "2027-01-10T10:03:00Z"], ["longer than what is left", "2027-01-10T11:30:00Z"],
  ])("never goes below empty if this clock is behind the server by %s", async (_, created_at) => {
    addDate("Synthetic call", "2027-01-10", { time: "14:00", created_at });
    await openPage("en");
    await expectDial("0.000", "hours: 2 hours");
  });

  it.each([null, "17:00"])("is empty if it is not known when the date was added, with the time %s", async (time) => {
    addDate("Synthetic exam", "2027-01-12", { time, created_at: null });
    await openPage("en");
    await expectDial("0.000", "days: 2 days");
  });

  it("moves its end with a changed date, never its start", async () => {
    addDate("Synthetic call", "2027-01-11", { time: "12:00", created_at: "2027-01-09T10:00:00Z" });
    await openPage("en");
    await expectDial("0.500", "days: 1 day");
    for (const [date, expected, days] of [["2027-01-13", "0.250", "days: 3 days"], ["2027-01-12", "0.333", "days: 2 days"]]) {
      fireEvent.click(itemButton("en", "Synthetic call", "edit"));
      fill("en", { date });
      fireEvent.click(submitButton("en", "date"));
      await expectDial(expected, days);
    }
  });

  it.each([
    ["starts, with a time", "2027-03-27T10:00:00Z", "2027-03-27T21:30:00Z", "2027-03-28", "12:00"], // 23 hours
    ["starts, without one", "2027-03-27T22:00:00Z", "2027-03-28T09:30:00Z", "2027-03-28", null],
    ["ends, with a time", "2027-10-30T09:00:00Z", "2027-10-30T21:30:00Z", "2027-10-31", "12:00"], // 25 hours
    ["ends, without one", "2027-10-30T21:00:00Z", "2027-10-31T09:30:00Z", "2027-10-31", null],
  ])("counts the hours that really pass when summer time %s", async (_, created_at, now, date, time) => {
    clock(now);
    addDate("Synthetic call", date, { time, created_at });
    await openPage("en");
    await waitFor(() => expect(dial()[0]).toBe("0.500"));
  });

  it("ends without a time with the day where the student is", async () => {
    clock("2027-01-11T02:00:00Z", "America/New_York"); // 21:00 on 10 January there
    addDate("Synthetic exam", "2027-01-10", { created_at: "2027-01-10T23:00:00Z" });
    await openPage("en");
    await expectDial("0.500", "word: Today");
  });

  it("fills as the time passes, while the number stays", async () => {
    clock("2027-01-10T10:00:00Z", undefined, true);
    addDate("Synthetic exam", "2027-01-11");
    addDate("Synthetic visit", "2027-01-20");
    await openPage("en");
    await expectDial("0.000", "word: Tomorrow");
    await later(9 * 60);
    expect(ring()).toBeCloseTo(0.25, 2); // of 36 hours
    expect(dial()[1]).toBe("word: Tomorrow");
    await later(2 * 60 + 58);
    expect(ring()).toBeCloseTo(1 / 3, 2);
  });
});

describe("the stopwatch", () => {
  it("uses the day if the browser does not know the zone", async () => {
    addDate("Synthetic visit", "2027-01-13", { time: "09:30", time_zone: "Synthetic/Nowhere", created_at: ADDED });
    await openPage("en");
    await expectDial("0.364", "days: 3 days");
  });

  it.each([
    ["starts", "2027-03-27T10:00:00Z", "2027-03-28", "12:00", "hours: 23 hours"],
    ["ends", "2027-10-30T09:00:00Z", "2027-10-31", "12:00", "days: 1 day"],
  ])("counts the hours that really pass when summer time %s", async (_, now, date, time, expected) => {
    clock(now);
    addDate("Synthetic call", date, { time });
    await openPage("en");
    await expectDial("0.000", expected);
  });

  it("follows the time across 24 hours", async () => {
    clock("2027-01-10T09:58:20Z", undefined, true); // 11:58 for the student
    addDate("Synthetic call", "2027-01-11", { time: "12:00" });
    await openPage("en");
    await expectNumber("days: 1 day");
    await later(3);
    await expectNumber("hours: 23 hours");
    expect(spoken()).toContain("In 23 hours and 59 minutes");
  });

  it("follows the time to the last minute, then starts for the next date", async () => {
    clock("2027-01-10T10:00:20Z", undefined, true);
    addDate("Synthetic call", "2027-01-10", { time: "13:01", created_at: "2027-01-10T09:01:00Z" }); // 2 hours
    addDate("Synthetic exam", "2027-01-13");
    await openPage("en");
    await expectNumber("hours: 1 hour");
    await later(1);
    await expectNumber("hours: 1 hour");
    await later(1);
    await expectNumber("minutes: 59 minutes");
    expect(Number(dial()[0])).toBeCloseTo(0.51, 1);
    await later(58);
    await expectNumber("minutes: 1 minute");
    expect(Number(dial()[0])).toBeGreaterThan(0.97);
    await later(1);
    await expectNumber("days: 3 days");
    expect(Number(dial()[0])).toBeLessThan(0.02); // its own time, which has only begun
    expect(spoken()).toContain("Synthetic exam");
    expect(spoken()).toContain("In 3 days");
  });

  it("shows the next date when one is done, and goes when nothing is left to come", async () => {
    addDate("Missed form", "2027-01-09");
    addDate("Synthetic call", "2027-01-10", { time: "12:30", created_at: "2027-01-10T09:30:00Z" });
    addDate("Synthetic exam", "2027-01-11", { created_at: ADDED });
    await openPage("en");
    await expectDial("0.500", "minutes: 30 minutes");
    fireEvent.click(doneControl("en", "Synthetic call"));
    await expectDial("0.571", "word: Tomorrow");
    fireEvent.click(doneControl("en", "Synthetic exam"));
    await waitFor(() => expect(stopwatches()).toEqual([]));
  });

  it("shows the same with reduced motion", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query.includes("reduce"), media: query, onchange: null, addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }));
    addDate("Synthetic call", "2027-01-12", { time: "17:00", created_at: ADDED });
    await openPage("en");
    await expectDial("0.475", "days: 2 days");
    await settle();
    expect(dial()).toEqual(["0.475", "days: 2 days"]);
  });
});
