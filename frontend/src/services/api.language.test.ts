/**
 * Quiz questions are requested in the current interface language through
 * the Accept-Language header (never a URL parameter), so the backend can
 * return Romanian or English question text.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const get = vi.fn();

vi.mock("axios", () => {
  const instance = { get, post: vi.fn(), interceptors: { request: { use: vi.fn() } } };
  return {
    default: { create: () => instance, isAxiosError: () => false },
    AxiosError: class {},
  };
});

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue({ data: { questions: [] } });
  localStorage.clear();
});

async function load() {
  vi.resetModules();
  const i18n = await import("@/i18n");
  const api = await import("./api");
  i18n.initLanguage();
  return { i18n, api };
}

describe("quiz question requests", () => {
  it("ask for English questions by default", async () => {
    const { api } = await load();
    await api.getInitialQuestions();
    expect(get).toHaveBeenCalledWith(
      "/api/questions/initial",
      expect.objectContaining({ headers: expect.objectContaining({ "Accept-Language": "en" }) }),
    );
  });

  it("ask for Romanian questions after switching language", async () => {
    const { api, i18n } = await load();
    i18n.setLanguage("ro");
    await api.getInitialQuestions();
    await api.getExtendedQuestions(7);
    expect(get).toHaveBeenNthCalledWith(
      1,
      "/api/questions/initial",
      expect.objectContaining({ headers: expect.objectContaining({ "Accept-Language": "ro" }) }),
    );
    expect(get).toHaveBeenNthCalledWith(
      2,
      "/api/questions/extended",
      expect.objectContaining({
        params: { profile_id: 7 },
        headers: expect.objectContaining({ "Accept-Language": "ro" }),
      }),
    );
  });

  it("never put the language in the URL or query parameters", async () => {
    const { api, i18n } = await load();
    i18n.setLanguage("ro");
    await api.getInitialQuestions();
    await api.getExtendedQuestions(7);
    expect(get).toHaveBeenCalledTimes(2);
    for (const [url, config] of get.mock.calls) {
      expect(config.headers["Accept-Language"]).toBe("ro");
      expect(url).not.toMatch(/lang|ro/);
      expect(JSON.stringify(config?.params ?? {})).not.toMatch(/lang|"ro"/);
    }
  });
});
