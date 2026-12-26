import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InternalAxiosRequestConfig } from "axios";

interface SentRequest {
  method: string;
  url: string;
  authorization: string | null;
  body: unknown;
}

type Reply = { status: number; body: unknown } | "network failure";

/**
 * Loads the service with both fetch and axios stubbed, because the contract does not
 * say which one it uses. Returns the service and the requests it sends.
 */
const loadService = async (reply: Reply, language = "en") => {
  const sent: SentRequest[] = [];

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(new URL(String(input), "http://localhost"), init);
    sent.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.get("Authorization"),
      body: await request.json(),
    });
    if (reply === "network failure") throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify(reply.body), { status: reply.status });
  });

  vi.resetModules();
  const { default: axios, AxiosError } = await import("axios");
  axios.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push({
      method: (config.method ?? "get").toUpperCase(),
      url: axios.getUri(config),
      authorization: String(config.headers.get("Authorization")),
      body: JSON.parse(config.data),
    });
    if (reply === "network failure") throw new AxiosError("Network Error", "ERR_NETWORK", config);
    const response = { data: reply.body, status: reply.status, statusText: "", headers: {}, config };
    if (reply.status >= 400) {
      throw new AxiosError(`Request failed with status code ${reply.status}`, undefined, config, null, response);
    }
    return response;
  };

  (await import("@/i18n")).setLanguage(language);
  const { explainResults } = await import("@/services/llm");
  return { explainResults, sent };
};

describe("explainResults", () => {
  beforeEach(() => localStorage.setItem("access_token", "synthetic-token"));

  afterEach(() => {
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("posts only the saved result ID with the saved access token", async () => {
    const body = { schema_version: "1", quiz_result_id: 12, method: "deterministic" };
    const { explainResults, sent } = await loadService({ status: 200, body });

    await expect(explainResults(12)).resolves.toEqual(body);

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ method: "POST", authorization: "Bearer synthetic-token" });
    expect(sent[0].url).toMatch(/\/api\/llm\/explain-results$/);
    expect(sent[0].body).toEqual({ quiz_result_id: 12 });
  });

  it("fails without a request when no access token is saved", async () => {
    localStorage.clear();
    const { explainResults, sent } = await loadService({ status: 200, body: {} });

    await expect(explainResults(12)).rejects.toThrow(/\w/);
    expect(sent).toHaveLength(0);
  });

  it.each<[string, Reply]>([
    ["401", { status: 401, body: { detail: "Could not validate credentials" } }],
    ["403", { status: 403, body: { detail: "Your package does not include this feature" } }],
    ["404", { status: 404, body: { detail: "Quiz result not found" } }],
    ["422", { status: 422, body: { detail: [{ loc: ["body", "quiz_result_id"], msg: "invalid", type: "int" }] } }],
    ["500", { status: 500, body: { detail: "Traceback: synthetic internals" } }],
    ["a network failure", "network failure"],
  ])("throws a readable Error for %s", async (_name, reply) => {
    const { explainResults } = await loadService(reply);

    const error = await explainResults(12).then(
      () => null,
      (reason: unknown) => reason,
    );

    expect(error).toBeInstanceOf(Error);
    const { message } = error as Error;
    expect(message).toMatch(/\w/);
    expect(message).not.toMatch(/traceback|internals|\[object|status code|network error|failed to fetch/i);
  });

  it("says that a result of an older quiz cannot be explained, without asking to try again", async () => {
    const messageIn = async (language: string) => {
      const { explainResults } = await loadService({ status: 409, body: { detail: "Synthetic raw detail" } }, language);
      return explainResults(12).then(() => "", (error: Error) => error.message);
    };
    // docs/decisions/0028-free-explanations.md
    expect(await messageIn("en")).toBe("This result is from an older quiz that we can no longer explain.");
    expect(await messageIn("ro")).not.toMatch(/raw detail|încearcă|încerca/i);
  });

  it.each([401, 403, 404, 409, 500])("explains a %i error in the selected language", async (status) => {
    const messageIn = async (language: string) => {
      const { explainResults } = await loadService({ status, body: { detail: "Synthetic detail" } }, language);
      return explainResults(12).then(
        () => "",
        (error: Error) => error.message,
      );
    };

    const [english, romanian] = [await messageIn("en"), await messageIn("ro")];

    expect(english).toMatch(/\w/);
    expect(romanian).toMatch(/\w/);
    expect(romanian).not.toBe(english);
  });
});
