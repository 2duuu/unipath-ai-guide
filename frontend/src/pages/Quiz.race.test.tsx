/** Requests that are still running when someone else signs in. Contract: "Whose sign-in a tab uses" in docs/contracts.md */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { LATEST, SUBMIT, TAB_KEY, UI, USER, authenticate, click, comparison, expectPath, finishFullQuiz, finishQuickQuiz, openResults, openSite, savedResults, server, signOut, visit } from "@/test/quizResults";
import { PROGRAMS, fullQuizResponse } from "@/test/comparisonFixtures";
import { accessToken } from "@/test/tokens";

const SECOND = { ...USER, id: 8, username: "second" };
const [FIRST_TOKEN, FIRST_AGAIN, SECOND_TOKEN] = [accessToken(7), accessToken(7, 2), accessToken(8)];
const ui = UI.en;
const { openCompare, panel } = comparison();
const [SAVED] = ui.savedOn.split(" {date}");
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));

async function secondSignsIn() {
  server.replies["/api/auth/login"] = { access_token: SECOND_TOKEN, refresh_token: "r", token_type: "bearer", user: SECOND };
  await visit("/login");
  await authenticate((await import("@/i18n")).getCopy(), "login");
  await expectPath("/");
}

beforeEach(() => {
  localStorage.setItem("access_token", FIRST_TOKEN);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("a request is still running when the next student signs in", () => {
  it.each(["Delete these results", "Start over"])('"%s" of the student before never deletes the next one\'s results', async (action) => {
    const answer = server.replies[`PUT ${LATEST}`] as () => unknown;
    let answerSave!: () => void;
    server.replies[`PUT ${LATEST}`] = () => new Promise((resolve) => { answerSave = () => resolve(answer()); });
    await openResults();
    await waitFor(() => expect(answerSave).toBeDefined());
    if (action === "Start over") click(ui.reset);
    else {
      await openCompare();
      click(ui.delete);
    }
    act(() => signOut());
    server.account = savedResults(fullQuizResponse([{ ...PROGRAMS[5], rank: 1 }], 1, "second"));
    await secondSignsIn();

    await act(async () => answerSave());
    await settle();
    expect(server.requests(LATEST, "DELETE").map((request) => request.headers.get("Authorization"))).not.toContain(`Bearer ${SECOND_TOKEN}`);
  });

  it.each([200, 401])("a late answer (%s) about the student before does not replace the one who signed in", async (status) => {
    let answerMe!: () => void;
    const late = new Promise<void>((resolve) => { answerMe = resolve; });
    const others = window.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (!String(url).endsWith("/auth/me")) return others(url, init);
      await late;
      return Response.json(status === 200 ? USER : {}, { status });
    });
    await openSite("/");
    await secondSignsIn();
    await act(async () => answerMe());
    await settle();
    expect(screen.getAllByText("second").length).toBeGreaterThan(0);
    expect(screen.queryByText(USER.username)).toBeNull();
  });

  /** The server handles the request at once or when `answer` is called, which also gives the answer. */
  function hold(method: string, { handled }: { handled: "at once" | "on answer" }) {
    const key = `${method} ${LATEST}`;
    const handle = server.replies[key] as () => unknown;
    let answer: (() => void) | undefined;
    server.replies[key] = () => new Promise((resolve) => {
      const early = handled === "at once" ? handle() : undefined;
      answer = () => resolve(early ?? handle());
      server.replies[key] = handle; // only the first request is held
    });
    return async () => {
      await waitFor(() => expect(answer).toBeDefined());
      await act(async () => answer!());
      await settle();
    };
  }

  async function firstSignsInAgain() {
    server.replies["/api/auth/login"] = { access_token: FIRST_AGAIN, refresh_token: "r", token_type: "bearer", user: USER };
    await visit("/login");
    await authenticate((await import("@/i18n")).getCopy(), "login");
    await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
  }

  const sentTo = (method: string) => server.requests(LATEST, method).map((request) => request.headers.get("Authorization"));
  const programsInAccount = () => server.account?.comparison.programs.map((program) => program.program_id) ?? null;

  it.each(["after signing out", "without signing out"])("a deletion under way is also shown to the same student who signs in again %s", async (how) => {
    await openResults();
    await openCompare();
    await waitFor(() => expect(panel()).toHaveTextContent(SAVED));
    const answerDeletion = hold("DELETE", { handled: "on answer" });
    click(ui.delete);
    await waitFor(() => expect(sentTo("DELETE")).toHaveLength(1));
    if (how === "after signing out") act(() => signOut());
    await firstSignsInAgain();
    await visit("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(SAVED));

    await answerDeletion();
    expect(programsInAccount()).toBeNull();
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    expect(panel()).not.toHaveTextContent(SAVED);
    expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
  });

  it("a confirmed deletion that waited is sent when the same student has signed in again", async () => {
    const answerSave = hold("PUT", { handled: "at once" });
    await openResults();
    await openCompare();
    click(ui.delete);
    act(() => signOut());
    await firstSignsInAgain();
    expect(sentTo("DELETE")).toEqual([]);

    await answerSave();
    await waitFor(() => expect(sentTo("DELETE")).toEqual([`Bearer ${FIRST_AGAIN}`]));
    await visit("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
    expect(programsInAccount()).toBeNull();
  });

  it("a deletion that waited while someone else was signed in does not delete a later quiz", async () => {
    const answerSave = hold("PUT", { handled: "at once" });
    await openResults();
    await openCompare();
    click(ui.delete);
    act(() => signOut());
    await secondSignsIn();
    act(() => signOut());
    await firstSignsInAgain();
    server.replies[SUBMIT] = fullQuizResponse([{ ...PROGRAMS[6], rank: 1 }], 1, "later");
    await visit("/quiz");
    await screen.findByText("Synthetic quick?");
    const { quiz } = (await import("@/i18n")).getCopy();
    await finishQuickQuiz(quiz);
    await finishFullQuiz(quiz);

    await answerSave();
    await waitFor(() => expect(sentTo("PUT")).toHaveLength(2));
    await settle();
    expect(sentTo("DELETE")).not.toContain(`Bearer ${SECOND_TOKEN}`);
    expect(programsInAccount()).toEqual([PROGRAMS[6].program_id]);
    await visit("/compare");
    await waitFor(() => expect(panel()).toHaveTextContent(SAVED));
  });
});
