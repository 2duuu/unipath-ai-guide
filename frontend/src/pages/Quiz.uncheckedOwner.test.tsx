/**
 * Results that wait in the tab while the sign-in cannot be checked are never for anyone else.
 * Contract: "Whose sign-in a tab uses" in docs/contracts.md
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import {
  LATEST, TAB_KEY, UI, USER, authenticate, click, comparison, expectPath, finishQuickQuiz, openResults, reload, savedResults, server, signOut, textOf, visit,
} from "@/test/quizResults";
import { PROGRAMS, SHOWN, fullQuizResponse } from "@/test/comparisonFixtures";
import { accessToken } from "@/test/tokens";

const SECOND = { ...USER, id: 8, username: "second" };
const [FIRST_TOKEN, SECOND_TOKEN] = [accessToken(USER.id), accessToken(SECOND.id)];
const OTHERS = [{ ...PROGRAMS[5], rank: 1 }];
const ui = UI.en;
const { panel } = comparison();
const inTab = () => JSON.parse(sessionStorage.getItem(TAB_KEY) ?? "null");
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 40)));
const siteCopy = async () => (await import("@/i18n")).getCopy();
/** Everything that was saved, and as whom. */
const savedAs = () => server.requests(LATEST, "PUT").map((request) => request.headers.get("Authorization"));

/** The first student's results are only in the tab, and the site cannot check the sign-in. */
async function openUnchecked(token = FIRST_TOKEN) {
  localStorage.setItem("access_token", FIRST_TOKEN);
  server.failures[`PUT ${LATEST}`] = { status: 500 };
  await openResults();
  await waitFor(() => expect(savedAs()).toHaveLength(1));
  await settle();
  localStorage.setItem("access_token", token);
  server.failures = { "/api/auth/me": { status: 500 } };
  await reload("/compare");
  await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
  expect(inTab()).toMatchObject({ account: USER.id, savedAt: null });
  server.failures = {};
  server.sent = [];
}

async function signIn(token: string, user: typeof USER) {
  server.replies["/api/auth/login"] = { access_token: token, refresh_token: "r", token_type: "bearer", user };
  server.replies["/api/auth/me"] = user;
  await visit("/login");
  await authenticate(await siteCopy(), "login");
  await waitFor(() => expect(window.location.pathname).not.toBe("/login"));
  await settle();
}

async function expectNothingOfTheFirst() {
  await visit("/compare");
  await settle();
  for (const { program_name } of SHOWN) expect(textOf(document.body)).not.toContain(program_name);
  expect(savedAs()).toEqual([]);
}

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});


describe("the same student", () => {
  it.each([{ account: "nothing", before: null }, { account: "older results", before: OTHERS }])("signs in in the tab whose sign-in could not be checked ($account in the account): unsaved results are saved", async ({ before }) => {
    await openUnchecked();
    server.account = before && savedResults(fullQuizResponse(before, 1, "older"));
    await signIn(FIRST_TOKEN, USER);
    await visit("/compare");
    await waitFor(() => expect(server.account?.comparison.programs).toEqual(SHOWN));
    expect(inTab()).toMatchObject({ account: USER.id });
  });
});
