/** The panel when the server refuses (docs/decisions/0028-free-explanations.md). Everything is real except HTTP. */
import { afterEach, expect, it } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ExplanationPanel } from "@/components/llm/ExplanationPanel";
import { dictionaries, setLanguage } from "@/i18n";
import { signInTab } from "@/services/tabSignIn";
import { LANGUAGES, type Language } from "@/test/comparisonFixtures";
import { server } from "@/test/quizResults";

async function refuse(language: Language, status: number) {
  act(() => setLanguage(language));
  signInTab("synthetic-access", "synthetic-refresh");
  server.failures["/api/llm/explain-results"] = { status, detail: "Synthetic raw detail" };
  render(<ExplanationPanel quizResultId={12} />);
  fireEvent.click(screen.getByRole("button", { name: dictionaries[language].explanation.explain }));
  return screen.findByRole("alert");
}

afterEach(() => act(() => setLanguage("en")));

it.each(LANGUAGES)("moves the focus to the message about an older quiz, without a way to try again, in %s", async (language) => {
  const alert = await refuse(language, 409);
  await waitFor(() => expect(alert).toHaveFocus());
  expect(alert).not.toHaveTextContent(/raw detail/);
  if (language === "en") expect(alert).toHaveTextContent("This result is from an older quiz that we can no longer explain.");
  expect(screen.queryAllByRole("button")).toEqual([]);
});

it("still offers to try again after another failure", async () => {
  await refuse("en", 500);
  expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
});
