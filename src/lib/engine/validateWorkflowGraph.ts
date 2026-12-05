import { Edge } from "reactflow";
import { CustomNode } from "@/store/canvasStore";
import { topologicalSort } from "./topologicalSort";
import { EngineEdge, EngineNode, NodeType } from "./types";

export interface GraphValidationResult {
  valid: boolean;
  reason?: string;
}

/**
 * Resolves a canvas node's normalized NodeType from `node.data.type` or
 * top-level `node.type`, matching FlowCanvas and runWorkflow behavior.
 */
export function resolveCanvasNodeType(node: {
  type?: string;
  data?: { type?: string };
}): string {
  const rawType = node.data?.type || node.type || "";
  return String(rawType).toUpperCase();
}

/**
 * Validates that a canvas workflow graph is non-empty, contains at least
 * one Trigger node (case-insensitively), and is acyclic.
 */
export function validateWorkflowGraph(
  nodes: CustomNode[],
  edges: Edge[]
): GraphValidationResult {
  if (!nodes || nodes.length === 0) {
    return { valid: false, reason: "Canvas is empty. Add nodes to execute." };
  }

  const hasTriggerNode = nodes.some(
    (n) => resolveCanvasNodeType(n) === "TRIGGER"
  );
  if (!hasTriggerNode) {
    return { valid: false, reason: "Workflow must have a Trigger node." };
  }

  try {
    const engineNodes: EngineNode[] = nodes.map((n) => ({
      id: n.id,
      type: resolveCanvasNodeType(n) as NodeType,
      label: n.data?.label || n.id,
      config: (n.data?.config || {}) as Record<string, unknown>,
    }));

    const engineEdges: EngineEdge[] = (edges || []).map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle,
      targetHandle: e.targetHandle,
    }));

    topologicalSort(engineNodes, engineEdges);
    return { valid: true };
  } catch (cycleErr: unknown) {
    const msg = cycleErr instanceof Error ? cycleErr.message : String(cycleErr);
    return { valid: false, reason: msg };
  }
}

