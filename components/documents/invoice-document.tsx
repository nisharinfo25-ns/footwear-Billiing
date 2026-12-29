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

function formatSignedMoney(value: InvoiceItem["line_total"]) {
  const n = Number(value ?? 0);
  if (n > 0) return `+${plainINR(n, 2)}`;
  if (n < 0) return `-${plainINR(Math.abs(n), 2)}`;
  return plainINR(0, 2);
}

function formatSalesBillProductName(item: InvoiceItem) {
  const desc = (item.description || "").trim();
  const colour = (item.colour || "").trim();
  const art = (item.article_number || "").trim();
  const nameWithColour =
    colour && colour.toLowerCase() !== "default" && !desc.toLowerCase().includes(colour.toLowerCase())
      ? `${desc} ${colour}`
      : desc;
  return art ? `${nameWithColour} / ${art}` : nameWithColour;
}

function getSortedSizeAllocations(item: InvoiceItem): Array<{ size: string; qty: string }> {
  const allocs = Array.isArray(item.size_allocations)
    ? item.size_allocations
        .filter((sa) => Number(sa.quantity) > 0)
        .sort((a, b) => String(a.size).localeCompare(String(b.size), undefined, { numeric: true }))
    : [];
  if (allocs.length > 0) {
    return allocs.map((sa) => ({
      size: String(sa.size).trim(),
      qty: qty(sa.quantity),
    }));
  }
  const fallbackSize = String(item.size || "").trim();
  if (!fallbackSize || fallbackSize === "-") return [];
  return [{ size: fallbackSize, qty: qty(item.quantity) }];
}

