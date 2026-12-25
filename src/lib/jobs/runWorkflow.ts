// ============================================================
// Workflow Run Job Function (Inngest)
//
// This is the heart of the execution engine. When triggered:
// 1. Loads the workflow's canvasJson from the database
// 2. Converts canvas nodes/edges → engine types
// 3. Runs topological sort (with cycle detection)
// 4. Executes each node in order using the Phase 5 handlers
// 5. Persists status updates (WorkflowRun + NodeRun) at each step
// ============================================================

import { inngest } from "./inngestClient";
import { db } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { topologicalSort } from "@/lib/engine/topologicalSort";
import { nodeHandlerRegistry } from "@/lib/engine/nodeHandlers";
import { EngineNode, EngineEdge, NodeType } from "@/lib/engine/types";

interface CanvasNode {
  id: string;
  data: {
    type: string;
    label: string;
    config: Record<string, unknown>;
  };
}

interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

interface CanvasJson {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export function parseWorkflowCanvas(rawCanvas: unknown): {
  engineNodes: EngineNode[];
  engineEdges: EngineEdge[];
} {
  let canvas: CanvasJson | null = null;
  if (typeof rawCanvas === "string") {
    try {
      canvas = JSON.parse(rawCanvas) as CanvasJson;
    } catch {
      throw new Error("Invalid workflow canvas JSON");
    }
  } else if (rawCanvas && typeof rawCanvas === "object") {
    canvas = rawCanvas as CanvasJson;
  }

  if (!canvas || !Array.isArray(canvas.nodes) || canvas.nodes.length === 0) {
    throw new Error("Workflow has no nodes to execute");
  }

  const engineNodes: EngineNode[] = canvas.nodes.map((n) => {
    const rawType =
      n.data?.type || (n as unknown as { type?: string }).type || "TRIGGER";
    const normalizedType = String(rawType).trim().toUpperCase() as NodeType;

    if (!Object.prototype.hasOwnProperty.call(nodeHandlerRegistry, normalizedType)) {
      throw new Error(
        `Unsupported or missing handler for node type "${normalizedType}"`
      );
    }

    return {
      id: n.id,
      type: normalizedType,
      label: n.data?.label || n.id,
      config: (n.data?.config || {}) as Record<string, unknown>,
    };
  });

  const rawEdges = Array.isArray(canvas.edges) ? canvas.edges : [];
  const engineEdges: EngineEdge[] = rawEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    sourceHandle: e.sourceHandle,
    targetHandle: e.targetHandle,
  }));

  return { engineNodes, engineEdges };
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/**
 * Merges outputs from all unique upstream parent nodes into a single input
 * object (also scoped by parent node ID), guarding against prototype mutation
 * from untrusted JSON outputs (e.g. external webhook responses).
 */
export function mergeUpstreamInputs(
  parentIds: Iterable<string>,
  nodeOutputs: Map<string, Record<string, unknown>>
): Record<string, unknown> {
  const mergedInput: Record<string, unknown> = {};
  const seenParents = new Set<string>();

  for (const parentId of parentIds) {
    if (seenParents.has(parentId) || UNSAFE_KEYS.has(parentId)) {
      continue;
    }
    seenParents.add(parentId);

    const parentOutput = nodeOutputs.get(parentId);
    if (!parentOutput) continue;

    for (const [key, value] of Object.entries(parentOutput)) {
      if (!UNSAFE_KEYS.has(key)) {
        mergedInput[key] = value;
      }
    }
    mergedInput[parentId] = parentOutput;
  }

  return mergedInput;
}

