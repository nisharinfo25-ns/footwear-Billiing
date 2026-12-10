import "server-only";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

export function getLocalSecret(): Uint8Array {
  const fromEnv = process.env.LOCAL_AUTH_SECRET;
  if (fromEnv && fromEnv.length >= 24) return new TextEncoder().encode(fromEnv);

  const dir = path.join(process.cwd(), ".data");
  const file = path.join(dir, "local-secret");
  try {
    if (fs.existsSync(file)) {
      const value = fs.readFileSync(file, "utf8").trim();
      if (value.length >= 24) return new TextEncoder().encode(value);
    }
    fs.mkdirSync(dir, { recursive: true });
    const secret = crypto.randomBytes(48).toString("base64url");
    fs.writeFileSync(file, secret, { mode: 0o600 });
    return new TextEncoder().encode(secret);
  } catch {
    // Last-resort deterministic development secret (never used in Supabase mode)
    return new TextEncoder().encode("local-development-secret-change-me-please-32bytes");
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [algo, salt, hash] = stored.split("$");
  if (algo !== "scrypt" || !salt || !hash) return false;
  const computed = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  if (expected.length !== computed.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}
