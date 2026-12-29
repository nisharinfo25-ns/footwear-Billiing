import { z } from "zod";

export const invoiceItemSchema = z.object({
  productId: z.string().uuid().nullable().optional(),
  variantId: z.string().uuid().nullable().optional(),
  description: z.string().trim().min(1, "Product description is required.").max(240),
  hsnCode: z.string().trim().max(12).optional().default(""),
  articleNumber: z.string().trim().max(80).optional().default(""),
  size: z.string().trim().max(40).optional().default(""),
  colour: z.string().trim().max(40).optional().default(""),
  mrp: z.coerce.number().min(0).max(100000000).optional().default(0),
  quantity: z.coerce.number().positive("Quantity must be greater than zero.").max(1000000),
  unit: z.string().trim().min(1).max(20).optional().default("pairs"),
  rate: z.coerce.number().min(0).max(100000000),
  discountPercent: z.coerce.number().min(0).max(100).optional().default(0),
  gstRate: z.coerce.number().min(0).max(50).optional().default(0),
  sizeAllocations: z
    .array(
      z.object({
        variantId: z.string().uuid().nullable().optional(),
        size: z.string().trim().max(40),
        quantity: z.coerce.number().min(0).max(1000000),
      }),
    )
    .optional()
    .default([]),
});

export const transportSchema = z.object({
  transporterId: z.string().uuid().nullable().optional().or(z.literal("")),
  transporterName: z.string().trim().max(160).optional().default(""),
  transporterGstin: z.string().trim().max(20).optional().default(""),
  transporterCode: z.string().trim().max(40).optional().default(""),
  transportMode: z.string().trim().max(20).optional().default("Road"),
  vehicleNumber: z.string().trim().max(20).optional().default(""),
  vehicleType: z.string().trim().max(40).optional().default(""),
  distanceKm: z.coerce.number().min(0).max(100000).optional().default(0),
  lrNumber: z.string().trim().max(60).optional().default(""),
  transportDocumentNo: z.string().trim().max(60).optional().default(""),
  transportDocumentDate: z.string().trim().max(10).optional().default(""),
  dispatchLocation: z.string().trim().max(200).optional().default(""),
  deliveryLocation: z.string().trim().max(200).optional().default(""),
  originPinCode: z.string().trim().max(6).optional().default(""),
  destinationPinCode: z.string().trim().max(6).optional().default(""),
});

export const invoiceInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  status: z.enum(["draft", "issued"]),
  billType: z.enum(["sales_bill", "gst_invoice"]).optional().default("sales_bill"),
  linkedSalesId: z.string().uuid().optional().nullable(),
  idempotencyKey: z.string().trim().min(8).max(120),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid invoice date."),
  customer: z.object({
    id: z.string().uuid().nullable().optional(),
    name: z.string().trim().min(1, "Customer name is required.").max(180),
    gstin: z.string().trim().max(20).optional().default(""),
    phone: z.string().trim().max(30).optional().default(""),
    email: z.string().trim().max(120).optional().default(""),
    billingAddress: z.string().trim().max(500).optional().default(""),
    shippingAddress: z.string().trim().max(500).optional().default(""),
    billingState: z.string().trim().max(80).optional().default(""),
    billingStateCode: z.string().trim().max(2).optional().default(""),
    billingPin: z.string().trim().max(6).optional().default(""),
    shippingState: z.string().trim().max(80).optional().default(""),
    shippingStateCode: z.string().trim().max(2).optional().default(""),
    shippingPin: z.string().trim().max(6).optional().default(""),
  }),
  placeOfSupply: z.string().trim().max(80).optional().default(""),
  placeOfSupplyCode: z.string().trim().max(2).optional().default(""),
  paymentType: z.enum(["cash", "upi", "bank", "card", "cheque", "credit", "split"]),
  amountReceived: z.coerce.number().min(0).optional().default(0),
  splitPayments: z
    .array(
      z.object({
        method: z.enum(["cash", "card", "upi", "bank"]),
        amount: z.coerce.number().min(0).max(100000000),
      }),
    )
    .optional()
    .default([]),
  additionalCharges: z.coerce.number().min(0).optional().default(0),
  additionalChargesLabel: z.string().trim().max(80).optional().default("Freight / Other Charges"),
  notes: z.string().trim().max(1200).optional().default(""),
  ewayPlan: z.enum(["not_required", "later", "now"]).optional().default("not_required"),
  transport: transportSchema.optional(),
  items: z.array(invoiceItemSchema).min(1, "Add at least one product.").max(200),
});

export type InvoiceInput = z.infer<typeof invoiceInputSchema>;
export type InvoiceItemInput = z.infer<typeof invoiceItemSchema>;

