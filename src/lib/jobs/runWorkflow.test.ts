import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("./inngestClient", () => ({
  inngest: { createFunction: vi.fn(() => ({})) },
}));

import { parseWorkflowCanvas } from "./runWorkflow";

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
