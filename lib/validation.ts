import { INDIAN_STATES } from "@/lib/constants";

export function supplyTypeFor(companyStateCode: string, placeOfSupplyCode: string): "intra" | "inter" {
  return companyStateCode && placeOfSupplyCode && companyStateCode === placeOfSupplyCode ? "intra" : "inter";
}

export function validGstin(value?: string | null): boolean {
  if (!value) return false;
  return /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(value.trim().toUpperCase());
}

export function validPin(value?: string | null): boolean {
  if (!value) return false;
  return /^[1-9][0-9]{5}$/.test(value.trim());
}

export function stateCodeForName(name: string): string {
  return INDIAN_STATES.find((s) => s.name.toLowerCase() === name.toLowerCase())?.code ?? "";
}

export function cleanText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function nullableText(value: unknown): string | null {
  const t = cleanText(value);
  return t ? t : null;
}

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (m) => `\\${m}`);
}

export function formatAddress(parts: Array<string | null | undefined>): string {
  return parts.filter(Boolean).join(", ");
}
