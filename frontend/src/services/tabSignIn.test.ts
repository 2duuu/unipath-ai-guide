/**
 * Every request is sent as the student of its own tab (docs/contracts.md, "Whose sign-in a tab
 * uses"). Loading the modules is opening a tab; another tab only changes localStorage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InternalAxiosRequestConfig } from "axios";
import { PackageTier } from "@/lib/packages";
import { accessToken, jwt } from "@/test/tokens";

const A = accessToken(1);
const A_NEWER = accessToken(1, 2);
const B = accessToken(2);
const store = (access: string, refresh = `refresh of ${access}`) => {
  localStorage.setItem("access_token", access);
  localStorage.setItem("refresh_token", refresh);
};
const stored = () => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")];

/** The Authorization header of every request, whether sent with fetch or axios. */
let sent: (string | null)[];
/** Answers the next requests to the sign-in endpoints. */
let answer: (url: string) => Response | Promise<Response>;

beforeEach(() => {
  localStorage.clear();
  sent = [];
  answer = () => Response.json({});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(new URL(input instanceof Request ? input.url : String(input), "http://localhost"), init);
    sent.push(request.headers.get("Authorization"));
    return answer(request.url);
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});

async function openTab() {
  vi.resetModules();
  const [api, { authService }, packages, invoices, llm, exports, savedQuizzes] = await Promise.all([
    import("./api"), import("./auth"), import("./packages"), import("./invoices"), import("./llm"), import("./exports"),
    import("./savedQuizzes"),
  ]);
  api.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push((config.headers.get("Authorization") as string | undefined) ?? null);
    return { status: 200, data: {}, statusText: "", headers: {}, config };
  };
  return { api, authService, packages, invoices, llm, exports, savedQuizzes };
}
type Tab = Awaited<ReturnType<typeof openTab>>;

const REQUESTS: Record<string, (tab: Tab) => Promise<unknown>> = {
  submitInitialQuiz: ({ api }) => api.submitInitialQuiz({ answers: [] }),
  saveQuizAttempt: ({ api }) => api.saveQuizAttempt({} as Parameters<typeof api.saveQuizAttempt>[0]),
  getUserQuizResults: ({ api }) => api.getUserQuizResults(),
  getUserQuizAttempts: ({ api }) => api.getUserQuizAttempts(),
  saveLatestResults: ({ savedQuizzes }) => savedQuizzes.saveLatestResults("synthetic.snapshot"),
  loadLatestResults: ({ savedQuizzes }) => savedQuizzes.loadLatestResults(),
  deleteLatestResults: ({ savedQuizzes }) => savedQuizzes.deleteLatestResults(),
  deleteSavedQuiz: ({ savedQuizzes }) => savedQuizzes.deleteSavedQuiz("attempts", 1),
  requestComparisonExport: ({ exports }) => exports.requestComparisonExport({ format: "xlsx", snapshot: "synthetic.snapshot" }),
  getPackageInfo: ({ packages }) => packages.getPackageInfo(),
  claimPackage: ({ packages }) => packages.claimPackage(PackageTier.FREE),
  upgradePackage: ({ packages }) => packages.upgradePackage(PackageTier.FREE),
  downloadRecommendationsPDF: ({ packages }) => packages.downloadRecommendationsPDF(),
  getUserInvoices: ({ invoices }) => invoices.getUserInvoices(),
  explainResults: ({ llm }) => llm.explainResults(1),
  getCurrentUser: ({ authService }) => authService.getCurrentUser(),
};
/** The account requests that were sent for it; some calls refuse without a request when signed out. */
async function headersOf(name: string, tab: Tab) {
  sent = [];
  await REQUESTS[name](tab).catch(() => undefined);
  return sent;
}
const signInReply = (token: string) => () =>
  Response.json({ access_token: token, refresh_token: `refresh of ${token}`, token_type: "bearer", user: { id: 0 } });

