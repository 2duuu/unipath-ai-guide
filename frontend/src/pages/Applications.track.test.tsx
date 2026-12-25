/**
 * "Track deadline" on version 2's full results, on the comparison and in the details of a university, and the search for programs
 * (docs/decisions/0023-track-deadline.md). Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PROGRAMS_V2, UNIVERSITIES_V2, fullResponseV2, type ProgramV2 } from "@/test/comparisonV2";
import { UNIVERSITIES_URL, address, comparison, expectPath, openSite, reload, server, signOut, stored, textOf, visited } from "@/test/quizResults";
import { openResultsV2 } from "@/test/quizV2";
import {
  APPLICATIONS, DATES, TEXT, account, addApplication, bodies, buttons, errorOf, findItem, hold, inCatalog, links, mentions, onPage, pageHeading,
  pageText, signedIn,
} from "@/test/applications";

const [A, B] = PROGRAMS_V2;
type Named = Parameters<ReturnType<typeof comparison>["named"]>[1];
const nameOf = ({ program_name, university_name }: ProgramV2) => `${program_name}, ${university_name}`;
const button = (language: Language, program: ProgramV2) => buttons(`${TEXT[language].track.button}: ${nameOf(program)}`);
const anyButton = (language: Language) => buttons(new RegExp(`^${TEXT[language].track.button}`));
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));
const sent = (path: string) => server.requests(path, "POST");

// The only date in the catalog is invented. The server does not send it, and if it did, nobody would see it.
const INVENTED = { deadlines: { regular: "2031-07-19" }, application_deadline: "2031-07-19" };
beforeEach(() => {
  const universities = UNIVERSITIES_V2.map((university) => ({ ...university, ...INVENTED }));
  server.replies[UNIVERSITIES_URL] = { universities, total: universities.length };
  inCatalog(PROGRAMS_V2);
});

/** The comparison with these programs, opened as another address in the same tab. */
async function openComparison(language: Language, ...programs: ProgramV2[]) {
  await openResultsV2("full", fullResponseV2(), language);
  await reload("/compare", language);
  const { ui, slotButton, choose } = comparison(language);
  for (const [position, program] of programs.entries()) {
    await waitFor(() => slotButton(position, ui.addProgram));
    fireEvent.click(slotButton(position, ui.addProgram));
    await screen.findByRole("dialog");
    await waitFor(() => choose(program as unknown as Named));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  }
}
const card = (name: string) => screen.queryAllByRole("heading", { name }).find(onPage);
async function openUniversities(language: Language) {
  const copy = await openSite("/universities", language);
  await waitFor(() => expect(card(A.university_name)).toBeDefined());
  return copy;
}
/** The details of the university of program A. */
async function openDetails(language: Language) {
  const copy = await openUniversities(language);
  const position = UNIVERSITIES_V2.findIndex(({ id }) => id === A.university_id);
  const all = screen.getAllByRole("heading").filter((each) => UNIVERSITIES_V2.some(({ name }) => textOf(each) === name)).map(textOf);
  fireEvent.click(buttons(copy.universities.viewDetails)[all.indexOf(UNIVERSITIES_V2[position].name)]);
  await screen.findByRole("button", { name: copy.universities.closeDetails });
  return copy;
}
const OF_A = PROGRAMS_V2.filter(({ university_id }) => university_id === A.university_id);
const PLACES = [
  { place: "the full results", open: (language: Language) => openResultsV2("full", fullResponseV2(), language), programs: PROGRAMS_V2 },
  { place: "the comparison", open: (language: Language) => openComparison(language, A, B), programs: [A, B] },
  { place: "a university", open: openDetails, programs: OF_A },
];
const openResults = PLACES[0].open;

