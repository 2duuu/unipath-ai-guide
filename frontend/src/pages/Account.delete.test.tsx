/**
 * Deleting a saved quiz on the account page (docs/contracts.md, "Deleting a saved quiz").
 * Everything is real except HTTP.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { openSite, server, statusText, type Copy } from "@/test/quizResults";
import { LANGUAGES } from "@/test/comparisonFixtures";
import romanian from "@/test/romanian.json";

const TEXT = {
  en: {
    delete: "Delete",
    confirm: "Delete this quiz and its answers from your account? This cannot be undone.",
    comparisonStays: "The programs saved for comparison stay. You can delete them on the Compare page.",
    deleted: "Quiz deleted.",
    failed: "We could not delete this quiz. Please try again.",
  },
  ro: romanian.account,
};

/** One quick quiz with both copies, and a full quiz in each list. The latest is first. */
const attempt = (id: number, quiz_type: string, created_at: string, main_match: string) =>
  ({ id, quiz_type, created_at, main_match, quiz_label: "Synthetic", num_questions: 4, score_percentage: 80, matched_universities: [] });
const result = (id: number, quiz_type: string, created_at: string, main_match_field: string) =>
  ({ id, quiz_type, created_at, main_match_field, compatibility_score: 80, description: "Synthetic", matched_universities: [] });
const QUICK = attempt(21, "initial", "2026-03-05T14:30:00", "Quick match");
const QUICK_COPY = result(11, "initial", "2026-03-05T14:29:00", "Quick match");
const FULL = attempt(20, "extended", "2026-02-04T09:15:00", "Full match");
const FULL_RESULT = result(10, "extended", "2026-01-03T08:05:00", "Older full match");
type Saved = typeof QUICK | typeof QUICK_COPY;

let attempts: (typeof QUICK)[];
let results: (typeof QUICK_COPY)[];
const path = (item: Saved) => `/api/quiz/${"main_match" in item ? "attempts" : "results"}/${item.id}`;
const deletions = () => server.sent.filter(({ method }) => method?.toLowerCase() === "delete").map(({ url }) => url);

beforeEach(() => {
  localStorage.setItem("access_token", "new-token");
  attempts = [QUICK, FULL];
  results = [QUICK_COPY, FULL_RESULT];
  server.replies["/api/quiz/attempts"] = () => ({ quiz_attempts: attempts });
  server.replies["/api/quiz/results"] = () => ({ quiz_results: results });
  for (const item of [QUICK, QUICK_COPY, FULL, FULL_RESULT]) {
    server.replies[`DELETE ${path(item)}`] = () => {
      const gone = item === QUICK || item === QUICK_COPY ? [QUICK, QUICK_COPY] : [item];
      attempts = attempts.filter((other) => !gone.includes(other));
      results = results.filter((other) => !gone.includes(other));
      return { deleted: true };
    };
  }
});

