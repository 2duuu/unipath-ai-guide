/** The message about the server is on every page (docs/decisions/0038-hosting-on-free-plans.md). Its behavior: ServerStatus.test.tsx. */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { ROUTES } from "@/lib/routes";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { openSite, server, visit } from "@/test/quizResults";

const ORIGIN = "https://api.example.test";
const HEALTH = "/api/health";
const checks = () => server.fetched.filter((url) => url.endsWith(HEALTH));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("the site asks once, also when the student goes to other pages", async () => {
  vi.stubEnv("VITE_API_BASE_URL", ORIGIN);
  server.replies[HEALTH] = { status: "ok" };
  await openSite(ROUTES.home);
  expect(checks()).toEqual([ORIGIN + HEALTH]);
  for (const path of [ROUTES.contact, ROUTES.login, "/a-page-that-is-not-there"]) await visit(path);
  expect(checks()).toEqual([ORIGIN + HEALTH]);
});

// Regression guard.
it("the site does not ask where the API has the same address as the website", async () => {
  vi.stubEnv("VITE_API_BASE_URL", "");
  await openSite(ROUTES.home);
  await visit(ROUTES.contact);
  expect(checks()).toEqual([]);
});

describe.each(LANGUAGES)("in %s", (language) => {
  it.each([ROUTES.home, ROUTES.quiz, ROUTES.universities, ROUTES.login, "/a-page-that-is-not-there"])("the message is on %s", async (path) => {
    vi.stubEnv("VITE_API_BASE_URL", ORIGIN);
    server.failures[HEALTH] = { status: 503 };
    const copy = await openSite(path, language) as unknown as { serverStatus?: { starting: string } };
    expect(copy.serverStatus, "the texts are missing").toBeDefined();
    await waitFor(() => expect(screen.getAllByRole("status").map((each) => each.textContent).join()).toContain(copy.serverStatus!.starting), { timeout: 4500 });
  }, 10_000);
});
