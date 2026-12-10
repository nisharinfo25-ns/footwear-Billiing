import type { CompanySettings } from "@/lib/types";

export function buildCompanySnapshot(companyName: string, settings: CompanySettings) {
  return {
    name: companyName,
    logo_url: settings.logo_url,
    signature_url: settings.signature_url,
    address_line1: settings.address_line1,
    address_line2: settings.address_line2,
    city: settings.city,
    state: settings.state,
    state_code: settings.state_code,
    pin_code: settings.pin_code,
    gstin: settings.gstin,
    pan: settings.pan,
    phone: settings.phone,
    email: settings.email,
    bank_name: settings.bank_name,
    bank_account_no: settings.bank_account_no,
    ifsc_code: settings.ifsc_code,
    branch_name: settings.branch_name,
    terms: settings.terms,
    invoice_notes: settings.invoice_notes,
    print_preferences: settings.print_preferences,
    captured_at: new Date().toISOString(),
  };
}

export function companyAddress(snapshot: Record<string, any> | null | undefined, fallback?: CompanySettings | null): string {
  if (snapshot) {
    return [snapshot.address_line1, snapshot.address_line2, snapshot.city, snapshot.state, snapshot.pin_code]
      .filter(Boolean)
      .join(", ");
  }
  if (!fallback) return "";
  return [fallback.address_line1, fallback.address_line2, fallback.city, fallback.state, fallback.pin_code]
    .filter(Boolean)
    .join(", ");
}
