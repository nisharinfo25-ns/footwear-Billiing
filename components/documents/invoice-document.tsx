import type { CompanySettings, Invoice, InvoiceItem } from "@/lib/types";
import { d, numberToIndianWords, plainINR } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { stateName } from "@/lib/constants";

export type DocumentCompany = {
  name: string;
  logo_url: string | null;
  signature_url: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pin_code: string | null;
  gstin: string | null;
  pan: string | null;
  phone: string | null;
  email: string | null;
  bank_name: string | null;
  bank_account_no: string | null;
  ifsc_code: string | null;
  branch_name: string | null;
  terms: string | null;
  invoice_notes: string | null;
  print_preferences: CompanySettings["print_preferences"];
};

export function resolveDocumentCompany(
  invoice: Invoice,
  fallbackName: string,
  settings: CompanySettings,
): DocumentCompany {
  const snapshot = (invoice.company_snapshot ?? {}) as Record<string, any>;
  return {
    name: snapshot.name || fallbackName,
    logo_url: snapshot.logo_url ?? settings.logo_url,
    signature_url: snapshot.signature_url ?? settings.signature_url,
    address_line1: snapshot.address_line1 ?? settings.address_line1,
    address_line2: snapshot.address_line2 ?? settings.address_line2,
    city: snapshot.city ?? settings.city,
    state: snapshot.state ?? settings.state,
    state_code: snapshot.state_code ?? settings.state_code,
    pin_code: snapshot.pin_code ?? settings.pin_code,
    gstin: snapshot.gstin ?? settings.gstin,
    pan: snapshot.pan ?? settings.pan,
    phone: snapshot.phone ?? settings.phone,
    email: snapshot.email ?? settings.email,
    bank_name: snapshot.bank_name ?? settings.bank_name,
    bank_account_no: snapshot.bank_account_no ?? settings.bank_account_no,
    ifsc_code: snapshot.ifsc_code ?? settings.ifsc_code,
    branch_name: snapshot.branch_name ?? settings.branch_name,
    terms: snapshot.terms ?? settings.terms,
    invoice_notes: snapshot.invoice_notes ?? settings.invoice_notes,
    print_preferences: snapshot.print_preferences ?? settings.print_preferences,
  };
}

function addr(company: DocumentCompany) {
  return [company.address_line1, company.address_line2, company.city, company.state, company.pin_code]
    .filter(Boolean)
    .join(", ");
}

function qty(value: InvoiceItem["quantity"]) {
  const n = d(value);
  return n.isInteger() ? n.toFixed(0) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
}

function rate(value: InvoiceItem["rate"]) {
  return plainINR(value, 2);
}

function taxRate(value: InvoiceItem["gst_rate"]) {
  const n = d(value);
  return `${n.isInteger() ? n.toFixed(0) : n.toFixed(1)}%`;
}

function money(value: InvoiceItem["line_total"], decimals = 2) {
  return plainINR(value, decimals);
}

