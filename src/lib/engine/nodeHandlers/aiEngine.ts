// ============================================================
// AI Engine Node Handler (Google Gemini Integration)
//
// Fetches the user's stored AES-256 encrypted Gemini API key,
// decrypts it in memory, and makes a live call to Google's
// Generative AI API using @google/generative-ai SDK.
// ============================================================

import { GoogleGenerativeAI } from "@google/generative-ai";
import { db } from "@/lib/db";
import { decrypt } from "@/lib/encryption";
import { NodeHandlerInput, NodeHandlerOutput } from "../types";
import { substituteVariables } from "./integration";

export async function handleAIEngine(
  input: NodeHandlerInput
): Promise<NodeHandlerOutput> {
  const provider = String(input.config.provider || "GEMINI")
    .trim()
    .toUpperCase();
  const modelName =
    String(input.config.model ?? "").trim() || "gemini-2.0-flash";
  const rawSystemPrompt = (input.config.systemPrompt || "") as string;
  const rawUserPrompt = ((input.config.userPrompt || input.config.prompt || "") as string);
  const rawTemp: unknown = input.config.temperature;
  const parsedTemp = Number(rawTemp);
  const temperature =
    rawTemp !== undefined &&
      rawTemp !== null &&
      String(rawTemp).trim() !== "" &&
      Number.isFinite(parsedTemp)
      ? Math.min(2, Math.max(0, parsedTemp))
      : 0.7;

  // Validate user session context
  if (!input.userId) {
    throw new Error(
      "Execution context missing user ID. Cannot retrieve stored API keys."
    );
  }

  // Substitute template variables (e.g. {{previous_output}}, {{key}})
  const systemPrompt = rawSystemPrompt
    ? substituteVariables(rawSystemPrompt, input.data)
    : "";
  const configuredUserPrompt = rawUserPrompt
    ? substituteVariables(rawUserPrompt, input.data)
    : "";

  // Phase 7 implements LLM generation (Gemini SDK runtime with fallback)
  if (provider === "GEMINI" || provider === "OPENAI" || provider === "ANTHROPIC") {
    // Look up user's saved API keys for requested provider (falling back to GEMINI if needed)
    let apiKeyRecords = await db.apiKey.findMany({
      where: {
        userId: input.userId,
        provider: provider as "OPENAI" | "ANTHROPIC" | "GEMINI",
      },
      orderBy: {
        updatedAt: "desc",
      },
    });

    if ((!apiKeyRecords || apiKeyRecords.length === 0) && provider !== "GEMINI") {
      apiKeyRecords = await db.apiKey.findMany({
        where: {
          userId: input.userId,
          provider: "GEMINI",
        },
        orderBy: {
          updatedAt: "desc",
        },
      });
    }

    if (!apiKeyRecords || apiKeyRecords.length === 0) {
      throw new Error(
        `No ${provider} API key found for your account. Please add your key in Settings -> API Keys before executing this workflow.`
      );
    }

    // Decrypt API key in-memory (trying most recent valid key)
    let rawApiKey = "";
    for (const record of apiKeyRecords) {
      try {
        const decrypted = decrypt(record.encryptedKey, record.iv);
        if (decrypted && decrypted.trim()) {
          const cleanKey = decrypted.trim();
          if (
            (provider === "GEMINI" && cleanKey.startsWith("AIzaSy")) ||
            ((provider === "OPENAI" || provider === "ANTHROPIC") && cleanKey.startsWith("sk-"))
          ) {
            rawApiKey = cleanKey;
            break;
          }
          // If no key matching provider prefix is found, keep first non-empty as fallback
          if (!rawApiKey) {
            rawApiKey = cleanKey;
          }
        }
      } catch (decryptErr) {
        // Continue trying next key record if multiple records exist
      }
    }

    if (!rawApiKey) {
      throw new Error(
        `Failed to decrypt stored ${provider} API key. Decryption key may have changed or key payload is corrupted. Please re-save your ${provider} key in Settings -> API Keys.`
      );
    }

    // Extract prompt from upstream input data if present
    const derivePromptCandidate = (val: unknown): string | null => {
      if (typeof val === "string" && val.trim()) return val.trim();
      if (typeof val === "number" || typeof val === "boolean") return String(val);
      if (typeof val === "object" && val !== null) return JSON.stringify(val, null, 2);
      return null;
    };

    let promptText = "";
    if (configuredUserPrompt.trim()) {
      promptText = configuredUserPrompt;
    } else if (input.data) {
      promptText =
        derivePromptCandidate(input.data.result) ??
        derivePromptCandidate(input.data.output) ??
        derivePromptCandidate(input.data.text) ??
        derivePromptCandidate(input.data.prompt) ??
        (Object.keys(input.data).length > 0
          ? JSON.stringify(input.data, null, 2)
          : "");
    }

    // Determine content prompt to send to Gemini
    const finalPrompt = promptText.trim()
      ? promptText.trim()
      : systemPrompt.trim()
        ? "Execute instructions according to system prompt."
        : "Hello! Summarize the status of this AI Engine node workflow step.";

    try {
      const genAI = new GoogleGenerativeAI(rawApiKey);
      const geminiModel = genAI.getGenerativeModel({
        model: modelName,
        systemInstruction: systemPrompt.trim() ? systemPrompt.trim() : undefined,
        generationConfig: {
          temperature,
        },
      });

      const response = await geminiModel.generateContent(finalPrompt);
      const responseText = response.response.text();

      return {
        output: {
          result: responseText,
          text: responseText,
          provider: "GEMINI",
          model: modelName,
          temperature,
          systemPrompt,
          upstreamData: input.data,
        },
      };
    } catch (geminiErr: unknown) {
      const errorMsg =
        geminiErr instanceof Error ? geminiErr.message : String(geminiErr);
      throw new Error(`Gemini API Error (${modelName}): ${errorMsg}`);
    }
  }

  throw new Error(`Unsupported AI Provider: ${provider}`);
}
