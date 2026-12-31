/**
 * End-to-end tests: the built site (vite preview) against the real API.
 *
 * Each API starts with an empty temporary database and copies a catalog into it, as on a first start. The journeys
 * never write to a local working database. The first API offers version 1 of the quiz. A
 * second one offers the default, version 2, with invented program data and the test universities of the cost calculator;
 * e2e/quiz-v2.spec.ts, e2e/costs.spec.ts and the account page in e2e/saved.spec.ts use it. Both have the invented test catalog,
 * backend/tests/data/test_catalog.db. A third one is as the website: its own catalog, backend/data/catalog.db, and no
 * invented values, for e2e/real-catalog.spec.ts (docs/decisions/0037). Start everything with:
 *   npm run test:e2e
 * No API asks the European Central Bank for exchange rates; e2e/costs.spec.ts has invented ones in the browser.
 * (needs the backend's Python dependencies: pip install -r backend/requirements.txt)
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, "../backend");
const databases = mkdtempSync(path.join(tmpdir(), "unihub-e2e-"));

const python = process.env.PYTHON ?? "python3";

const CATALOG_FILE = path.join(backendDir, "tests/data/test_catalog.db");

// The servers get this process's environment too. The other APIs must show what happens without these settings.
for (const name of ["QUIZ_VERSION", "CATALOG_FILE", "QUIZ_SAMPLE_DATA", "COST_SAMPLE_DATA"]) delete process.env[name];

/** The real API with its own empty database. */
const api = (port: number, env: Record<string, string>) => ({
  command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port ${port}`,
  cwd: backendDir,
  env: { DATABASE_URL: `sqlite:///${path.join(databases, `${port}.db`)}`, EXCHANGE_RATES_URL: "", ...env },
  url: `http://127.0.0.1:${port}/api/universities`,
  reuseExistingServer: false,
  timeout: 60_000,
});

export default defineConfig({
  testDir: "./e2e",
  // CI splits the journeys into parallel jobs (--shard); this lets it also split a file's journeys.
  // With one worker the journeys of one job still run one after the other.
  fullyParallel: true,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    trace: "off",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] } },
  ],
  webServer: [
    api(8084, { CATALOG_FILE, QUIZ_VERSION: "1" }),
    api(8085, { CATALOG_FILE, QUIZ_SAMPLE_DATA: "true", COST_SAMPLE_DATA: "true" }),
    api(8086, {}),
    {
      command: "npx vite build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
