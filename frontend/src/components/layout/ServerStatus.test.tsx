/**
 * The message while the server wakes (docs/decisions/0038-hosting-on-free-plans.md, "The website").
 * Only the clock and `fetch` are fake. The request is expected through `fetch`, like the site's other small requests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";

const ORIGIN = "https://api.example.test";
// In a variable, so that the missing component fails each test and not the types or the file.
const COMPONENT = "./ServerStatus";
const SECONDS = 1000, MINUTES = 60 * SECONDS;

const good = async () => Response.json({ status: "ok" });
const broken = async () => { throw new TypeError("Failed to fetch"); };
const withStatus = (status: number) => async () => new Response("{}", { status });
/** No answer, until the page gives up. */
const silent = (_url: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
  init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
});
const after = (time: number, answer: () => Promise<Response>) => async () => {
  await new Promise((resolve) => setTimeout(resolve, time));
  return answer();
};

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
let go: (path: string) => void;
let visibility: DocumentVisibilityState;
let setLanguage: (language: string) => void;
let copy: Record<Language, { starting: string; unavailable: string; tryAgain: string }>;

const pass = (time: number) => act(async () => void (await vi.advanceTimersByTimeAsync(time)));
const asked = () => fetchMock.mock.calls.length;
const change = (path: string) => act(async () => go(path));
const show = (state: DocumentVisibilityState) => act(async () => {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
});

function Site() {
  go = useNavigate();
  return <input aria-label="synthetic field" />;
}

/** Opens the site when the server gives this answer. */
async function open(answer: typeof silent | (() => Promise<Response>), { language = "en" as Language, base = ORIGIN as string | null } = {}) {
  vi.stubEnv("VITE_API_BASE_URL", base ?? undefined);
  fetchMock.mockImplementation(answer);
  localStorage.setItem("unihub.language", language);
  vi.resetModules();
  const i18n = await import("@/i18n");
  i18n.initLanguage();
  setLanguage = i18n.setLanguage;
  copy = Object.fromEntries(LANGUAGES.map((each) => {
    const { serverStatus, common } = i18n.dictionaries[each] as unknown as { serverStatus: { starting: string; unavailable: string }; common: { tryAgain: string } };
    return [each, { ...serverStatus, tryAgain: common.tryAgain }];
  })) as typeof copy;
  const { default: ServerStatus } = await import(/* @vite-ignore */ COMPONENT);
  render(<MemoryRouter><Site /><ServerStatus /></MemoryRouter>);
  await pass(0);
}

/** What the component shows: the page itself has no text. */
const shown = () => document.body.textContent;
function expectStarting(language: Language = "en") {
  const [status] = screen.getAllByRole("status").filter((each) => each.textContent);
  expect(status).toHaveTextContent(copy[language].starting);
  expect(shown()).not.toContain(copy[language].unavailable);
  expect(screen.queryByRole("button")).toBeNull();
}
function expectUnavailable(language: Language = "en") {
  expect(shown()).toContain(copy[language].unavailable);
  expect(shown()).not.toContain(copy[language].starting);
  return screen.getByRole("button", { name: copy[language].tryAgain });
}
const expectNothing = () => expect(shown()).toBe("");

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2027-01-15T10:00:00Z") });
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  visibility = "visible";
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
  vi.spyOn(document, "hidden", "get").mockImplementation(() => visibility === "hidden");
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the request", () => {
  it.each([null, ""])("is not sent, and nothing is shown, when VITE_API_BASE_URL is %j (null: not set)", async (base) => {
    await open(broken, { base });
    await pass(2 * MINUTES);
    await change("/contact");
    await show("visible");
    expect(asked()).toBe(0);
    expectNothing();
  });

  it("is sent once when the site opens, without anything about the student", async () => {
    localStorage.setItem("access_token", "synthetic-token");
    localStorage.setItem("refresh_token", "synthetic-refresh");
    sessionStorage.setItem("comparisonResults", "synthetic-answers");
    await open(good);
    expect(asked()).toBe(1);
    const [url, init = {}] = fetchMock.mock.calls[0];
    expect(String(url)).toBe(`${ORIGIN}/api/health`);
    expect(init.method ?? "GET").toBe("GET");
    expect(init.body ?? null).toBeNull();
    expect([...new Headers(init.headers)].filter(([name]) => name !== "accept")).toEqual([]);
    expect(init.credentials ?? "same-origin", "no cookies for the API, which is another site").not.toBe("include");
    sessionStorage.clear();
  });

  it("is not repeated after a good answer while the student stays on a page", async () => {
    await open(good);
    await pass(60 * MINUTES);
    expect(asked()).toBe(1);
    expectNothing();
  });
});

