import "server-only";
import { createClient } from "@supabase/supabase-js";
import { isSupabaseConfigured, SUPABASE_URL } from "@/lib/supabase/config";

export function getSupabaseAdmin() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!isSupabaseConfigured() || !key) return null;
  return createClient(SUPABASE_URL, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });
}
