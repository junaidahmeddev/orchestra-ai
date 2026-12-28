import { describe, it, expect } from "vitest";
import { resolveWorkflowTitleUpdate } from "./workflowTitle";

describe("resolveWorkflowTitleUpdate", () => {
  it("should fall back whitespace input to Untitled Workflow and skip save when already Untitled Workflow", () => {
    expect(resolveWorkflowTitleUpdate("   ", "Untitled Workflow")).toEqual({
      nextName: "Untitled Workflow",
      shouldSave: false,
    });
  });

  it("should fall back whitespace input to Untitled Workflow and save when current name differs", () => {
    expect(resolveWorkflowTitleUpdate("   ", "My Agent")).toEqual({
      nextName: "Untitled Workflow",
      shouldSave: true,
    });
  });

  it("should trim surrounding whitespace and skip save when trimmed title matches current name", () => {
    expect(resolveWorkflowTitleUpdate("  My Agent  ", "My Agent")).toEqual({
      nextName: "My Agent",
      shouldSave: false,
    });
    expect(resolveWorkflowTitleUpdate("  Renamed Agent  ", "My Agent")).toEqual({
      nextName: "Renamed Agent",
      shouldSave: true,
    });
  });
});
