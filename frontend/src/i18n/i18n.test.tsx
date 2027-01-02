/**
 * Configurable interface language (English / Romanian).
 *
 * Contract:
 * - `@/i18n` keeps the current language, defaulting to English, and
 *   remembers the visitor's choice in localStorage under
 *   "unihub.language". Storage failures never break the site.
 * - The <html lang> attribute follows the current language.
 * - `ro.ts` has exactly the same structure as `en.ts`, so every string the
 *   site shows exists in both languages.
 * - `LanguageSwitcher` lets the visitor change language from the website,
 *   and components using `useCopy` re-render in the new language.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, screen, fireEvent, act } from "@testing-library/react";

import { OLD_NAMES } from "@/test/services";

const STORAGE_KEY = "unihub.language";

// Module paths are held in variables so a missing module fails only the
// tests that need it, not the whole file.
const I18N_MODULE = "./index";
const SWITCHER_MODULE = "../components/layout/LanguageSwitcher";

async function loadI18n() {
  vi.resetModules();
  return await import(/* @vite-ignore */ I18N_MODULE);
}

beforeEach(() => {
  localStorage.clear();
  document.documentElement.lang = "en";
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("language store", () => {
  it("defaults to English when no choice is stored", async () => {
    const i18n = await loadI18n();
    i18n.initLanguage();
    expect(i18n.getLanguage()).toBe("en");
    expect(i18n.getCopy()).toBe(i18n.dictionaries.en);
    expect(document.documentElement.lang).toBe("en");
  });

  it("switches copy, document language and stored choice together", async () => {
    const i18n = await loadI18n();
    i18n.initLanguage();
    i18n.setLanguage("ro");
    expect(i18n.getLanguage()).toBe("ro");
    expect(i18n.getCopy()).toBe(i18n.dictionaries.ro);
    expect(document.documentElement.lang).toBe("ro");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("ro");
  });

  it("restores the stored choice after a reload", async () => {
    localStorage.setItem(STORAGE_KEY, "ro");
    const i18n = await loadI18n();
    i18n.initLanguage();
    expect(i18n.getLanguage()).toBe("ro");
    expect(document.documentElement.lang).toBe("ro");
  });

  it("ignores an unsupported stored value and falls back to English", async () => {
    localStorage.setItem(STORAGE_KEY, "fr");
    const i18n = await loadI18n();
    i18n.initLanguage();
    expect(i18n.getLanguage()).toBe("en");
  });

  it("keeps working when browser storage is unavailable", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage blocked");
    });
    const i18n = await loadI18n();
    expect(() => i18n.initLanguage()).not.toThrow();
    expect(i18n.getLanguage()).toBe("en");
    expect(() => i18n.setLanguage("ro")).not.toThrow();
    expect(i18n.getLanguage()).toBe("ro");
  });

  it("refuses an unsupported language and keeps the current one", async () => {
    const i18n = await loadI18n();
    i18n.initLanguage();
    i18n.setLanguage("ro");
    i18n.setLanguage("fr");
    expect(i18n.getLanguage()).toBe("ro");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("ro");
  });

  it("notifies subscribers on change until they unsubscribe", async () => {
    const i18n = await loadI18n();
    i18n.initLanguage();
    const listener = vi.fn();
    const unsubscribe = i18n.subscribe(listener);
    i18n.setLanguage("ro");
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    i18n.setLanguage("en");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

type Node = unknown;

function kind(value: Node): string {
  if (Array.isArray(value)) return "array";
  if (value === null) return "null";
  return typeof value;
}

/** Paths where the Romanian dictionary differs in shape from the English one. */
function shapeDifferences(en: Node, ro: Node, path = "copy"): string[] {
  if (kind(en) !== kind(ro)) return [`${path}: ${kind(en)} in en, ${kind(ro)} in ro`];
  if (Array.isArray(en) && Array.isArray(ro)) {
    if (en.length !== ro.length) return [`${path}: ${en.length} items in en, ${ro.length} in ro`];
    return en.flatMap((item, i) => shapeDifferences(item, ro[i], `${path}[${i}]`));
  }
  if (kind(en) === "object") {
    const a = en as Record<string, Node>;
    const b = ro as Record<string, Node>;
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].flatMap((key) =>
      !(key in a) ? [`${path}.${key}: only in ro`]
      : !(key in b) ? [`${path}.${key}: missing in ro`]
      : shapeDifferences(a[key], b[key], `${path}.${key}`),
    );
  }
  return [];
}

type Leaf = { path: string; value: string };

/** Every string the dictionary can produce: plain strings and function results. */
function leaves(node: Node, path = "copy"): Leaf[] {
  if (typeof node === "string") return [{ path, value: node }];
  if (typeof node === "function") {
    const fn = node as (...args: unknown[]) => unknown;
    const result = fn(...Array(fn.length).fill(3));
    return [{ path: `${path}()`, value: String(result) }];
  }
  if (Array.isArray(node)) return node.flatMap((item, i) => leaves(item, `${path}[${i}]`));
  if (node && typeof node === "object") {
    return Object.entries(node as Record<string, Node>).flatMap(([k, v]) => leaves(v, `${path}.${k}`));
  }
  return [];
}

// Strings that are legitimately the same in both languages: product and
// brand names, people's names, universal terms, words spelled alike, and numbers.
const SAME_IN_BOTH = new Set([
  "Email", "Quiz", "Total", "Contact", "Blog", "FAQ", "STEM", "Upgrade", "Downgrade",
  "Upgrade:", "Premium", "(Premium)", "N/A", "Student",
  "AI", "5000+", "150+", "95%",
  "14:00", "10:00", "Uni", "Hub", "UniHub", "English", "EN", "RO", "en-GB", "ro-RO",
  "Prepare to Apply", "Apply with Support", "Program", "Personal",
  "Document", "Document: {name}", "Document: 3", // 0024: a function gets 3 as its name here
  "Example University", // 0039: the invented university of the example
  "Modern", "Compact", // 0029: names of designs
  "Transport", "Austria", "1 EUR = ? {currency}", "1 EUR = ? 3", // 0036: the last one is a function with 3 as the currency
]);

describe("Romanian dictionary", () => {
  it("has exactly the same structure as the English one", async () => {
    const { dictionaries } = await loadI18n();
    expect(shapeDifferences(dictionaries.en, dictionaries.ro)).toEqual([]);
  });

  it("produces a non-empty string for every entry in both languages", async () => {
    const { dictionaries } = await loadI18n();
    for (const lang of ["en", "ro"] as const) {
      const empty = leaves(dictionaries[lang]).filter((l) => l.value.trim() === "" || l.value.includes("undefined"));
      expect(empty.map((l) => `${lang}: ${l.path}`)).toEqual([]);
    }
  });

  it("translates every string that is not a name or universal term", async () => {
    const { dictionaries } = await loadI18n();
    const en = leaves(dictionaries.en);
    const ro = leaves(dictionaries.ro);
    const untranslated = en
      .map((leaf, i) => ({ ...leaf, ro: ro[i]?.value }))
      .filter((l) => typeof l.value === "string" && l.value === l.ro)
      .filter((l) => !SAME_IN_BOTH.has(l.value) && /[a-z]{3,}/i.test(l.value))
      .map((l) => `${l.path}: ${l.value}`);
    expect(untranslated).toEqual([]);
  });

  it("has only the new package names (0026), in both languages", async () => {
    const { dictionaries } = await loadI18n();
    const old = (["en", "ro"] as const).flatMap((lang) =>
      leaves(dictionaries[lang]).filter((l) => OLD_NAMES.test(l.value)).map((l) => `${lang}: ${l.path}: ${l.value}`));
    expect(old).toEqual([]);
  });

  it("does not name the package that is gone, nor call a package popular (0040), in both languages", async () => {
    const { dictionaries } = await loadI18n();
    const found = (["en", "ro"] as const).flatMap((lang) =>
      leaves(dictionaries[lang]).filter((l) => /Choose Confidently|\bpopular(?!\p{L})/iu.test(l.value)).map((l) => `${lang}: ${l.path}: ${l.value}`));
    expect(found).toEqual([]);
  });

  it("uses comma-below ș and ț, not the cedilla look-alikes", async () => {
    const { dictionaries } = await loadI18n();
    const cedilla = leaves(dictionaries.ro).filter((l) => /[şţŞŢ]/.test(l.value)).map((l) => l.path);
    expect(cedilla).toEqual([]);
  });

  it("formats dates in each language's own locale", async () => {
    const { dictionaries } = await loadI18n();
    expect(dictionaries.en.meta.locale).toBe("en-GB");
    expect(dictionaries.ro.meta.locale).toBe("ro-RO");
    expect(dictionaries.en.format.date("2026-01-20T12:00:00Z")).toContain("January");
    expect(dictionaries.ro.format.date("2026-01-20T12:00:00Z")).toContain("ianuarie");
  });
});

describe("LanguageSwitcher", () => {
  it("is a labelled group with one pressed button per language", async () => {
    const i18n = await loadI18n();
    i18n.initLanguage();
    const { LanguageSwitcher } = await import(/* @vite-ignore */ SWITCHER_MODULE);
    render(<LanguageSwitcher />);
    expect(screen.getByRole("group", { name: "Language" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "English" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Română" })).toHaveAttribute("aria-pressed", "false");
  });

  it("switches the whole interface to Romanian and back", async () => {
    const i18n = await loadI18n();
    i18n.initLanguage();
    const { LanguageSwitcher } = await import(/* @vite-ignore */ SWITCHER_MODULE);
    const Probe = () => <p>{i18n.useCopy().nav.home}</p>;
    render(
      <>
        <LanguageSwitcher />
        <Probe />
      </>,
    );
    expect(screen.getByText("Home")).toBeInTheDocument();

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Română" }));
    });
    expect(screen.getByText("Acasă")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Limbă" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Română" })).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.lang).toBe("ro");
    expect(localStorage.getItem(STORAGE_KEY)).toBe("ro");

    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "English" }));
    });
    expect(screen.getByText("Home")).toBeInTheDocument();
  });
});
