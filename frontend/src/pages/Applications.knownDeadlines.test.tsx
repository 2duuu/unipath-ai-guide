/**
 * "Track deadline" when the catalog has deadlines of the program (docs/decisions/0037-real-programs-in-the-catalog.md, "Track deadline").
 * Everything is real except HTTP and the date. Without known deadlines: Applications.track.test.tsx.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PROGRAMS_V2, UNIVERSITIES_V2, fullResponseV2, withFacts, type ProgramV2 } from "@/test/comparisonV2";
import { UNIVERSITIES_URL, comparison, openSite, reload, server, textOf } from "@/test/quizResults";
import { openResultsV2 } from "@/test/quizV2";
import { DEADLINE_FORMS, EVERY_FORM, FORM_NAMES, REAL_TEXT, REGULAR, verifiedFact, type Deadline } from "@/test/realFacts";
import { APPLICATIONS, DATES, TEXT, account, bodies, buttons, clock, inCatalog, onPage, resetClock, signedIn } from "@/test/applications";

const [A] = PROGRAMS_V2;
type Named = Parameters<ReturnType<typeof comparison>["named"]>[1];
const button = (language: Language, { program_name, university_name }: ProgramV2) =>
  buttons(`${TEXT[language].track.button}: ${program_name}, ${university_name}`);
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
const sent = () => [APPLICATIONS, DATES].map((path) => server.requests(path, "POST").length);

const results = (deadlines: Deadline[] | null) =>
  withFacts(fullResponseV2(), deadlines ? { [A.program_id]: { application_deadlines: verifiedFact(deadlines) } } : {});
async function openComparison(language: Language, deadlines: Deadline[] | null) {
  await openResultsV2("full", results(deadlines), language);
  await reload("/compare", language);
  const { ui, slotButton, choose } = comparison(language);
  await waitFor(() => slotButton(0, ui.addProgram));
  fireEvent.click(slotButton(0, ui.addProgram));
  await screen.findByRole("dialog");
  await waitFor(() => choose(A as unknown as Named));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
}
async function openDetails(language: Language, deadlines: Deadline[] | null) {
  const universities = UNIVERSITIES_V2.map((university) => ({
    ...university, programs: university.programs.map((each) => (each.id === A.program_id ? { ...each, application_deadlines: deadlines } : each)),
  }));
  server.replies[UNIVERSITIES_URL] = { universities, total: universities.length };
  const copy = await openSite("/universities", language);
  await waitFor(() => expect(screen.queryAllByRole("heading", { name: A.university_name }).find(onPage)).toBeDefined());
  const names = UNIVERSITIES_V2.map(({ name }) => name);
  const shown = screen.getAllByRole("heading").map(textOf).filter((name) => names.includes(name));
  fireEvent.click(buttons(copy.universities.viewDetails)[shown.indexOf(A.university_name)]);
  await screen.findByRole("button", { name: copy.universities.closeDetails });
}
const PLACES = [
  { place: "the full results", open: (language: Language, deadlines: Deadline[] | null) => openResultsV2("full", results(deadlines), language) },
  { place: "the comparison", open: openComparison },
  { place: "a university", open: openDetails },
];
const openResults = PLACES[0].open;

beforeEach(() => {
  clock("2026-12-31T10:00:00Z");
  server.replies[UNIVERSITIES_URL] = { universities: UNIVERSITIES_V2, total: UNIVERSITIES_V2.length };
  inCatalog(PROGRAMS_V2);
  signedIn();
});
afterEach(resetClock);

/** What the date field holds when the dialog opens. */
const SUGGESTIONS: { why: string; deadlines: Deadline[]; now?: string; expected: string }[] = [
  { why: "one for EU and EEA students", deadlines: [REGULAR], expected: "2027-05-01" },
  { why: "one for everyone", deadlines: [{ ...REGULAR, who: "everyone" }], expected: "2027-05-01" },
  { why: "the last day and not the first", deadlines: [{ ...REGULAR, opens: "2027-02-01" }], expected: "2027-05-01" },
  { why: "a day that is today", deadlines: [{ ...REGULAR, date: "2026-12-31" }], expected: "2026-12-31" },
  { why: "one that fits among others that do not", expected: "2027-05-01", deadlines: [
    DEADLINE_FORMS["an early round"], DEADLINE_FORMS["for housing"], DEADLINE_FORMS["a start in February"],
    { ...REGULAR, start: "february", date: "2027-11-01" }, { ...REGULAR, who: "other", date: "2027-02-01" }, REGULAR] },
  { why: "nothing when it was yesterday", deadlines: [{ ...REGULAR, date: "2026-12-30" }], expected: "" },
  { why: "nothing when the day is over where the student is", deadlines: [{ ...REGULAR, date: "2026-12-31" }], now: "2026-12-31T22:30:00Z", expected: "" },
  { why: "nothing when two fit", deadlines: [REGULAR, { ...REGULAR, who: "everyone", date: "2027-07-15" }], expected: "" },
  { why: "nothing without a year", deadlines: [DEADLINE_FORMS["without a year"]], expected: "" },
  { why: "nothing for an early round", deadlines: [DEADLINE_FORMS["an early round"]], expected: "" },
  { why: "nothing for a start in February", deadlines: [{ ...REGULAR, start: "february" }], expected: "" },
  { why: "nothing for students from elsewhere", deadlines: [{ ...REGULAR, who: "other" }], expected: "" },
  { why: "nothing for a date about housing", deadlines: [DEADLINE_FORMS["for housing"]], expected: "" },
];

