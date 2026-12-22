/**
 * English-language acceptance checks.
 *
 * English is the default website language, with translation strings
 * centralized, the document language set to English and English locale
 * formatting. Romanian is an optional interface language whose copy lives
 * only in src/i18n/ro.ts (decision: docs/decisions/0001-configurable-language.md).
 * These tests scan every other source file for Romanian interface copy, so
 * a string added outside the dictionaries is caught.
 *
 * Official institution names are proper nouns and come from the API, not
 * from source files, so no allowlist for them is needed here.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

const SRC = path.resolve(__dirname, "..");
const FRONTEND = path.resolve(SRC, "..");

// Romanian-specific letters (comma-below and cedilla variants).
const ROMANIAN_LETTERS = /[ăâîșțşţĂÂÎȘȚŞŢ]/;

// Common Romanian interface words that also appear without diacritics.
const ROMANIAN_WORDS = [
  "si", "pentru", "este", "sunt", "facultatea", "facultati", "universitati",
  "pachet", "pachetul", "pachete", "pachetele", "incearca", "inapoi", "acasa",
  "contacteaza", "programeaza", "descarca", "completeaza", "rezultate",
  "intrebari", "salut", "eroare", "gratuit", "anuleaza", "confirma", "alege",
  "vezi", "toate", "despre", "mesaj", "trimite", "sedinta", "rapid", "complet",
];
const ROMANIAN_WORD_RE = new RegExp(`\\b(${ROMANIAN_WORDS.join("|")})\\b`, "i");

// Romanian route slugs may only appear in the legacy-redirect table.
const ROMANIAN_SLUG_RE = /['"`]\/(pachete|facultati|cum-functioneaza|cont)(\/|['"`?])/;
const LEGACY_ROUTES_FILE = path.join("lib", "routes.ts");
// The Romanian dictionary is the one file meant to contain Romanian copy.
const ROMANIAN_DICTIONARY = path.join(SRC, "i18n", "ro.ts");

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // shadcn primitives are third-party English code.
      if (full === path.join(SRC, "components", "ui")) continue;
      out.push(...listSourceFiles(full));
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) && full !== ROMANIAN_DICTIONARY) {
      out.push(full);
    }
  }
  return out;
}

/** Strip comments so the scan only sees shipped strings and code. */
function stripComments(code: string): string {
  return code.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

const files = listSourceFiles(SRC);

describe("English-only website copy", () => {
  it("finds source files to scan", () => {
    expect(files.length).toBeGreaterThan(20);
  });

  it("contains no Romanian-specific letters in source files", () => {
    const offenders = files.flatMap((file) =>
      stripComments(fs.readFileSync(file, "utf8"))
        .split("\n")
        .map((line, i) => ({ line, i }))
        .filter(({ line }) => ROMANIAN_LETTERS.test(line))
        .map(({ line, i }) => `${path.relative(SRC, file)}:${i + 1}: ${line.trim()}`),
    );
    expect(offenders).toEqual([]);
  });

  it("contains no common Romanian interface words in string literals", () => {
    const literal = /(["'`])((?:\\.|(?!\1).)*)\1|>([^<>{}]+)</g;
    const offenders: string[] = [];
    // The legacy-redirect table must contain the old Romanian slugs
    // (see the "legacy Romanian routes" test), so it is the one exemption.
    for (const file of files.filter((f) => path.relative(SRC, f) !== LEGACY_ROUTES_FILE)) {
      const code = stripComments(fs.readFileSync(file, "utf8"));
      for (const match of code.matchAll(literal)) {
        const text = match[2] ?? match[3] ?? "";
        if (ROMANIAN_WORD_RE.test(text)) offenders.push(`${path.relative(SRC, file)}: ${text.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("uses English route paths outside the legacy redirect table", () => {
    const offenders = files
      .filter((file) => path.relative(SRC, file) !== LEGACY_ROUTES_FILE)
      .filter((file) => ROMANIAN_SLUG_RE.test(stripComments(fs.readFileSync(file, "utf8"))))
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it("formats dates with an English locale outside the Romanian dictionary", () => {
    const offenders = files
      .filter((file) => /['"]ro-RO['"]/.test(fs.readFileSync(file, "utf8")))
      .map((file) => path.relative(SRC, file));
    expect(offenders).toEqual([]);
  });

  it("keeps translation strings centralized in src/i18n/en.ts", async () => {
    const enModule = "./en";
    const mod = await import(/* @vite-ignore */ enModule);
    expect(mod.en).toBeDefined();
    expect(Object.keys(mod.en).length).toBeGreaterThan(5);
  });
});

describe("index.html metadata", () => {
  const html = fs.readFileSync(path.join(FRONTEND, "index.html"), "utf8");

  it("declares English as the document language", () => {
    expect(html).toMatch(/<html[^>]*\blang="en"/);
  });

  it("has English title and descriptions", () => {
    expect(html).not.toMatch(ROMANIAN_LETTERS);
    const metaText = [...html.matchAll(/content="([^"]*)"|<title>([^<]*)<\/title>/g)]
      .map((m) => m[1] ?? m[2])
      .join(" ");
    expect(metaText).not.toMatch(ROMANIAN_WORD_RE);
  });
});

describe("legacy Romanian routes", () => {
  it("redirect to their English equivalents", async () => {
    const routesModule = "../lib/routes";
    const { ROUTES, LEGACY_REDIRECTS } = await import(/* @vite-ignore */ routesModule);
    expect(LEGACY_REDIRECTS).toEqual(
      expect.arrayContaining([
        { from: "/cum-functioneaza", to: ROUTES.howItWorks },
        { from: "/pachete", to: ROUTES.packages },
        { from: "/pachete/checkout", to: ROUTES.checkout },
        { from: "/facultati", to: ROUTES.universities },
        { from: "/cont", to: ROUTES.account },
      ]),
    );
    for (const route of Object.values(ROUTES) as string[]) {
      expect(route).not.toMatch(ROMANIAN_WORD_RE);
    }
  });
});
