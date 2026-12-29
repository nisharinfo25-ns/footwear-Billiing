export const INDIAN_STATES = [
  { code: "01", name: "Jammu and Kashmir" },
  { code: "02", name: "Himachal Pradesh" },
  { code: "03", name: "Punjab" },
  { code: "04", name: "Chandigarh" },
  { code: "05", name: "Uttarakhand" },
  { code: "06", name: "Haryana" },
  { code: "07", name: "Delhi" },
  { code: "08", name: "Rajasthan" },
  { code: "09", name: "Uttar Pradesh" },
  { code: "10", name: "Bihar" },
  { code: "11", name: "Sikkim" },
  { code: "12", name: "Arunachal Pradesh" },
  { code: "13", name: "Nagaland" },
  { code: "14", name: "Manipur" },
  { code: "15", name: "Mizoram" },
  { code: "16", name: "Tripura" },
  { code: "17", name: "Meghalaya" },
  { code: "18", name: "Assam" },
  { code: "19", name: "West Bengal" },
  { code: "20", name: "Jharkhand" },
  { code: "21", name: "Odisha" },
  { code: "22", name: "Chhattisgarh" },
  { code: "23", name: "Madhya Pradesh" },
  { code: "24", name: "Gujarat" },
  { code: "26", name: "Dadra and Nagar Haveli and Daman and Diu" },
  { code: "27", name: "Maharashtra" },
  { code: "29", name: "Karnataka" },
  { code: "30", name: "Goa" },
  { code: "31", name: "Lakshadweep" },
  { code: "32", name: "Kerala" },
  { code: "33", name: "Tamil Nadu" },
  { code: "34", name: "Puducherry" },
  { code: "35", name: "Andaman and Nicobar Islands" },
  { code: "36", name: "Telangana" },
  { code: "37", name: "Andhra Pradesh" },
  { code: "38", name: "Ladakh" },
  { code: "97", name: "Other Territory" },
] as const;

export function stateName(code?: string | null) {
  return INDIAN_STATES.find((s) => s.code === code)?.name ?? code ?? "";
}

export const PAYMENT_METHODS = [
  { value: "cash", label: "Cash" },
  { value: "credit", label: "Credit" },
  { value: "card", label: "Card" },
  { value: "upi", label: "UPI" },
  { value: "bank", label: "Bank Transfer" },
  { value: "split", label: "Split Payment" },
] as const;

export const PAYMENT_TYPE_LABELS: Record<string, string> = {
  cash: "Cash",
  upi: "UPI",
  bank: "Bank Transfer",
  card: "Card",
  cheque: "Cheque",
  credit: "Credit",
  split: "Split Payment",
};

export const EWAY_STATUS_LABELS: Record<string, string> = {
  not_required: "Not Required",
  transport_pending: "Transport Pending",
  ready_to_generate: "Ready to Generate",
  generating: "Generating Demo",
  demo_generated: "Demo Generated",
  failed: "Failed",
  demo_cancelled: "Demo Cancelled",
};

export const EWAY_STATUS_STYLES: Record<string, string> = {
  not_required: "bg-slate-100 text-slate-600 border-slate-200",
  transport_pending: "bg-amber-50 text-amber-700 border-amber-200",
  ready_to_generate: "bg-blue-50 text-blue-700 border-blue-200",
  generating: "bg-blue-50 text-blue-700 border-blue-200",
  demo_generated: "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-red-50 text-red-700 border-red-200",
  demo_cancelled: "bg-slate-100 text-slate-500 border-slate-200",
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  paid: "Paid",
  partial: "Partial",
  unpaid: "Unpaid",
  credit: "Credit",
};

export const FOOTWEAR_CATEGORIES = [
  "Ladies Footwear",
  "Gents Footwear",
  "Kids Footwear",
  "Sports Footwear",
  "Sandals & Chappals",
  "Formal Shoes",
  "Slippers",
  "Accessories",
];

export const TRANSPORT_MODES = ["Road", "Rail", "Air", "Ship"] as const;
