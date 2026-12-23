/**
 * For any 5xx response the API clients report the translated generic error, never the
 * server's text; 4xx messages are unchanged (docs/decisions/0009-login-limits-and-errors.md).
 *
 * Both fetch and axios are faked, so the tests do not depend on which one a client uses.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { PackageTier } from "@/lib/packages";

const SERVER_TEXT = "synthetic internals: SELECT secret";
const TOKEN = "synthetic.profile.token";
const GENERIC = {
  en: "Something went wrong. Please try again.",
  ro: "Ceva nu a mers bine. Te rugăm să încerci din nou.",
};

async function loadClients(language: string) {
  localStorage.setItem("unihub.language", language);
  vi.resetModules();
  (await import("@/i18n")).initLanguage();
  const [api, { authService }, packages, invoices] = await Promise.all([
    import("./api"), import("./auth"), import("./packages"), import("./invoices"),
  ]);
  return { api, authService, packages, invoices };
}

type Clients = Awaited<ReturnType<typeof loadClients>>;
type Body<T extends (...args: never[]) => unknown> = Parameters<T>[0];

const CALLS: Record<string, (clients: Clients) => Promise<unknown>> = {
  checkHealth: ({ api }) => api.checkHealth(),
  getInitialQuestions: ({ api }) => api.getInitialQuestions(),
  submitInitialQuiz: ({ api }) => api.submitInitialQuiz({ answers: [] }),
  getExtendedQuestions: ({ api }) => api.getExtendedQuestions(TOKEN),
  submitExtendedQuiz: ({ api }) => api.submitExtendedQuiz({ answers: [] }, TOKEN),
  submitFeedback: ({ api }) => api.submitFeedback({ rating: 5, helpful: true, comments: "" }, TOKEN),
  getUserQuizResults: ({ api }) => api.getUserQuizResults(),
  getUserQuizAttempts: ({ api }) => api.getUserQuizAttempts(),
  saveQuizAttempt: ({ api }) => api.saveQuizAttempt({} as Body<typeof api.saveQuizAttempt>),
  getStats: ({ api }) => api.getStats(),
  login: ({ authService }) => authService.login({ username: "synthetic", password: "synthetic" }),
  register: ({ authService }) =>
    authService.register({ username: "synthetic", email: "synthetic@example.com", password: "synthetic1" }),
  getPackageInfo: ({ packages }) => packages.getPackageInfo(),
  claimPackage: ({ packages }) => packages.claimPackage(PackageTier.FREE),
  upgradePackage: ({ packages }) => packages.upgradePackage(PackageTier.FREE),
  downloadRecommendationsPDF: ({ packages }) => packages.downloadRecommendationsPDF(),
  getUserInvoices: ({ invoices }) => invoices.getUserInvoices(),
};

/** The error a client reports when the server replies with this status and body. */
async function errorFrom(name: string, language: string, status: number, body: string): Promise<Error> {
  vi.stubGlobal("fetch", async () => new Response(body, { status }));
  const clients = await loadClients(language);
  clients.api.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    let data: unknown = body;
    try {
      data = JSON.parse(body);
    } catch {
      // Not JSON: axios reports the text itself.
    }
    const response = { status, data, statusText: "", headers: {}, config };
    throw new AxiosError(`Request failed with status code ${status}`, undefined, config, null, response);
  };
  const error = await CALLS[name](clients).then(() => null, (reason: unknown) => reason);
  expect(error).toBeInstanceOf(Error);
  return error as Error;
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("access_token", "synthetic-token");
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe.each(Object.keys(CALLS))("%s", (name) => {
  it.each(["en", "ro"] as const)("reports the generic error for a 500 (%s)", async (language) => {
    const error = await errorFrom(name, language, 500, JSON.stringify({ detail: SERVER_TEXT }));
    expect(error.message).toBe(GENERIC[language]);
  });

  it("does so when a proxy answers with a page instead of JSON", async () => {
    const error = await errorFrom(name, "ro", 502, `<html>${SERVER_TEXT}</html>`);
    expect(error.message).toBe(GENERIC.ro);
  });
});

it.each(Object.keys(CALLS).filter((name) => name !== "getUserInvoices"))(
  "%s still reports the server's text for a 4xx",
  async (name) => {
    const error = await errorFrom(name, "en", 400, JSON.stringify({ detail: "Synthetic reason" }));
    expect(error.message).toBe("Synthetic reason");
  },
);

it("quiz errors keep their status, which the quiz page uses", async () => {
  const error = await errorFrom("submitExtendedQuiz", "en", 503, JSON.stringify({ detail: SERVER_TEXT }));
  expect(error).toMatchObject({ name: "ApiError", status: 503, message: GENERIC.en });
});
