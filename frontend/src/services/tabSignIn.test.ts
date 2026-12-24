/**
 * Every request is sent as the student of its own tab (docs/contracts.md, "Whose sign-in a tab
 * uses"). Loading the modules is opening a tab; another tab only changes localStorage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InternalAxiosRequestConfig } from "axios";
import { PackageTier } from "@/lib/packages";
import { accessToken, hearFromOtherTab, jwt } from "@/test/tokens";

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

describe("once a tab has noticed that nothing is stored", () => {
  const signOutElsewhere: Record<string, (tab: Tab) => Promise<void>> = {
    "at a request": async (tab) => {
      localStorage.clear();
      for (const header of await headersOf("getUserQuizAttempts", tab)) expect(header).toBeNull();
    },
    "from the storage event": async () => {
      localStorage.clear();
      hearFromOtherTab(null);
    },
    "from the event for clearing everything": async () => {
      localStorage.clear();
      hearFromOtherTab(null, null);
    },
  };
  /** Someone signs in in another tab, which this tab may hear about. */
  const signInElsewhere = (token: string, isHeard: boolean) => {
    store(token);
    if (isHeard) hearFromOtherTab(token);
  };
  const cases = Object.keys(signOutElsewhere).flatMap((how) => [true, false].map((isHeard) => ({ how, isHeard })));

  it.each(cases)("$how, it never sends its old token again (next sign-in heard: $isHeard)", async ({ how, isHeard }) => {
    store(A);
    const tab = await openTab();
    await signOutElsewhere[how](tab);
    for (const other of [B, "synthetic-token", accessToken(3)]) {
      signInElsewhere(other, isHeard);
      for (const name of ["getUserQuizAttempts", "saveQuizAttempt", "getPackageInfo", "getCurrentUser"]) {
        for (const header of await headersOf(name, tab)) expect(header, `${name}, ${other}`).toBeNull();
      }
    }
    expect(tab.authService.isAuthenticated()).toBe(false);
  });

  it.each(cases)("$how, a newer token of the same student is used (heard: $isHeard)", async ({ how, isHeard }) => {
    store(A);
    const tab = await openTab();
    await signOutElsewhere[how](tab);
    signInElsewhere(B, isHeard);
    for (const header of await headersOf("getUserQuizAttempts", tab)) expect(header).toBeNull();
    signInElsewhere(A_NEWER, isHeard);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A_NEWER}`]);
    // It is signed in again, so someone else's token does not end that.
    signInElsewhere(B, isHeard);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A_NEWER}`]);
  });

  it("counts the sign-out also if someone else's token is stored by the time the event arrives", async () => {
    store(A);
    const tab = await openTab();
    store(B);
    hearFromOtherTab(null);
    hearFromOtherTab(B);
    for (const header of await headersOf("getUserQuizAttempts", tab)) expect(header).toBeNull();
  });

  it("signing in in the tab ends it", async () => {
    store(A);
    const tab = await openTab();
    localStorage.clear();
    hearFromOtherTab(null);
    store(B);
    answer = signInReply(A);
    await tab.authService.login({ username: "synthetic", password: "synthetic1" });
    store(B);
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A}`]);
  });

  it("a reload ends it, as the student who is stored then", async () => {
    store(A);
    await openTab();
    localStorage.clear();
    hearFromOtherTab(null);
    store(B);
    expect(await headersOf("getUserQuizAttempts", await openTab())).toEqual([`Bearer ${B}`]);
  });

  it("other changes do not sign the tab out", async () => {
    store(A);
    const tab = await openTab();
    store(B);
    hearFromOtherTab(B);
    hearFromOtherTab(null, "unihub.language");
    expect(await headersOf("getUserQuizAttempts", tab)).toEqual([`Bearer ${A}`]);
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

  it.each([
    { meanwhile: "nobody signed in", now: null },
    { meanwhile: "someone else signed in", now: B },
    { meanwhile: "the same student signed in again", now: A_NEWER },
  ])("a refused sign-in is removed only if it is still stored ($meanwhile elsewhere)", async ({ now }) => {
    store(A);
    const tab = await openTab();
    answer = () => {
      if (now) store(now);
      return Response.json({ detail: "Synthetic" }, { status: 401 });
    };
    await tab.authService.getCurrentUser();
    expect(sent[0]).toBe(`Bearer ${A}`);
    expect(stored()).toEqual(now ? [now, `refresh of ${now}`] : [null, null]);
    // What the tab itself does with a newer sign-in of its student is not fixed here.
    if (now !== A_NEWER) expect(tab.authService.isAuthenticated()).toBe(false);
  });

  it.each([
    { failure: "the connection fails", fail: () => Promise.reject(new TypeError("Failed to fetch")) },
    { failure: "the page is left before the answer", fail: () => Promise.reject(new DOMException("Synthetic", "AbortError")) },
    { failure: "the server fails with 500", fail: () => Response.json({ detail: "Synthetic" }, { status: 500 }) },
    { failure: "the server is unavailable with 503", fail: () => Response.json({ detail: "Synthetic" }, { status: 503 }) },
  ])("a sign-in that could not be checked stays stored for a reload ($failure)", async ({ fail }) => {
    store(A);
    const tab = await openTab();
    answer = fail;
    expect(await tab.authService.getCurrentUser()).toBeNull();
    expect(sent).toEqual([`Bearer ${A}`]);
    // Until the reload the tab counts as signed out.
    expect(tab.authService.isAuthenticated()).toBe(false);
    for (const header of await headersOf("getUserQuizAttempts", tab)) expect(header).toBeNull();
    expect(stored()).toEqual([A, `refresh of ${A}`]);

    answer = () => Response.json({ id: 1 });
    const reloaded = await openTab();
    expect(await reloaded.authService.getCurrentUser()).toEqual({ id: 1 });
    expect(reloaded.authService.isAuthenticated()).toBe(true);
  });

  it("a sign-in that the server refuses with 401 is gone, also after a reload", async () => {
    store(A);
    const tab = await openTab();
    answer = () => Response.json({ detail: "Synthetic" }, { status: 401 });
    expect(await tab.authService.getCurrentUser()).toBeNull();
    expect(stored()).toEqual([null, null]);
    expect((await openTab()).authService.isAuthenticated()).toBe(false);
  });
});