export function InvoiceDocument({
  invoice,
  company,
}: {
  invoice: Invoice;
  company: DocumentCompany;
}) {
  const items = invoice.items ?? [];
  const prefs = company.print_preferences ?? {};
  const showLogo = prefs.show_logo !== false;
  const showBank = prefs.show_bank !== false;
  const showSignature = prefs.show_signature !== false;
  const showTerms = prefs.show_terms !== false;
  const showTransport = prefs.show_transport !== false;
  const transport = (invoice.transport ?? {}) as Record<string, any>;
  const isInter = invoice.supply_type === "inter";
  const cancelled = invoice.status === "cancelled";
  const isDemoUnconfigured = !cancelled && (!company.gstin || company.name === "Not configured");
  const words = invoice.amount_in_words || numberToIndianWords(invoice.grand_total);
  const totalPairs = items.reduce((sum, item) => sum.plus(d(item.base_quantity || item.quantity)), d(0));

  const colWidths = isInter
    ? ["3.5%", "13.5%", "18%", "6%", "5%", "6%", "6.5%", "5%", "5.5%", "7.5%", "10%", "13.5%"]
    : ["3.5%", "13.5%", "18%", "6%", "5%", "6%", "6.5%", "5%", "5.5%", "7.5%", "4.5%", "6.5%", "4.5%", "8%"];
  const fillerHeightMm = items.length > 0 && items.length < 16 ? Math.max(8, (16 - items.length) * 4.2) : 0;

  return (
    <div className="a4-sheet relative">
      {cancelled ? (
        <div className="eway-watermark">
          <span style={{ color: "rgba(120,0,0,0.13)", borderColor: "rgba(120,0,0,0.14)" }}>CANCELLED</span>
        </div>
      ) : isDemoUnconfigured ? (
        <div className="eway-watermark">
          <span style={{ color: "rgba(140,95,0,0.12)", borderColor: "rgba(140,95,0,0.14)" }}>DEMO INVOICE</span>
        </div>
      ) : null}
      <div className="eway-content">
        {/* Three-section Company Header */}
        <div className="inv-top-3col">
          <div className="inv-logo">
            {showLogo && company.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={company.logo_url} alt="" />
            ) : (
              <div className="inv-logo-placeholder">{company.name.slice(0, 2).toUpperCase()}</div>
            )}
          </div>
          <div className="inv-company-center">
            <h1>{company.name}</h1>
            {addr(company) ? <div className="inv-address">{addr(company)}</div> : null}
            <div className="inv-legal">
              GSTIN: {company.gstin || "NOT CONFIGURED"}
              {company.state_code ? `  |  State Code: ${company.state_code}` : ""}
            </div>
            <div className="inv-address">
              {[
                company.phone ? `Ph: ${company.phone}` : null,
                company.email ? `Email: ${company.email}` : null,
              ]
                .filter(Boolean)
                .join("  |  ")}
            </div>
          </div>
          <div className="inv-header-right">
            <div className="inv-doc-badge">
              {invoice.status === "draft" ? "DRAFT INVOICE" : cancelled ? "CANCELLED" : "TAX INVOICE"}
            </div>
            <div className="inv-doc-meta">
              <div>
                <span>Invoice No:</span> <strong>{invoice.invoice_number ?? "DRAFT"}</strong>
              </div>
              <div>
                <span>Date:</span> <strong>{formatDate(invoice.invoice_date)}</strong>
              </div>
              <div className="inv-copy-tag">Original for Recipient</div>
            </div>
          </div>
        </div>

        {/* Receiver & Consignee */}
        <div className="inv-parties">
          <div className="inv-party">
            <div className="party-head">Details of Receiver | Billed To</div>
            <div className="party-name">{invoice.customer_name}</div>
            <div className="party-line">{invoice.billing_address || "-"}</div>
            <div className="party-line">
              {[invoice.billing_state, invoice.billing_pin_code].filter(Boolean).join(" - ") || "-"}
              {invoice.billing_state_code ? ` (State Code: ${invoice.billing_state_code})` : ""}
            </div>
            <div className="party-line party-gstin">GSTIN/UIN: {invoice.customer_gstin || "Unregistered"}</div>
            <div className="party-line">
              {[
                invoice.customer_phone ? `Ph: ${invoice.customer_phone}` : null,
                transport.transporter_name ? `Transport: ${transport.transporter_name}` : null,
              ]
                .filter(Boolean)
                .join("  |  ")}
            </div>
          </div>
          <div className="inv-party">
            <div className="party-head">Details of Consignee | Delivered To</div>
            <div className="party-name">{invoice.customer_name}</div>
            <div className="party-line">{invoice.shipping_address || invoice.billing_address || "-"}</div>
            <div className="party-line">
              {[invoice.shipping_state, invoice.shipping_pin_code].filter(Boolean).join(" - ") || "-"}
              {invoice.shipping_state_code ? ` (State Code: ${invoice.shipping_state_code})` : ""}
            </div>
            <div className="party-line party-gstin">GSTIN/UIN: {invoice.customer_gstin || "Unregistered"}</div>
            <div className="party-line">
              {[
                showTransport && transport.transporter_name ? `Transport: ${transport.transporter_name}` : null,
                showTransport && transport.vehicle_number ? `Veh: ${transport.vehicle_number}` : null,
              ]
                .filter(Boolean)
                .join("  |  ") || "\u00a0"}
            </div>
          </div>
        </div>

        {/* Compact Sales Information Strip */}
        <table className="inv-sales-strip">
          <tbody>
            <tr>
              <td><span className="slbl">Sales Type:</span> {isInter ? "Inter-State (IGST)" : "Intra-State (GST)"}</td>
              <td><span className="slbl">Payment Type:</span> <span style={{ textTransform: "capitalize" }}>{invoice.payment_type}</span></td>
              <td><span className="slbl">Cases:</span> {transport.cases || "-"}</td>
              <td><span className="slbl">Sales Mode:</span> Wholesale</td>
              <td><span className="slbl">Pay Terms:</span> {invoice.payment_type === "credit" ? "Credit" : "Immediate"}</td>
            </tr>
            <tr>
              <td><span className="slbl">Transport:</span> {transport.transporter_name || "-"}</td>
              <td><span className="slbl">Rate:</span> Wholesale</td>
              <td><span className="slbl">Order Type:</span> Direct</td>
              <td><span className="slbl">Delivery By:</span> {transport.lr_number ? `LR ${transport.lr_number}` : transport.transport_mode || "Counter / Road"}</td>
              <td><span className="slbl">Place of Supply:</span> {stateName(invoice.place_of_supply_code) || invoice.place_of_supply || "-"}</td>
            </tr>
          </tbody>
        </table>

        {/* Exact 14-Column (or 12-Column Interstate) Product Table */}
        <table className="inv-table">
          <colgroup>
            {colWidths.map((w, idx) => (
              <col key={idx} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th className="ctr">No.</th>
              <th>ARTICLE / SIZE / COLOR</th>
              <th>PRODUCT NAME</th>
              <th className="ctr">HSN CODE</th>
              <th className="num">QTY</th>
              <th className="num">MRP</th>
              <th className="num">SALES RATE</th>
              <th className="num">DIS%</th>
              <th className="num">ADDL DIS</th>
              <th className="num">AMOUNT</th>
              {isInter ? (
                <>
                  <th className="num">IGST%</th>
                  <th className="num">IGST AMT</th>
                </>
              ) : (
                <>
                  <th className="num">CGST%</th>
                  <th className="num">CGST AMT</th>
                  <th className="num">SGST%</th>
                  <th className="num">SGST AMT</th>
                </>
              )}
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr className="inv-empty-row">
                <td colSpan={colWidths.length}>No items</td>
              </tr>
            ) : (
              <>
                {items.map((item) => {
                  const artSpec = [item.article_number, item.size, item.colour].filter(Boolean).join(" / ");
                  const halfGst = d(item.gst_rate).div(2);
                  return (
                    <tr key={item.id ?? item.line_no}>
                      <td className="ctr">{item.line_no}</td>
                      <td>{artSpec || "-"}</td>
                      <td>{item.description}</td>
                      <td className="ctr">{item.hsn_code || "-"}</td>
                      <td className="num">{qty(item.quantity)}</td>
                      <td className="num">{rate(item.mrp)}</td>
                      <td className="num">{rate(item.rate)}</td>
                      <td className="num">{d(item.discount_percent).toFixed(2)}</td>
                      <td className="num">{money(item.discount_amount)}</td>
                      <td className="num">{money(item.taxable_amount)}</td>
                      {isInter ? (
                        <>
                          <td className="num">{taxRate(item.gst_rate)}</td>
                          <td className="num">{money(item.igst_amount)}</td>
                        </>
                      ) : (
                        <>
                          <td className="num">{halfGst.isInteger() ? `${halfGst.toFixed(0)}%` : `${halfGst.toFixed(2)}%`}</td>
                          <td className="num">{money(item.cgst_amount)}</td>
                          <td className="num">{halfGst.isInteger() ? `${halfGst.toFixed(0)}%` : `${halfGst.toFixed(2)}%`}</td>
                          <td className="num">{money(item.sgst_amount)}</td>
                        </>
                      )}
                    </tr>
                  );
                })}
                {fillerHeightMm > 0 ? (
                  <tr className="inv-filler-row" style={{ height: `${fillerHeightMm}mm` }}>
                    {colWidths.map((_, idx) => (
                      <td key={idx}>&nbsp;</td>
                    ))}
                  </tr>
                ) : null}
              </>
            )}
          </tbody>
          <tfoot>
            <tr>
              <td className="ctr" colSpan={4}>
                Total
              </td>
              <td className="num">
                {qty(items.reduce((sum, item) => sum.plus(d(item.quantity)), d(0)).toFixed(2))}
              </td>
              <td />
              <td />
              <td />
              <td className="num">{money(invoice.discount_total)}</td>
              <td className="num">{money(invoice.taxable_total)}</td>
              {isInter ? (
                <>
                  <td />
                  <td className="num">{money(invoice.igst_total)}</td>
                </>
              ) : (
                <>
                  <td />
                  <td className="num">{money(invoice.cgst_total)}</td>
                  <td />
                  <td className="num">{money(invoice.sgst_total)}</td>
                </>
              )}
            </tr>
          </tfoot>
        </table>

        <div className="inv-lower">
          <div className="inv-lower-left">
            <div className="inv-box">
              <div className="inv-pairs-row">
                <span><strong>Total Pairs:</strong> {qty(totalPairs.toFixed(2))}</span>
                <span><strong>Discount Amount:</strong> ₹ {money(invoice.discount_total)}</span>
                <span><strong>Additional Discount Amount:</strong> ₹ 0.00</span>
              </div>
              <div style={{ marginTop: "1mm" }}>
                <span className="inv-box-title" style={{ marginRight: "4px" }}>Amount in Words:</span>
                <span className="inv-words">{words}</span>
              </div>
            </div>

            {showBank ? (
              <div className="inv-box">
                <div className="inv-box-title">Bank Details</div>
                <div>
                  <strong>Bank Account Name:</strong> {company.name}
                  {"  |  "}
                  <strong>Bank Name:</strong> {company.bank_name || "-"}
                </div>
                <div>
                  <strong>Account Number:</strong> {company.bank_account_no || "-"}
                  {"  |  "}
                  <strong>IFSC Code:</strong> {company.ifsc_code || "-"}
                  {company.branch_name ? `  |  Branch: ${company.branch_name}` : ""}
                </div>
              </div>
            ) : null}

            {showTerms && (invoice.terms || company.terms) ? (
              <div className="inv-box">
                <div className="inv-box-title">Business Terms</div>
                <div style={{ whiteSpace: "pre-line" }}>{invoice.terms || company.terms}</div>
              </div>
            ) : null}

            {invoice.notes ? (
              <div className="inv-box">
                <div className="inv-box-title">Invoice Notes</div>
                <div style={{ whiteSpace: "pre-line" }}>{invoice.notes}</div>
              </div>
            ) : null}
          </div>

          <div>
            <table className="inv-summary">
              <tbody>
                <tr>
                  <td className="lbl">Total Amount Before Tax</td>
                  <td className="val">₹ {money(invoice.taxable_total)}</td>
                </tr>
                {!isInter ? (
                  <>
                    <tr>
                      <td className="lbl">CGST Amount</td>
                      <td className="val">₹ {money(invoice.cgst_total)}</td>
                    </tr>
                    <tr>
                      <td className="lbl">SGST Amount</td>
                      <td className="val">₹ {money(invoice.sgst_total)}</td>
                    </tr>
                  </>
                ) : (
                  <tr>
                    <td className="lbl">IGST Amount</td>
                    <td className="val">₹ {money(invoice.igst_total)}</td>
                  </tr>
                )}
                {d(invoice.additional_charges).greaterThan(0) ? (
                  <tr>
                    <td className="lbl">{invoice.additional_charges_label || "Other Charges"}</td>
                    <td className="val">₹ {money(invoice.additional_charges)}</td>
                  </tr>
                ) : null}
                <tr>
                  <td className="lbl">Rounding Off</td>
                  <td className="val">₹ {money(invoice.round_off)}</td>
                </tr>
                <tr className="grand">
                  <td className="lbl">Net Amount</td>
                  <td className="val">₹ {money(invoice.grand_total)}</td>
                </tr>
              </tbody>
            </table>

            <div className="inv-sign-row" style={{ marginTop: "6mm" }}>
              <div className="inv-sign-box">
                <div className="inv-sign-space" />
                <div className="inv-sign-line">Receiver&apos;s Signature</div>
              </div>
              <div className="inv-sign-box">
                <div className="inv-sign-space">
                  {showSignature && company.signature_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={company.signature_url} alt="Authorised signature" />
                  ) : null}
                </div>
                <div className="inv-sign-line">For {company.name}</div>
                <div className="inv-sign-caption">Authorised Signatory</div>
              </div>
            </div>
          </div>
        </div>

        <div className="inv-footer">
          {company.invoice_notes ? <div style={{ marginBottom: "0.8mm" }}>{company.invoice_notes}</div> : null}
          <div>
            This is a computer-generated tax invoice. Goods once sold will not be taken back. Subject to
            local jurisdiction. E&amp;OE.
          </div>
        </div>
      </div>
    </div>
  );
}
