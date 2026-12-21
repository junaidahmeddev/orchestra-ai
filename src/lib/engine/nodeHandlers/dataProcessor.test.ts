import { describe, it, expect } from "vitest";
import { handleDataProcessor } from "./dataProcessor";

describe("handleDataProcessor (isolated-vm Sandbox Unit Tests)", () => {
  it("should execute a valid JavaScript snippet and return the transformed result", async () => {
    const result = await handleDataProcessor({
      nodeId: "node-dp-1",
      config: {
        language: "javascript",
        code: "return { greeting: 'Hello ' + input.name, uppercase: input.name.toUpperCase() };",
      },
      data: { name: "Antigravity" },
    });

    expect(result.output.executedSuccessfully).toBe(true);
    expect(result.output.result).toEqual({
      greeting: "Hello Antigravity",
      uppercase: "ANTIGRAVITY",
    });
  });

  it("should terminate an infinite loop script with a timeout error without hanging", async () => {
    const startTime = Date.now();

    await expect(
      handleDataProcessor({
        nodeId: "node-dp-infinite",
        config: {
          language: "javascript",
          code: "while(true) {}; return input;",
        },
        data: { test: true },
      })
    ).rejects.toThrow(/timed out/i);

    const duration = Date.now() - startTime;
    // Should take around 5 seconds (5000ms), certainly less than 10 seconds
    expect(duration).toBeLessThan(10000);
  }, 12000); // 12 second timeout for this specific vitest test

  it("should prevent access to Node.js system APIs like require, process, and fs", async () => {
    await expect(
      handleDataProcessor({
        nodeId: "node-dp-exploit",
        config: {
          language: "javascript",
          code: "const fs = require('fs'); return fs.readdirSync('/');",
        },
        data: {},
      })
    ).rejects.toThrow(/require is not defined|ReferenceError/i);
  });

  it("should handle scripts returning undefined gracefully without crashing", async () => {
    const result = await handleDataProcessor({
      nodeId: "node-dp-undefined",
      config: {
        language: "javascript",
        code: "const x = 42; // no return statement",
      },
      data: {},
    });

    expect(result.output.executedSuccessfully).toBe(true);
    expect(result.output.result).toBeNull();
  });

  it("should handle undefined data input payload gracefully without throwing JSON parse error", async () => {
    const result = await handleDataProcessor({
      nodeId: "node-dp-nodata",
      config: {
        language: "javascript",
        code: "return Object.keys(input).length;",
      },
      data: undefined as any,
    });

    expect(result.output.executedSuccessfully).toBe(true);
    expect(result.output.result).toBe(0);
  });

  it("should reject Python regardless of casing, reject unsupported languages, and fallback on whitespace-only code", async () => {
    await expect(
      handleDataProcessor({
        nodeId: "node-dp-py",
        config: { language: "Python" as any, code: "print(1)" },
        data: {},
      })
    ).rejects.toThrow(/Python execution is not yet supported/i);

    await expect(
      handleDataProcessor({
        nodeId: "node-dp-ruby",
        config: { language: "ruby" as any, code: "puts 1" },
        data: {},
      })
    ).rejects.toThrow(/Unsupported language/i);

    const blankCodeResult = await handleDataProcessor({
      nodeId: "node-dp-blank",
      config: { language: "JAVASCRIPT" as any, code: "   \n  " },
      data: { ok: true },
    });

    expect(blankCodeResult.output.executedSuccessfully).toBe(true);
    expect(blankCodeResult.output.result).toEqual({ ok: true });
  });
});