describe.each(Object.keys(REQUESTS))("%s", (name) => {
  it("uses the tab's student after someone else signed in in another tab", async () => {
    store(A);
    const tab = await openTab();
    store(B);
    expect(await headersOf(name, tab)).toEqual([`Bearer ${A}`]);
  });

  it("uses a newer token of the same student", async () => {
    store(A);
    const tab = await openTab();
    store(A_NEWER);
    expect(await headersOf(name, tab)).toEqual([`Bearer ${A_NEWER}`]);
    // And that one from then on.
    store(B);
    expect(await headersOf(name, tab)).toEqual([`Bearer ${A_NEWER}`]);
  });

  it("sends no token in a tab that was opened signed out", async () => {
    const tab = await openTab();
    store(B);
    for (const header of await headersOf(name, tab)) expect(header).toBeNull();
  });

  it("sends no token when none is stored any more", async () => {
    store(A);
    const tab = await openTab();
    localStorage.clear();
    for (const header of await headersOf(name, tab)) expect(header).toBeNull();
  });
});

describe("a stored token that cannot be read", () => {
  it.each([
    ["no JWT", "synthetic-token"],
    ["not base64", "a.%%%.c"],
    ["not JSON", `a.${btoa("synthetic")}.c`],
    ["null", jwt(null)],
    ["a list", jwt([1])],
    ["no user_id", jwt({ type: "access" })],
    ["another type of user_id", jwt({ user_id: null })],
    ["only dots", ".."],
  ])("does not replace the tab's own: %s", async (_name, unreadable) => {
    store(A);
    const tab = await openTab();
    store(unreadable);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A}`]);
  });

  it.each([["synthetic-token", "other-token"], [jwt({}), jwt({ type: "access" })], ["synthetic-token", B]])(
    "is the tab's own if the tab was opened with it, and only that one (%#)", async (own, other) => {
      store(own);
      const tab = await openTab();
      expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${own}`]);
      store(other); // two unreadable tokens are not the same student
      expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${own}`]);
    });
});

describe.each(["login", "register"] as const)("after %s in the tab", (way) => {
  const signIn = ({ authService }: Tab, token: string) => {
    answer = signInReply(token);
    return authService[way]({ username: "synthetic", email: "synthetic@example.com", password: "synthetic1" });
  };

  it("the tab uses that student, also when someone else signs in elsewhere", async () => {
    const tab = await openTab();
    await signIn(tab, A);
    expect(stored()).toEqual([A, `refresh of ${A}`]);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A}`]);
    store(B);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A}`]);
  });

  it("a different student replaces the one before", async () => {
    store(A);
    const tab = await openTab();
    await signIn(tab, B);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${B}`]);
  });
});

describe("removing the stored tokens", () => {
  it("signing out removes the tab's own student's, also newer ones", async () => {
    for (const now of [A, A_NEWER]) {
      store(A);
      const { authService } = await openTab();
      store(now);
      authService.logout();
      expect(stored()).toEqual([null, null]);
      expect(authService.isAuthenticated()).toBe(false);
    }
  });

  it("signing out leaves someone else's, and does not use them", async () => {
    store(A);
    const tab = await openTab();
    store(B);
    tab.authService.logout();
    expect(stored()).toEqual([B, `refresh of ${B}`]);
    expect(tab.authService.isAuthenticated()).toBe(false);
    for (const header of await headersOf("getUserQuizAttempts", tab)) expect(header).toBeNull();
  });

  it.each([true, false])("an expired sign-in removes only the tab's own student's (someone else signed in meanwhile: %s)", async (other) => {
    store(A);
    const tab = await openTab();
    answer = () => {
      if (other) store(B);
      return Response.json({ detail: "Synthetic" }, { status: 401 });
    };
    expect(await tab.authService.getCurrentUser()).toBeNull();
    expect(sent).toEqual([`Bearer ${A}`]);
    expect(stored()).toEqual(other ? [B, `refresh of ${B}`] : [null, null]);
    expect(tab.authService.isAuthenticated()).toBe(false);
  });
});
