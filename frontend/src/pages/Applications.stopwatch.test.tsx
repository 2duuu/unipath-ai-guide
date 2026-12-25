/**
 * The stopwatch in the countdown of "My applications" (docs/decisions/0021-applications-and-deadlines.md, "Stopwatch in the countdown").
 * Whether it stands still is checked in a browser: e2e/reminders.spec.ts. Real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { addDate, clock, doneControl, findItem, later, openPage, resetClock, signedIn } from "@/test/applications";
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
/** What assistive technology reads in the countdown. */
const spoken = () => textOf(stopwatches()[0].closest("section")!);

type Row = [date: string, time: string | null, ring: string, en: string, ro: string, spokenEn: string, spokenRo: string];
const ROWS: Row[] = [
  ["2027-01-10", null, "1.000", "word: Today", "word: Astăzi", "Today", "Astăzi"],
  ["2027-01-11", null, "1.000", "word: Tomorrow", "word: Mâine", "Tomorrow", "Mâine"],
  ["2027-01-15", null, "1.000", "days: 5 days", "days: 5 zile", "In 5 days", "Peste 5 zile"],
  ["2027-02-09", null, "1.000", "days: 30 days", "days: 30 de zile", "In 30 days", "Peste 30 de zile"],
  ["2027-04-21", null, "1.000", "days: 101 days", "days: 101 zile", "In 101 days", "Peste 101 zile"],
  ["2027-01-10", "12:01", "0.017", "minutes: 1 minute", "minutes: 1 minut", "In 1 minute", "Peste 1 minut"],
  ["2027-01-10", "12:12", "0.200", "minutes: 12 minutes", "minutes: 12 minute", "In 12 minutes", "Peste 12 minute"],
  ["2027-01-10", "12:59", "0.983", "minutes: 59 minutes", "minutes: 59 de minute", "In 59 minutes", "Peste 59 de minute"],
  ["2027-01-10", "13:00", "0.000", "hours: 1 hour", "hours: 1 oră", "In 1 hour", "Peste 1 oră"],
  ["2027-01-10", "13:01", "0.017", "hours: 1 hour", "hours: 1 oră", "In 1 hour and 1 minute", "Peste 1 oră și 1 minut"],
  ["2027-01-10", "17:12", "0.200", "hours: 5 hours", "hours: 5 ore", "In 5 hours and 12 minutes", "Peste 5 ore și 12 minute"],
  ["2027-01-11", "11:59", "0.983", "hours: 23 hours", "hours: 23 de ore",
    "In 23 hours and 59 minutes", "Peste 23 de ore și 59 de minute"],
  ["2027-01-11", "12:00", "0.000", "days: 1 day", "days: 1 zi", "In 1 day", "Peste 1 zi"],
  ["2027-01-11", "12:59", "0.000", "days: 1 day", "days: 1 zi", "In 1 day", "Peste 1 zi"],
  ["2027-01-11", "13:00", "0.042", "days: 1 day", "days: 1 zi", "In 1 day and 1 hour", "Peste 1 zi și 1 oră"],
  ["2027-01-12", "12:00", "0.000", "days: 2 days", "days: 2 zile", "In 2 days", "Peste 2 zile"],
  ["2027-01-12", "17:00", "0.208", "days: 2 days", "days: 2 zile", "In 2 days and 5 hours", "Peste 2 zile și 5 ore"],
  ["2027-01-31", "11:00", "0.958", "days: 20 days", "days: 20 de zile", "In 20 days and 23 hours", "Peste 20 de zile și 23 de ore"],
];

describe.each(LANGUAGES)("the stopwatch in %s", (language) => {
  it.each(ROWS)("on %s at %s has its ring at %s", async (date, time, ring, en, ro, spokenEn, spokenRo) => {
    addDate("Synthetic exam", date, { time });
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

describe("the stopwatch", () => {
  it("uses the day if the browser does not know the zone", async () => {
    addDate("Synthetic visit", "2027-01-13", { time: "09:30", time_zone: "Synthetic/Nowhere" });
    await openPage("en");
    await expectDial("1.000", "days: 3 days");
  });

  it.each([
    ["starts", "2027-03-27T10:00:00Z", "2027-03-28", "12:00", ["0.000", "hours: 23 hours"]],
    ["ends", "2027-10-30T09:00:00Z", "2027-10-31", "12:00", ["0.042", "days: 1 day"]],
  ])("counts the hours that really pass when summer time %s", async (_, now, date, time, expected) => {
    clock(now);
    addDate("Synthetic call", date, { time });
    await openPage("en");
    await expectDial(...expected);
  });

  it("follows the time across 24 hours", async () => {
    clock("2027-01-10T09:58:20Z", undefined, true); // 11:58 for the student
    addDate("Synthetic call", "2027-01-11", { time: "12:00" });
    await openPage("en");
    await expectDial("0.000", "days: 1 day");
    await later(3);
    await waitFor(() => expect(dial()[1]).toBe("hours: 23 hours"));
    expect(dial()).toEqual(["0.983", "hours: 23 hours"]);
    expect(spoken()).toContain("In 23 hours and 59 minutes");
  });

  it("follows the time to the last minute, then starts for the next date", async () => {
    clock("2027-01-10T10:00:20Z", undefined, true);
    addDate("Synthetic call", "2027-01-10", { time: "13:01" });
    addDate("Synthetic exam", "2027-01-13");
    await openPage("en");
    await expectDial("0.017", "hours: 1 hour");
    await later(1);
    await expectDial("0.000", "hours: 1 hour");
    await later(1);
    await expectDial("0.983", "minutes: 59 minutes");
    await later(58);
    await expectDial("0.017", "minutes: 1 minute");
    await later(1);
    await expectDial("1.000", "days: 3 days");
    expect(spoken()).toContain("Synthetic exam");
    expect(spoken()).toContain("In 3 days");
  });

  it("shows the next date when one is done, and goes when nothing is left to come", async () => {
    addDate("Missed form", "2027-01-09");
    addDate("Synthetic call", "2027-01-10", { time: "12:30" });
    addDate("Synthetic exam", "2027-01-11");
    await openPage("en");
    await expectDial("0.500", "minutes: 30 minutes");
    fireEvent.click(doneControl("en", "Synthetic call"));
    await expectDial("1.000", "word: Tomorrow");
    fireEvent.click(doneControl("en", "Synthetic exam"));
    await waitFor(() => expect(stopwatches()).toEqual([]));
  });

  it("shows the same with reduced motion", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query.includes("reduce"), media: query, onchange: null, addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }));
    addDate("Synthetic call", "2027-01-12", { time: "17:00" });
    await openPage("en");
    await expectDial("0.208", "days: 2 days");
    await settle();
    expect(dial()).toEqual(["0.208", "days: 2 days"]);
  });
});
