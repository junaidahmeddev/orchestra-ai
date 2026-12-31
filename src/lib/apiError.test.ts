import { describe, it, expect } from "vitest";
import { readApiError } from "./apiError";

describe("readApiError", () => {
  it("should return trimmed error string when response contains JSON { error }", async () => {
    const res = new Response(
      JSON.stringify({ error: "  API Key is required  " }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );

    await expect(readApiError(res, "Fallback error")).resolves.toBe(
      "API Key is required"
    );
  });

  it("should return fallbackMessage when response body is non-JSON HTML or empty", async () => {
    const htmlRes = new Response("<html>502 Bad Gateway</html>", {
      status: 502,
      headers: { "Content-Type": "text/html" },
    });
    await expect(readApiError(htmlRes, "Failed to save API key")).resolves.toBe(
      "Failed to save API key"
    );

    const emptyRes = new Response("", { status: 500 });
    await expect(
      readApiError(emptyRes, "Failed to delete API key")
    ).resolves.toBe("Failed to delete API key");
  });

  it("should return fallbackMessage when JSON error field is blank or missing", async () => {
    const res = new Response(JSON.stringify({ error: "   " }), { status: 400 });
    await expect(readApiError(res, "Request failed")).resolves.toBe(
      "Request failed"
    );
  });
});
