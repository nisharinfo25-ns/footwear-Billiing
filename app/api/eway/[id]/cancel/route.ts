import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiSession, adminOnly, handleApiError, readJson, zodError } from "@/lib/api";
import { cancelDemoEway } from "@/lib/services/eway";

export const dynamic = "force-dynamic";

const schema = z.object({ reason: z.string().trim().max(500).optional().default("") });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const denied = adminOnly(auth.session);
  if (denied) return denied;
  const raw = await readJson(request);
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) return zodError(parsed.error);
  const { id } = await params;
  try {
    await cancelDemoEway(auth.session, id, parsed.data.reason);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
