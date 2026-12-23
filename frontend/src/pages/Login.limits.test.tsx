/**
 * Signing in too often shows a translated message with the wait in whole minutes
 * (docs/decisions/0009-login-limits-and-errors.md). Only the HTTP layer is fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const SERVER_TEXT = "Too many sign-in attempts. Please try again later.";

beforeEach(() => localStorage.clear());

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

/** Signs in on the real page and returns the error it shows. */
async function messageFor(language: string, status: number, detail: string, retryAfter?: string) {
  localStorage.setItem("unihub.language", language);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ detail }), {
    status, headers: retryAfter === undefined ? {} : { "Retry-After": retryAfter },
  }));
  vi.resetModules();
  const { initLanguage, getCopy } = await import("@/i18n");
  initLanguage();
  const { AuthProvider } = await import("@/contexts/AuthContext");
  const { default: Login } = await import("./Login");
  render(<MemoryRouter><AuthProvider><Login /></AuthProvider></MemoryRouter>);

  const copy = getCopy().auth.login;
  const username = screen.getByLabelText(copy.identifier);
  fireEvent.change(username, { target: { value: "synthetic_owner" } });
  fireEvent.change(screen.getByLabelText(copy.password), { target: { value: "synthetic-password-1" } });
  fireEvent.click(screen.getByRole("button", { name: copy.submit }));
  const message = (await screen.findByRole("alert")).textContent ?? "";
  expect(username).toHaveValue("synthetic_owner");
  return message;
}

describe("too many sign-in attempts", () => {
  it.each([
    ["1", "1 minute", "1 minut"],
    ["60", "1 minute", "1 minut"],
    ["61", "2 minutes", "2 minute"],
    ["841", "15 minutes", "15 minute"],
    ["900", "15 minutes", "15 minute"],
  ])("with Retry-After %s, shows %s / %s", async (retryAfter, english, romanian) => {
    const wait = (text: string) => new RegExp(`(?<!\\d)${text}(?!\\p{L})`, "u");
    expect(await messageFor("en", 429, SERVER_TEXT, retryAfter)).toMatch(wait(english));
    document.body.innerHTML = "";
    const message = await messageFor("ro", 429, SERVER_TEXT, retryAfter);
    expect(message).toMatch(wait(romanian));
    expect(message).not.toMatch(/sign-in|attempt|try again|minutes/i);
  });

  it.each([["missing", undefined], ["not a number of seconds", "soon"]])(
    "shows no time when Retry-After is %s", async (_name, retryAfter) => {
      const english = await messageFor("en", 429, SERVER_TEXT, retryAfter);
      document.body.innerHTML = "";
      const romanian = await messageFor("ro", 429, SERVER_TEXT, retryAfter);

      for (const message of [english, romanian]) expect(message).not.toMatch(/\d|NaN|undefined|null/);
      expect(english).toMatch(/too many/i);
      expect(romanian).toMatch(/\p{L}{3}/u);
      expect(romanian).not.toMatch(/sign-in|attempt|try again/i);
      const { ro } = await import("@/i18n/ro");
      expect([ro.auth.login.failed, ro.common.genericError]).not.toContain(romanian);
    },
  );
});

it("a wrong password still shows the server's text", async () => {
  const detail = "Incorrect username/email or password";
  expect(await messageFor("en", 401, detail)).toBe(detail);
});

it.each(["en", "ro"])("a server error shows the generic message (%s)", async (language) => {
  const message = await messageFor(language, 500, "synthetic internals");
  const { getCopy } = await import("@/i18n");
  expect(message).toBe(getCopy().common.genericError);
});
