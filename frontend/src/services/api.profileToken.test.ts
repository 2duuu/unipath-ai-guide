/**
 * The full quiz and feedback identify the quiz profile by a signed token in a header
 * (docs/decisions/0007-quiz-profile-tokens.md). Requests are answered by a fake axios
 * adapter, so the tests see exactly what would be sent, without a network.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import api, { ApiError, getExtendedQuestions, submitExtendedQuiz, submitFeedback } from "./api";

const TOKEN = "synthetic.profile.token";
const ANSWERS = { answers: [{ question_id: "stem_focus", answer: "computer_science" }] };
const FEEDBACK = { rating: 5, helpful: true, comments: "Synthetic comment" };

const CALLS = [
  { name: "getExtendedQuestions", url: "/api/questions/extended", method: "get", body: undefined,
    send: () => getExtendedQuestions(TOKEN) },
  { name: "submitExtendedQuiz", url: "/api/submit/extended", method: "post", body: ANSWERS,
    send: () => submitExtendedQuiz(ANSWERS, TOKEN) },
  { name: "submitFeedback", url: "/api/feedback", method: "post", body: FEEDBACK,
    send: () => submitFeedback(FEEDBACK, TOKEN) },
];

let sent: InternalAxiosRequestConfig[];
let status: number;

beforeEach(() => {
  localStorage.clear();
  sent = [];
  status = 200;
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push(config);
    const response = { status, data: { detail: "Synthetic detail" }, statusText: "", headers: {}, config };
    if (status >= 400) throw new AxiosError(`Status ${status}`, undefined, config, null, response);
    return response;
  };
});

describe.each(CALLS)("$name", ({ url, method, body, send }) => {
  it("sends the token in the header, and never in the URL or body", async () => {
    await send();

    expect(sent).toHaveLength(1);
    const [config] = sent;
    expect(config.method).toBe(method);
    expect(config.headers.get("X-Quiz-Profile-Token")).toBe(TOKEN);
    expect(api.getUri(config)).toBe(url);
    expect(config.data && JSON.parse(config.data)).toEqual(body);
  });

  it.each([403, 404, 500])("reports a %i error with its status and is not retried", async (failure) => {
    status = failure;

    const error = await send().then(() => null, (reason: unknown) => reason);

    expect(error).toBeInstanceOf(ApiError);
    // The server's text is hidden for a 5xx (docs/decisions/0009-login-limits-and-errors.md).
    const message = failure >= 500 ? "Something went wrong. Please try again." : "Synthetic detail";
    expect(error).toMatchObject({ status: failure, message });
    expect(sent).toHaveLength(1);
  });
});
