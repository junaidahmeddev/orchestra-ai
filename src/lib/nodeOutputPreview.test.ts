import { describe, it, expect } from "vitest";
import { formatNodeOutputPreview } from "./nodeOutputPreview";

describe("formatNodeOutputPreview", () => {
  it("should return empty string when output is null or undefined", () => {
    expect(formatNodeOutputPreview(null)).toBe("");
    expect(formatNodeOutputPreview(undefined)).toBe("");
  });

  it("should format numeric (including 0) and boolean (including false) results cleanly", () => {
    expect(formatNodeOutputPreview({ result: 0, format: "json" })).toBe("0");
    expect(formatNodeOutputPreview({ result: 42, format: "json" })).toBe("42");
    expect(formatNodeOutputPreview({ result: false, format: "json" })).toBe("false");
    expect(formatNodeOutputPreview({ result: true, format: "json" })).toBe("true");
  });

  it("should fall back to HTTP status when integration result is an empty string (e.g. 204 No Content)", () => {
    expect(
      formatNodeOutputPreview(
        { status: 204, statusText: "No Content", result: "" },
        { maxLength: 50 }
      )
    ).toBe("HTTP 204 No Content");

    expect(
      formatNodeOutputPreview({ status: 200, statusText: "", result: "" })
    ).toBe("HTTP 200");
  });

  it("should prefer non-empty result, text, or output over HTTP status or full wrapper JSON", () => {
    expect(
      formatNodeOutputPreview({
        status: 200,
        statusText: "OK",
        result: { received: true },
      })
    ).toBe('{"received":true}');

    expect(
      formatNodeOutputPreview(
        { text: "AI reply", provider: "GEMINI" },
        { maxLength: 60 }
      )
    ).toBe("AI reply");

    expect(
      formatNodeOutputPreview({ output: "Fallback output field" })
    ).toBe("Fallback output field");
  });

  it("should pretty-print object results when pretty option is true", () => {
    expect(
      formatNodeOutputPreview(
        { result: { ok: true, count: 2 }, isFinalOutput: true },
        { pretty: true }
      )
    ).toBe('{\n  "ok": true,\n  "count": 2\n}');
  });

  it("should truncate preview text beyond maxLength with ellipsis", () => {
    const longText = "a".repeat(60);
    expect(
      formatNodeOutputPreview({ result: longText }, { maxLength: 50 })
    ).toBe("a".repeat(50) + "...");
  });
});

