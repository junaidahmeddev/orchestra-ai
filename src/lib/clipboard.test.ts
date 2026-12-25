import { describe, it, expect, vi, afterEach } from "vitest";
import { copyTextToClipboard } from "./clipboard";

describe("copyTextToClipboard", () => {
  const originalNavigator = globalThis.navigator;

  afterEach(() => {
    Object.defineProperty(globalThis, "navigator", {
      value: originalNavigator,
      configurable: true,
    });
  });

  it("should return true when navigator.clipboard.writeText succeeds", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined);
    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText } },
      configurable: true,
    });

    await expect(copyTextToClipboard("hello output")).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello output");
  });

  it("should return false when clipboard API is unavailable or writeText rejects", async () => {
    Object.defineProperty(globalThis, "navigator", {
      value: {},
      configurable: true,
    });
    await expect(copyTextToClipboard("hello")).resolves.toBe(false);

    const writeText = vi.fn().mockRejectedValueOnce(new Error("Permission denied"));
    Object.defineProperty(globalThis, "navigator", {
      value: { clipboard: { writeText } },
      configurable: true,
    });
    await expect(copyTextToClipboard("hello")).resolves.toBe(false);
  });
});
