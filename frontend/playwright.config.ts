/**
 * End-to-end tests: the built site (vite preview) against the real API.
 *
 * The API starts with an empty temporary database and copies the catalog from
 * backend/data/catalog.db into it, as on a first start. The journeys never
 * write to a local working database. Start everything with:
 *   npm run test:e2e
 * (needs the backend's Python dependencies: pip install -r backend/requirements.txt)
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, devices } from "@playwright/test";

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, "../backend");
const database = path.join(mkdtempSync(path.join(tmpdir(), "unihub-e2e-")), "app.db");

const python = process.env.PYTHON ?? "python3";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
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
    {
      command: `${python} -m uvicorn app.main:app --host 127.0.0.1 --port 8084`,
      cwd: backendDir,
      env: { DATABASE_URL: `sqlite:///${database}` },
      url: "http://127.0.0.1:8084/api/universities",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: "npx vite build && npx vite preview --host 127.0.0.1 --port 4173 --strictPort",
      url: "http://127.0.0.1:4173",
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
