// ============================================================
// Integration Node Handler — REAL WEBHOOK & HTTP ENGINE
//
// Makes real HTTP requests (POST, GET, PUT, DELETE) to external
// webhooks and APIs (e.g. Discord, Slack, SendGrid, custom REST APIs).
//
// Variable Substitution:
// Supports template placeholders like:
//   - {{previous_output}} or {{previousOutput}}
//   - {{result}}
//   - {{text}}
//   - {{output}}
//   - Any {{key}} present in the upstream data object
// ============================================================

import crypto from "crypto";
import { NodeHandlerInput, NodeHandlerOutput } from "../types";

/**
 * Replaces placeholders like {{previous_output}} or {{result}} with upstream data.
 */
export function substituteVariables(
  template: string,
  data: Record<string, unknown>
): string {
  if (!template) return "";
  const safeData = data || {};

  const deriveText = (val: unknown): string | null => {
    if (typeof val === "string") return val;
    if (typeof val === "number" || typeof val === "boolean") return String(val);
    if (typeof val === "object" && val !== null) return JSON.stringify(val);
    return null;
  };

  // Derive "previous_output" from common upstream output fields (supporting string, number, boolean, object)
  const previousOutput =
    deriveText(safeData.result) ??
    deriveText(safeData.output) ??
    deriveText(safeData.text) ??
    (Object.keys(safeData).length > 0 ? JSON.stringify(safeData) : "");

  const lookupValue = (key: string): unknown => {
    if (
      key === "previous_output" ||
      key === "previous-output" ||
      key === "previousOutput" ||
      key === "upstream" ||
      key === "upstream_output" ||
      key === "upstream-output"
    ) {
      return previousOutput;
    }

    // Resolve dot-notation nested properties safely avoiding Object prototype leaks
    const val = key.split(".").reduce((acc: unknown, k: string) => {
      if (
        acc &&
        typeof acc === "object" &&
        Object.prototype.hasOwnProperty.call(acc, k)
      ) {
        return (acc as Record<string, unknown>)[k];
      }
      return undefined;
    }, safeData);

    return val;
  };

  const isJsonContext =
    template.trim().startsWith("{") || template.trim().startsWith("[");

  return template.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (match, key) => {
    const val = lookupValue(key);
    if (val === undefined || val === null) {
      return match; // Leave unreplaced if key not found
    }

    const strVal = typeof val === "object" ? JSON.stringify(val) : String(val);

    // If template is JSON, escape string values for safe inclusion inside JSON quotes
    if (isJsonContext) {
      return JSON.stringify(strVal).slice(1, -1);
    }

    return strVal;
  });
}

export async function handleIntegration(
  input: NodeHandlerInput
): Promise<NodeHandlerOutput> {
  const method = String(input.config.method || "POST").toUpperCase();
  const endpoint = String(input.config.endpoint || "").trim();
  const rawBody = String(input.config.body || "").trim();

  if (!endpoint) {
    throw new Error(
      "Integration node requires an Endpoint URL. Please configure a Webhook/API URL in the properties panel."
    );
  }

  // Substitute variable placeholders in endpoint URL and body template
  const processedEndpoint = substituteVariables(endpoint, input.data).trim();
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(processedEndpoint);
  } catch {
    throw new Error(
      `Invalid Integration Endpoint URL "${processedEndpoint}". Please provide a valid http:// or https:// URL.`
    );
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error(
      `Unsupported Integration URL protocol "${parsedUrl.protocol}". Only http:// and https:// endpoints are allowed.`
    );
  }

  let processedBody = rawBody ? substituteVariables(rawBody, input.data) : "";

  // If no body provided for POST/PUT/PATCH, construct default payload with previous output
  if (!processedBody && ["POST", "PUT", "PATCH"].includes(method)) {
    const safeData = input.data || {};
    const deriveText = (val: unknown): string | null => {
      if (typeof val === "string") return val;
      if (typeof val === "number" || typeof val === "boolean") return String(val);
      if (typeof val === "object" && val !== null) return JSON.stringify(val);
      return null;
    };

    const previousOutput =
      deriveText(safeData.result) ??
      deriveText(safeData.output) ??
      deriveText(safeData.text) ??
      (Object.keys(safeData).length > 0 ? JSON.stringify(safeData) : "");

    // Default payload compatible with Discord/Slack webhooks ({ content: "..." })
    processedBody = JSON.stringify({
      content: previousOutput || "Orchestra-AI Workflow Event",
      output: safeData,
    });
  }

  const hasBody = !["GET", "HEAD"].includes(method) && Boolean(processedBody);

  const headers: Record<string, string> = {
    "User-Agent": "Orchestra-AI/1.0",
    ...(hasBody ? { "Content-Type": "application/json" } : {}),
  };

  // HMAC-SHA256 Cryptographic Payload Signing (Zero-Trust Proof)
  const signingSecret = String(
    input.config.signingSecret || process.env.ORCHESTRA_SIGNING_SECRET || ""
  ).trim();

  let signature: string | null = null;
  let timestamp: number | null = null;

  if (signingSecret) {
    timestamp = Math.floor(Date.now() / 1000);
    const bodyToSign = ["GET", "HEAD"].includes(method) ? "" : processedBody;
    const payloadToSign = `${timestamp}.${bodyToSign}`;
    const hmacHex = crypto
      .createHmac("sha256", signingSecret)
      .update(payloadToSign)
      .digest("hex");

    signature = `t=${timestamp},v1=${hmacHex}`;
    headers["X-Orchestra-Timestamp"] = String(timestamp);
    headers["X-Orchestra-Signature"] = signature;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const response = await fetch(processedEndpoint, {
      method,
      headers,
      body: hasBody ? processedBody : undefined,
      signal: controller.signal,
    });

    const responseText = await response.text();
    let responseData: unknown;
    try {
      responseData = JSON.parse(responseText);
    } catch {
      responseData = responseText;
    }

    if (!response.ok) {
      throw new Error(
        `HTTP ${response.status} ${response.statusText}: ${
          typeof responseData === "string"
            ? responseData
            : JSON.stringify(responseData)
        }`
      );
    }

    let parsedSentBody: unknown = null;
    if (processedBody) {
      try {
        parsedSentBody = JSON.parse(processedBody);
      } catch {
        parsedSentBody = processedBody;
      }
    }

    return {
      output: {
        status: response.status,
        statusText: response.statusText,
        result: responseData,
        endpoint: processedEndpoint,
        method,
        sentBody: parsedSentBody,
        ...(signature ? { signature, signedTimestamp: timestamp } : {}),
      },
    };
  } catch (error: unknown) {
    const errorMessage =
      error instanceof Error && error.name === "AbortError"
        ? "Request timed out after 30 seconds"
        : error instanceof Error
        ? error.message
        : String(error);
    throw new Error(`Integration webhook dispatch failed: ${errorMessage}`);
  } finally {
    clearTimeout(timeoutId);
  }
}
