import { create } from "zustand";
import {
  Connection,
  Edge,
  EdgeChange,
  Node,
  NodeChange,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  XYPosition,
} from "reactflow";

export interface NodeConfig {
  triggerType?: "MANUAL" | "WEBHOOK" | "CRON";
  provider?: "OPENAI" | "ANTHROPIC" | "GEMINI";
  model?: string;
  systemPrompt?: string;
  userPrompt?: string;
  prompt?: string;
  temperature?: number;
  language?: "javascript" | "python";
  code?: string;
  service?: string;
  endpoint?: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: string;
  signingSecret?: string;
  format?: string;
}

export type CustomNode = Node<{
  label: string;
  type: "TRIGGER" | "AI_ENGINE" | "DATA_PROCESSOR" | "INTEGRATION" | "OUTPUT";
  config: NodeConfig;
}>;

export interface NodeRunResult {
  id: string;
  nodeId: string;
  status: "PENDING" | "RUNNING" | "SUCCESS" | "FAILED" | "SKIPPED";
  input?: Record<string, unknown> | null;
  output?: Record<string, unknown> | null;
  errorMessage?: string | null;
  startedAt?: string | null;
  finishedAt?: string | null;
}

interface CanvasState {
  nodes: CustomNode[];
  edges: Edge[];
  workflowName: string;
  selectedNodeId: string | null;
  nodeRunResults: Map<string, NodeRunResult>;
  isLoading: boolean;
  isSaving: boolean;
  error: string | null;
  loadError: string | null;