export const customerInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(1, "Customer name is required.").max(180),
  gstin: z.string().trim().max(20).optional().default(""),
  phone: z.string().trim().max(30).optional().default(""),
  email: z.string().trim().max(120).optional().default(""),
  billingAddress: z.string().trim().max(500).optional().default(""),
  shippingAddress: z.string().trim().max(500).optional().default(""),
  state: z.string().trim().max(80).optional().default("Tamil Nadu"),
  stateCode: z.string().trim().max(2).optional().default("33"),
  pinCode: z.string().trim().max(6).optional().default(""),
  openingBalance: z.coerce.number().optional().default(0),
  creditLimit: z.coerce.number().optional().nullable(),
  notes: z.string().trim().max(800).optional().default(""),
  active: z.boolean().optional().default(true),
  addresses: z
    .array(
      z.object({
        id: z.string().uuid().optional().nullable(),
        label: z.string().trim().max(80).optional().default(""),
        address: z.string().trim().max(500).optional().default(""),
        state: z.string().trim().max(80).optional().default(""),
        stateCode: z.string().trim().max(2).optional().default(""),
        pinCode: z.string().trim().max(6).optional().default(""),
        isDefault: z.boolean().optional().default(false),
      }),
    )
    .optional()
    .default([]),
});

export const productVariantInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  size: z.string().trim().max(40).optional().default(""),
  colour: z.string().trim().max(40).optional().default(""),
  sku: z.string().trim().max(80).optional().default(""),
  mrp: z.coerce.number().min(0).optional().nullable(),
  purchaseRate: z.coerce.number().min(0).optional().nullable(),
  wholesaleRate: z.coerce.number().min(0).optional().nullable(),
  gstRate: z.coerce.number().min(0).max(50).optional().nullable(),
  openingStock: z.coerce.number().min(0).optional().default(0),
  lowStockLevel: z.coerce.number().min(0).optional().nullable(),
  active: z.boolean().optional().default(true),
});

export const productInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(1, "Product name is required.").max(200),
  articleNumber: z.string().trim().min(1, "Article number is required.").max(80),
  brand: z.string().trim().max(80).optional().default(""),
  category: z.string().trim().max(80).optional().default(""),
  sizeRange: z.string().trim().max(60).optional().default(""),
  colour: z.string().trim().max(60).optional().default(""),
  hsnCode: z.string().trim().min(4, "Enter a valid HSN code.").max(12),
  mrp: z.coerce.number().min(0).optional().default(0),
  purchaseRate: z.coerce.number().min(0).optional().default(0),
  wholesaleRate: z.coerce.number().min(0).optional().default(0),
  gstRate: z.coerce.number().min(0).max(50).optional().default(5),
  unit: z.string().trim().min(1).max(20).optional().default("pairs"),
  lowStockLevel: z.coerce.number().min(0).optional().nullable(),
  notes: z.string().trim().max(800).optional().default(""),
  active: z.boolean().optional().default(true),
  variants: z.array(productVariantInputSchema).optional().default([]),
  openingStock: z.coerce.number().min(0).optional().default(0),
});

export const transporterInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(1, "Transporter name is required.").max(180),
  transporterId: z.string().trim().max(60).optional().default(""),
  gstin: z.string().trim().max(20).optional().default(""),
  phone: z.string().trim().max(30).optional().default(""),
  address: z.string().trim().max(500).optional().default(""),
  notes: z.string().trim().max(500).optional().default(""),
  active: z.boolean().optional().default(true),
  vehicles: z.array(z.string().trim().max(20)).optional().default([]),
});

export const settingsInputSchema = z.object({
  companyName: z.string().trim().min(2, "Business name is required.").max(160),
  softwareDisplayName: z.string().trim().max(120).optional().default(""),
  addressLine1: z.string().trim().max(300).optional().default(""),
  addressLine2: z.string().trim().max(300).optional().default(""),
  city: z.string().trim().max(100).optional().default(""),
  stateCode: z.string().trim().length(2, "Select a valid state.").default("33"),
  pinCode: z.string().trim().max(6).optional().default(""),
  gstin: z.string().trim().max(15).optional().default(""),
  pan: z.string().trim().max(10).optional().default(""),
  phone: z.string().trim().max(30).optional().default(""),
  email: z.string().trim().max(120).optional().default(""),
  bankName: z.string().trim().max(120).optional().default(""),
  bankAccountNo: z.string().trim().max(40).optional().default(""),
  ifscCode: z.string().trim().max(20).optional().default(""),
  branchName: z.string().trim().max(120).optional().default(""),
  invoicePrefix: z.string().trim().min(1).max(12).optional().default("INV"),
  invoiceStartNumber: z.coerce.number().int().min(1).max(999999).optional().default(1),
  financialYear: z.string().trim().min(4).max(9).optional().default("2026-27"),
  terms: z.string().trim().max(2000).optional().default(""),
  invoiceNotes: z.string().trim().max(1000).optional().default(""),
  lowStockThreshold: z.coerce.number().min(0).max(1000000).optional().default(6),
  trackStock: z.boolean().optional().default(true),
  allowNegativeStock: z.boolean().optional().default(true),
  logoUrl: z.string().trim().max(600).optional().nullable(),
  signatureUrl: z.string().trim().max(600).optional().nullable(),
  units: z
    .object({
      pairs: z.string().trim().max(20).optional().default("pairs"),
      box: z.string().trim().max(20).optional().default("box"),
      carton: z.string().trim().max(20).optional().default("carton"),
      box_factor: z.coerce.number().min(1).max(100000).optional().default(12),
      carton_factor: z.coerce.number().min(1).max(100000).optional().default(120),
    })
    .optional(),
  printPreferences: z
    .object({
      paper_size: z.string().trim().max(20).optional().default("A4"),
      show_logo: z.boolean().optional().default(true),
      show_bank: z.boolean().optional().default(true),
      show_signature: z.boolean().optional().default(true),
      show_terms: z.boolean().optional().default(true),
      show_transport: z.boolean().optional().default(true),
      copies: z.coerce.number().int().min(1).max(3).optional().default(1),
    })
    .optional(),
});

