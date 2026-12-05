import { describe, it, expect } from "vitest";
import { Edge } from "reactflow";
import { CustomNode } from "@/store/canvasStore";
import { validateWorkflowGraph } from "./validateWorkflowGraph";

describe("validateWorkflowGraph", () => {
  it("should reject an empty canvas", () => {
    expect(validateWorkflowGraph([], [])).toEqual({
      valid: false,
      reason: "Canvas is empty. Add nodes to execute.",
    });
  });

  it("should reject a graph without a Trigger node", () => {
    const nodes = [
      {
        id: "n1",
        type: "OUTPUT",
        position: { x: 0, y: 0 },
        data: { label: "Output", type: "OUTPUT", config: {} },
      },
    ] as CustomNode[];

    expect(validateWorkflowGraph(nodes, [])).toEqual({
      valid: false,
      reason: "Workflow must have a Trigger node.",
    });
  });

  it("should accept Trigger nodes with lowercase or top-level type", () => {
    const nodes = [
      {
        id: "n1",
        type: "trigger",
        position: { x: 0, y: 0 },
        data: { label: "Start", config: {} },
      },
      {
        id: "n2",
        type: "output",
        position: { x: 200, y: 0 },
        data: { label: "End", type: "output", config: {} },
      },
    ] as unknown as CustomNode[];

    const edges: Edge[] = [{ id: "e1", source: "n1", target: "n2" }];

    expect(validateWorkflowGraph(nodes, edges)).toEqual({ valid: true });
  });

  it("should reject a graph containing a cycle", () => {
    const nodes = [
      {
        id: "n1",
        type: "TRIGGER",
        position: { x: 0, y: 0 },
        data: { label: "Trigger", type: "TRIGGER", config: {} },
      },
      {
        id: "n2",
        type: "AI_ENGINE",
        position: { x: 200, y: 0 },
        data: { label: "AI", type: "AI_ENGINE", config: {} },
      },
    ] as CustomNode[];

    const edges: Edge[] = [
      { id: "e1", source: "n1", target: "n2" },
      { id: "e2", source: "n2", target: "n1" },
    ];

    const result = validateWorkflowGraph(nodes, edges);
    expect(result.valid).toBe(false);
    expect(result.reason).toMatch(/Cycle detected/i);
  });
});

