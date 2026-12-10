import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { setTransporterActive } from "@/lib/services/transporters";

export const dynamic = "force-dynamic";

const schema = z.object({ active: z.boolean() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const raw = await readJson(request);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);
  const { id } = await params;
  try {
    return NextResponse.json(await setTransporterActive(auth.session, id, parsed.data.active));
  } catch (err) {
    return handleApiError(err);
  }
}
