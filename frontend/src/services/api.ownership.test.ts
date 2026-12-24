/**
 * Quiz requests identify the student by access token only, never by a user_id
 * (docs/decisions/0006-quiz-ownership.md). Requests are answered by a fake axios
 * adapter, so the tests see exactly what would be sent, without a network.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";

const SUBMISSION = { answers: [{ question_id: "program_duration", answer: "bachelor" }] };
const MATCHES = { profile_id: 1, match_type: "university", matches: [] };
const ATTEMPT = {
  quiz_type: "initial" as const,
  num_questions: 1,
  main_match: "Example University",
  score_percentage: 80,
  matched_universities: ["Example University"],
  quiz_answers: { program_duration: "bachelor" },
};
type Api = typeof import("./api");
let submitInitialQuiz: Api["submitInitialQuiz"];
let save: () => Promise<unknown>;

type Reply = { status: number; data: unknown } | "network-error";
let replies: Reply[];
let sent: { url?: string; authorization: unknown; body: unknown }[];

const failure = (status: number, detail: string): Reply => ({ status, data: { detail } });
const ok = (data: unknown): Reply => ({ status: 200, data });

/** What the client reports: the server's text is hidden for a 5xx (docs/decisions/0009). */
const reported = (status: number, detail: string) =>
  status >= 500 ? "Something went wrong. Please try again." : detail;

beforeEach(() => {
  localStorage.clear();
  replies = [];
  sent = [];
});

/** Opens a tab, signed in with this token or signed out. */
async function openTab(token?: string) {
  if (token) localStorage.setItem("access_token", token);
  vi.resetModules();
  const api = await import("./api");
  submitInitialQuiz = api.submitInitialQuiz;
  save = () => api.saveQuizAttempt(ATTEMPT as unknown as Parameters<Api["saveQuizAttempt"]>[0]);
  api.default.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push({
      url: config.url,
      authorization: config.headers.get("Authorization") ?? undefined,
      body: JSON.parse(config.data),
    });
    const reply = replies.shift();
    if (!reply) throw new Error("unexpected extra request");
    if (reply === "network-error") throw new AxiosError("Network Error", "ERR_NETWORK", config);
    const response = { ...reply, statusText: "", headers: {}, config };
    if (reply.status >= 400) {
      throw new AxiosError(`Status ${reply.status}`, undefined, config, null, response);
    }
    return response;
  };
}

describe("submitInitialQuiz", () => {
  const url = "/api/submit/initial";

  it("sends the saved access token", async () => {
    await openTab("synthetic-token");
    replies = [ok(MATCHES)];
    await expect(submitInitialQuiz(SUBMISSION)).resolves.toEqual(MATCHES);
    expect(sent).toEqual([{ url, authorization: "Bearer synthetic-token", body: SUBMISSION }]);
  });

  it("sends no Authorization header without a saved token", async () => {
    await openTab();
    replies = [ok(MATCHES)];
    await submitInitialQuiz(SUBMISSION);
    expect(sent).toEqual([{ url, authorization: undefined, body: SUBMISSION }]);
  });

  it("retries once without the token when it is rejected with 401", async () => {
    await openTab("expired-token");
    replies = [failure(401, "Could not validate credentials"), ok(MATCHES)];
    await expect(submitInitialQuiz(SUBMISSION)).resolves.toEqual(MATCHES);
    expect(sent).toEqual([
      { url, authorization: "Bearer expired-token", body: SUBMISSION },
      { url, authorization: undefined, body: SUBMISSION },
    ]);
  });

  it.each([401, 500])("does not retry again when the anonymous retry fails with %i", async (status) => {
    await openTab("expired-token");
    replies = [failure(401, "Could not validate credentials"), failure(status, "retry failed")];
    await expect(submitInitialQuiz(SUBMISSION)).rejects.toThrow(reported(status, "retry failed"));
    expect(sent).toHaveLength(2);
  });

  it("does not retry a 401 when no token was sent", async () => {
    await openTab();
    replies = [failure(401, "Not authenticated")];
    await expect(submitInitialQuiz(SUBMISSION)).rejects.toThrow("Not authenticated");
    expect(sent).toHaveLength(1);
  });

  it.each([403, 422, 500])("does not retry a %i error", async (status) => {
    await openTab("synthetic-token");
    replies = [failure(status, "synthetic failure")];
    await expect(submitInitialQuiz(SUBMISSION)).rejects.toThrow(reported(status, "synthetic failure"));
    expect(sent).toHaveLength(1);
  });

  it("does not retry a network error", async () => {
    await openTab("synthetic-token");
    replies = ["network-error"];
    await expect(submitInitialQuiz(SUBMISSION)).rejects.toMatchObject({ name: "ApiError", status: undefined });
    expect(sent).toHaveLength(1);
  });
});

describe("saveQuizAttempt", () => {
  const url = "/api/quiz/save-attempt";

  it("sends the saved access token", async () => {
    await openTab("synthetic-token");
    replies = [ok({ success: true })];
    await save();
    expect(sent).toEqual([{ url, authorization: "Bearer synthetic-token", body: ATTEMPT }]);
  });

  it("does not send a made-up token when none is saved", async () => {
    await openTab();
    replies = [failure(401, "Not authenticated")];
    await expect(save()).rejects.toThrow("Not authenticated");
    expect(sent).toEqual([{ url, authorization: undefined, body: ATTEMPT }]);
  });

  it("is never retried anonymously after a 401", async () => {
    await openTab("expired-token");
    replies = [failure(401, "Could not validate credentials")];
    await expect(save()).rejects.toThrow("Could not validate credentials");
    expect(sent).toHaveLength(1);
  });
});
