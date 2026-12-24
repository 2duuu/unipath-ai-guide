/** Requests that are still running when someone else signs in. Contract: "Whose sign-in a tab uses" in docs/contracts.md */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import { LATEST, UI, USER, authenticate, click, comparison, expectPath, openResults, openSite, savedResults, server, signOut, visit } from "@/test/quizResults";
import { PROGRAMS, fullQuizResponse } from "@/test/comparisonFixtures";
import { accessToken } from "@/test/tokens";

const SECOND = { ...USER, id: 8, username: "second" };
const [FIRST_TOKEN, SECOND_TOKEN] = [accessToken(7), accessToken(8)];
const ui = UI.en;
const { openCompare } = comparison();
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
});
