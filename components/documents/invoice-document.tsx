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
        <div className="inv-top">
          {showLogo ? (
            <div className="inv-logo">
              {company.logo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={company.logo_url} alt="" />
              ) : (
                <div style={{ border: "1pt solid #000", padding: "2mm", fontSize: "6pt", textAlign: "center" }}>
                  {company.name.slice(0, 18)}
                </div>
              )}
            </div>
          ) : null}
          <div className="inv-company" style={{ paddingRight: showLogo ? "18mm" : 0 }}>
            <h1>{company.name}</h1>
            <div className="inv-address">{addr(company)}</div>
            <div className="inv-legal">
              {company.gstin ? `GSTIN: ${company.gstin}` : "GSTIN: Not configured"}
              {company.pan ? `  |  PAN: ${company.pan}` : ""}
              {company.phone ? `  |  Ph: ${company.phone}` : ""}
              {company.email ? `  |  ${company.email}` : ""}
            </div>
          </div>
        </div>

        <div className="inv-title-bar">
          <div className="inv-copy">TAX INVOICE</div>
          <div className="inv-title">TAX INVOICE</div>
          <div className="inv-copy right">
            ORIGINAL FOR RECIPIENT
            {invoice.status === "draft" ? (
              <>
                <br />
                <span style={{ color: "#a00000" }}>DRAFT — NOT ISSUED</span>
              </>
            ) : null}
            {cancelled ? (
              <>
                <br />
                <span style={{ color: "#a00000" }}>CANCELLED</span>
              </>
            ) : null}
          </div>
        </div>

        <table className="inv-meta">
          <tbody>
            <tr>
              <td className="lbl">Invoice No.</td>
              <td className="val" style={{ fontWeight: 700 }}>{invoice.invoice_number ?? "DRAFT"}</td>
              <td className="lbl">Invoice Date</td>
              <td className="val">{formatDate(invoice.invoice_date)}</td>
            </tr>
            <tr>
              <td className="lbl">Place of Supply</td>
              <td className="val">
                {stateName(invoice.place_of_supply_code) || invoice.place_of_supply || "-"}
                {invoice.place_of_supply_code ? ` (${invoice.place_of_supply_code})` : ""}
              </td>
              <td className="lbl">Supply Type</td>
              <td className="val">{isInter ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)"}</td>
            </tr>
            <tr>
              <td className="lbl">Payment Mode</td>
              <td className="val" style={{ textTransform: "capitalize" }}>{invoice.payment_type}</td>
              <td className="lbl">Reverse Charge</td>
              <td className="val">No</td>
            </tr>
            {showTransport && (transport.vehicle_number || transport.transporter_name) ? (
              <tr>
                <td className="lbl">Transporter</td>
                <td className="val">{transport.transporter_name || "-"}</td>
                <td className="lbl">Vehicle / LR No.</td>
                <td className="val">
                  {[transport.vehicle_number, transport.lr_number].filter(Boolean).join(" / ") || "-"}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>

        <div className="inv-parties">
          <div className="inv-party">
            <div className="party-head">Billed To</div>
            <div className="party-name">{invoice.customer_name}</div>
            <div className="party-line">{invoice.billing_address || "-"}</div>
            <div className="party-line">
              {[invoice.billing_state, invoice.billing_pin_code].filter(Boolean).join(" - ") || "-"}
            </div>
            <div className="party-line party-gstin">
              GSTIN: {invoice.customer_gstin || "Unregistered"}
            </div>
            <div className="party-line">
              {[invoice.customer_phone, invoice.customer_email].filter(Boolean).join("  |  ")}
            </div>
          </div>
          <div className="inv-party">
            <div className="party-head">Shipped To</div>
            <div className="party-name">{invoice.customer_name}</div>
            <div className="party-line">{invoice.shipping_address || invoice.billing_address || "-"}</div>
            <div className="party-line">
              {[invoice.shipping_state, invoice.shipping_pin_code].filter(Boolean).join(" - ") || "-"}
            </div>
            <div className="party-line party-gstin">&nbsp;</div>
            <div className="party-line">
              {showTransport && transport.dispatch_location
                ? `Dispatch from: ${transport.dispatch_location}`
                : ""}
            </div>
          </div>
        </div>

        <table className="inv-table">
          <colgroup>
            <col style={{ width: "3.5%" }} />
            <col style={{ width: "22.5%" }} />
            <col style={{ width: "5.5%" }} />
            <col style={{ width: "4.5%" }} />
            <col style={{ width: "5.5%" }} />
            <col style={{ width: "5%" }} />
            <col style={{ width: "4.5%" }} />
            <col style={{ width: "6.5%" }} />
            <col style={{ width: "5%" }} />
            <col style={{ width: "8%" }} />
            <col style={{ width: "5.5%" }} />
            <col style={{ width: "6%" }} />
            <col style={{ width: "6%" }} />
            <col style={{ width: "5%" }} />
            <col style={{ width: "7%" }} />
          </colgroup>
          <thead>
            <tr>
              <th className="ctr">Sl.</th>
              <th>Description of Goods</th>
              <th className="ctr">HSN</th>
              <th className="ctr">Size</th>
              <th className="ctr">Colour</th>
              <th className="num">Qty</th>
              <th className="ctr">Unit</th>
              <th className="num">Rate</th>
              <th className="num">Disc%</th>
              <th className="num">Taxable</th>
              <th className="num">GST%</th>
              <th className="num">CGST</th>
              <th className="num">SGST</th>
              <th className="num">IGST</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr className="inv-empty-row">
                <td colSpan={15}>No items</td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id ?? item.line_no}>
                  <td className="ctr">{item.line_no}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.description}</div>
                    {item.article_number ? (
                      <div style={{ fontSize: "6.3pt" }}>Art: {item.article_number}</div>
                    ) : null}
                  </td>
                  <td className="ctr">{item.hsn_code || "-"}</td>
                  <td className="ctr">{item.size || "-"}</td>
                  <td className="ctr">{item.colour || "-"}</td>
                  <td className="num">{qty(item.quantity)}</td>
                  <td className="ctr">{item.unit}</td>
                  <td className="num">{rate(item.rate)}</td>
                  <td className="num">{d(item.discount_percent).toFixed(2)}</td>
                  <td className="num">{money(item.taxable_amount)}</td>
                  <td className="num">{taxRate(item.gst_rate)}</td>
                  <td className="num">{isInter ? "-" : money(item.cgst_amount)}</td>
                  <td className="num">{isInter ? "-" : money(item.sgst_amount)}</td>
                  <td className="num">{isInter ? money(item.igst_amount) : "-"}</td>
                  <td className="num">{money(item.line_total)}</td>
                </tr>
              ))
            )}
          </tbody>
          <tfoot>
            <tr>
              <td className="ctr" colSpan={5}>
                Total
              </td>
              <td className="num">
                {qty(items.reduce((sum, item) => sum.plus(d(item.quantity)), d(0)).toFixed(2))}
              </td>
              <td />
              <td />
              <td />
              <td className="num">{money(invoice.taxable_total)}</td>
              <td />
              <td className="num">{isInter ? "-" : money(invoice.cgst_total)}</td>
              <td className="num">{isInter ? "-" : money(invoice.sgst_total)}</td>
              <td className="num">{isInter ? money(invoice.igst_total) : "-"}</td>
              <td className="num">{money(d(invoice.taxable_total).plus(d(invoice.gst_total)).toFixed(2))}</td>
            </tr>
          </tfoot>
        </table>

        <div className="inv-lower">
          <div className="inv-lower-left">
            <div className="inv-box">
              <div className="inv-box-title">Amount in words</div>
              <div className="inv-words">{words}</div>
            </div>

            <div className="inv-box">
              <div className="inv-box-title">GST Tax Summary</div>
              <table className="inv-taxbreak">
                <thead>
                  <tr>
                    <th>GST Rate</th>
                    <th>Taxable Value</th>
                    <th>CGST</th>
                    <th>SGST</th>
                    <th>IGST</th>
                    <th>Total Tax</th>
                  </tr>
                </thead>
                <tbody>
                  {taxGroups(items).map((group) => (
                    <tr key={group.rate}>
                      <td className="ctr">{group.rate}%</td>
                      <td>{money(group.taxable)}</td>
                      <td>{isInter ? "-" : money(group.cgst)}</td>
                      <td>{isInter ? "-" : money(group.sgst)}</td>
                      <td>{isInter ? money(group.igst) : "-"}</td>
                      <td>{money(d(group.cgst).plus(group.sgst).plus(group.igst).toFixed(2))}</td>
                    </tr>
                  ))}
                  {items.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="ctr">
                        -
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            {showBank ? (
              <div className="inv-box">
                <div className="inv-box-title">Bank Details</div>
                <div>
                  {company.bank_name || "Bank name not configured"}
                  {company.bank_account_no ? ` | A/c: ${company.bank_account_no}` : ""}
                  {company.ifsc_code ? ` | IFSC: ${company.ifsc_code}` : ""}
                  {company.branch_name ? ` | ${company.branch_name}` : ""}
                </div>
              </div>
            ) : null}

            {showTerms && (invoice.terms || company.terms) ? (
              <div className="inv-box">
                <div className="inv-box-title">Terms &amp; Conditions</div>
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
                  <td className="lbl">Taxable Amount</td>
                  <td className="val">₹ {money(invoice.taxable_total)}</td>
                </tr>
                {!isInter ? (
                  <>
                    <tr>
                      <td className="lbl">CGST</td>
                      <td className="val">₹ {money(invoice.cgst_total)}</td>
                    </tr>
                    <tr>
                      <td className="lbl">SGST / UTGST</td>
                      <td className="val">₹ {money(invoice.sgst_total)}</td>
                    </tr>
                  </>
                ) : (
                  <tr>
                    <td className="lbl">IGST</td>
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
                  <td className="lbl">Round Off</td>
                  <td className="val">₹ {money(invoice.round_off)}</td>
                </tr>
                <tr className="grand">
                  <td className="lbl">Grand Total</td>
                  <td className="val">₹ {money(invoice.grand_total)}</td>
                </tr>
                <tr>
                  <td className="lbl">Amount Received</td>
                  <td className="val">₹ {money(invoice.amount_received)}</td>
                </tr>
                <tr className="balance">
                  <td className="lbl">Balance Due</td>
                  <td className="val">₹ {money(invoice.balance_due)}</td>
                </tr>
              </tbody>
            </table>

            <div className="inv-sign-row" style={{ marginTop: "8mm" }}>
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

function taxGroups(items: InvoiceItem[]) {
  const map = new Map<string, { taxable: string; cgst: string; sgst: string; igst: string }>();
  for (const item of items) {
    const key = d(item.gst_rate).toFixed(2);
    const current = map.get(key) ?? { taxable: "0", cgst: "0", sgst: "0", igst: "0" };
    map.set(key, {
      taxable: d(current.taxable).plus(d(item.taxable_amount)).toFixed(2),
      cgst: d(current.cgst).plus(d(item.cgst_amount)).toFixed(2),
      sgst: d(current.sgst).plus(d(item.sgst_amount)).toFixed(2),
      igst: d(current.igst).plus(d(item.igst_amount)).toFixed(2),
    });
  }
  return Array.from(map.entries())
    .map(([rate, values]) => ({ rate: d(rate).isInteger() ? d(rate).toFixed(0) : rate, ...values }))
    .sort((a, b) => Number(a.rate) - Number(b.rate));
}
