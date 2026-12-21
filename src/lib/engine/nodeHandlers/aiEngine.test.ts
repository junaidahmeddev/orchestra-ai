import { describe, it, expect, vi, beforeEach } from "vitest";
import { handleAIEngine } from "./aiEngine";
import { db } from "@/lib/db";
import { encrypt } from "@/lib/encryption";
import { GoogleGenerativeAI } from "@google/generative-ai";

vi.mock("@/lib/db", () => ({
  db: {
    apiKey: {
      findFirst: vi.fn(),
      findMany: vi.fn(),
    },
  },
}));

vi.mock("@google/generative-ai", () => {
  const generateContentMock = vi.fn().mockResolvedValue({
    response: {
      text: () => "AI Generated Response Content",
    },
  });
  const getGenerativeModelMock = vi.fn().mockReturnValue({
    generateContent: generateContentMock,
  });
  return {
    GoogleGenerativeAI: class {
      getGenerativeModel = getGenerativeModelMock;
    },
  };
});

describe("handleAIEngine", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.ENCRYPTION_KEY =
      "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  });

  it("should throw error if userId is missing", async () => {
    await expect(
      handleAIEngine({
        nodeId: "node-1",
        config: {},
        data: {},
        userId: "",
      })
    ).rejects.toThrow("Execution context missing user ID");
  });

  it("should throw error if no API key is found for user", async () => {
    vi.mocked(db.apiKey.findMany).mockResolvedValue([]);

    await expect(
      handleAIEngine({
        nodeId: "node-1",
        config: { provider: "GEMINI" },
        data: {},
        userId: "user-123",
      })
    ).rejects.toThrow(/No GEMINI API key found/i);
  });

  it("should successfully decrypt key and execute Gemini generation with variable substitution", async () => {
    const { ciphertext, iv } = encrypt("test-gemini-key");

    vi.mocked(db.apiKey.findMany).mockResolvedValue([
      {
        id: "key-1",
        userId: "user-123",
        provider: "GEMINI",
        encryptedKey: ciphertext,
        iv: iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const result = await handleAIEngine({
      nodeId: "node-1",
      config: {
        provider: "GEMINI",
        model: "gemini-2.0-flash",
        systemPrompt: "You are an assistant for {{user.name}}",
        userPrompt: "Process topic: {{topic}}",
      },
      data: {
        user: { name: "Alice" },
        topic: "AI Workflows",
      },
      userId: "user-123",
    });

    expect(result.output.result).toBe("AI Generated Response Content");
    expect(result.output.provider).toBe("GEMINI");
    expect(result.output.systemPrompt).toBe("You are an assistant for Alice");
  });

  it("should extract object-based upstream result data cleanly as prompt payload", async () => {
    const { ciphertext, iv } = encrypt("test-gemini-key");

    vi.mocked(db.apiKey.findMany).mockResolvedValue([
      {
        id: "key-1",
        userId: "user-123",
        provider: "GEMINI",
        encryptedKey: ciphertext,
        iv: iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const result = await handleAIEngine({
      nodeId: "node-2",
      config: {
        provider: "GEMINI",
        model: "gemini-2.0-flash",
      },
      data: {
        result: { summary: "Transformed Data", itemsCount: 10 },
      },
      userId: "user-123",
    });

    expect(result.output.result).toBe("AI Generated Response Content");
    expect(result.output.upstreamData).toEqual({
      result: { summary: "Transformed Data", itemsCount: 10 },
    });
  });

  it("should query for OPENAI provider API key when provider is OPENAI", async () => {
    const { ciphertext, iv } = encrypt("sk-proj-test-openai-key-12345");

    vi.mocked(db.apiKey.findMany).mockResolvedValue([
      {
        id: "key-openai-1",
        userId: "user-123",
        provider: "OPENAI",
        encryptedKey: ciphertext,
        iv: iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const result = await handleAIEngine({
      nodeId: "node-3",
      config: {
        provider: "OPENAI",
        model: "gpt-4o",
      },
      data: { result: "Test input" },
      userId: "user-123",
    });

    expect(db.apiKey.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: "user-123",
          provider: "OPENAI",
        }),
      })
    );
    expect(result.output.result).toBe("AI Generated Response Content");
  });

  it("should extract numeric (zero) and boolean upstream result values cleanly as prompt text", async () => {
    const { ciphertext, iv } = encrypt("test-gemini-key");

    vi.mocked(db.apiKey.findMany).mockResolvedValue([
      {
        id: "key-1",
        userId: "user-123",
        provider: "GEMINI",
        encryptedKey: ciphertext,
        iv: iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const result = await handleAIEngine({
      nodeId: "node-numeric",
      config: {
        provider: "GEMINI",
        model: "gemini-2.0-flash",
      },
      data: { result: 0 },
      userId: "user-123",
    });

    expect(result.output.result).toBe("AI Generated Response Content");
  });

  it("should trim model name, fallback on blank model, and sanitize temperature values", async () => {
    const { ciphertext, iv } = encrypt("test-gemini-key");

    vi.mocked(db.apiKey.findMany).mockResolvedValue([
      {
        id: "key-1",
        userId: "user-123",
        provider: "GEMINI",
        encryptedKey: ciphertext,
        iv: iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const blankModelRes = await handleAIEngine({
      nodeId: "node-blank-model",
      config: {
        provider: "GEMINI",
        model: "   ",
        temperature: 0,
      },
      data: { result: "Test" },
      userId: "user-123",
    });

    expect(blankModelRes.output.model).toBe("gemini-2.0-flash");
    expect(blankModelRes.output.temperature).toBe(0);

    const nanTempRes = await handleAIEngine({
      nodeId: "node-nan-temp",
      config: {
        provider: "GEMINI",
        model: "  gemini-2.0-flash  ",
        temperature: Number.NaN,
      },
      data: { result: "Test" },
      userId: "user-123",
    });

    expect(nanTempRes.output.model).toBe("gemini-2.0-flash");
    expect(nanTempRes.output.temperature).toBe(0.7);
  });

  it("should normalize lowercase/padded provider and clamp out-of-range temperature to [0, 2]", async () => {
    const { ciphertext, iv } = encrypt("AIzaSy-test-gemini-key");

    vi.mocked(db.apiKey.findMany).mockResolvedValue([
      {
        id: "key-1",
        userId: "user-123",
        provider: "GEMINI",
        encryptedKey: ciphertext,
        iv,
        createdAt: new Date(),
        updatedAt: new Date(),
      } as any,
    ]);

    const lowRes = await handleAIEngine({
      nodeId: "node-low-temp",
      config: {
        provider: " gemini " as any,
        model: "gemini-2.0-flash",
        temperature: -1.5,
      },
      data: { result: "Hello" },
      userId: "user-123",
    });

    expect(lowRes.output.provider).toBe("GEMINI");
    expect(lowRes.output.temperature).toBe(0);

    const highRes = await handleAIEngine({
      nodeId: "node-high-temp",
      config: {
        provider: "gemini" as any,
        model: "gemini-2.0-flash",
        temperature: 5,
      },
      data: { result: "Hello" },
      userId: "user-123",
    });

    expect(highRes.output.temperature).toBe(2);
  });
});
