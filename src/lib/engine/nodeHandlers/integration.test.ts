import { describe, it, expect, vi, beforeEach } from "vitest";
import { substituteVariables, handleIntegration } from "./integration";

describe("Integration Node Variable Substitution (substituteVariables)", () => {
  it("should replace {{previous_output}} with upstream result string", () => {
    const template = '{"content": "AI generated message: {{previous_output}}"}';
    const data = { result: "Hello World from Gemini AI" };

    const output = substituteVariables(template, data);
    expect(output).toBe('{"content": "AI generated message: Hello World from Gemini AI"}');
  });

  it("should replace {{result}} and {{custom_key}} placeholders", () => {
    const template = '{"title": "{{title}}", "body": "{{result}}"}';
    const data = { title: "Daily Summary", result: "All systems operational" };

    const output = substituteVariables(template, data);
    expect(output).toBe('{"title": "Daily Summary", "body": "All systems operational"}');
  });

  it("should safely escape newlines and quotes inside JSON strings", () => {
    const template = '{"content": "{{previous_output}}"}';
    const data = { result: 'Line 1\nLine 2 with "quotes"' };

    const output = substituteVariables(template, data);
    // Should be valid JSON
    const parsed = JSON.parse(output);
    expect(parsed.content).toBe('Line 1\nLine 2 with "quotes"');
  });

  it("should safely escape nested object values when substituted inside JSON string templates", () => {
    const template = '{"payload": "{{meta}}"}';
    const data = { meta: { status: "active", count: 42 } };

    const output = substituteVariables(template, data);
    const parsed = JSON.parse(output);
    expect(JSON.parse(parsed.payload)).toEqual({ status: "active", count: 42 });
  });

  it("should replace hyphenated placeholders like {{previous-output}} and {{user-id}}", () => {
    const template = '{"user": "{{user-id}}", "msg": "{{previous-output}}"}';
    const data = { "user-id": "usr-99", result: "Task complete" };

    const output = substituteVariables(template, data);
    const parsed = JSON.parse(output);
    expect(parsed.user).toBe("usr-99");
    expect(parsed.msg).toBe("Task complete");
  });

  it("should resolve node-id scoped dot notation variables like {{node_1.result}}", () => {
    const template = '{"answer": "{{node_1.result}}"}';
    const data = { node_1: { result: "Output from Node 1" } };

    const output = substituteVariables(template, data);
    const parsed = JSON.parse(output);
    expect(parsed.answer).toBe("Output from Node 1");
  });

  it("should handle null or undefined data payload gracefully without throwing TypeError", () => {
    const template = '{"message": "Hello {{name}}"}';
    const output = substituteVariables(template, undefined as any);
    expect(output).toBe('{"message": "Hello {{name}}"}');
  });

  it("should substitute numeric (including zero) and boolean upstream result values cleanly into {{previous_output}}", () => {
    expect(substituteVariables("Count: {{previous_output}}", { result: 0 })).toBe("Count: 0");
    expect(substituteVariables("Total: {{previous_output}}", { result: 42 })).toBe("Total: 42");
    expect(substituteVariables("Flag: {{previous_output}}", { result: false })).toBe("Flag: false");
    expect(substituteVariables("Flag: {{previous_output}}", { result: true })).toBe("Flag: true");
  });

  it("should not leak Object prototype properties like {{toString}} or {{constructor}}", () => {
    expect(substituteVariables("Value: {{toString}}", {})).toBe("Value: {{toString}}");
    expect(substituteVariables("Value: {{constructor}}", {})).toBe("Value: {{constructor}}");
    expect(substituteVariables("Value: {{valueOf}}", {})).toBe("Value: {{valueOf}}");
  });
});

