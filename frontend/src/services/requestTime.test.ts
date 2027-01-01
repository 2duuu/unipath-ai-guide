/** A request waits while the server wakes, which takes about a minute (docs/decisions/0038-hosting-on-free-plans.md). */
import { expect, it } from "vitest";
import type { InternalAxiosRequestConfig } from "axios";
import api, { getStats } from "./api";

it("the API client waits up to 90 seconds", async () => {
  const sent: InternalAxiosRequestConfig[] = [];
  api.defaults.adapter = async (config: InternalAxiosRequestConfig) => {
    sent.push(config);
    return { status: 200, data: {}, statusText: "", headers: {}, config };
  };
  await getStats();
  expect(sent.map(({ timeout }) => timeout)).toEqual([90_000]);
});