describe("another check", () => {
  const events: [string, () => Promise<void>][] = [["the page changes", () => change("/contact")], ["the tab becomes visible", () => show("visible")]];

  it.each(events)("starts when %s, if the last good answer is 10 minutes old", async (_name, happen) => {
    await open(good);
    await pass(10 * MINUTES - 1 * SECONDS);
    await happen();
    await pass(0);
    expect(asked(), "before 10 minutes").toBe(1);
    await pass(1 * SECONDS);
    await change("/how-it-works");
    await happen();
    await pass(0);
    expect(asked(), "after 10 minutes").toBe(2);
    await pass(9 * MINUTES);
    await happen();
    expect(asked(), "the 10 minutes start again with the new answer").toBe(2);
    expectNothing();
  });

  it("counts the 10 minutes from the answer, not from the question", async () => {
    await open(after(60 * SECONDS, good));
    await pass(60 * SECONDS);
    await pass(9.5 * MINUTES);
    await change("/contact");
    expect(asked()).toBe(1);
  });

  it("does not start when the tab is hidden", async () => {
    await open(good);
    await pass(11 * MINUTES);
    await show("hidden");
    expect(asked()).toBe(1);
    await show("visible");
    expect(asked()).toBe(2);
  });

  it("does not start while one runs", async () => {
    await open(silent);
    for (const path of ["/contact", "/packages", "/"]) {
      await change(path);
      await show("visible");
    }
    await pass(20 * SECONDS);
    await change("/contact");
    expect(asked()).toBe(1);
  });

  it("does not start a second series of attempts either", async () => {
    await open(broken);
    await pass(1 * SECONDS);
    await change("/contact");
    await show("visible");
    await pass(1 * SECONDS);
    expect(asked()).toBe(1);
    await pass(10 * SECONDS);
    expect(asked()).toBe(5); // 0, 3, 6, 9 and 12 seconds after the start
  });

  it("shows the message too when the server sleeps again", async () => {
    await open(good);
    await pass(20 * MINUTES);
    fetchMock.mockImplementation(after(40 * SECONDS, good));
    await change("/contact");
    await pass(2.9 * SECONDS);
    expectNothing();
    await pass(0.2 * SECONDS);
    expectStarting();
    await pass(37 * SECONDS);
    expectNothing();
  });
});

describe.each(LANGUAGES)("the message in %s", (language) => {
  it("appears after 3 seconds without an answer, and disappears at the first good one", async () => {
    await open(after(50 * SECONDS, good), { language });
    const field = screen.getByLabelText("synthetic field");
    field.focus();
    await pass(2.9 * SECONDS);
    expectNothing();
    await pass(0.2 * SECONDS);
    expectStarting(language);
    expect(document.activeElement, "the focus stays").toBe(field);
    await pass(46.5 * SECONDS);
    expectStarting(language);
    await pass(0.5 * SECONDS);
    expectNothing();
    expect(asked()).toBe(1);
  });

  it("says that the server is starting, how long it takes and that reading is possible", async () => {
    await open(good, { language });
    const words = { en: [/server/i, /start/i, /about a minute/i, /read/i], ro: [/server/i, /porne/i, /un minut/i, /cit/i] }[language];
    for (const word of words) expect(copy[language].starting).toMatch(word);
    expect(copy[language].unavailable).toMatch(/server/i);
    expect(copy[language].unavailable).not.toBe(copy[language].starting);
  });

  it("becomes one with a button after 90 seconds", async () => {
    await open(broken, { language });
    await pass(89 * SECONDS);
    expectStarting(language);
    await pass(1.1 * SECONDS);
    expect(expectUnavailable(language)).toBeEnabled();
    const attempts = asked();
    await pass(5 * MINUTES);
    expect(asked(), "it has stopped").toBe(attempts);
  });

  it("follows the language while it is there", async () => {
    await open(broken, { language });
    await pass(4 * SECONDS);
    const other = language === "en" ? "ro" : "en";
    await act(async () => setLanguage(other));
    expectStarting(other);
    await pass(90 * SECONDS);
    await act(async () => setLanguage(language));
    expectUnavailable(language);
  });
});

describe("a failed attempt", () => {
  it.each([["the connection fails", broken], ["the answer is 500", withStatus(500)], ["the answer is 503", withStatus(503)], ["the answer is 404", withStatus(404)]])(
    "is repeated after 3 seconds when %s", async (_name, answer) => {
      await open(answer);
      await pass(2.9 * SECONDS);
      expect(asked()).toBe(1);
      await pass(0.2 * SECONDS);
      expect(asked()).toBe(2);
      expectStarting();
      fetchMock.mockImplementation(good);
      await pass(3 * SECONDS);
      expect(asked()).toBe(3);
      expectNothing();
      await pass(1 * MINUTES);
      expect(asked()).toBe(3);
    });

  it("waits 3 seconds from the failure, not from the question", async () => {
    await open(after(10 * SECONDS, withStatus(502)));
    await pass(12.9 * SECONDS);
    expect(asked()).toBe(1);
    await pass(0.2 * SECONDS);
    expect(asked()).toBe(2);
  });
});

describe("after 90 seconds", () => {
  it("the check stops too when the server never answers", async () => {
    await open(silent);
    await pass(89 * SECONDS);
    expectStarting();
    await pass(1.1 * SECONDS);
    expectUnavailable();
    await pass(5 * MINUTES);
    expect(asked()).toBe(1);
  });

  it("\"Try again\" starts a new check of 90 seconds", async () => {
    await open(broken);
    await pass(91 * SECONDS);
    const attempts = asked();
    fireEvent.click(expectUnavailable());
    await pass(0);
    expect(asked()).toBe(attempts + 1);
    expect(shown()).not.toContain(copy.en.unavailable);
    await pass(3.1 * SECONDS);
    expectStarting();
    await pass(85 * SECONDS);
    expectStarting();
    await pass(2.5 * SECONDS);
    fetchMock.mockImplementation(good);
    fireEvent.click(expectUnavailable());
    await pass(0);
    expectNothing();
    await pass(10 * MINUTES);
    await change("/contact");
    await pass(0);
    expectNothing();
  });
});

it("nothing goes on after the site is closed", async () => {
  await open(broken);
  await pass(4 * SECONDS);
  const attempts = asked();
  cleanup();
  await pass(2 * MINUTES);
  await show("visible");
  expect(asked()).toBe(attempts);
});
