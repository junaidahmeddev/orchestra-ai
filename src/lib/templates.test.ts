import { describe, it, expect } from "vitest";
import { WORKFLOW_TEMPLATES, instantiateTemplateCanvas } from "./templates";

describe("instantiateTemplateCanvas", () => {
  it("should generate unique node and edge IDs on every instantiation", () => {
    const template = WORKFLOW_TEMPLATES[0]!;
    const first = instantiateTemplateCanvas(template.canvasJson);
    const second = instantiateTemplateCanvas(template.canvasJson);

    const originalNodeIds = new Set(template.canvasJson.nodes.map((n) => n.id));
    const firstNodeIds = first.nodes.map((n) => n.id);
    const secondNodeIds = second.nodes.map((n) => n.id);

    expect(firstNodeIds).toHaveLength(template.canvasJson.nodes.length);
    expect(new Set(firstNodeIds).size).toBe(firstNodeIds.length);
    expect(new Set(secondNodeIds).size).toBe(secondNodeIds.length);

    for (const id of firstNodeIds) {
      expect(originalNodeIds.has(id)).toBe(false);
      expect(secondNodeIds).not.toContain(id);
    }

    const firstEdgeIds = first.edges.map((e) => e.id);
    const secondEdgeIds = second.edges.map((e) => e.id);
    expect(firstEdgeIds).toHaveLength(template.canvasJson.edges.length);
    expect(new Set(firstEdgeIds).size).toBe(firstEdgeIds.length);
    for (const id of firstEdgeIds) {
      expect(secondEdgeIds).not.toContain(id);
    }
  });

  it("should remap all edge source and target IDs to the newly generated node IDs", () => {
    for (const template of WORKFLOW_TEMPLATES) {
      const instantiated = instantiateTemplateCanvas(template.canvasJson);
      const nodeIdSet = new Set(instantiated.nodes.map((n) => n.id));

      for (let i = 0; i < template.canvasJson.edges.length; i++) {
        const origEdge = template.canvasJson.edges[i]!;
        const newEdge = instantiated.edges[i]!;

        expect(nodeIdSet.has(newEdge.source)).toBe(true);
        expect(nodeIdSet.has(newEdge.target)).toBe(true);

        const origSourceIdx = template.canvasJson.nodes.findIndex(
          (n) => n.id === origEdge.source
        );
        const origTargetIdx = template.canvasJson.nodes.findIndex(
          (n) => n.id === origEdge.target
        );

        expect(newEdge.source).toBe(instantiated.nodes[origSourceIdx]!.id);
        expect(newEdge.target).toBe(instantiated.nodes[origTargetIdx]!.id);
        expect(newEdge.animated).toBe(origEdge.animated);
      }
    }
  });

  it("should deep-clone node configs and positions without mutating WORKFLOW_TEMPLATES", () => {
    const template = WORKFLOW_TEMPLATES[0]!;
    const originalLabel = template.canvasJson.nodes[0]!.data.label;
    const originalX = template.canvasJson.nodes[0]!.position.x;
    const originalTriggerType = template.canvasJson.nodes[0]!.data.config.triggerType;

    const instantiated = instantiateTemplateCanvas(template.canvasJson);
    instantiated.nodes[0]!.data.label = "Mutated Label";
    instantiated.nodes[0]!.position.x = 9999;
    instantiated.nodes[0]!.data.config.triggerType = "WEBHOOK";

    expect(template.canvasJson.nodes[0]!.data.label).toBe(originalLabel);
    expect(template.canvasJson.nodes[0]!.position.x).toBe(originalX);
    expect(template.canvasJson.nodes[0]!.data.config.triggerType).toBe(
      originalTriggerType
    );
  });
});

