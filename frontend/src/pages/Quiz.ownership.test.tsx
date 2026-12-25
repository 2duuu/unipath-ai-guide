/**
 * Taking and saving a quiz as a signed-in student, a visitor, and a student whose
 * access token expired during the quiz (docs/decisions/0006-quiz-ownership.md).
 *
 * The pages, auth context and API client are real; only the HTTP layer is fake.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";

vi.mock("@/components/layout/Navbar", () => ({ default: () => null }));
vi.mock("@/components/layout/Footer", () => ({ default: () => null }));

const USER = { id: 7, username: "synthetic", email: "synthetic@example.com", name: "Synthetic", is_verified: false };
const QUESTION = {
  id: "program_duration", type: "choice", field: "program_duration",
  question: "Synthetic question?", options: ["bachelor"],
};
const UNIVERSITY_MATCH = {
  university_name: "Example University", location: "Testville", match_score: 80, match_type: "target",
  reasoning: "Synthetic reasoning", tuition_annual: 1000, acceptance_rate: 0.5,
  strong_programs: ["stem"], size: "large", description: "Synthetic",
};
const PROGRAM_MATCH = {
  program_id: 3, program_name: "Example Program", university_name: "Example University",
  university_location: "Testville", degree_level: "bachelor", duration_years: 3, language: "English",
  tuition_annual: 1000, match_score: 70, match_type: "target", reasoning: "Synthetic program reasoning",
  strength_rating: 8, field: "stem",
};
const ANSWERS = { program_duration: "bachelor" };
const SUBMIT = "/api/submit/initial";
const SAVE = "/api/quiz/save-attempt";
const EXPIRED = { status: 401, data: { detail: "Could not validate credentials" } };

type Sent = { url?: string; authorization: unknown; body: Record<string, unknown> };
let sent: Sent[];
/** Replies that replace the default success, decided per request. */
let override: (request: Sent) => { status: number; data: unknown } | undefined;
const sentTo = (url: string) => sent.filter((request) => request.url === url);

const COMPARISON = { access: "full", schema_version: "1", scoring_version: "full-quiz-3", total: 0, programs: [] };
/** By path, or by method and path. */
const SUCCESS: Record<string, unknown> = {
  "/api/questions/initial": { questions: [QUESTION] },
  "/api/questions/extended": { questions: [QUESTION] },
  [SUBMIT]: { profile_id: 1, profile_token: "synthetic-profile-token", match_type: "university", matches: [UNIVERSITY_MATCH] },
  "/api/submit/extended": { match_type: "program", comparison: COMPARISON, snapshot: "synthetic.snapshot", matches: [PROGRAM_MATCH] },
  [SAVE]: { success: true },
  "PUT /api/quiz/latest-results": { saved_at: "2026-01-02T03:04:05Z", comparison: COMPARISON },
  // This quiz has no programs to compare, so the account has no comparison.
  "/api/quiz/latest-results": { saved_at: null, comparison: null, snapshot: null },
};

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  sent = [];
  override = () => undefined;
  vi.stubGlobal("alert", vi.fn());
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    if (url.endsWith("/auth/me")) return Response.json(USER);
    if (url.endsWith("/auth/login")) {
      return Response.json({ access_token: "new-token", refresh_token: "new-refresh", token_type: "bearer", user: USER });
    }
    throw new Error(`unexpected fetch: ${url}`);
  }));
});

afterEach(() => vi.unstubAllGlobals());

function Location() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

async function renderApp({ token, path = "/quiz" }: { token?: string; path?: string } = {}) {
  if (token) localStorage.setItem("access_token", token);
  // The auth service reads the saved token when it is first imported.
  vi.resetModules();
  const { default: api } = await import("@/services/api");
  const { AuthProvider, useAuth } = await import("@/contexts/AuthContext");
  const { getCopy } = await import("@/i18n");
  const { ROUTES } = await import("@/lib/routes");
  const { default: Quiz } = await import("./Quiz");
  const { default: Login } = await import("./Login");

  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    const request: Sent = {
      url: config.url,
      authorization: config.headers.get("Authorization") ?? undefined,
      body: config.data ? JSON.parse(config.data) : {},
    };
    sent.push(request);
    const reply = override(request) ?? { status: 200, data: SUCCESS[`${config.method?.toUpperCase()} ${config.url}`] ?? SUCCESS[config.url ?? ""] };
    const response = { ...reply, statusText: "", headers: {}, config };
    if (reply.status >= 400) throw new AxiosError(`Status ${reply.status}`, undefined, config, null, response);
    return response;
  };

  const SignedInAs = () => <output data-testid="user">{useAuth().user?.username ?? "visitor"}</output>;
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Location />
        <SignedInAs />
        <Routes>
          <Route path={ROUTES.quiz} element={<Quiz />} />
          <Route path={ROUTES.login} element={<Login />} />
          <Route path="*" element={null} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
  await waitFor(() => expect(screen.getByTestId("user")).toHaveTextContent(token ? "synthetic" : "visitor"));
  return { copy: getCopy(), ROUTES };
}

type App = Awaited<ReturnType<typeof renderApp>>;
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const location = () => screen.getByTestId("location").textContent;
const pending = () => localStorage.getItem("pendingQuizSave");
const SAVED = "This quiz is saved in your account.";
const SIGNED_OUT = "Sign in or create an account and this quiz is saved in it.";
const NOT_SAVED = "We could not save this quiz in your account.";
const says = (text: string) =>
  waitFor(() => expect(screen.getAllByRole("status").map((element) => element.textContent).join(" ")).toContain(text));
