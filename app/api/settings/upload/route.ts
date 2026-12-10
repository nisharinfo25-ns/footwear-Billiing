import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { apiSession, adminOnly, handleApiError } from "@/lib/api";
import { ServiceError } from "@/lib/errors";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export async function POST(request: NextRequest) {
  const auth = await apiSession();
  if ("response" in auth) return auth.response;
  const denied = adminOnly(auth.session);
  if (denied) return denied;

  try {
    const form = await request.formData();
    const file = form.get("file");
    const kind = String(form.get("kind") ?? "logo");
    if (!(file instanceof File)) throw new ServiceError("Select an image file to upload.", 400);
    if (kind !== "logo" && kind !== "signature") throw new ServiceError("Invalid upload type.", 400);
    const ext = ALLOWED[file.type];
    if (!ext) throw new ServiceError("Use a PNG, JPG or WEBP image.", 400);
    if (file.size > 2 * 1024 * 1024) throw new ServiceError("Image must be 2 MB or smaller.", 400);

    const bytes = Buffer.from(await file.arrayBuffer());
    const filename = `${kind}-${Date.now()}.${ext}`;

    if (isSupabaseConfigured()) {
      const supabase = await createSupabaseServerClient();
      const objectPath = `${auth.session.companyId}/${filename}`;
      const { error } = await supabase.storage.from("company-assets").upload(objectPath, bytes, {
        contentType: file.type,
        upsert: true,
      });
      if (error) throw new ServiceError(error.message, 400);
      const { data } = supabase.storage.from("company-assets").getPublicUrl(objectPath);
      return NextResponse.json({ url: data.publicUrl, kind });
    }

    const relative = path.posix.join("uploads", auth.session.companyId, filename);
    const target = path.join(process.cwd(), "public", relative);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, bytes);
    return NextResponse.json({ url: `/${relative}`, kind });
  } catch (err) {
    return handleApiError(err);
  }
}
