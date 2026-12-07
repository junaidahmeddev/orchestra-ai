import { NextResponse } from "next/server";

export type ParsedJsonResult =
  | { ok: true; data: unknown }
  | { ok: false; response: NextResponse };

/**
 * Safely parses a JSON request body, returning a 400 Bad Request response
 * instead of letting SyntaxError bubble into a 500 Internal Server Error.
 */
export async function parseJsonBody(req: Request): Promise<ParsedJsonResult> {
  try {
    const data: unknown = await req.json();
    return { ok: true, data };
  } catch {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Invalid JSON payload" },
        { status: 400 }
      ),
    };
  }
}
