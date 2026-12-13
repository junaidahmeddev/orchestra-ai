import { describe, it, expect, vi, beforeEach } from "vitest";
import { useCanvasStore } from "./canvasStore";

// Mock global fetch
const globalFetch = vi.fn();
global.fetch = globalFetch;

describe("canvasStore (Zustand Unit Tests)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useCanvasStore.setState({
      nodes: [],
      edges: [],
      workflowName: "Untitled Workflow",
      selectedNodeId: null,
      nodeRunResults: new Map(),
      isLoading: false,
      isSaving: false,
      error: null,
      loadError: null,
    });
  });

  it("should add a node to the canvas store with default config", () => {
    useCanvasStore.getState().addNode("AI_ENGINE", { x: 100, y: 100 });
    const nodes = useCanvasStore.getState().nodes;

    expect(nodes).toHaveLength(1);
    expect(nodes[0]!.type).toBe("AI_ENGINE");
    expect(nodes[0]!.data.config.provider).toBe("GEMINI");
    expect(useCanvasStore.getState().selectedNodeId).toBe(nodes[0]!.id);
  });

  it("should update node config and label", () => {
    useCanvasStore.getState().addNode("INTEGRATION", { x: 0, y: 0 });
    const nodeId = useCanvasStore.getState().nodes[0]!.id;

    useCanvasStore.getState().updateNodeConfig(nodeId, {
      endpoint: "https://api.example.com/webhook",
      method: "POST",
    });
    useCanvasStore.getState().updateNodeLabel(nodeId, "My Webhook Node");

    const updatedNode = useCanvasStore.getState().nodes[0]!;
    expect(updatedNode.data.label).toBe("My Webhook Node");
    expect(updatedNode.data.config.endpoint).toBe("https://api.example.com/webhook");
  });

  it("should delete node and remove associated edges", () => {
    useCanvasStore.getState().addNode("TRIGGER", { x: 0, y: 0 });
    useCanvasStore.getState().addNode("OUTPUT", { x: 200, y: 0 });

    const nodes = useCanvasStore.getState().nodes;
    const n1 = nodes[0]!;
    const n2 = nodes[1]!;
    useCanvasStore.setState({
      edges: [{ id: "e1", source: n1.id, target: n2.id }],
    });

    useCanvasStore.getState().deleteNode(n1.id);

    expect(useCanvasStore.getState().nodes).toHaveLength(1);
    expect(useCanvasStore.getState().edges).toHaveLength(0);
  });

  it("should throw error and update error state when saveWorkflow fails", async () => {
    globalFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Database transaction error" }),
    });

    await expect(
      useCanvasStore.getState().saveWorkflow("wf-123")
    ).rejects.toThrow("Database transaction error");

    expect(useCanvasStore.getState().error).toBe("Database transaction error");
    expect(useCanvasStore.getState().isSaving).toBe(false);
  });

  it("should revert workflowName and set error when updateWorkflowName API fails", async () => {
    useCanvasStore.setState({ workflowName: "Original Title" });

    globalFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Forbidden: You do not own this workflow" }),
    });

    await useCanvasStore.getState().updateWorkflowName("wf-123", "New Title");

    expect(useCanvasStore.getState().workflowName).toBe("Original Title");
    expect(useCanvasStore.getState().error).toBe("Forbidden: You do not own this workflow");
  });

  it("should reset selectedNodeId and nodeRunResults when loadWorkflow successfully loads", async () => {
    useCanvasStore.setState({
      selectedNodeId: "old-node-id",
      nodeRunResults: new Map([
        ["old-node-id", { id: "nr-1", nodeId: "old-node-id", status: "SUCCESS" }],
      ]),
    });

    globalFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "wf-new",
        name: "Fresh Workflow",
        canvasJson: { nodes: [], edges: [] },
      }),
    });

    await useCanvasStore.getState().loadWorkflow("wf-new");

    expect(useCanvasStore.getState().selectedNodeId).toBeNull();
    expect(useCanvasStore.getState().nodeRunResults.size).toBe(0);
    expect(useCanvasStore.getState().workflowName).toBe("Fresh Workflow");
  });

  it("should sanitize whitespace workflowName to Untitled Workflow when saving", async () => {
    useCanvasStore.setState({ workflowName: "   " });

    globalFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: "wf-123" }),
    });

    await useCanvasStore.getState().saveWorkflow("wf-123");

    expect(useCanvasStore.getState().workflowName).toBe("Untitled Workflow");
    expect(globalFetch).toHaveBeenCalledWith(
      "/api/workflows/wf-123",
      expect.objectContaining({
        body: JSON.stringify({
          name: "Untitled Workflow",
          canvasJson: { nodes: [], edges: [] },
        }),
      })
    );
  });

  it("should clear selectedNodeId and prune nodeRunResults when a node is removed via onNodesChange", () => {
    useCanvasStore.getState().addNode("TRIGGER", { x: 0, y: 0 });
    useCanvasStore.getState().addNode("OUTPUT", { x: 200, y: 0 });
    const [n1, n2] = useCanvasStore.getState().nodes;

    useCanvasStore.setState({
      selectedNodeId: n2!.id,
      nodeRunResults: new Map([
        [n1!.id, { id: "nr-1", nodeId: n1!.id, status: "SUCCESS" }],
        [n2!.id, { id: "nr-2", nodeId: n2!.id, status: "SUCCESS" }],
      ]),
    });

    // Simulate keyboard Delete/Backspace removal in React Flow
    useCanvasStore.getState().onNodesChange([{ type: "remove", id: n2!.id }]);

    expect(useCanvasStore.getState().nodes).toHaveLength(1);
    expect(useCanvasStore.getState().selectedNodeId).toBeNull();
    expect(useCanvasStore.getState().nodeRunResults.has(n2!.id)).toBe(false);
    expect(useCanvasStore.getState().nodeRunResults.has(n1!.id)).toBe(true);
  });

  it("should prune deleted node entry from nodeRunResults when deleteNode is called", () => {
    useCanvasStore.getState().addNode("TRIGGER", { x: 0, y: 0 });
    useCanvasStore.getState().addNode("OUTPUT", { x: 200, y: 0 });
    const [n1, n2] = useCanvasStore.getState().nodes;

    useCanvasStore.setState({
      nodeRunResults: new Map([
        [n1!.id, { id: "nr-1", nodeId: n1!.id, status: "SUCCESS" }],
        [n2!.id, { id: "nr-2", nodeId: n2!.id, status: "SUCCESS" }],
      ]),
    });

    useCanvasStore.getState().deleteNode(n1!.id);

    expect(useCanvasStore.getState().nodeRunResults.has(n1!.id)).toBe(false);
    expect(useCanvasStore.getState().nodeRunResults.has(n2!.id)).toBe(true);
  });

  it("should set loadError only on loadWorkflow failures and keep loadError null on saveWorkflow failures", async () => {
    globalFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({ error: "Database write error" }),
    });

    await expect(
      useCanvasStore.getState().saveWorkflow("wf-123")
    ).rejects.toThrow("Database write error");

    expect(useCanvasStore.getState().error).toBe("Database write error");
    expect(useCanvasStore.getState().loadError).toBeNull();

    globalFetch.mockResolvedValueOnce({
      ok: false,
      json: async () => ({}),
    });

    await useCanvasStore.getState().loadWorkflow("wf-missing");
    expect(useCanvasStore.getState().loadError).toBe("Failed to fetch workflow");

    globalFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        id: "wf-ok",
        name: "Recovered",
        canvasJson: { nodes: [], edges: [] },
      }),
    });

    await useCanvasStore.getState().loadWorkflow("wf-ok");
    expect(useCanvasStore.getState().loadError).toBeNull();
  });

  it("should ignore self-loop and incomplete connections in onConnect while adding valid edges", () => {
    useCanvasStore.getState().addNode("TRIGGER", { x: 0, y: 0 });
    useCanvasStore.getState().addNode("OUTPUT", { x: 200, y: 0 });
    const [n1, n2] = useCanvasStore.getState().nodes;

    useCanvasStore.getState().onConnect({
      source: n1!.id,
      target: n1!.id,
      sourceHandle: null,
      targetHandle: null,
    });
    expect(useCanvasStore.getState().edges).toHaveLength(0);

    useCanvasStore.getState().onConnect({
      source: null,
      target: n2!.id,
      sourceHandle: null,
      targetHandle: null,
    });
    expect(useCanvasStore.getState().edges).toHaveLength(0);

    useCanvasStore.getState().onConnect({
      source: n1!.id,
      target: n2!.id,
      sourceHandle: null,
      targetHandle: null,
    });
    expect(useCanvasStore.getState().edges).toHaveLength(1);
    expect(useCanvasStore.getState().edges[0]).toEqual(
      expect.objectContaining({
        source: n1!.id,
        target: n2!.id,
        animated: true,
      })
    );
  });
});