/** From the results, through the link after the text for signed-out students. */
async function goToSignIn(app: App) {
  await says(SIGNED_OUT);
  fireEvent.click(screen.getByRole("link", { name: "Sign in" }));
  await waitFor(() => expect(location()).toBe(app.ROUTES.login));
}
const QUICK = { quiz_type: "initial", main_match: "Example University", quiz_answers: ANSWERS };
const FULL = { quiz_type: "extended", main_match: "Example Program", quiz_answers: ANSWERS };

async function answerAndSubmit({ copy }: App) {
  await screen.findByText(QUESTION.question);
  click("BACHELOR");
  click(copy.quiz.submit);
}

async function finishQuickQuiz(app: App) {
  await answerAndSubmit(app);
  await screen.findByText("Synthetic reasoning");
}

async function finishFullQuiz(app: App) {
  await finishQuickQuiz(app);
  click(app.copy.quiz.takeExtended);
  await answerAndSubmit(app);
  await screen.findByText("Synthetic program reasoning");
}

async function signIn() {
  fireEvent.change(document.querySelector("#username")!, { target: { value: "synthetic" } });
  fireEvent.change(document.querySelector("#password")!, { target: { value: "synthetic-pass-1" } });
  fireEvent.submit(document.querySelector("form")!);
}

describe("signed-in student", () => {
  it("submits the quiz with the token and without a user_id", async () => {
    const app = await renderApp({ token: "valid-token" });
    await finishQuickQuiz(app);
    expect(sentTo(SUBMIT)).toHaveLength(1);
    expect(sentTo(SUBMIT)[0].authorization).toBe("Bearer valid-token");
    expect(sentTo(SUBMIT)[0].body).not.toHaveProperty("user_id");
  });

  it("saves each finished quiz once, with the token and without a user_id", async () => {
    const app = await renderApp({ token: "valid-token" });
    await finishQuickQuiz(app);
    await says(SAVED);
    expect(sentTo(SAVE)).toHaveLength(1);
    expect(sentTo(SAVE)[0].body).toMatchObject(QUICK);
    click(app.copy.quiz.takeExtended);
    await answerAndSubmit(app);
    await screen.findByText("Synthetic program reasoning");
    await waitFor(() => expect(sentTo(SAVE)).toHaveLength(2));
    await says(SAVED);
    expect(sentTo(SAVE)[1].body).toMatchObject(FULL);
    for (const { authorization, body } of sentTo(SAVE)) {
      expect(authorization).toBe("Bearer valid-token");
      expect(body).not.toHaveProperty("user_id");
    }
    expect(sentTo(SAVE)).toHaveLength(2);
    expect(alert).not.toHaveBeenCalled();
  });

  it("stays on the results and says so when saving fails for another reason", async () => {
    const app = await renderApp({ token: "valid-token" });
    override = ({ url }) => (url === SAVE ? { status: 500, data: { detail: "synthetic failure" } } : undefined);
    await finishQuickQuiz(app);
    await says(NOT_SAVED);
    expect(document.body).not.toHaveTextContent("synthetic failure");
    expect(alert).not.toHaveBeenCalled();
    expect(location()).toBe(app.ROUTES.quiz);
    expect(screen.getByText("Synthetic reasoning")).toBeInTheDocument();
    expect(pending()).toBeNull();
  });
});

describe("token expired during the quiz", () => {
  const rejectExpired = ({ authorization }: Sent) => (authorization === "Bearer expired-token" ? EXPIRED : undefined);

  it("still shows the matches", async () => {
    const app = await renderApp({ token: "expired-token" });
    override = rejectExpired;
    await finishQuickQuiz(app);
    expect(sentTo(SUBMIT).map((request) => request.authorization)).toEqual(["Bearer expired-token", undefined]);
  });

  it.each([
    { quizType: "quick", finish: finishQuickQuiz, expected: [QUICK] },
    { quizType: "full", finish: finishFullQuiz, expected: [QUICK, FULL] },
  ])("counts a 401 for the $quizType quiz as signed out, and saves with the new token after signing in again", async ({ finish, expected }) => {
    const app = await renderApp({ token: "expired-token" });
    override = rejectExpired;
    await finish(app);
    await goToSignIn(app);
    expect(pending()).toBeNull();
    expect(alert).not.toHaveBeenCalled();
    await signIn();
    await waitFor(() => expect(location()).toBe(app.ROUTES.quiz));
    await says(SAVED);
    const accepted = sentTo(SAVE).filter(({ authorization }) => authorization === "Bearer new-token");
    expect(accepted.map(({ body }) => body)).toEqual(expected.map((body) => expect.objectContaining(body)));
    expect(pending()).toBeNull();
  });
});

describe("visitor", () => {
  it("gets matches, and nothing is sent or stored for an account", async () => {
    const app = await renderApp();
    await finishQuickQuiz(app);
    expect(sentTo(SUBMIT)).toHaveLength(1);
    expect(sentTo(SUBMIT)[0].authorization).toBeUndefined();
    expect(sentTo(SUBMIT)[0].body).not.toHaveProperty("user_id");
    await goToSignIn(app);
    expect(pending()).toBeNull();
    expect(sentTo(SAVE)).toEqual([]);
  });

  it("has the quiz saved with the token, without a user_id, after signing in", async () => {
    const app = await renderApp();
    await finishQuickQuiz(app);
    await goToSignIn(app);
    await signIn();
    await waitFor(() => expect(location()).toBe(app.ROUTES.quiz));
    await says(SAVED);
    expect(sentTo(SAVE)).toHaveLength(1);
    expect(sentTo(SAVE)[0].authorization).toBe("Bearer new-token");
    expect(sentTo(SAVE)[0].body).not.toHaveProperty("user_id");
    expect(sentTo(SAVE)[0].body).toMatchObject(QUICK);
    expect(pending()).toBeNull();
  });
});
