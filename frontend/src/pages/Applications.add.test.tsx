/**
 * "Add to my applications" on version 2's full results and on the comparison, and what is forgotten at sign-out
 * (docs/decisions/0021-applications-and-deadlines.md, "Page /applications" and "Privacy"). Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { PROGRAMS_V2, UNIVERSITIES_V2, fullResponseV2, type ProgramV2 } from "@/test/comparisonV2";
import { UNIVERSITIES_URL, authenticate, comparison, expectPath, openSite, reload, server, signOut } from "@/test/quizResults";
import { openResultsV2 } from "@/test/quizV2";
import {
  APPLICATIONS, DATES, TEXT, account, addApplication, addDate, announced, bodies, buttons, emptyAccount, field, fill, findItem, hold, inCatalog,
  links, mentions, openForm, openPage, pageHeading, pageText, signedIn, submitButton,
} from "@/test/applications";

const [A, B, C] = PROGRAMS_V2;
type Named = Parameters<ReturnType<typeof comparison>["named"]>[1];
const buttonName = (language: Language, { program_name, university_name }: ProgramV2) =>
  `${TEXT[language].addProgram}: ${program_name}, ${university_name}`;
const button = (language: Language, program: ProgramV2) => buttons(buttonName(language, program));
const anyButton = (language: Language) => buttons(new RegExp(`^${TEXT[language].addProgram}`));
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

beforeEach(() => {
  server.replies[UNIVERSITIES_URL] = { universities: UNIVERSITIES_V2, total: UNIVERSITIES_V2.length };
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
const PLACES = [
  { place: "the full results", open: (language: Language) => openResultsV2("full", fullResponseV2(), language), programs: PROGRAMS_V2 },
  { place: "the comparison", open: (language: Language) => openComparison(language, A, B), programs: [A, B] },
];

describe.each(LANGUAGES)("adding a program in %s", (language) => {
  it.each(PLACES)("works for every program on $place and leads to the page", async ({ open, programs }) => {
    signedIn();
    await open(language);
    for (const program of programs) {
      await waitFor(() => expect(button(language, program), buttonName(language, program)).toHaveLength(1));
    }
    expect(anyButton(language)).toHaveLength(programs.length);
    expect(links("/applications")).toEqual([]);
    fireEvent.click(button(language, B)[0]);
    await waitFor(() => expect(links("/applications")).toHaveLength(1));
    expect(bodies("POST", APPLICATIONS)).toEqual([{ program_id: B.program_id }]);
    expect(button(language, B)).toEqual([]);
    expect(button(language, A)).toHaveLength(1);
    fireEvent.click(links("/applications")[0]);
    await expectPath("/applications");
    await pageHeading(language);
    await waitFor(() => expect(mentions(B.program_name)).not.toEqual([]));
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
  });

  it.each(PLACES)("is not offered on $place to a signed-out student", async ({ open }) => {
    signedIn();
    await open(language);
    await waitFor(() => expect(anyButton(language)).not.toEqual([]));
    act(() => signOut());
    await waitFor(() => expect(anyButton(language)).toEqual([]));
    expect(links("/applications")).toEqual([]);
  });

  it("sends one request for a double click", async () => {
    signedIn();
    await openResultsV2("full", fullResponseV2(), language);
    await waitFor(() => expect(button(language, C)).toHaveLength(1));
    const release = hold(`POST ${APPLICATIONS}`);
    const [found] = button(language, C);
    fireEvent.click(found);
    fireEvent.click(found);
    await settle();
    expect(server.requests(APPLICATIONS, "POST")).toHaveLength(1);
    await release();
    await waitFor(() => expect(links("/applications")).toHaveLength(1));
    expect(server.requests(APPLICATIONS, "POST")).toHaveLength(1);
  });

  it.each([{ status: 500 }, {}])("says so when adding fails (%o), and it can be tried again", async (failure) => {
    signedIn();
    await openResultsV2("full", fullResponseV2(), language);
    await waitFor(() => expect(button(language, A)).toHaveLength(1));
    const before = announced();
    server.failures[`POST ${APPLICATIONS}`] = failure;
    fireEvent.click(button(language, A)[0]);
    await waitFor(() => expect(announced()).not.toBe(before));
    expect(links("/applications")).toEqual([]);
    expect(announced()).not.toContain("Synthetic detail");
    delete server.failures[`POST ${APPLICATIONS}`];
    fireEvent.click(button(language, A)[0]);
    await waitFor(() => expect(links("/applications")).toHaveLength(1));
  });
});

describe("signing out", () => {
  const OTHER = { id: 8, username: "another", email: "another@example.com", name: "Another", is_verified: false };
  const OWN = ["Synthetic Robotics", "Synthetic exam", "Private synthetic note", "Half typed title"];
  const expectForgotten = () => {
    for (const each of OWN) {
      expect(pageText(), each).not.toContain(each);
      expect([...document.querySelectorAll("input, textarea")].map((control) => (control as HTMLInputElement).value), each).not.toContain(each);
      expect(textOfChoices(), each).not.toContain(each);
    }
  };
  const textOfChoices = () => [...document.querySelectorAll("option")].map(({ textContent }) => textContent).join(" ");
  /** Another student signs in through the page, without a reload. */
  const signInAsOther = async (copy: Awaited<ReturnType<typeof openSite>>) => {
    server.replies["/api/auth/login"] = { access_token: "another-token", refresh_token: "another-refresh", token_type: "bearer", user: OTHER };
    fireEvent.click(await waitFor(() => {
      expect(links("/login")).not.toEqual([]);
      return links("/login")[0];
    }));
    await expectPath("/login");
    await authenticate(copy, "login");
    await expectPath("/applications");
    await pageHeading("en");
  };
  const fillAccount = () => {
    const { id } = addApplication({ program_name: OWN[0] });
    addDate(OWN[1], "2030-01-20", { application_id: id, note: OWN[2] });
  };

  it("forgets the entries and what was typed, also for the next student", async () => {
    signedIn();
    fillAccount();
    const copy = await openPage("en");
    await findItem("en", OWN[1]);
    await openForm("en", "date");
    fill("en", { title: OWN[3] });
    act(() => signOut());
    await waitFor(() => expect(links("/login")).not.toEqual([]));
    expectForgotten();

    emptyAccount();
    addDate("Visit of another", "2030-02-20");
    const release = hold(`GET ${APPLICATIONS}`);
    await signInAsOther(copy);
    expectForgotten(); // while the new entries load
    await release();
    await findItem("en", "Visit of another");
    expectForgotten();
    await openForm("en", "date");
    expect(field("en", "title")).toHaveValue("");
    expectForgotten();
  });

  it("ignores entries that arrive after it, also when another student has signed in", async () => {
    signedIn();
    fillAccount();
    const release = hold(`GET ${APPLICATIONS}`);
    const copy = await openPage("en");
    await waitFor(() => expect(server.requests(APPLICATIONS, "GET")).toHaveLength(1));
    act(() => signOut());
    emptyAccount();
    addDate("Visit of another", "2030-02-20");
    await signInAsOther(copy);
    await findItem("en", "Visit of another");
    await release();
    await settle();
    expectForgotten();
    expect(mentions("Visit of another")).not.toEqual([]);
  });

  it("ignores the answer to a new date that arrives after it", async () => {
    signedIn();
    const copy = await openPage("en");
    await openForm("en", "date");
    fill("en", { title: OWN[1], date: "2030-01-20", note: OWN[2] });
    const release = hold(`POST ${DATES}`);
    fireEvent.click(submitButton("en", "date"));
    await waitFor(() => expect(server.requests(DATES, "POST")).toHaveLength(1));
    act(() => signOut());
    await waitFor(() => expect(links("/login")).not.toEqual([]));
    emptyAccount();
    addDate("Visit of another", "2030-02-20");
    await signInAsOther(copy);
    await findItem("en", "Visit of another");
    await release();
    await settle();
    expectForgotten();
    expect(account.dates.map(({ title }) => title)).toEqual(["Visit of another"]);
  });
});