describe.each(LANGUAGES)("tracking a deadline in %s", (language) => {
  const text = TEXT[language].track;
  const dialog = () => screen.getByRole("dialog", { name: text.question });
  const inDialog = (name: string) => within(dialog()).getByRole("button", { name });
  const dateField = () => within(dialog()).getByLabelText<HTMLInputElement>(text.date);
  const type = (date: string) => fireEvent.change(dateField(), { target: { value: date } });
  const confirm = () => fireEvent.click(inDialog(text.confirm));
  const alert = () => textOf(within(dialog()).getByRole("alert"));
  const expectClosed = () => waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  async function ask(program: ProgramV2) {
    await waitFor(() => expect(button(language, program), nameOf(program)).toHaveLength(1));
    const [found] = button(language, program);
    found.focus();
    fireEvent.click(found);
    await screen.findByRole("dialog", { name: text.question });
  }

  it.each(PLACES)("asks first and adds a program on $place", async ({ open, programs }) => {
    signedIn();
    await open(language);
    for (const program of programs) await waitFor(() => expect(button(language, program), nameOf(program)).toHaveLength(1));
    expect(anyButton(language)).toHaveLength(programs.length);
    expect(links("/applications")).toEqual([]);
    const program = programs.at(-1)!;
    await ask(program);
    for (const each of [program.program_name, program.university_name, text.where, text.noDeadline]) expect(textOf(dialog())).toContain(each);
    expect(dateField()).toHaveValue("");
    await settle();
    expect([sent(APPLICATIONS), sent(DATES)]).toEqual([[], []]);

    confirm();
    await expectClosed();
    expect(bodies("POST", APPLICATIONS)).toEqual([{ program_id: program.program_id }]);
    expect(sent(DATES)).toEqual([]);
    expect(button(language, program)).toEqual([]);
    expect(anyButton(language)).toHaveLength(programs.length - 1);
    await waitFor(() => expect(links("/applications")).toHaveLength(1));
    const [link] = links("/applications");
    expect(link).toHaveAccessibleName(TEXT[language].title);
    await waitFor(() => expect(link).toHaveFocus());
    fireEvent.click(link);
    await expectPath("/applications");
    await pageHeading(language);
    await waitFor(() => expect(mentions(program.program_name)).not.toEqual([]));
  });

  it.each(PLACES)("adds the date that the student enters on $place", async ({ open, programs }) => {
    signedIn();
    await open(language);
    await ask(programs[0]);
    type("2030-03-01");
    confirm();
    await expectClosed();
    const [{ id }] = account.applications;
    expect(bodies("POST", DATES)).toEqual([
      { application_id: id, title: text.dateTitle, date: "2030-03-01", time: null, time_zone: null, note: null },
    ]);
    expect(server.sent.filter(({ method }) => method?.toUpperCase() === "POST").map(({ url }) => url).slice(-2)).toEqual([APPLICATIONS, DATES]);
    await waitFor(() => expect(links("/applications")).toHaveLength(1));
    fireEvent.click(links("/applications")[0]);
    await findItem(language, text.dateTitle);
    // What was typed is nowhere else.
    expect(String([...stored, ...visited, address()])).not.toContain("2030-03-01");
  });

  it.each(PLACES.flatMap(({ place, open, programs }) => (["cancel", "Escape", "close"] as const).map((way) => ({ place, open, programs, way }))))(
    "sends nothing after $way on $place, and focus is back", async ({ open, programs, way }) => {
      signedIn();
      await open(language);
      await ask(programs[0]);
      type("2030-03-01");
      if (way === "Escape") fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" });
      else fireEvent.click(inDialog(text[way]));
      await expectClosed();
      await waitFor(() => expect(button(language, programs[0])[0]).toHaveFocus());
      await settle();
      expect([sent(APPLICATIONS), sent(DATES)]).toEqual([[], []]);
      // The details of the university stay open.
      if (open === openDetails) for (const { program_name } of OF_A) expect(mentions(program_name), program_name).not.toEqual([]);
    });

  it.each(["1999-12-31", "2101-01-01"])("refuses %s and sends nothing until it is right", async (wrong) => {
    signedIn();
    await openResults(language);
    await ask(A);
    type(wrong);
    confirm();
    await waitFor(() => expect(errorOf(dateField())).not.toBe(""));
    expect(dateField()).toHaveFocus();
    await settle();
    expect([sent(APPLICATIONS), sent(DATES)]).toEqual([[], []]);
    const right = wrong < "2000" ? "2000-01-01" : "2100-12-31";
    type(right);
    confirm();
    await expectClosed();
    expect(bodies("POST", DATES)).toMatchObject([{ date: right }]);
    expect(sent(APPLICATIONS)).toHaveLength(1);
  });

  it("sends each request once for a double click", async () => {
    signedIn();
    await openResults(language);
    await ask(A);
    type("2030-03-01");
    const releases = [hold(`POST ${APPLICATIONS}`), hold(`POST ${DATES}`)];
    const found = inDialog(text.confirm);
    const twice = async (counts: number[]) => {
      fireEvent.click(found);
      fireEvent.click(found);
      await settle();
      expect([sent(APPLICATIONS).length, sent(DATES).length]).toEqual(counts);
    };
    await twice([1, 0]);
    await releases[0]();
    await twice([1, 1]);
    await releases[1]();
    await expectClosed();
    expect([sent(APPLICATIONS).length, sent(DATES).length]).toEqual([1, 1]);
  });

  it.each([{ status: 500 }, {}, { status: 403 }, { status: 409 }])("stays open with the reason if the program fails (%o)", async (failure) => {
    signedIn();
    await openResults(language);
    await ask(A);
    type("2030-03-01");
    server.failures[`POST ${APPLICATIONS}`] = failure;
    confirm();
    await waitFor(() => expect(alert()).not.toBe(""));
    expect(alert()).not.toContain("Synthetic detail");
    expect(alert()).not.toBe(text.dateFailed);
    expect(dateField()).toHaveValue("2030-03-01");
    expect(sent(DATES)).toEqual([]);
    delete server.failures[`POST ${APPLICATIONS}`];
    confirm();
    await expectClosed();
    expect([account.applications.length, account.dates.length]).toEqual([1, 1]);
  });

  it.each([{ status: 500 }, {}])("says so if only the date fails (%o), and trying again sends only the date", async (failure) => {
    signedIn();
    await openResults(language);
    await ask(A);
    type("2030-03-01");
    server.failures[`POST ${DATES}`] = failure;
    confirm();
    await waitFor(() => expect(alert()).toBe(text.dateFailed));
    expect(dateField()).toHaveValue("2030-03-01");
    delete server.failures[`POST ${DATES}`];
    confirm();
    await expectClosed();
    expect(sent(APPLICATIONS)).toHaveLength(1);
    expect(sent(DATES)).toHaveLength(2);
    expect(account.dates).toMatchObject([{ application_id: account.applications[0].id, date: "2030-03-01" }]);
    await waitFor(() => expect(links("/applications")[0]).toHaveFocus());
  });

  it("leads to the program that was added if the student gives up on the date", async () => {
    signedIn();
    await openResults(language);
    await ask(A);
    type("2030-03-01");
    server.failures[`POST ${DATES}`] = { status: 500 };
    confirm();
    await waitFor(() => expect(alert()).toBe(text.dateFailed));
    fireEvent.click(inDialog(text.cancel));
    await expectClosed();
    await waitFor(() => expect(links("/applications")[0]).toHaveFocus());
    expect(button(language, A)).toEqual([]);
  });

  it.each(PLACES)("has the link instead on $place for a program that is tracked already", async ({ open, programs }) => {
    signedIn();
    const [{ program_id, program_name, university_name }] = programs;
    addApplication({ program_id, program_name, university_name });
    await open(language);
    await waitFor(() => expect(links("/applications")).toHaveLength(1));
    expect(button(language, programs[0])).toEqual([]);
    expect(anyButton(language)).toHaveLength(programs.length - 1);
  });

  it.each(PLACES)("is not offered on $place without the package", async ({ open, programs }) => {
    // The same journey with the package shows the buttons, so their absence means something.
    signedIn();
    await open(language);
    await waitFor(() => expect(anyButton(language)).toHaveLength(programs.length));
    cleanup();
    sessionStorage.clear();
    server.account = null;
    signedIn({ canEdit: false });
    await open(language);
    await settle();
    expect(anyButton(language)).toEqual([]);
    for (const { program_name } of programs) expect(mentions(program_name), program_name).not.toEqual([]);
  });

  it.each(PLACES)("is not offered on $place to a signed-out student", async ({ open, programs }) => {
    signedIn();
    await open(language);
    await waitFor(() => expect(anyButton(language)).not.toEqual([]));
    act(() => signOut());
    await waitFor(() => expect(anyButton(language)).toEqual([]));
    expect(links("/applications")).toEqual([]);
    if (open === openDetails) for (const { program_name } of programs) expect(mentions(program_name), program_name).not.toEqual([]);
  });

  const WAYS_OUT = {
    cancel: () => fireEvent.click(inDialog(text.cancel)),
    Escape: () => fireEvent.keyDown(document.activeElement!, { key: "Escape", code: "Escape" }),
    close: () => fireEvent.click(inDialog(text.close)),
    "a click outside": () => {
      // What lies behind the dialog and covers the page.
      const outside = dialog().previousElementSibling ?? document.body;
      fireEvent.pointerDown(outside, { button: 0, pointerType: "mouse" });
      fireEvent.mouseDown(outside);
      fireEvent.click(outside);
    },
  };
  it.each(Object.keys(WAYS_OUT) as (keyof typeof WAYS_OUT)[])("stays open while it sends, whatever %s does, and closes with it after a failure", async (way) => {
    signedIn();
    await openResults(language);
    await ask(A);
    type("2030-03-01");
    const leave = async () => {
      WAYS_OUT[way]();
      await settle();
    };
    const expectSending = (counts: number[]) => {
      expect(dateField()).toHaveValue("2030-03-01");
      expect([sent(APPLICATIONS).length, sent(DATES).length]).toEqual(counts);
    };
    const releases = [hold(`POST ${APPLICATIONS}`), hold(`POST ${DATES}`)];
    confirm();
    await settle();
    await leave();
    expectSending([1, 0]);
    await releases[0]();
    await leave();
    expectSending([1, 1]);
    await releases[1]();
    await expectClosed();
    await waitFor(() => expect(links("/applications")[0]).toHaveFocus());
    expect([account.applications.length, account.dates.length]).toEqual([1, 1]);

    // Another program, which fails: now the student can leave.
    await ask(B);
    type("2030-03-01");
    server.failures[`POST ${APPLICATIONS}`] = { status: 500 };
    confirm();
    await waitFor(() => expect(alert()).not.toBe(""));
    await leave();
    await expectClosed();
    await waitFor(() => expect(button(language, B)[0]).toHaveFocus());
    expect(sent(DATES)).toHaveLength(1);
  });

  it("sends no date for a student who signs out in the meantime", async () => {
    signedIn();
    await openResults(language);
    await ask(A);
    type("2030-03-01");
    const release = hold(`POST ${APPLICATIONS}`);
    confirm();
    await waitFor(() => expect(sent(APPLICATIONS)).toHaveLength(1));
    act(() => signOut());
    await expectClosed();
    await release();
    await settle();
    expect(sent(DATES)).toEqual([]);
  });

  it("never shows the catalog's invented deadline", async () => {
    signedIn();
    await openDetails(language);
    expect(pageText()).not.toContain("2031");
    await ask(A);
    expect(textOf(document.body)).not.toMatch(/2031|19\.07|July|iulie/);
    expect(dateField()).toHaveValue("");
  });
});