export const staffInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  name: z.string().trim().min(2, "Staff name is required.").max(120),
  email: z.string().trim().email("Enter a valid email address.").max(160),
  role: z.enum(["admin", "staff"]).default("staff"),
  password: z.string().min(8, "Password must be at least 8 characters.").max(200).optional().or(z.literal("")),
  active: z.boolean().optional().default(true),
});

export const paymentInputSchema = z.object({
  invoiceId: z.string().uuid().optional().nullable(),
  customerId: z.string().uuid().optional().nullable(),
  amount: z.coerce.number().positive("Enter a payment amount greater than zero."),
  method: z.enum(["cash", "upi", "bank", "card", "cheque", "adjustment"]),
  reference: z.string().trim().max(120).optional().default(""),
  paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid payment date."),
  notes: z.string().trim().max(600).optional().default(""),
});

export const expenseInputSchema = z.object({
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Select a valid expense date."),
  category: z.string().trim().min(1).max(80).default("General"),
  description: z.string().trim().min(1, "Enter an expense description.").max(240),
  amount: z.coerce.number().positive("Enter an expense amount greater than zero."),
  method: z.enum(["cash", "upi", "bank", "card", "cheque", "adjustment"]),
  reference: z.string().trim().max(120).optional().default(""),
  notes: z.string().trim().max(600).optional().default(""),
});

export const stockAdjustInputSchema = z.object({
  variantId: z.string().uuid(),
  quantity: z.coerce.number().refine((v) => v !== 0, "Enter a non-zero quantity."),
  movementType: z.enum(["adjustment", "purchase", "return"]).default("adjustment"),
  notes: z.string().trim().max(300).optional().default(""),
});

export const hsnInputSchema = z.object({
  id: z.string().uuid().optional().nullable(),
  hsnCode: z.string().trim().min(4, "Enter a valid HSN code.").max(12),
  chapter: z.string().trim().max(10).optional().default(""),
  description: z.string().trim().max(300).optional().default(""),
  gstRate: z.coerce.number().min(0).max(50),
  effectiveFrom: z.string().trim().max(10).optional().default(""),
  effectiveTo: z.string().trim().max(10).optional().nullable(),
  valueFrom: z.coerce.number().min(0).optional().nullable(),
  valueTo: z.coerce.number().min(0).optional().nullable(),
  notes: z.string().trim().max(600).optional().default(""),
  active: z.boolean().optional().default(true),
});

export const ewayInputSchema = z.object({
  invoiceId: z.string().uuid(),
  transportMode: z.string().trim().min(1).max(20).default("Road"),
  transporterName: z.string().trim().max(180).optional().default(""),
  transporterId: z.string().trim().max(60).optional().default(""),
  transporterGstin: z.string().trim().max(20).optional().default(""),
  vehicleNumber: z.string().trim().max(20).optional().default(""),
  vehicleType: z.string().trim().max(40).optional().default(""),
  distanceKm: z.coerce.number().min(0).max(100000).optional().default(0),
  lrNumber: z.string().trim().max(60).optional().default(""),
  transportDocumentNo: z.string().trim().max(60).optional().default(""),
  transportDocumentDate: z.string().trim().max(10).optional().default(""),
  dispatchLocation: z.string().trim().max(200).optional().default(""),
  deliveryLocation: z.string().trim().max(200).optional().default(""),
  originPinCode: z.string().trim().max(6).optional().default(""),
  destinationPinCode: z.string().trim().max(6).optional().default(""),
});

export type EwayInput = z.infer<typeof ewayInputSchema>;
