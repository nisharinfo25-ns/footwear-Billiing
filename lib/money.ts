import Decimal from "decimal.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export type Numeric = number | string | Decimal | null | undefined;

export function d(value: Numeric): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  try {
    return new Decimal(value);
  } catch {
    return new Decimal(0);
  }
}

export function round2(value: Numeric): Decimal {
  return d(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function num(value: Numeric): number {
  return d(value).toNumber();
}

export function fmt(value: Numeric, decimals = 2): string {
  return d(value).toFixed(decimals);
}

export function inr(value: Numeric, decimals = 2): string {
  const n = d(value);
  return `₹${n.toNumber().toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function plainINR(value: Numeric, decimals = 2): string {
  const n = d(value);
  return n.toNumber().toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function twoDigits(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? " " + ONES[n % 10] : ""}`;
}

function threeDigits(n: number): string {
  if (n < 100) return twoDigits(n);
  return `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? " " + twoDigits(n % 100) : ""}`;
}

export function numberToIndianWords(input: Numeric): string {
  const value = d(input);
  const negative = value.isNegative();
  const abs = value.abs();
  const rupees = abs.floor().toNumber();
  const paise = abs.minus(Math.floor(rupees)).times(100).round().toNumber();

  if (!Number.isFinite(rupees) || rupees > 999999999999) {
    return "Amount out of range";
  }

  const parts: string[] = [];
  const crore = Math.floor(rupees / 10000000);
  const lakh = Math.floor((rupees % 10000000) / 100000);
  const thousand = Math.floor((rupees % 100000) / 1000);
  const hundred = rupees % 1000;

  if (crore) parts.push(`${threeDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(threeDigits(hundred));

  let words = parts.join(" ").trim();
  if (!words) words = "Zero";

  let result = `${negative ? "Minus " : ""}${words} Rupees`;
  if (paise > 0) result += ` and ${twoDigits(paise)} Paise`;
  return `${result} Only`;
}

export type LineCalculationInput = {
  quantity: Numeric;
  rate: Numeric;
  discountPercent?: Numeric;
  discountAmount?: Numeric;
  gstRate: Numeric;
  supplyType: "intra" | "inter";
  unitFactor?: Numeric;
};

export type LineCalculation = {
  gross: string;
  discountAmount: string;
  taxableAmount: string;
  gstAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  lineTotal: string;
  baseQuantity: string;
};

export function calculateLine(input: LineCalculationInput): LineCalculation {
  const qty = d(input.quantity);
  const rate = d(input.rate);
  const gross = round2(qty.times(rate));

  let discount = input.discountAmount !== undefined && input.discountAmount !== null
    ? round2(input.discountAmount)
    : round2(gross.times(d(input.discountPercent ?? 0)).div(100));
  if (discount.isNegative()) discount = new Decimal(0);
  if (discount.greaterThan(gross)) discount = gross;

  const taxable = round2(gross.minus(discount));
  const gst = round2(taxable.times(d(input.gstRate)).div(100));

  let cgst = new Decimal(0);
  let sgst = new Decimal(0);
  let igst = new Decimal(0);
  if (input.supplyType === "intra") {
    cgst = round2(gst.div(2));
    sgst = round2(gst.minus(cgst));
  } else {
    igst = gst;
  }

  return {
    gross: gross.toFixed(2),
    discountAmount: discount.toFixed(2),
    taxableAmount: taxable.toFixed(2),
    gstAmount: gst.toFixed(2),
    cgstAmount: cgst.toFixed(2),
    sgstAmount: sgst.toFixed(2),
    igstAmount: igst.toFixed(2),
    lineTotal: round2(taxable.plus(gst)).toFixed(2),
    baseQuantity: d(qty).times(input.unitFactor ?? 1).toFixed(3),
  };
}

export type InvoiceTotalsInput = {
  items: LineCalculation[];
  additionalCharges?: Numeric;
  amountReceived?: Numeric;
};

export type InvoiceTotals = {
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  gstTotal: string;
  additionalCharges: string;
  roundOff: string;
  grandTotal: string;
  amountReceived: string;
  balanceDue: string;
};

export function calculateInvoiceTotals(input: InvoiceTotalsInput): InvoiceTotals {
  let subtotal = new Decimal(0);
  let discount = new Decimal(0);
  let taxable = new Decimal(0);
  let cgst = new Decimal(0);
  let sgst = new Decimal(0);
  let igst = new Decimal(0);
  let gst = new Decimal(0);

  for (const item of input.items) {
    subtotal = subtotal.plus(d(item.gross));
    discount = discount.plus(d(item.discountAmount));
    taxable = taxable.plus(d(item.taxableAmount));
    cgst = cgst.plus(d(item.cgstAmount));
    sgst = sgst.plus(d(item.sgstAmount));
    igst = igst.plus(d(item.igstAmount));
    gst = gst.plus(d(item.gstAmount));
  }

  subtotal = round2(subtotal);
  discount = round2(discount);
  taxable = round2(taxable);
  cgst = round2(cgst);
  sgst = round2(sgst);
  igst = round2(igst);
  gst = round2(gst);
  const additional = round2(input.additionalCharges ?? 0);
  const preRound = round2(taxable.plus(gst).plus(additional));
  const grand = preRound.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const roundOff = round2(grand.minus(preRound));
  const received = round2(input.amountReceived ?? 0);
  const balance = round2(grand.minus(received));

  return {
    subtotal: subtotal.toFixed(2),
    discountTotal: discount.toFixed(2),
    taxableTotal: taxable.toFixed(2),
    cgstTotal: cgst.toFixed(2),
    sgstTotal: sgst.toFixed(2),
    igstTotal: igst.toFixed(2),
    gstTotal: gst.toFixed(2),
    additionalCharges: additional.toFixed(2),
    roundOff: roundOff.toFixed(2),
    grandTotal: grand.toFixed(2),
    amountReceived: received.toFixed(2),
    balanceDue: balance.toFixed(2),
  };
}

export function paymentStatusFor(grandTotal: Numeric, received: Numeric, paymentType: string) {
  const grand = d(grandTotal);
  const paid = d(received);
  if (paid.greaterThanOrEqualTo(grand) && grand.greaterThan(0)) return "paid" as const;
  if (paid.greaterThan(0)) return "partial" as const;
  if (paymentType === "credit") return "credit" as const;
  return "unpaid" as const;
}