describe.each(LANGUAGES)("the search for programs in %s", (language) => {
  const { matching } = TEXT[language].track;
  const shown = () => UNIVERSITIES_V2.map(({ name }) => name).filter((name) => card(name));
  const search = (copy: Awaited<ReturnType<typeof openSite>>, value: string) =>
    fireEvent.change(screen.getByRole("textbox", { name: copy.universities.searchLabel }), { target: { value } });

  it.each([true, false])("finds them for everyone, ignoring case, signed in: %s", async (isSignedIn) => {
    if (isSignedIn) signedIn({ canEdit: false });
    const copy = await openUniversities(language);
    expect(shown()).toHaveLength(UNIVERSITIES_V2.length);
    expect(pageText()).not.toContain(matching);
    for (const typed of [B.program_name.toUpperCase(), B.program_name.toLowerCase()]) {
      search(copy, typed);
      const found = UNIVERSITIES_V2.filter(({ programs }) => programs.some(({ name }) => name.toLowerCase().includes(typed.toLowerCase())));
      expect(found.length).toBeLessThan(UNIVERSITIES_V2.length);
      expect(shown()).toEqual(found.map(({ name }) => name));
      expect(pageText().split(matching)).toHaveLength(found.length + 1);
      expect(mentions(B.program_name)).not.toEqual([]);
    }
    // The name of a university still finds it, and "nothing" is nothing.
    search(copy, "Elsewhere");
    expect(shown()).toEqual(["Example Academy Elsewhere"]);
    expect(pageText()).not.toContain(matching);
    search(copy, "zzzz");
    expect(shown()).toEqual([]);
    search(copy, "");
    expect(shown()).toHaveLength(UNIVERSITIES_V2.length);
    expect(pageText()).not.toContain(matching);
  });

  it("names only the matching programs, and the details list all", async () => {
    const copy = await openUniversities(language);
    search(copy, A.program_name);
    const others = OF_A.filter(({ program_name }) => !program_name.toLowerCase().includes(A.program_name.toLowerCase()));
    expect(mentions(A.program_name)).not.toEqual([]);
    for (const { program_name } of others) expect(mentions(program_name), program_name).toEqual([]);
    fireEvent.click(buttons(copy.universities.viewDetails)[shown().indexOf(A.university_name)]);
    for (const { program_name } of OF_A) await waitFor(() => expect(mentions(program_name), program_name).not.toEqual([]));
  });
});
