import type { EwayBill, Invoice } from "@/lib/types";
import { d, plainINR } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { stateName } from "@/lib/constants";
import type { DocumentCompany } from "@/components/documents/invoice-document";

function address(company: DocumentCompany) {
  return [company.address_line1, company.address_line2, company.city, company.state, company.pin_code]
    .filter(Boolean)
    .join(", ");
}

export function EwayBillDocument({
  eway,
  invoice,
  company,
  qrDataUrl,
}: {
  eway: EwayBill;
  invoice: Invoice;
  company: DocumentCompany;
  qrDataUrl: string;
}) {
  const items = invoice.items ?? [];
  const transport = (eway.transport ?? {}) as Record<string, any>;
  const cancelled = eway.status === "demo_cancelled";

  return (
    <div className="a4-sheet eway-sheet relative">
      <div className="eway-watermark">
        <span>DEMO — NOT VALID FOR TRANSPORT</span>
      </div>

      <div className="eway-content">
        <div className="eway-header">
          <div>
            <h1>E-Way Bill</h1>
            <div className="sub">DEMONSTRATION DOCUMENT — INTERNAL RECORD ONLY</div>
            <div style={{ marginTop: "1.5mm", fontSize: "7.6pt" }}>
              Reference: <strong>{eway.demo_reference}</strong>
            </div>
          </div>
          <div className="eway-demo-flag">
            DEMO — NOT VALID FOR TRANSPORT
            <br />
            No government or GSP API was contacted.
            {cancelled ? (
              <>
                <br />
                <strong>STATUS: CANCELLED</strong>
              </>
            ) : null}
          </div>
        </div>

        <div className="eway-meta">
          <table className="eway-table">
            <tbody>
              <tr>
                <td className="lbl">Generated On</td>
                <td>{formatDateTime(eway.generated_at)}</td>
                <td className="lbl">Status</td>
                <td>{cancelled ? "Demo Cancelled" : "Demo Generated"}</td>
              </tr>
              <tr>
                <td className="lbl">Invoice No.</td>
                <td>{invoice.invoice_number ?? "DRAFT"}</td>
                <td className="lbl">Invoice Date</td>
                <td>{formatDate(invoice.invoice_date)}</td>
              </tr>
              <tr>
                <td className="lbl">Invoice Value</td>
                <td>₹ {plainINR(invoice.grand_total)}</td>
                <td className="lbl">Supply Type</td>
                <td>{invoice.supply_type === "inter" ? "Inter-State" : "Intra-State"}</td>
              </tr>
            </tbody>
          </table>
          <div className="eway-qr">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={qrDataUrl} alt="Demo E-Way Bill QR code" />
            <div>Scan to verify demo payload</div>
          </div>
        </div>

        <div className="eway-section-title">Part A — Consignment Details</div>
        <table className="eway-table">
          <tbody>
            <tr>
              <td className="lbl">Supplier</td>
              <td>
                <strong>{company.name}</strong>
                <br />
                {address(company)}
                <br />
                GSTIN: {company.gstin || "Not configured"}
              </td>
              <td className="lbl">Recipient</td>
              <td>
                <strong>{invoice.customer_name}</strong>
                <br />
                {invoice.shipping_address || invoice.billing_address || "-"}
                <br />
                GSTIN: {invoice.customer_gstin || "Unregistered"}
              </td>
            </tr>
            <tr>
              <td className="lbl">Place of Supply</td>
              <td>
                {invoice.place_of_supply || stateName(invoice.place_of_supply_code) || "-"}
                {invoice.place_of_supply_code ? ` (${invoice.place_of_supply_code})` : ""}
              </td>
              <td className="lbl">Approx. Distance</td>
              <td>{d(eway.distance_km).toFixed(0)} km</td>
            </tr>
            <tr>
              <td className="lbl">Taxable Value</td>
              <td>₹ {plainINR(invoice.taxable_total)}</td>
              <td className="lbl">Total Tax</td>
              <td>₹ {plainINR(invoice.gst_total)}</td>
            </tr>
          </tbody>
        </table>

        <div className="eway-section-title">Part B — Transport Details</div>
        <table className="eway-table">
          <tbody>
            <tr>
              <td className="lbl">Transport Mode</td>
              <td>{eway.transport_mode || transport.mode || "-"}</td>
              <td className="lbl">Transporter</td>
              <td>{eway.transporter_name || "-"}</td>
            </tr>
            <tr>
              <td className="lbl">Transporter GSTIN</td>
              <td>{eway.transporter_gstin || "-"}</td>
              <td className="lbl">Transporter ID</td>
              <td>{eway.transporter_id || "-"}</td>
            </tr>
            <tr>
              <td className="lbl">Vehicle Number</td>
              <td>{eway.vehicle_number || "-"}</td>
              <td className="lbl">Vehicle Type</td>
              <td>{eway.vehicle_type || "-"}</td>
            </tr>
            <tr>
              <td className="lbl">LR / Transport Doc.</td>
              <td>
                {[eway.lr_number, eway.transport_document_no].filter(Boolean).join(" / ") || "-"}
              </td>
              <td className="lbl">Transport Doc. Date</td>
              <td>{eway.transport_document_date ? formatDate(eway.transport_document_date) : "-"}</td>
            </tr>
            <tr>
              <td className="lbl">Dispatch From</td>
              <td>{eway.dispatch_location || "-"}</td>
              <td className="lbl">Deliver To</td>
              <td>{eway.delivery_location || "-"}</td>
            </tr>
            <tr>
              <td className="lbl">Origin PIN</td>
              <td>{eway.origin_pin_code || "-"}</td>
              <td className="lbl">Destination PIN</td>
              <td>{eway.destination_pin_code || "-"}</td>
            </tr>
          </tbody>
        </table>

        <div className="eway-section-title">Consignment Items</div>
        <table className="eway-table">
          <thead>
            <tr>
              <th style={{ width: "6%" }}>Sl.</th>
              <th>Description</th>
              <th style={{ width: "12%" }}>HSN</th>
              <th style={{ width: "10%" }}>Qty</th>
              <th style={{ width: "12%" }}>Taxable</th>
              <th style={{ width: "10%" }}>GST %</th>
              <th style={{ width: "12%" }}>GST Amt.</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id ?? item.line_no}>
                <td>{item.line_no}</td>
                <td>{item.description}</td>
                <td>{item.hsn_code || "-"}</td>
                <td>
                  {d(item.quantity).toFixed(2)} {item.unit}
                </td>
                <td>₹ {plainINR(item.taxable_amount)}</td>
                <td>{d(item.gst_rate).toFixed(0)}%</td>
                <td>₹ {plainINR(item.gst_amount)}</td>
              </tr>
            ))}
            {items.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: "center" }}>
                  No items
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>

        <div className="eway-note">
          <strong>Important:</strong> This is a system-generated demonstration E-Way Bill. It is not
          issued by the GST E-Way Bill portal or any authorised GSP, has no official validity, and must
          not be produced or relied upon for the movement of goods. The scannable QR code contains the
          demo reference and invoice summary only. {eway.cancel_reason ? `Cancellation reason: ${eway.cancel_reason}.` : ""}
        </div>

        <div className="eway-sign">
          <div>
            Generated by the billing workspace for {company.name}
            <br />
            Provider: {eway.provider} (demonstration adapter)
          </div>
          <div style={{ textAlign: "center" }}>
            <div style={{ height: "10mm" }} />
            <div style={{ borderTop: "0.6pt solid #000", paddingTop: "1mm", minWidth: "55mm" }}>
              Authorised Signatory
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
