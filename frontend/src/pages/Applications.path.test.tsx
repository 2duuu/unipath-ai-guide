/**
 * The path in the countdown of "My applications" (docs/decisions/0021-applications-and-deadlines.md, "Path in the countdown").
 * Whether it stands still is checked in a browser: e2e/reminders.spec.ts. Real except HTTP and the clock.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, waitFor } from "@testing-library/react";
import { addApplication, addDate, clock, countdown, doneControl, findItem, later, openPage, resetClock, signedIn } from "@/test/applications";
import { settle } from "@/test/reminders";
import { textOf } from "@/test/quizResults";

beforeEach(() => {
  clock("2027-01-10T10:00:00Z"); // 12:00 for the student
  signedIn();
});
afterEach(resetClock);

const paths = () => [...document.querySelectorAll<HTMLElement>("[data-testid=deadline-path]")];
/** The place of the cap, from "0.000" at the start to "1.000" at the flag. */
const progress = () => {
  expect(paths(), "one path").toHaveLength(1);
  return paths()[0].dataset.progress;
};
const expectProgress = (expected: string) => waitFor(() => expect(progress()).toBe(expected));

describe("the place on the path", () => {
  it.each([
    ["the day itself", "2027-01-10", "1.000"], ["tomorrow", "2027-01-11", "0.750"], ["in 2 days", "2027-01-12", "0.625"],
    ["in 3 days", "2027-01-13", "0.500"], ["in 5 days", "2027-01-15", "0.375"], ["in 7 days", "2027-01-17", "0.250"],
    ["in 8 days", "2027-01-18", "0.239"], ["in 20 days", "2027-01-30", "0.109"], ["in 29 days", "2027-02-08", "0.011"],
    ["in 30 days", "2027-02-09", "0.000"], ["in 31 days", "2027-02-10", "0.000"], ["next year", "2028-02-10", "0.000"],
  ])("counts whole days without a time: %s", async (_, date, expected) => {
    addDate("Synthetic exam", date);
    await openPage("en");
    await expectProgress(expected);
  });

  it.each([
    ["in 1 minute", "2027-01-10", "12:01", "1.000"], ["in 5 hours", "2027-01-10", "17:00", "0.948"], ["in 12 hours", "2027-01-11", "00:00", "0.875"],
    ["in 24 hours", "2027-01-11", "12:00", "0.750"], ["in 2 days", "2027-01-12", "12:00", "0.625"], ["in 3 days", "2027-01-13", "12:00", "0.500"],
    ["in 3 days and 1 hour", "2027-01-13", "13:00", "0.497"], ["in 7 days", "2027-01-17", "12:00", "0.250"],
    ["in 29 days and 12 hours", "2027-02-09", "00:00", "0.005"], ["in 30 days", "2027-02-09", "12:00", "0.000"], ["in 31 days", "2027-02-10", "12:00", "0.000"],
  ])("follows the exact time with one: %s", async (_, date, time, expected) => {
    addDate("Synthetic call", date, { time });
    await openPage("en");
    await expectProgress(expected);
  });

  it("uses the moment in another zone, or the day if the browser does not know the zone", async () => {
    addDate("Synthetic call", "2027-01-10", { time: "18:00", time_zone: "Europe/Berlin" }); // in 7 hours
    addDate("Synthetic visit", "2027-01-11", { time: "09:30", time_zone: "Synthetic/Nowhere" });
    await openPage("en");
    await expectProgress("0.927");
    fireEvent.click(doneControl("en", "Synthetic call"));
    await expectProgress("0.750");
  });

  it.each([
    ["starts, without a time", "2027-03-27T21:30:00Z", "2027-03-28", null, "0.750"],
    ["starts, 3 days before", "2027-03-27T21:30:00Z", "2027-03-30", null, "0.500"],
    ["ends, without a time", "2027-10-30T20:30:00Z", "2027-10-31", null, "0.750"],
    ["starts, 23 hours before", "2027-03-27T10:00:00Z", "2027-03-28", "12:00", "0.760"],
    ["starts, 24 hours before", "2027-03-27T10:00:00Z", "2027-03-28", "13:00", "0.750"],
    ["ends, 24 hours before", "2027-10-30T09:00:00Z", "2027-10-31", "11:00", "0.750"],
    ["ends, 25 hours before", "2027-10-30T09:00:00Z", "2027-10-31", "12:00", "0.745"],
  ])("is right when summer time %s", async (_, now, date, time, expected) => {
    clock(now);
    addDate("Synthetic exam", date, { time });
    await openPage("en");
    await expectProgress(expected);
  });

  it("counts days from the day where the student is", async () => {
    clock("2027-01-11T02:00:00Z", "America/New_York"); // still 10 January there
    addDate("Synthetic exam", "2027-01-11");
    await openPage("en");
    await expectProgress("0.750");
  });
});

describe("the path", () => {
  it("moves as the time passes, and starts for the next date when one is over", async () => {
    clock("2027-01-10T10:00:00Z", undefined, true);
    addDate("Synthetic call", "2027-01-10", { time: "18:00" });
    addDate("Synthetic exam", "2027-01-13");
    await openPage("en");
    await expectProgress("0.938"); // in 6 hours
    await later(60);
    await expectProgress("0.948");
    await later(5 * 60 + 1);
    expect(countdown("en", "Synthetic exam")).not.toBeNull();
    await expectProgress("0.500");
  });

  it("reaches the flag at the student's midnight for a date without a time", async () => {
    clock("2027-01-10T21:58:20Z", undefined, true); // 23:58 for the student
    addDate("Synthetic exam", "2027-01-11");
    await openPage("en");
    await expectProgress("0.750");
    await later(3);
    await expectProgress("1.000");
  });

  it("goes with the countdown when nothing is left to come", async () => {
    addDate("Missed form", "2027-01-09");
    addDate("Synthetic exam", "2027-01-13");
    await openPage("en");
    await expectProgress("0.500");
    fireEvent.click(doneControl("en", "Synthetic exam"));
    await waitFor(() => expect(paths()).toEqual([]));
  });

  it.each(["en", "ro"] as const)("is a decoration that assistive technology does not meet, in %s", async (language) => {
    const { id } = addApplication({ program_name: "Synthetic Robotics" });
    addDate("Synthetic exam", "2027-01-13", { application_id: id });
    await openPage(language);
    await findItem(language, "Synthetic exam");
    await expectProgress("0.500");
    const [path] = paths();
    expect(path).toHaveAttribute("aria-hidden", "true");
    expect([...path.querySelectorAll("a, button, input, [tabindex], [role=img], [aria-live]")]).toEqual([]);
    // It belongs to the countdown, whose text is the same without it.
    const section = path.closest("section")!;
    const text = textOf(section);
    expect(text).toContain("Synthetic exam");
    expect(text).toContain(language === "en" ? "In 3 days" : "Peste 3 zile");
    path.remove();
    expect(textOf(section)).toBe(text);
  });

  it("is in the same place with reduced motion", async () => {
    vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
      matches: query.includes("reduce"), media: query, onchange: null, addListener: () => {}, removeListener: () => {},
      addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
    }));
    addDate("Synthetic exam", "2027-01-15");
    await openPage("en");
    await expectProgress("0.375");
    await settle();
    expect(progress()).toBe("0.375");
  });
});
