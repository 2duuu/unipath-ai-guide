/**
 * What `wrangler.jsonc` tells the host of the website (docs/decisions/0038-hosting-on-free-plans.md, "Files for the hosts").
 * The API's file: backend/tests/core/test_hosting_files.py.
 */
import { expect, it } from "vitest";
import fs from "fs";
import path from "path";
import ts from "typescript";

const FILE = path.resolve(__dirname, "../../wrangler.jsonc");

function settings() {
  expect(fs.existsSync(FILE), "frontend/wrangler.jsonc is missing").toBe(true);
  const { config, error } = ts.parseConfigFileTextToJson(FILE, fs.readFileSync(FILE, "utf8"));
  expect(error).toBeUndefined();
  return config;
}

it("the built website is served as static files, and every unknown path gives index.html", () => {
  const { assets, name, compatibility_date } = settings();
  expect(assets.directory).toMatch(/^\.\/dist\/?$/);
  expect(assets.not_found_handling).toBe("single-page-application");
  expect(name).toMatch(/^[a-z0-9-]+$/);
  expect(compatibility_date).toMatch(/^\d{4}-\d\d-\d\d$/);
});

it("there is no program of our own, no database and no setting, so nothing secret can be in the file", () => {
  expect(Object.keys(settings()).filter((key) => !["$schema", "name", "compatibility_date", "assets", "workers_dev", "preview_urls", "observability", "previews"].includes(key))).toEqual([]);
  // Cloudflare needs it for the builds of pull requests. It can hold settings, so it stays empty.
  expect(settings().previews).toEqual({});
});
