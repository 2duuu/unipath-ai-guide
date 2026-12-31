/**
 * The country of a program or university is shown in the page's language, wherever its place is shown.
 * Contract: docs/decisions/0037-real-programs-in-the-catalog.md. The API gives the English name; every place here is invented.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LANGUAGES } from "@/test/comparisonFixtures";
import { KINDS, card, openResultsV2, response, switchTo } from "@/test/quizV2";
import { textOf } from "@/test/quizResults";
import realFacts from "@/test/realFactsText.json";

vi.mock("@/services/packages", () => ({ getPackageInfo: () => Promise.reject(new Error("anonymous")) }));
vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));

const COUNTRIES = ["Netherlands", "Germany", "Romania"] as const;
const other = (language: "en" | "ro") => (language === "en" ? "ro" : "en");

describe.each(KINDS.flatMap((kind) => LANGUAGES.map((language) => ({ kind, language }))))("the $kind quiz's results in $language", ({ kind, language }) => {
  it.each(COUNTRIES)("name the country %s, and follow the language", async (country) => {
    const reply = response(kind);
    const shown = [reply.matches[0], reply.unranked[0]];
    for (const result of shown) result.university_location = `Testville, ${country}`;
    await openResultsV2(kind, reply, language);
    for (const result of shown) expect(card(result)).toHaveTextContent(`Testville, ${realFacts[language].countries[country]}`);
    await switchTo(other(language));
    for (const result of shown) expect(card(result)).toHaveTextContent(`Testville, ${realFacts[other(language)].countries[country]}`);
  });

  it("keep a country without a translation, and a place without a country, as they are", async () => {
    const reply = response(kind);
    reply.matches[0].university_location = "Testville, Testland";
    reply.matches[1].university_location = "Exampleton";
    await openResultsV2(kind, reply, language);
    expect(card(reply.matches[0])).toHaveTextContent("Testville, Testland");
    expect(card(reply.matches[1])).toHaveTextContent("Exampleton");
    expect(textOf(card(reply.matches[1]))).not.toMatch(/undefined|null/);
  });
});

describe.each(LANGUAGES)("the universities page in %s", (language) => {
  const university = (id: number, country: string) => ({
    id, name: `University ${id}`, name_en: `University ${id}`, city: "Testville", country, description: "Synthetic",
    description_translations: { en: "Synthetic" }, tuition_annual_eur: null, tuition_annual_ron: null, acceptance_rate: null,
    student_count: null, type: "public", programs_count: 0, program_fields: [], programs: [], website: "", national_rank: null,
  });

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("unihub.language", language);
    vi.stubGlobal("IntersectionObserver", class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
  });

  /** The page with this university; returns the function that changes the language. */
  async function open(shown: Record<string, unknown>) {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => (String(url).includes("/api/universities")
      ? { ok: true, json: async () => ({ universities: [shown] }) } : { ok: false, status: 401, json: async () => ({}) })));
    vi.resetModules();
    const i18n = await import("@/i18n");
    i18n.initLanguage();
    const { default: Faculties } = await import("./Faculties");
    render(<MemoryRouter><Faculties /></MemoryRouter>);
    await screen.findByText("University 1");
    return (next: "en" | "ro") => act(async () => i18n.setLanguage(next));
  }
  const nameIn = (shown: "en" | "ro", country: string) => (realFacts[shown].countries as Record<string, string>)[country] ?? country;

  it.each([...COUNTRIES, "Testland"])("names the country %s in the details", async (country) => {
    const change = await open(university(1, country));
    const copy = (await import(`../i18n/${language}.ts`))[language];
    fireEvent.click(screen.getByRole("button", { name: new RegExp(copy.universities.viewDetails) }));
    expect(screen.getByText(`Testville, ${nameIn(language, country)}`)).toBeInTheDocument();
    await change(other(language));
    expect(screen.getByText(`Testville, ${nameIn(other(language), country)}`)).toBeInTheDocument();
    cleanup();
  });

  it("says in its title that the universities are in Europe", async () => {
    const change = await open(university(1, "Germany"));
    const title = () => textOf(screen.getByRole("heading", { level: 1 }));
    const ending = { en: /\bin Europe$/, ro: /\bdin Europa$/ };
    expect(title()).toMatch(ending[language]);
    await change(other(language));
    expect(title()).toMatch(ending[other(language)]);
  });

  it.each([...COUNTRIES, "Testland"])("shows the country %s on a card without a description", async (country) => {
    const change = await open({ ...university(1, country), description: null, description_translations: null });
    for (const shown of [language, other(language)] as const) {
      await change(shown);
      expect(screen.getByText(nameIn(shown, country), { exact: true })).toBeInTheDocument();
      if (country !== "Romania") expect(textOf(document.body)).not.toMatch(/Romania|România/);
    }
  });

  it("treats an empty description as none", async () => {
    await open({ ...university(1, "Germany"), description: "", description_translations: {} });
    expect(screen.getByText(nameIn(language, "Germany"), { exact: true })).toBeInTheDocument();
  });

  it("keeps the description of a card that has one, without the country", async () => {
    await open(university(1, "Germany"));
    expect(screen.getByText("Synthetic")).toBeInTheDocument();
    expect(screen.queryByText(nameIn(language, "Germany"), { exact: true })).not.toBeInTheDocument();
  });

  it("has no text left that puts every university in one country", async () => {
    const copy = (await import(`../i18n/${language}.ts`))[language];
    expect(copy.universities).not.toHaveProperty("defaultDescription");
  });
});
