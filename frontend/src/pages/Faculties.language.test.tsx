/**
 * The universities page shows each description in the interface language,
 * switching instantly, and falls back to English when no translation exists.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/services/packages", () => ({ getPackageInfo: () => Promise.reject(new Error("anonymous")) }));
vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));

// Synthetic universities shaped like GET /api/universities.
const base = {
  city: "Cluj-Napoca", country: "Romania", tuition_annual_eur: null, tuition_annual_ron: null,
  acceptance_rate: null, student_count: null, type: "public", programs_count: 0,
  program_fields: [], programs: [], website: "", national_rank: null,
};
const UNIVERSITIES = [
  {
    ...base, id: 1, name: "Example Technical University", name_en: "Example Technical University",
    description: "A synthetic technical university.",
    description_translations: { en: "A synthetic technical university.", ro: "O universitate tehnică fictivă." },
  },
  {
    ...base, id: 2, name: "Untranslated University", name_en: "Untranslated University",
    description: "Only described in English.",
    description_translations: { en: "Only described in English." },
  },
];

// jsdom has no IntersectionObserver; framer-motion's whileInView needs one.
class NoopIntersectionObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("IntersectionObserver", NoopIntersectionObserver);
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ universities: UNIVERSITIES }) })));
});

async function renderPage() {
  vi.resetModules();
  const i18n = await import("@/i18n");
  i18n.initLanguage();
  const { default: Faculties } = await import("./Faculties");
  render(
    <MemoryRouter>
      <Faculties />
    </MemoryRouter>,
  );
  await screen.findByText("Example Technical University");
  return i18n;
}

describe("university descriptions", () => {
  it("follow the interface language without fetching again", async () => {
    const i18n = await renderPage();
    expect(screen.getByText("A synthetic technical university.")).toBeInTheDocument();
    const calls = vi.mocked(fetch).mock.calls.length;

    await act(async () => {
      i18n.setLanguage("ro");
    });
    expect(screen.getByText("O universitate tehnică fictivă.")).toBeInTheDocument();
    expect(screen.queryByText("A synthetic technical university.")).not.toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.length).toBe(calls);
  });

  it("fall back to English when a translation is missing", async () => {
    const i18n = await renderPage();
    await act(async () => {
      i18n.setLanguage("ro");
    });
    expect(screen.getByText("Only described in English.")).toBeInTheDocument();
  });
});
