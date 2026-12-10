import { NextResponse, type NextRequest } from "next/server";
import { apiSession, handleApiError, readJson, zodError } from "@/lib/api";
import { ewayInputSchema } from "@/lib/schemas";
import { generateDemoEway } from "@/lib/services/eway";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;

  const raw = await readJson(request);
  const parsed = ewayInputSchema.safeParse(raw);
  if (!parsed.success) return zodError(parsed.error);

  try {
    const result = await generateDemoEway(auth.session, parsed.data);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
