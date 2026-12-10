import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { getLocalSecret } from "@/lib/auth/secret";

export async function signLocalSession(userId: string): Promise<string> {
  return new SignJWT({ sub: userId, mode: "local" })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
    .sign(getLocalSecret());
}

export async function verifyLocalSession(token: string | undefined | null): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getLocalSecret());
    return typeof payload.sub === "string" ? payload.sub : null;
  } catch {
    return null;
  }
}
