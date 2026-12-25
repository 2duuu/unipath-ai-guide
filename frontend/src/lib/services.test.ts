/** The one list of services (docs/decisions/0026-one-list-of-services.md). The backend checks it against the access rules. */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ROUTES } from "@/lib/routes";
import { SERVICES } from "@/test/services";

const FILE = path.resolve(__dirname, "services.json");

describe("services.json", () => {
  it("has the records of the contract, in its order", () => {
    expect(existsSync(FILE), "src/lib/services.json exists").toBe(true);
    const services: { path: string | null }[] = JSON.parse(readFileSync(FILE, "utf8"));
    expect(services).toEqual(SERVICES);
    // Every page in it is a page of the site.
    expect(Object.values(ROUTES)).toEqual(expect.arrayContaining(services.map((each) => each.path).filter(Boolean)));
  });
});
