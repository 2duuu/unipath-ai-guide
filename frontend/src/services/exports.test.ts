/** requestComparisonExport (docs/contracts.md, "Export"). The API client is real; only HTTP is fake. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { SNAPSHOT, exportOf } from "@/test/comparisonFixtures";

const URL = "/api/exports/comparison";
const REPLY = exportOf("pdf");
let sent: InternalAxiosRequestConfig[];
let status: number;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem("access_token", "synthetic-access");
  sent = [];
  status = 200;
});

/** Opens a tab with the token that is stored now. */
async function load() {
  vi.resetModules();
  const { default: api, ApiError } = await import("./api");
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push(config);
    const response = { status, data: status === 200 ? REPLY : { detail: "Synthetic" }, statusText: "", headers: {}, config };
    if (status !== 200) throw new AxiosError(`Status ${status}`, undefined, config, null, response);
    return response;
  };
  return { ...(await import("./exports")), ApiError };
}

describe("requestComparisonExport", () => {
  it.each([
    { format: "pdf" as const, program_ids: [31, 7] },
    { format: "xlsx" as const },
  ])("posts exactly what it is given with the saved token: %j", async (request) => {
    const { requestComparisonExport } = await load();

    expect(await requestComparisonExport({ ...request, snapshot: SNAPSHOT })).toEqual(REPLY);
    expect(sent).toHaveLength(1);
    const [config] = sent;
    expect([config.method, config.url, config.params]).toEqual(["post", URL, undefined]);
    expect(JSON.parse(config.data)).toEqual({ ...request, snapshot: SNAPSHOT });
    expect(config.headers.get("Authorization")).toBe("Bearer synthetic-access");
  });

  it("throws a 401 without a request when there is no saved token", async () => {
    const { requestComparisonExport, ApiError } = await load();
    localStorage.removeItem("access_token");

    const error = await requestComparisonExport({ format: "xlsx", snapshot: SNAPSHOT }).catch((reason) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(401);
    expect(sent).toEqual([]);
  });

  it.each([400, 401, 403, 404, 422, 500])("throws an ApiError with status %i", async (failure) => {
    const { requestComparisonExport, ApiError } = await load();
    status = failure;

    const error = await requestComparisonExport({ format: "xlsx", snapshot: SNAPSHOT }).catch((reason) => reason);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(failure);
  });
});