describe("Integration Node Handler (handleIntegration)", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("should throw error if endpoint URL is missing", async () => {
    await expect(
      handleIntegration({
        nodeId: "node-integration-1",
        config: { method: "POST" },
        data: {},
      })
    ).rejects.toThrow(/requires an Endpoint URL/i);
  });

  it("should dispatch real POST request to endpoint with substituted body template", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 204,
      statusText: "No Content",
      text: async () => "",
    } as Response);

    const result = await handleIntegration({
      nodeId: "node-webhook-1",
      config: {
        method: "POST",
        endpoint: "https://discord.com/api/webhooks/123/abc",
        body: '{"content": "AI Answer: {{previous_output}}"}',
      },
      data: { result: "Gemini AI response text" },
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://discord.com/api/webhooks/123/abc",
      expect.objectContaining({
        method: "POST",
        body: '{"content": "AI Answer: Gemini AI response text"}',
      })
    );

    expect(result.output.status).toBe(204);
    expect(result.output.sentBody).toEqual({
      content: "AI Answer: Gemini AI response text",
    });
  });

  it("should attach X-Orchestra-Signature HMAC-SHA256 headers when signingSecret is configured", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => '{"received": true}',
    } as Response);

    const result = await handleIntegration({
      nodeId: "node-hmac-1",
      config: {
        method: "POST",
        endpoint: "https://api.example.com/webhook",
        body: '{"event": "workflow_complete"}',
        signingSecret: "whsec_test_secret_key_123",
      },
      data: {},
    });

    expect(fetchSpy).toHaveBeenCalled();
    const fetchCallArgs = fetchSpy.mock.calls[0]?.[1];
    const headers = (fetchCallArgs?.headers || {}) as Record<string, string>;

    expect(headers["X-Orchestra-Timestamp"]).toBeDefined();
    expect(headers["X-Orchestra-Signature"]).toMatch(/^t=\d+,v1=[a-f0-9]{64}$/);
    expect(result.output?.signature).toBe(headers["X-Orchestra-Signature"]);
    expect(result.output?.signedTimestamp).toBeDefined();
  });

  it("should safely construct default POST body when body is omitted and data is undefined", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => '{"ok": true}',
    } as Response);

    const result = await handleIntegration({
      nodeId: "node-default-body",
      config: {
        method: "POST",
        endpoint: "https://example.com/webhook",
      },
      data: undefined as any,
    });

    expect(fetchSpy).toHaveBeenCalled();
    expect(result.output.sentBody).toEqual({
      content: "Orchestra-AI Workflow Event",
      output: {},
    });
  });

  it("should reject invalid or non-HTTP endpoint URLs without calling fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await expect(
      handleIntegration({
        nodeId: "node-invalid-url",
        config: { method: "POST", endpoint: "not-a-valid-url" },
        data: {},
      })
    ).rejects.toThrow(/Invalid Integration Endpoint URL/i);

    await expect(
      handleIntegration({
        nodeId: "node-file-url",
        config: { method: "GET", endpoint: "file:///etc/passwd" },
        data: {},
      })
    ).rejects.toThrow(/Only http:\/\/ and https:\/\/ endpoints are allowed/i);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("should omit Content-Type header and body on GET requests", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => '{"items": []}',
    } as Response);

    await handleIntegration({
      nodeId: "node-get-1",
      config: {
        method: "GET",
        endpoint: "https://api.example.com/items?q={{query}}",
        body: '{"ignored": true}',
      },
      data: { query: "test" },
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "https://api.example.com/items?q=test",
      expect.objectContaining({
        method: "GET",
        body: undefined,
      })
    );
    const headers = (fetchSpy.mock.calls[0]?.[1]?.headers || {}) as Record<
      string,
      string
    >;
    expect(headers["Content-Type"]).toBeUndefined();
  });

  it("should fall through empty-string result to output/text for {{previous_output}} and default POST body", async () => {
    expect(
      substituteVariables("Msg: {{previous_output}}", {
        result: "",
        text: "Recovered AI output",
      })
    ).toBe("Msg: Recovered AI output");

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
      ok: true,
      status: 200,
      statusText: "OK",
      text: async () => '{"ok": true}',
    } as Response);

    const res = await handleIntegration({
      nodeId: "node-empty-result-fallback",
      config: {
        method: "POST",
        endpoint: "https://example.com/webhook",
      },
      data: { result: "", output: "Fallback output value" },
    });

    expect(res.output.sentBody).toEqual({
      content: "Fallback output value",
      output: { result: "", output: "Fallback output value" },
    });
  });

  it("should refuse to traverse __proto__, constructor, or prototype even when present as own JSON properties", () => {
    const parsedJson = JSON.parse(
      '{"__proto__": {"secret": "leak"}, "constructor": {"x": 1}, "nested": {"prototype": {"y": 2}}}'
    ) as Record<string, unknown>;

    expect(substituteVariables("A={{__proto__.secret}}", parsedJson)).toBe(
      "A={{__proto__.secret}}"
    );
    expect(substituteVariables("B={{constructor.x}}", parsedJson)).toBe(
      "B={{constructor.x}}"
    );
    expect(substituteVariables("C={{nested.prototype.y}}", parsedJson)).toBe(
      "C={{nested.prototype.y}}"
    );
  });
});
