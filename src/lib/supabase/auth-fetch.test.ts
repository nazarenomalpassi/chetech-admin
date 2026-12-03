import { describe, expect, it, vi } from "vitest";
import { createAuthRetryFetch, isSessionRefreshRequest } from "./auth-fetch";

const refreshUrl = "https://base.example/auth/v1/token?grant_type=refresh_token";
const reply = (status: number) => new Response("{}", { status });

describe("session refresh fetch", () => {
  it("recognizes only the refresh token request", () => {
    expect(isSessionRefreshRequest(refreshUrl)).toBe(true);
    expect(isSessionRefreshRequest(new URL(refreshUrl))).toBe(true);
    expect(isSessionRefreshRequest("https://base.example/auth/v1/token?grant_type=password")).toBe(
      false
    );
    expect(isSessionRefreshRequest("https://base.example/rest/v1/rpc/workshop_read_page")).toBe(
      false
    );
  });

  it("retries a refresh that collided with another one until it succeeds", async () => {
    const base = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(reply(409))
      .mockResolvedValueOnce(reply(409))
      .mockResolvedValueOnce(reply(200));
    const sleep = vi.fn(async (_ms: number) => undefined);
    const response = await createAuthRetryFetch(base, [1, 2, 3], sleep)(refreshUrl, {
      method: "POST",
      body: '{"refresh_token":"x"}'
    });
    expect(response.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(3);
    expect(base.mock.calls[2][1]).toEqual({ method: "POST", body: '{"refresh_token":"x"}' });
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1, 2]);
  });

  it("gives up after the last retry and returns the conflict", async () => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(reply(409));
    const response = await createAuthRetryFetch(base, [1, 2], async () => undefined)(refreshUrl);
    expect(response.status).toBe(409);
    expect(base).toHaveBeenCalledTimes(3);
  });

  it("never retries other requests or other errors", async () => {
    const base = vi.fn<typeof fetch>().mockResolvedValue(reply(409));
    await createAuthRetryFetch(base, [1], async () => undefined)(
      "https://base.example/rest/v1/rpc/workshop_save"
    );
    expect(base).toHaveBeenCalledTimes(1);
    const refreshBase = vi.fn<typeof fetch>().mockResolvedValue(reply(400));
    await createAuthRetryFetch(refreshBase, [1], async () => undefined)(refreshUrl);
    expect(refreshBase).toHaveBeenCalledTimes(1);
  });
});
