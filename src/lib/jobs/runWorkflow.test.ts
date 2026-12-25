import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("./inngestClient", () => ({
  inngest: { createFunction: vi.fn(() => ({})) },
}));

import { parseWorkflowCanvas, mergeUpstreamInputs } from "./runWorkflow";

describe("parseWorkflowCanvas (runWorkflow)", () => {
  it("should parse stringified canvasJson, normalize node types, and default missing edges", () => {
    const raw = JSON.stringify({
      nodes: [
        { id: "n1", type: "trigger", data: { label: "Start" } },
        {
          id: "n2",
          type: "customNode",
          data: { type: "ai_engine", label: "AI", config: { model: "gemini-2.0-flash" } },
        },
      ],
      edges: null,
    });

    const { engineNodes, engineEdges } = parseWorkflowCanvas(raw);
    expect(engineNodes).toEqual([
      { id: "n1", type: "TRIGGER", label: "Start", config: {} },
      {
        id: "n2",
        type: "AI_ENGINE",
        label: "AI",
        config: { model: "gemini-2.0-flash" },
      },
    ]);
    expect(engineEdges).toEqual([]);
  });

  it("should throw clear domain errors for malformed JSON or non-array/empty nodes", () => {
    expect(() => parseWorkflowCanvas("{bad-json")).toThrow(
      "Invalid workflow canvas JSON"
    );
    expect(() => parseWorkflowCanvas({ nodes: "not-an-array" })).toThrow(
      "Workflow has no nodes to execute"
    );
    expect(() => parseWorkflowCanvas("null")).toThrow(
      "Workflow has no nodes to execute"
    );
  });

  it("should reject unsupported node types upfront before DB upsert", () => {
    expect(() =>
      parseWorkflowCanvas({
        nodes: [{ id: "n1", type: "customNode", data: { label: "Broken" } }],
        edges: [],
      })
    ).toThrow('Unsupported or missing handler for node type "CUSTOMNODE"');
  });
});

describe("mergeUpstreamInputs (runWorkflow)", () => {
  it("should merge and scope parent outputs while deduplicating duplicate parent IDs", () => {
    const outputs = new Map<string, Record<string, unknown>>([
      ["node-1", { result: "Hello", count: 1 }],
      ["node-2", { summary: "World" }],
    ]);

    const merged = mergeUpstreamInputs(["node-1", "node-1", "node-2"], outputs);
    expect(merged).toEqual({
      result: "Hello",
      count: 1,
      "node-1": { result: "Hello", count: 1 },
      summary: "World",
      "node-2": { summary: "World" },
    });
  });

  it("should ignore __proto__, constructor, and prototype keys to prevent prototype mutation", () => {
    const untrustedOutput = JSON.parse(
      '{"result": "ok", "__proto__": {"polluted": true}, "constructor": "bad"}'
    ) as Record<string, unknown>;
    const outputs = new Map<string, Record<string, unknown>>([
      ["node-api", untrustedOutput],
    ]);

    const merged = mergeUpstreamInputs(["node-api"], outputs);
    expect(merged.result).toBe("ok");
    expect((merged as { polluted?: boolean }).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(merged, "constructor")).toBe(
      false
    );
  });
});
