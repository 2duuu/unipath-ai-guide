/** Results that are not saved yet, when the sign-in cannot be checked. Contract: "Whose sign-in a tab uses". */
import { beforeEach, expect, it, vi } from "vitest";
import { act, waitFor } from "@testing-library/react";
import { LATEST, TAB_KEY, UI, comparison, openResults, reload, server } from "@/test/quizResults";
import { SHOWN } from "@/test/comparisonFixtures";

const ui = UI.en;
const { panel, slotButton } = comparison();

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

async function openWithUnsavedResults(status: number) {
  localStorage.setItem("access_token", "own-token");
  server.failures[`PUT ${LATEST}`] = { status: 500 };
  await openResults();
  await waitFor(() => expect(server.requests(LATEST, "PUT")).toHaveLength(1));
  server.failures = { "/api/auth/me": { status } };
  await reload("/compare");
  await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz)); // not shown to someone unknown
}

it("keeps them for the next reload after an error that is not a refusal", async () => {
  await openWithUnsavedResults(500);
  server.failures = {};
  await reload("/compare");
  await waitFor(() => slotButton(0, ui.addProgram));
  await waitFor(() => expect(server.account?.comparison.programs).toEqual(SHOWN));
});

it("drops them when the server refuses the sign-in", async () => {
  await openWithUnsavedResults(401);
  expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
  expect(localStorage.getItem("access_token")).toBeNull();
});

it("does not write back results that were removed from the tab while the sign-in was being checked", async () => {
  localStorage.setItem("access_token", "own-token");
  await openResults();
  await waitFor(() => expect(sessionStorage.getItem(TAB_KEY)).not.toBeNull());
  let answer!: () => void;
  server.replies["/api/auth/me"] = new Promise((_, reject) => (answer = () => reject(new TypeError("Failed to fetch"))));
  await reload("/compare");
  sessionStorage.clear();
  await act(async () => answer());
  await waitFor(() => expect(panel()).toHaveTextContent(ui.takeQuiz));
  expect(sessionStorage.getItem(TAB_KEY)).toBeNull();
});