export const runWorkflow = inngest.createFunction(
  { id: "run-workflow", name: "Run Workflow DAG" },
  { event: "workflow/run.requested" },
  async ({ event }) => {
    const { workflowRunId, workflowId } = event.data as {
      workflowRunId: string;
      workflowId: string;
    };

    try {
      // ── Step 1: Mark the WorkflowRun as RUNNING ──
      await db.workflowRun.update({
        where: { id: workflowRunId },
        data: { status: "RUNNING" },
      });

      // ── Step 2: Load the workflow's canvasJson ──
      const workflow = await db.workflow.findUnique({
        where: { id: workflowId },
      });

      if (!workflow) {
        throw new Error(`Workflow ${workflowId} not found`);
      }

      // ── Step 3: Parse canvas & convert shapes → engine types ──
      const { engineNodes, engineEdges } = parseWorkflowCanvas(
        workflow.canvasJson
      );

      // ── Step 4: Topological sort (detects cycles) ──
      const sortedNodes = topologicalSort(engineNodes, engineEdges);

      // ── Step 5: Upsert WorkflowNode entries & Create NodeRun rows ──
      const nodeRunMap = new Map<string, string>();
      for (const node of sortedNodes) {
        // Ensure WorkflowNode row exists in DB to satisfy foreign key constraint
        await db.workflowNode.upsert({
          where: { id: node.id },
          update: {
            type: node.type,
            label: node.label,
            config: node.config as Prisma.InputJsonValue,
          },
          create: {
            id: node.id,
            workflowId,
            type: node.type,
            label: node.label,
            config: node.config as Prisma.InputJsonValue,
            positionX: 0,
            positionY: 0,
          },
        });

        const nodeRun = await db.nodeRun.create({
          data: {
            workflowRunId,
            nodeId: node.id,
            status: "PENDING",
          },
        });
        nodeRunMap.set(node.id, nodeRun.id);
      }

      // ── Step 6: Execute each node in topological order ──
      // The output of each node becomes the input of downstream nodes.
      const nodeOutputs = new Map<string, Record<string, unknown>>();

      // Build a reverse adjacency: for each node, which nodes feed INTO it?
      const incomingEdges = new Map<string, string[]>();
      for (const edge of engineEdges) {
        const existing = incomingEdges.get(edge.target) || [];
        existing.push(edge.source);
        incomingEdges.set(edge.target, existing);
      }

      for (const node of sortedNodes) {
        const nodeRunId = nodeRunMap.get(node.id)!;

        // Mark as RUNNING
        await db.nodeRun.update({
          where: { id: nodeRunId },
          data: { status: "RUNNING", startedAt: new Date() },
        });

        try {
          // Gather upstream data: merge outputs from all unique parents
          const upstreamNodeIds = incomingEdges.get(node.id) || [];
          const mergedInput = mergeUpstreamInputs(upstreamNodeIds, nodeOutputs);

          // Look up the handler for this node type
          const handler = nodeHandlerRegistry[node.type];
          if (!handler) {
            throw new Error(`Unsupported or missing handler for node type "${node.type}"`);
          }

          // Execute the handler
          const result = await handler({
            nodeId: node.id,
            config: node.config,
            data: mergedInput,
            userId: workflow.userId,
          });

          // Store output for downstream nodes
          nodeOutputs.set(node.id, result.output);

          // Mark as SUCCESS
          await db.nodeRun.update({
            where: { id: nodeRunId },
            data: {
              status: "SUCCESS",
              input: mergedInput as Prisma.InputJsonValue,
              output: result.output as Prisma.InputJsonValue,
              finishedAt: new Date(),
            },
          });
        } catch (nodeError: unknown) {
          const errorMsg =
            nodeError instanceof Error ? nodeError.message : String(nodeError);

          // Mark this node as FAILED
          await db.nodeRun.update({
            where: { id: nodeRunId },
            data: {
              status: "FAILED",
              errorMessage: errorMsg,
              finishedAt: new Date(),
            },
          });

          // Mark remaining unexecuted nodes in this run as SKIPPED
          await db.nodeRun.updateMany({
            where: {
              workflowRunId,
              status: "PENDING",
            },
            data: {
              status: "SKIPPED",
            },
          });

          // Mark the overall run as FAILED (per PRD: error contained to the node)
          await db.workflowRun.update({
            where: { id: workflowRunId },
            data: {
              status: "FAILED",
              errorMessage: `Node "${node.label}" (${node.id}) failed: ${errorMsg}`,
              finishedAt: new Date(),
            },
          });

          return { success: false, failedNode: node.id, error: errorMsg };
        }
      }

      // ── Step 7: All nodes succeeded — mark run as SUCCESS ──
      await db.workflowRun.update({
        where: { id: workflowRunId },
        data: {
          status: "SUCCESS",
          finishedAt: new Date(),
        },
      });

      return { success: true, nodesExecuted: sortedNodes.length };
    } catch (error: unknown) {
      const errorMsg = error instanceof Error ? error.message : String(error);

      // Mark any remaining pending node runs as SKIPPED
      await db.nodeRun.updateMany({
        where: {
          workflowRunId,
          status: "PENDING",
        },
        data: {
          status: "SKIPPED",
        },
      });

      // Mark the overall run as FAILED
      await db.workflowRun.update({
        where: { id: workflowRunId },
        data: {
          status: "FAILED",
          errorMessage: errorMsg,
          finishedAt: new Date(),
        },
      });

      throw error; // Re-throw so Inngest can log/retry
    }
  }
);