describe.each(LANGUAGES)("tracking a known deadline in %s", (language) => {
  const text = TEXT[language].track;
  const real = REAL_TEXT[language];
  const dialog = () => screen.getByRole("dialog", { name: text.question });
  const dateField = () => within(dialog()).getByLabelText<HTMLInputElement>(text.date);
  const type = (date: string) => fireEvent.change(dateField(), { target: { value: date } });
  const confirm = () => fireEvent.click(within(dialog()).getByRole("button", { name: text.confirm }));
  const expectClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  async function ask() {
    await waitFor(() => expect(button(language, A)).toHaveLength(1));
    fireEvent.click(button(language, A)[0]);
    await screen.findByRole("dialog", { name: text.question });
  }

  it.each(PLACES)("lists every known deadline on $place and sends nothing yet", async ({ open }) => {
    await open(language, EVERY_FORM);
    await ask();
    for (const name of FORM_NAMES) expect(textOf(dialog()), name).toContain(real.deadlines[name]);
    expect(textOf(dialog())).toContain(real.check);
    expect(textOf(dialog())).not.toContain(text.noDeadline);
    expect(textOf(dialog())).not.toMatch(/[a-z]_[a-z]|\bnull\b|undefined/);
    expect(dateField()).toHaveValue("2027-05-01"); // the only one that fits
    await settle();
    expect(sent()).toEqual([0, 0]);
  });

  it.each(PLACES)("adds the suggested date on $place only when the student confirms it", async ({ open }) => {
    await open(language, [REGULAR]);
    await ask();
    expect(dateField()).toHaveValue("2027-05-01");
    confirm();
    await expectClosed();
    expect(bodies("POST", APPLICATIONS)).toEqual([{ program_id: A.program_id }]);
    expect(bodies("POST", DATES)).toEqual([
      { application_id: account.applications[0].id, title: text.dateTitle, date: "2027-05-01", time: null, time_zone: null, note: null }]);
  });

  it.each(SUGGESTIONS)("suggests $why", async ({ deadlines, now, expected }) => {
    if (now) {
      resetClock();
      clock(now);
    }
    await openResults(language, deadlines);
    await ask();
    // The deadlines are listed also when none is suggested.
    expect(textOf(dialog())).toContain(real.check);
    expect(textOf(dialog())).not.toContain(text.noDeadline);
    expect(dateField()).toHaveValue(expected);
  });

  it("lets the student change the date", async () => {
    await openResults(language, [REGULAR]);
    await ask();
    type("2027-04-15");
    confirm();
    await expectClosed();
    expect(bodies("POST", DATES)).toMatchObject([{ date: "2027-04-15" }]);
  });

  it("lets the student empty the date, and then adds only the program", async () => {
    await openResults(language, [REGULAR]);
    await ask();
    expect(dateField()).toHaveValue("2027-05-01");
    type("");
    confirm();
    await expectClosed();
    await settle();
    expect(sent()).toEqual([1, 0]);
  });

  it.each(PLACES)("stays as it was on $place without a known deadline", async ({ open }) => {
    await open(language, null);
    await ask();
    expect(textOf(dialog())).toContain(text.noDeadline);
    expect(textOf(dialog())).not.toContain(real.check);
    expect(dateField()).toHaveValue("");
  });
});
