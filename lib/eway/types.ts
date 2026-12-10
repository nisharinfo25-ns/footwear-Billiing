export type EwayItem = {
  description: string;
  hsnCode: string;
  quantity: string;
  unit: string;
  taxableAmount: string;
  gstRate: string;
  gstAmount: string;
};

export type EwayGenerationContext = {
  invoiceId: string;
  invoiceNumber: string;
  invoiceDate: string;
  customerName: string;
  customerGstin: string;
  customerAddress: string;
  customerState: string;
  customerPin: string;
  supplierName: string;
  supplierGstin: string;
  supplierAddress: string;
  supplierState: string;
  placeOfSupply: string;
  supplyType: string;
  taxableTotal: string;
  gstTotal: string;
  grandTotal: string;
  items: EwayItem[];
  transport: {
    mode: string;
    transporterName: string;
    transporterId: string;
    transporterGstin: string;
    vehicleNumber: string;
    vehicleType: string;
    distanceKm: number;
    lrNumber: string;
    transportDocumentNo: string;
    transportDocumentDate: string;
    dispatchLocation: string;
    deliveryLocation: string;
    originPinCode: string;
    destinationPinCode: string;
  };
};

export type EwayGenerationResult = {
  reference: string;
  qrPayload: string;
  partA: Record<string, unknown>;
  partB: Record<string, unknown>;
  providerResponse: Record<string, unknown>;
};

export interface EwayProvider {
  code: string;
  label: string;
  generate(context: EwayGenerationContext): Promise<EwayGenerationResult>;
}