  setNodes: (nodes: CustomNode[]) => void;
  setEdges: (edges: Edge[]) => void;
  setWorkflowName: (name: string) => void;
  updateWorkflowName: (workflowId: string, name: string) => Promise<void>;
  setNodeRunResults: (results: Map<string, NodeRunResult>) => void;
  onNodesChange: (changes: NodeChange[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  addNode: (type: CustomNode["data"]["type"], position: XYPosition) => void;
  updateNodeConfig: (nodeId: string, config: NodeConfig) => void;
  updateNodeLabel: (nodeId: string, label: string) => void;
  deleteNode: (nodeId: string) => void;
  selectNode: (nodeId: string | null) => void;
  loadWorkflow: (workflowId: string) => Promise<void>;
  saveWorkflow: (workflowId: string) => Promise<void>;
}

const getDefaultConfig = (type: CustomNode["data"]["type"]): NodeConfig => {
  switch (type) {
    case "TRIGGER":
      return { triggerType: "MANUAL" };
    case "AI_ENGINE":
      return {
        provider: "GEMINI",
        model: "gemini-2.0-flash",
        systemPrompt: "You are a helpful AI assistant.",
        temperature: 0.7,
      };
    case "DATA_PROCESSOR":
      return {
        language: "javascript",
        code: "// Custom data transformation\nreturn input;",
      };
    case "INTEGRATION":
      return {
        service: "Webhook",
        endpoint: "https://httpbin.org/post",
        method: "POST",
      };
    case "OUTPUT":
      return { format: "json" };
    default:
      return {};
  }
};

const pruneRemovedNodeState = (
  nextNodes: CustomNode[],
  prevSelectedId: string | null,
  prevResults: Map<string, NodeRunResult>
) => {
  const survivingIds = new Set(nextNodes.map((n) => n.id));
  const selectedNodeId =
    prevSelectedId && !survivingIds.has(prevSelectedId) ? null : prevSelectedId;

  let nodeRunResults = prevResults;
  for (const key of prevResults.keys()) {
    if (!survivingIds.has(key)) {
      nodeRunResults = new Map(
        Array.from(prevResults.entries()).filter(([id]) => survivingIds.has(id))
      );
      break;
    }
  }

  return { selectedNodeId, nodeRunResults };
};

export const useCanvasStore = create<CanvasState>((set, get) => ({
  nodes: [],
  edges: [],
  workflowName: "Untitled Workflow",
  selectedNodeId: null,
  nodeRunResults: new Map(),
  isLoading: false,
  isSaving: false,
  error: null,
  loadError: null,

  setNodes: (nodes) => set({ nodes }),
  setEdges: (edges) => set({ edges }),
  setWorkflowName: (name) => set({ workflowName: name }),

  updateWorkflowName: async (workflowId, name) => {
    const trimmed = name.trim() || "Untitled Workflow";
    const previousName = get().workflowName;
    set({ workflowName: trimmed });
    try {
      const res = await fetch(`/api/workflows/${workflowId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        set({ workflowName: previousName, error: errorData.error || "Failed to update workflow name" });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("Failed to update workflow name:", err);
      set({ workflowName: previousName, error: msg });
    }
  },

  setNodeRunResults: (results) => set({ nodeRunResults: results }),

  onNodesChange: (changes) => {
    const nextNodes = applyNodeChanges(changes, get().nodes) as CustomNode[];
    const { selectedNodeId, nodeRunResults } = pruneRemovedNodeState(
      nextNodes,
      get().selectedNodeId,
      get().nodeRunResults
    );
    set({
      nodes: nextNodes,
      selectedNodeId,
      nodeRunResults,
    });
  },

  onEdgesChange: (changes) => {
    set({
      edges: applyEdgeChanges(changes, get().edges),
    });
  },

  onConnect: (connection) => {
    if (
      !connection.source ||
      !connection.target ||
      connection.source === connection.target
    ) {
      return;
    }

    set({
      edges: addEdge(
        { ...connection, animated: true, style: { stroke: "#14b8a6" } },
        get().edges
      ),
    });
  },

  addNode: (type, position) => {
    const id = `node_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const labels: Record<CustomNode["data"]["type"], string> = {
      TRIGGER: "Manual Trigger",
      AI_ENGINE: "Gemini AI Engine",
      DATA_PROCESSOR: "JS Code Transformer",
      INTEGRATION: "REST Webhook",
      OUTPUT: "JSON Response",
    };

    const newNode: CustomNode = {
      id,
      type,
      position,
      data: {
        label: labels[type] || type,
        type,
        config: getDefaultConfig(type),
      },
    };

    set({
      nodes: [...get().nodes, newNode],
      selectedNodeId: id,
    });
  },

  updateNodeConfig: (nodeId, config) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              config: { ...node.data.config, ...config },
            },
          };
        }
        return node;
      }),
    });
  },

  updateNodeLabel: (nodeId, label) => {
    set({
      nodes: get().nodes.map((node) => {
        if (node.id === nodeId) {
          return {
            ...node,
            data: {
              ...node.data,
              label,
            },
          };
        }
        return node;
      }),
    });
  },

  deleteNode: (nodeId) => {
    const nextNodes = get().nodes.filter((node) => node.id !== nodeId);
    const { selectedNodeId, nodeRunResults } = pruneRemovedNodeState(
      nextNodes,
      get().selectedNodeId,
      get().nodeRunResults
    );
    set({
      nodes: nextNodes,
      edges: get().edges.filter(
        (edge) => edge.source !== nodeId && edge.target !== nodeId
      ),
      selectedNodeId,
      nodeRunResults,
    });
  },

  selectNode: (nodeId) => set({ selectedNodeId: nodeId }),

  loadWorkflow: async (workflowId) => {
    set({ isLoading: true, error: null, loadError: null });
    try {
      const res = await fetch(`/api/workflows/${workflowId}`);
      if (!res.ok) {
        throw new Error("Failed to fetch workflow");
      }
      const data = await res.json();
      
      let parsedCanvas = { nodes: [], edges: [] };
      if (data.canvasJson) {
        parsedCanvas = typeof data.canvasJson === "string" 
          ? JSON.parse(data.canvasJson) 
          : data.canvasJson;
      }

      set({
        nodes: parsedCanvas.nodes || [],
        edges: parsedCanvas.edges || [],
        workflowName: data.name || "Untitled Workflow",
        selectedNodeId: null,
        nodeRunResults: new Map(),
        isLoading: false,
        loadError: null,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      const message = msg || "Error loading workflow";
      set({ error: message, loadError: message, isLoading: false });
    }
  },

  saveWorkflow: async (workflowId) => {
    set({ isSaving: true, error: null });
    try {
      const trimmedName = get().workflowName.trim() || "Untitled Workflow";
      set({ workflowName: trimmedName });

      const canvasJson = {
        nodes: get().nodes,
        edges: get().edges,
      };

      const res = await fetch(`/api/workflows/${workflowId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: trimmedName,
          canvasJson,
        }),
      });

      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.error || "Failed to save workflow");
      }
      set({ isSaving: false });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      set({ error: msg || "Error saving workflow", isSaving: false });
      throw err;
    }
  },
}));
