export interface FormatOutputPreviewOptions {
  maxLength?: number;
  pretty?: boolean;
}

function serializeValue(value: unknown, pretty: boolean): string | null {
  if (typeof value === "string") {
    return value.length > 0 ? value : null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (typeof value === "object" && value !== null) {
    return pretty ? JSON.stringify(value, null, 2) : JSON.stringify(value);
  }
  return null;
}

/**
 * Formats a NodeRun output object into a human-readable preview string.
 * Supports string, numeric (including 0), boolean (including false), and
 * object results, and falls back to HTTP status when an integration node
 * returns an empty response body (e.g. 204 No Content).
 */
export function formatNodeOutputPreview(
  output: Record<string, unknown> | null | undefined,
  options: FormatOutputPreviewOptions = {}
): string {
  if (!output) return "";

  const { maxLength, pretty = false } = options;

  let text =
    serializeValue(output.result, pretty) ??
    serializeValue(output.text, pretty) ??
    serializeValue(output.output, pretty);

  if (text === null) {
    if (typeof output.status === "number") {
      const statusText =
        typeof output.statusText === "string" && output.statusText.trim()
          ? ` ${output.statusText.trim()}`
          : "";
      text = `HTTP ${output.status}${statusText}`;
    } else {
      text = pretty ? JSON.stringify(output, null, 2) : JSON.stringify(output);
    }
  }

  if (maxLength !== undefined && text.length > maxLength) {
    return text.slice(0, maxLength) + "...";
  }

  return text;
}

