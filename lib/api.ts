import "server-only";
import { NextResponse } from "next/server";
import type { ZodError } from "zod";
import { getSession } from "@/lib/auth/session";
import { ServiceError } from "@/lib/errors";
import type { Session } from "@/lib/types";

export async function apiSession(): Promise<{ session: Session } | { response: NextResponse }> {
  const session = await getSession();
  if (!session) {
    return { response: NextResponse.json({ error: "Your session has expired. Please sign in again." }, { status: 401 }) };
  }
  return { session };
}

export function adminOnly(session: Session): NextResponse | null {
  if (session.user.role !== "admin") {
    return NextResponse.json({ error: "Administrator access is required for this action." }, { status: 403 });
  }
  return null;
}

export function zodError(error: ZodError) {
  return NextResponse.json(
    { error: error.issues[0]?.message ?? "Please check the submitted details." },
    { status: 400 },
  );
}

export function handleApiError(err: unknown) {
  if (err instanceof ServiceError) {
    return NextResponse.json({ error: err.message, details: err.details }, { status: err.status });
  }
  console.error("[api]", err);
  const message = err instanceof Error ? err.message : "Unexpected server error.";
  const friendly = /duplicate key/i.test(message)
    ? "A record with the same unique value already exists."
    : /connection|ECONNREFUSED|timeout/i.test(message)
      ? "The database is temporarily unavailable. Please try again."
      : message;
  return NextResponse.json({ error: friendly }, { status: 500 });
}

export async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
