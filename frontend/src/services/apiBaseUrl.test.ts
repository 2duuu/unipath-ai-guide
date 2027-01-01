/**
 * The package, invoice and university clients follow the same rule as api.ts: VITE_API_BASE_URL when
 * it is set, otherwise relative URLs that the proxy handles (API-BASE-1).
 *
 * The variable is stubbed in every case, so a developer's local .env has no effect.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PackageTier } from "@/lib/packages";

const ORIGIN = "https://api.example.test";

async function loadClients() {
  vi.resetModules();
  const [packages, invoices, universities] = await Promise.all([import("./packages"), import("./invoices"), import("./universities")]);
  return { ...packages, ...invoices, ...universities };
}

type Clients = Awaited<ReturnType<typeof loadClients>>;

const REQUESTS: [name: string, path: string, call: (clients: Clients) => Promise<unknown>][] = [
  ["getPackageInfo", "/api/user/package-info", (c) => c.getPackageInfo()],
  ["claimPackage", "/api/user/claim-package", (c) => c.claimPackage(PackageTier.FREE)],
  ["upgradePackage", "/api/user/upgrade-package", (c) => c.upgradePackage(PackageTier.FREE)],
  ["downloadRecommendationsPDF", "/api/download/recommendations-pdf", (c) => c.downloadRecommendationsPDF()],
  ["getUserInvoices", "/api/user/invoices", (c) => c.getUserInvoices()],
  ["getUniversities", "/api/universities", (c) => c.getUniversities()],
];

/** The URLs a call requests when the site was built with this VITE_API_BASE_URL. */
async function requestedUrls(baseUrl: string | undefined, call: (clients: Clients) => Promise<unknown>) {
  vi.stubEnv("VITE_API_BASE_URL", baseUrl);
  const fetchMock = vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
  await call(await loadClients());
  return fetchMock.mock.calls.map(([url]) => String(url));
}

beforeEach(() => {
  localStorage.setItem("access_token", "synthetic-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  localStorage.clear();
});

it.each(REQUESTS)("%s requests the relative URL %s when the variable is unset", async (_name, path, call) => {
  expect(await requestedUrls(undefined, call)).toEqual([path]);
});

it.each(REQUESTS)("%s requests the relative URL %s when the variable is empty", async (_name, path, call) => {
  expect(await requestedUrls("", call)).toEqual([path]);
});

// Regression guard, except for the universities (0038): passed before API-BASE-1.
it.each(REQUESTS)("%s requests %s on the configured origin", async (_name, path, call) => {
  expect(await requestedUrls(ORIGIN, call)).toEqual([ORIGIN + path]);
});
