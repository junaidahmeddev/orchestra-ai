/**
 * Safely extracts an API error message from a non-OK Fetch Response without
 * throwing a JSON SyntaxError when the server returns HTML or an empty body.
 */
export async function readApiError(
  res: Response,
  fallbackMessage: string
): Promise<string> {
  try {
    const data = (await res.json()) as { error?: unknown } | null;
    if (data && typeof data.error === "string" && data.error.trim()) {
      return data.error.trim();
    }
  } catch {
    // Non-JSON or empty response body — fall back to generic message
  }
  return fallbackMessage;
}
