import { describe, expect, it, vi } from "vitest";
import { createRetryableLoader } from "./retryable-loader";

describe("retryable imports", () => {
  it("shares concurrent requests and caches the successful result", async () => {
    const load = vi.fn(async () => ({ ready: true }));
    const get = createRetryableLoader(load);
    const first = get();
    expect(get()).toBe(first);
    await expect(first).resolves.toEqual({ ready: true });
    expect(get()).toBe(first);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("allows retry after failed module loading", async () => {
    const load = vi.fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce("ready");
    const get = createRetryableLoader(load);
    await expect(get()).rejects.toThrow("network");
    await expect(get()).resolves.toBe("ready");
    expect(load).toHaveBeenCalledTimes(2);
  });
});
