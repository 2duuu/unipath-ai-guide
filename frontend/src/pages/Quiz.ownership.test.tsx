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

const SUCCESS: Record<string, unknown> = {
  "/api/questions/initial": { questions: [QUESTION] },
  "/api/questions/extended": { questions: [QUESTION] },
  [SUBMIT]: { profile_id: 1, profile_token: "synthetic-profile-token", match_type: "university", matches: [UNIVERSITY_MATCH] },
  "/api/submit/extended": { match_type: "program", comparison: { schema_version: "1", scoring_version: "full-quiz-3", total: 0, programs: [] }, snapshot: "synthetic.snapshot", matches: [PROGRAM_MATCH] },
  [SAVE]: { success: true },
};

beforeEach(() => {
  localStorage.clear();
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
    const reply = override(request) ?? { status: 200, data: SUCCESS[config.url ?? ""] };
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
const pending = () => JSON.parse(localStorage.getItem("pendingQuizSave") ?? "null");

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

  it("saves the quiz with the token and without a user_id", async () => {
    const app = await renderApp({ token: "valid-token" });
    await finishQuickQuiz(app);
    click(app.copy.quiz.saveQuick);
    await waitFor(() => expect(alert).toHaveBeenCalledWith(app.copy.quiz.savedAlert));
    expect(sentTo(SAVE)).toHaveLength(1);
    expect(sentTo(SAVE)[0].authorization).toBe("Bearer valid-token");
    expect(sentTo(SAVE)[0].body).not.toHaveProperty("user_id");
    expect(sentTo(SAVE)[0].body).toMatchObject({ quiz_type: "initial", main_match: "Example University", quiz_answers: ANSWERS });
  });

  it("stays on the results and shows the error when saving fails for another reason", async () => {
    const app = await renderApp({ token: "valid-token" });
    override = ({ url }) => (url === SAVE ? { status: 500, data: { detail: "synthetic failure" } } : undefined);
    await finishQuickQuiz(app);
    click(app.copy.quiz.saveQuick);
    await waitFor(() => expect(alert).toHaveBeenCalledWith(app.copy.quiz.saveFailed(app.copy.common.genericError)));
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
    { quizType: "initial", finish: finishQuickQuiz, button: "saveQuick" as const, matches: [UNIVERSITY_MATCH] },
    { quizType: "extended", finish: finishFullQuiz, button: "saveFull" as const, matches: [PROGRAM_MATCH] },
  ])("keeps the $quizType quiz as pending and goes to sign-in when saving gets 401", async ({ quizType, finish, button, matches }) => {
    const app = await renderApp({ token: "expired-token" });
    override = ({ url }) => (url === SAVE ? EXPIRED : undefined);
    await finish(app);
    click(app.copy.quiz[button]);
    await waitFor(() => expect(location()).toBe(`${app.ROUTES.login}?redirect=quiz-save`));
    expect(pending()).toMatchObject({ quizType, answers: ANSWERS, matches, profileId: 1 });
    expect(alert).not.toHaveBeenCalled();
  });

  it("saves the pending quiz with the new token after signing in again", async () => {
    const app = await renderApp({ token: "expired-token" });
    override = ({ url, authorization }) => (url === SAVE && authorization !== "Bearer new-token" ? EXPIRED : undefined);
    await finishQuickQuiz(app);
    click(app.copy.quiz.saveQuick);
    await waitFor(() => expect(location()).toBe(`${app.ROUTES.login}?redirect=quiz-save`));
    await signIn();
    await waitFor(() => expect(location()).toBe(app.ROUTES.account));
    expect(sentTo(SAVE).at(-1)?.authorization).toBe("Bearer new-token");
    expect(pending()).toBeNull();
  });
});

describe("visitor", () => {
  it("gets matches, then goes to sign-in with the quiz pending when saving", async () => {
    const app = await renderApp();
    await finishQuickQuiz(app);
    expect(sentTo(SUBMIT)).toHaveLength(1);
    expect(sentTo(SUBMIT)[0].authorization).toBeUndefined();
    expect(sentTo(SUBMIT)[0].body).not.toHaveProperty("user_id");
    click(app.copy.quiz.saveQuick);
    await waitFor(() => expect(location()).toBe(`${app.ROUTES.login}?redirect=quiz-save`));
    expect(pending()).toMatchObject({ quizType: "initial", answers: ANSWERS });
    expect(sentTo(SAVE)).toEqual([]);
  });

  it("has the pending quiz saved with the token, without a user_id, after signing in", async () => {
    const app = await renderApp();
    await finishQuickQuiz(app);
    click(app.copy.quiz.saveQuick);
    await waitFor(() => expect(location()).toBe(`${app.ROUTES.login}?redirect=quiz-save`));
    await signIn();
    await waitFor(() => expect(location()).toBe(app.ROUTES.account));
    expect(sentTo(SAVE)).toHaveLength(1);
    expect(sentTo(SAVE)[0].authorization).toBe("Bearer new-token");
    expect(sentTo(SAVE)[0].body).not.toHaveProperty("user_id");
    expect(sentTo(SAVE)[0].body).toMatchObject({ quiz_type: "initial", quiz_answers: ANSWERS });
    expect(pending()).toBeNull();
  });
});