describe.each(LANGUAGES)("deleting a saved quiz in %s", (language) => {
  const text = TEXT[language];
  let copy: Copy;
  const openTab = async (name: "history" | "aiResults") => {
    const tab = await screen.findByRole("tab", { name: copy.account.tabs[name] });
    fireEvent.mouseDown(tab, { button: 0 });
    fireEvent.click(tab);
    await waitFor(() => expect(tab).toHaveAttribute("aria-selected", "true"));
  };
  const open = async (name: "history" | "aiResults") => {
    copy = await openSite("/account", language);
    await openTab(name);
    await waitFor(() => expect(within(panel()).getAllByText(/match$/).length).toBeGreaterThan(1));
  };
  const panel = () => screen.getByRole("tabpanel");
  const nameOf = ({ quiz_type, created_at }: Saved) =>
    `${text.delete}: ${copy.account.quizTypeLabel(quiz_type)}, ${copy.format.dateTime(created_at)}`;
  const button = (item: Saved) => within(panel()).getByRole("button", { name: nameOf(item) });

  it.each([
    { list: "history", items: [QUICK, FULL] },
    { list: "aiResults", items: [QUICK_COPY, FULL_RESULT] },
  ] as const)("has a named button for each quiz in $list", async ({ list, items }) => {
    await open(list);
    for (const item of items) expect(button(item)).toHaveTextContent(text.delete);
    expect(within(panel()).getAllByRole("button", { name: new RegExp(`^${text.delete}: `) })).toHaveLength(items.length);
  });

  it("changes nothing when the student decides not to", async () => {
    await open("history");
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    fireEvent.click(button(QUICK));
    expect(window.confirm).toHaveBeenCalledExactlyOnceWith(text.confirm);
    expect(deletions()).toEqual([]);
    expect(button(QUICK)).toBeInTheDocument();
    expect(statusText()).not.toContain(text.deleted);
  });

  it.each([
    { list: "history", item: QUICK, other: FULL, elsewhere: "aiResults", left: FULL_RESULT },
    { list: "aiResults", item: QUICK_COPY, other: FULL_RESULT, elsewhere: "history", left: FULL },
  ] as const)("removes a quick quiz from both tabs and from the quiz results, from $list", async ({ list, item, other, elsewhere, left }) => {
    await open(list);
    fireEvent.click(button(item));

    await waitFor(() => expect(statusText()).toContain(text.deleted));
    expect(window.confirm).toHaveBeenCalledExactlyOnceWith(text.confirm);
    expect(deletions()).toEqual([path(item)]);
    const [request] = server.sent.filter(({ url }) => url === path(item));
    expect(request.headers.get("Authorization")).toBe("Bearer new-token");
    await waitFor(() => expect(button(other)).toBeInTheDocument());
    expect(panel()).not.toHaveTextContent("Quick match");
    await waitFor(() => expect(document.activeElement).toBeInstanceOf(HTMLElement));
    await waitFor(() => expect(document.activeElement!.matches("[role=tab][aria-selected=true], h1, h2, h3, h4")).toBe(true));
    expect(document.activeElement!).toHaveTextContent(copy.account.tabs[list]);

    await openTab(elsewhere);
    await waitFor(() => expect(button(left)).toBeInTheDocument());
    expect(panel()).not.toHaveTextContent("Quick match");
    fireEvent.click(screen.getByRole("button", { name: copy.account.sidebar.results }));
    expect(await screen.findByText(FULL.main_match)).toBeInTheDocument();
    expect(screen.queryByText("Quick match")).not.toBeInTheDocument();
  });

  it("says for a full quiz that the comparison stays", async () => {
    await open("history");
    fireEvent.click(button(FULL));
    await waitFor(() => expect(statusText()).toContain(text.deleted));
    expect(window.confirm).toHaveBeenCalledExactlyOnceWith(`${text.confirm} ${text.comparisonStays}`);
    expect(deletions()).toEqual([path(FULL)]);
    await waitFor(() => expect(button(QUICK)).toBeInTheDocument());
    expect(panel()).not.toHaveTextContent("Full match");
  });

  it("shows the empty list after the last quiz", async () => {
    attempts = [FULL];
    results = [];
    copy = await openSite("/account", language);
    await openTab("history");
    await waitFor(() => expect(button(FULL)).toBeInTheDocument());
    fireEvent.click(button(FULL));
    await waitFor(() => expect(within(panel()).queryByRole("button", { name: new RegExp(`^${text.delete}: `) })).not.toBeInTheDocument());
    await waitFor(() => expect(statusText()).toContain(text.deleted));
    expect(within(panel()).getByRole("link")).toHaveAttribute("href", "/quiz");
  });

  it.each([500, 404, undefined])("keeps the quiz and says so when it fails (status %s), and can try again", async (status) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await open("history");
    server.failures[`DELETE ${path(QUICK)}`] = { status, detail: "Synthetic server text" };
    fireEvent.click(button(QUICK));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(text.failed);
    expect(document.body).not.toHaveTextContent("Synthetic server text");
    expect(button(QUICK)).toBeEnabled();
    expect(statusText()).not.toContain(text.deleted);

    server.failures = {};
    fireEvent.click(button(QUICK));
    await waitFor(() => expect(statusText()).toContain(text.deleted));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(panel()).not.toHaveTextContent("Quick match");
  });
});