function SizeQtyGrid({ item }: { item: InvoiceItem }) {
  const pairs = getSortedSizeAllocations(item);
  if (pairs.length === 0) {
    return <span>{item.size || "-"}</span>;
  }
  return (
    <div className="inv-size-qty-wrap">
      <div className="inv-size-qty-labels">
        <span className="inv-sq-label-top">Size</span>
        <span className="inv-sq-label-bot">Qty</span>
      </div>
      <div className="inv-size-qty-pairs">
        {pairs.map((p, idx) => (
          <div key={`${p.size}-${idx}`} className="inv-size-qty-pair">
            <span className="inv-sq-size">{p.size}</span>
            <span className="inv-sq-qty">{p.qty}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function formatDiscPercent(value: InvoiceItem["discount_percent"]) {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return "0%";
  return `${Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2).replace(/0+$/, "").replace(/\.$/, "")}%`;
}

export function InvoiceDocument({
  invoice,
  company,
  paperSize,
}: {
  invoice: Invoice;
  company: DocumentCompany;
  paperSize?: "A4" | "A5";
}) {
  const items = invoice.items ?? [];
  const prefs = company.print_preferences ?? {};
  const effectivePaper = paperSize ?? (prefs.paper_size === "A5" ? "A5" : "A4");
  const showLogo = prefs.show_logo !== false;
  const showBank = prefs.show_bank !== false;
  const showSignature = prefs.show_signature !== false;
  const showTerms = prefs.show_terms !== false;
  const showTransport = prefs.show_transport !== false;
  const transport = (invoice.transport ?? {}) as Record<string, any>;
  const isInter = invoice.supply_type === "inter";
  const cancelled = invoice.status === "cancelled";
  const isQuotation = invoice.status === "draft";
  const isSimpleBill =
    isQuotation ||
    (invoice as any).bill_type === "sales_bill" ||
    (invoice.document_type !== "tax_invoice" && Number(invoice.gst_total ?? 0) === 0);
  const isDemoUnconfigured = !cancelled && !isSimpleBill && (!company.gstin || company.name === "Not configured");
  const words = invoice.amount_in_words || numberToIndianWords(invoice.grand_total);
  const totalPairs = items.reduce((sum, item) => sum.plus(d(item.base_quantity || item.quantity)), d(0));

  const colWidths = isSimpleBill
    ? ["6%", "25%", "24%", "10%", "12%", "8%", "15%"]
    : isInter
      ? ["3.5%", "14%", "18%", "6%", "5%", "6%", "6.5%", "5%", "5.5%", "7.5%", "9.5%", "13.5%"]
      : ["3.5%", "14%", "17.5%", "6%", "5%", "6%", "6.5%", "5%", "5.5%", "7.5%", "4.5%", "7%", "4.5%", "7.5%"];
  const fillerHeightMm = items.length > 0 && items.length < 12 ? Math.max(6, (12 - items.length) * 3.4) : 0;

  return (
    <div className={`a4-sheet relative${effectivePaper === "A5" ? " a5-sheet" : ""}`}>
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
            {!isSimpleBill ? (
              <div className="inv-legal">
                GSTIN: {company.gstin || "NOT CONFIGURED"}
                {company.state_code ? `  |  State Code: ${company.state_code}` : ""}
              </div>
            ) : null}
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
              {isQuotation ? "QUOTATION" : cancelled ? "CANCELLED" : isSimpleBill ? "SALES BILL" : "TAX INVOICE"}
            </div>
            <div className="inv-doc-meta">
              <div>
                <span>{isQuotation ? "Quotation No." : isSimpleBill ? "Bill No." : "Invoice No:"}</span>{" "}
                <strong>{invoice.invoice_number ?? `QT-${invoice.id.slice(0, 6).toUpperCase()}`}</strong>
              </div>
              <div>
                <span>Date</span> <strong>{formatDate(invoice.invoice_date)}</strong>
              </div>
              {!isSimpleBill ? (
                <div className="inv-copy-tag">Original for Recipient</div>
              ) : null}
            </div>
          </div>
        </div>

        {/* Receiver & Consignee */}
        <div className="inv-parties">
          <div className="inv-party">
            <div className="party-head">{isSimpleBill ? "DETAILS OF RECEIVER / BILLED TO" : "Details of Receiver | Billed To"}</div>
            <div className="party-name">{invoice.customer_name}</div>
            {invoice.billing_address ? <div className="party-line">{invoice.billing_address}</div> : null}
            {isSimpleBill ? (
              <>
                {[invoice.billing_state, invoice.billing_pin_code].filter(Boolean).length > 0 ? (
                  <div className="party-line">
                    {[invoice.billing_state, invoice.billing_pin_code].filter(Boolean).join(" - ")}
                  </div>
                ) : null}
                {invoice.customer_phone ? <div className="party-line">Mobile: {invoice.customer_phone}</div> : null}
              </>
            ) : (
              <>
                <div className="party-line">
                  {[invoice.billing_state, invoice.billing_pin_code].filter(Boolean).join(" - ") || "-"}
                  {invoice.billing_state_code ? ` (State Code: ${invoice.billing_state_code})` : ""}
                </div>
                <div className="party-line party-gstin">GSTIN/UIN: {invoice.customer_gstin || "Unregistered"}</div>
                {invoice.customer_phone ? <div className="party-line">Ph: {invoice.customer_phone}</div> : null}
              </>
            )}
          </div>
          <div className="inv-party">
            <div className="party-head">{isSimpleBill ? "DETAILS OF CONSIGNEE / DELIVERED TO" : "Details of Consignee | Delivered To"}</div>
            <div className="party-name">{(isSimpleBill && transport.consignee_name) || invoice.customer_name}</div>
            {isSimpleBill ? (
              <>
                {invoice.shipping_address || invoice.billing_address ? (
                  <div className="party-line">{invoice.shipping_address || invoice.billing_address}</div>
                ) : null}
                {[invoice.shipping_state || invoice.billing_state, invoice.shipping_pin_code || invoice.billing_pin_code]
                  .filter(Boolean).length > 0 ? (
                  <div className="party-line">
                    {[invoice.shipping_state || invoice.billing_state, invoice.shipping_pin_code || invoice.billing_pin_code]
                      .filter(Boolean)
                      .join(" - ")}
                  </div>
                ) : null}
                <div className="party-line">
                  <strong>Transport Name:</strong> {transport.transporter_name || "Pending"}
                </div>
                {showTransport && transport.vehicle_number ? (
                  <div className="party-line">
                    <strong>Vehicle Number:</strong> {transport.vehicle_number}
                  </div>
                ) : null}
              </>
            ) : (
              <>
                <div className="party-line">{invoice.shipping_address || invoice.billing_address || "-"}</div>
                <div className="party-line">
                  {[invoice.shipping_state, invoice.shipping_pin_code].filter(Boolean).join(" - ") || "-"}
                  {invoice.shipping_state_code ? ` (State Code: ${invoice.shipping_state_code})` : ""}
                </div>
                <div className="party-line party-gstin">GSTIN/UIN: {invoice.customer_gstin || "Unregistered"}</div>
                <div className="party-line">
                  <strong>Transport:</strong> {transport.transporter_name || "Pending"}
                  {showTransport && transport.vehicle_number ? `  |  Veh: ${transport.vehicle_number}` : ""}
                  {invoice.place_of_supply_code
                    ? `  |  Place of Supply: ${stateName(invoice.place_of_supply_code) || invoice.place_of_supply || "-"} (${invoice.place_of_supply_code})`
                    : ""}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Exact 14-Column (or 12-Column Interstate) Product Table */}
        <table className="inv-table">
          <colgroup>
            {colWidths.map((w, idx) => (
              <col key={idx} style={{ width: w }} />
            ))}
          </colgroup>
          <thead>
            {isSimpleBill ? (
              <tr>
                <th className="ctr">S.No</th>
                <th>Product Name / Art.No</th>
                <th>Size</th>
                <th className="num">Total Qty</th>
                <th className="num">Sales Rate</th>
                <th className="num">Disc</th>
                <th className="num">Sub Total</th>
              </tr>
            ) : (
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
            )}
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr className="inv-empty-row">
                <td colSpan={colWidths.length}>No items</td>
              </tr>
            ) : (
              <>
                {items.map((item) => {
                  if (isSimpleBill) {
                    return (
                      <tr key={item.id ?? item.line_no}>
                        <td className="ctr">{item.line_no}</td>
                        <td>{formatSalesBillProductName(item)}</td>
                        <td className="inv-size-cell">
                          <SizeQtyGrid item={item} />
                        </td>
                        <td className="num">{qty(item.quantity)}</td>
                        <td className="num">{rate(item.rate)}</td>
                        <td className="num">{formatDiscPercent(item.discount_percent)}</td>
                        <td className="num">{money(item.line_total)}</td>
                      </tr>
                    );
                  }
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
          {!isSimpleBill ? (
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
          ) : null}
        </table>

        <div className="inv-lower-clean">
          <div className="inv-lower-left-clean">
            {!isSimpleBill ? (
              <div className="inv-summary-meta">
                <span><strong>Total Pairs:</strong> {qty(totalPairs.toFixed(2))}</span>
                <span><strong>Discount Amount:</strong> ₹ {money(invoice.discount_total)}</span>
                <span><strong>Additional Discount Amount:</strong> ₹ 0.00</span>
              </div>
            ) : null}
            <div>
              <strong>Amount in Words:</strong>{" "}
              <span className="inv-words">{words}</span>
            </div>
            {showBank ? (
              <div className="inv-bank-clean">
                <div>
                  <strong>Account Name:</strong> {company.name}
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
            {isQuotation ? (
              <div className="inv-terms-clean" style={{ fontWeight: 600 }}>
                This quotation is an estimate and is not a sales invoice.
              </div>
            ) : null}
            {showTerms && (invoice.terms || company.terms) ? (
              <div className="inv-terms-clean">
                <strong>Business Terms:</strong>{" "}
                <span style={{ whiteSpace: "pre-line" }}>{invoice.terms || company.terms}</span>
              </div>
            ) : null}
          </div>

          <div className="inv-lower-right-clean">
            <div className="inv-summary-clean">
              {isSimpleBill ? (
                <>
                  <div className="inv-summary-row">
                    <span>Total Quantity</span>
                    <span className="val">{qty(totalPairs.toFixed(2))} pairs</span>
                  </div>
                  <div className="inv-summary-row">
                    <span>Total Amount</span>
                    <span className="val">{money(invoice.subtotal)}</span>
                  </div>
                  <div className="inv-summary-row">
                    <span>Total Discount</span>
                    <span className="val">{money(invoice.discount_total)}</span>
                  </div>
                  <div className="inv-summary-row">
                    <span>Round Off</span>
                    <span className="val">{formatSignedMoney(invoice.round_off)}</span>
                  </div>
                  <div className="inv-summary-row grand-sep">
                    <span>{isQuotation ? "Quotation Total" : "Grand Total"}</span>
                    <span className="val">{money(invoice.grand_total)}</span>
                  </div>
                </>
              ) : (
                <>
                  <div className="inv-summary-row">
                    <span>Total Amount Before Tax</span>
                    <span className="val">₹ {money(invoice.taxable_total)}</span>
                  </div>
                  {!isInter ? (
                    <>
                      <div className="inv-summary-row">
                        <span>CGST Amount</span>
                        <span className="val">₹ {money(invoice.cgst_total)}</span>
                      </div>
                      <div className="inv-summary-row">
                        <span>SGST Amount</span>
                        <span className="val">₹ {money(invoice.sgst_total)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="inv-summary-row">
                      <span>IGST Amount</span>
                      <span className="val">₹ {money(invoice.igst_total)}</span>
                    </div>
                  )}
                  {d(invoice.additional_charges).greaterThan(0) ? (
                    <div className="inv-summary-row">
                      <span>{invoice.additional_charges_label || "Other Charges"}</span>
                      <span className="val">₹ {money(invoice.additional_charges)}</span>
                    </div>
                  ) : null}
                  <div className="inv-summary-row">
                    <span>Rounding Off</span>
                    <span className="val">₹ {money(invoice.round_off)}</span>
                  </div>
                  <div className="inv-summary-row grand">
                    <span>Net Amount</span>
                    <span className="val">₹ {money(invoice.grand_total)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="inv-sign-row" style={{ marginTop: "5mm", justifyContent: "flex-end" }}>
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
      </div>
    </div>
  );
}
