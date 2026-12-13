import { BrandLogo } from '@/components/ui/BrandLogo';
import { CompanyLogoMark, contrastOnHex, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { fmtDate, gstStateLabel, inr, inrWords, titleCase } from '@/lib/format';

export interface PrintableInvoiceItem {
  id?: string;
  description: string;
  hsn_sac?: string | null;
  quantity: number | string;
  unit_price: number | string;
  discount_pct?: number | string | null;
  gst_rate?: number | string | null;
  line_total?: number | string | null;
}

export interface PrintableTotalsOverride {
  subtotal: number;
  discount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
}

export interface InvoicePrintSheetProps {
  invoice: any;
  itemsOverride?: PrintableInvoiceItem[];
  totalsOverride?: PrintableTotalsOverride;
  copyLabel?: string;
  showPayments?: boolean;
  showHsnSummary?: boolean;
  showBankDetails?: boolean;
}

export function InvoicePrintSheet({
  invoice: inv,
  itemsOverride,
  totalsOverride,
  copyLabel,
  showPayments = true,
  showHsnSummary = true,
  showBankDetails = true,
}: InvoicePrintSheetProps) {
  const supplier = inv.supplier ?? {};
  const settings = (supplier.settings && typeof supplier.settings === 'object' ? supplier.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(supplier.brand_color);
  const _brandInk = contrastOnHex(brandColor);
  void _brandInk;
  const brandTint = `color-mix(in srgb, ${brandColor} 9%, #ffffff)`;

  const legalName = supplier.legal_name || supplier.name || 'Workspace';
  const tradeName = supplier.name && supplier.name !== legalName ? supplier.name : null;
  const logoUrl = resolveCompanyLogoUrl(settings);
  const supplierAddress = [
    supplier.address_line1,
    [supplier.city, supplier.state, supplier.pincode].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const items: PrintableInvoiceItem[] = itemsOverride ?? (Array.isArray(inv.items) ? inv.items : []);
  const interstate = Boolean(inv.is_interstate);

  const subtotal = Number(totalsOverride?.subtotal ?? inv.subtotal ?? 0);
  const discountTotal = Number(totalsOverride?.discount ?? inv.discount_total ?? 0);
  const taxableValue = Number(totalsOverride?.taxable ?? inv.taxable_value ?? 0);
  const cgst = Number(totalsOverride?.cgst ?? inv.cgst ?? 0);
  const sgst = Number(totalsOverride?.sgst ?? inv.sgst ?? 0);
  const igst = Number(totalsOverride?.igst ?? inv.igst ?? 0);
  const roundOff = Number(totalsOverride?.roundOff ?? inv.round_off ?? 0);
  const total = Number(totalsOverride?.total ?? inv.total ?? 0);
  const amountPaid = Number(inv.amount_paid ?? 0);
  const balanceDue = Math.max(0, total - amountPaid);

  const docTitle =
    inv.doc_type === 'proforma'
      ? 'Proforma Invoice'
      : inv.doc_type === 'credit_note'
        ? 'Credit Note'
        : 'Tax Invoice';

  const effectiveCopyLabel =
    copyLabel !== undefined
      ? copyLabel
      : inv.doc_type === 'proforma'
        ? 'Non-Statutory Commercial Proforma'
        : 'Original for Recipient';

  // Group HSN/SAC + GST rate summary
  const hsnMap = new Map<
    string,
    { hsn: string; rate: number; taxable: number; cgst: number; sgst: number; igst: number; tax: number }
  >();
  items.forEach((it) => {
    const qty = Number(it.quantity || 0);
    const unit = Number(it.unit_price || 0);
    const discPct = Number(it.discount_pct || 0);
    const rate = Number(it.gst_rate ?? 18);
    const netTaxable = qty * unit * (1 - discPct / 100);
    const taxAmt = (netTaxable * rate) / 100;
    const hsn = (it.hsn_sac || '').trim() || '—';
    const key = `${hsn}::${rate}`;
    const existing = hsnMap.get(key) ?? { hsn, rate, taxable: 0, cgst: 0, sgst: 0, igst: 0, tax: 0 };
    existing.taxable += netTaxable;
    if (interstate) {
      existing.igst += taxAmt;
    } else {
      existing.cgst += taxAmt / 2;
      existing.sgst += taxAmt / 2;
    }
    existing.tax += taxAmt;
    hsnMap.set(key, existing);
  });
  const hsnRows = Array.from(hsnMap.values());

  const hasBank = Boolean(
    settings.bank_name || settings.bank_account_no || settings.bank_ifsc || settings.upi_id,
  );

  const references = [
    inv.sales_order_code ? { label: 'Sales order', value: inv.sales_order_code } : null,
    inv.quotation_code ? { label: 'Quotation', value: inv.quotation_code } : null,
    inv.project_code ? { label: 'Project', value: inv.project_code } : null,
  ].filter(Boolean) as { label: string; value: string }[];

  const buyerAddress = [
    inv.billing_address,
    [inv.account_city, inv.account_state, inv.account_pincode].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const showFloColophon = settings.show_flo_badge !== false;

  return (
    <article
      className="invoice-sheet"
      style={{ ['--invoice-brand' as any]: brandColor, ['--invoice-brand-tint' as any]: brandTint }}
    >
      {/* Top solid brand bar */}
      <div className="invoice-brand-bar" style={{ background: brandColor }} />

      <div className="invoice-sheet-body">
        {/* Header: Workspace brand identity & document classification */}
        <header className="invoice-header">
          <div className="invoice-supplier">
            {logoUrl ? (
              <div className="space-y-2">
                <CompanyLogoMark
                  logoUrl={logoUrl}
                  name={legalName}
                  initials={supplier.logo_initials}
                  brandColor={brandColor}
                  height={40}
                  onWhiteSurface
                />
                <div>
                  <h2 className="invoice-supplier-name">{legalName}</h2>
                  {(tradeName || settings.invoice_tagline) ? (
                    <div className="invoice-supplier-sub">
                      {[tradeName, settings.invoice_tagline].filter(Boolean).join(' · ')}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="invoice-brand-lockup">
                <CompanyLogoMark
                  logoUrl={null}
                  name={legalName}
                  initials={supplier.logo_initials}
                  brandColor={brandColor}
                  height={42}
                  onWhiteSurface
                />
                <div className="min-w-0">
                  <h2 className="invoice-supplier-name">{legalName}</h2>
                  {(tradeName || settings.invoice_tagline) ? (
                    <div className="invoice-supplier-sub">
                      {[tradeName, settings.invoice_tagline].filter(Boolean).join(' · ')}
                    </div>
                  ) : null}
                </div>
              </div>
            )}

            {supplierAddress ? (
              <div className="invoice-address whitespace-pre-line">{supplierAddress}</div>
            ) : null}

            <div className="invoice-tax-ids">
              <span>GSTIN: <strong className="mono">{supplier.gstin || '—'}</strong></span>
              {supplier.pan ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>PAN: <strong className="mono">{supplier.pan}</strong></span>
                </>
              ) : null}
              <span aria-hidden="true">·</span>
              <span>State: <strong>{gstStateLabel(supplier.state_code, supplier.state)}</strong></span>
            </div>
          </div>

          <div className="invoice-doc-meta">
            {effectiveCopyLabel ? (
              <div className="invoice-copy-label">{effectiveCopyLabel}</div>
            ) : null}
            <h1 className="invoice-doc-title">{docTitle}</h1>
            <div className="invoice-doc-number mono">{inv.code}</div>

            <dl className="invoice-meta-grid">
              <dt>Invoice date</dt>
              <dd className="mono">{fmtDate(inv.invoice_date)}</dd>
              <dt>Due date</dt>
              <dd className="mono">{fmtDate(inv.due_date)}</dd>
              <dt>Status</dt>
              <dd>{titleCase(inv.status)}</dd>
            </dl>
          </div>
        </header>

        {/* Billed To & Supply Metadata */}
        <section className="invoice-parties">
          <div className="invoice-party-col">
            <div className="invoice-section-kicker">Billed to</div>
            <div className="invoice-party-name">{inv.account_name || '—'}</div>
            {buyerAddress ? (
              <div className="invoice-address whitespace-pre-line">{buyerAddress}</div>
            ) : null}
            <div className="invoice-tax-ids mt-2">
              <span>GSTIN: <strong className="mono">{inv.account_gstin || 'Unregistered / B2C'}</strong></span>
              {inv.account_pan ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>PAN: <strong className="mono">{inv.account_pan}</strong></span>
                </>
              ) : null}
            </div>
          </div>

          <div className="invoice-party-col">
            <div className="invoice-section-kicker">Supply & reference</div>
            <dl className="invoice-supply-grid">
              <dt>Place of supply</dt>
              <dd>{gstStateLabel(inv.place_of_supply, inv.account_state)}</dd>
              <dt>Tax regime</dt>
              <dd>{interstate ? 'Interstate (IGST)' : 'Intra-state (CGST + SGST)'}</dd>
              {inv.credit_terms_days ? (
                <>
                  <dt>Credit terms</dt>
                  <dd>Net {inv.credit_terms_days} days</dd>
                </>
              ) : null}
              {references.map((ref) => (
                <div key={ref.label} className="contents">
                  <dt>{ref.label}</dt>
                  <dd className="mono">{ref.value}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Line Items Table */}
        <section className="mt-5">
          <table className="invoice-table">
            <thead>
              <tr>
                <th style={{ width: 28 }}>#</th>
                <th>Item & description</th>
                <th style={{ width: 78 }}>HSN/SAC</th>
                <th className="num" style={{ width: 46 }}>Qty</th>
                <th className="num" style={{ width: 88 }}>Rate</th>
                <th className="num" style={{ width: 52 }}>Disc</th>
                <th className="num" style={{ width: 92 }}>Taxable</th>
                <th className="num" style={{ width: 96 }}>{interstate ? 'IGST' : 'CGST + SGST'}</th>
                <th className="num" style={{ width: 98 }}>Total</th>
              </tr>
            </thead>
            <tbody>
              {items.length ? (
                items.map((it, idx) => {
                  const qty = Number(it.quantity || 0);
                  const rate = Number(it.unit_price || 0);
                  const discPct = Number(it.discount_pct || 0);
                  const gstPct = Number(it.gst_rate ?? 18);
                  const netTaxable = qty * rate * (1 - discPct / 100);
                  const taxAmt = (netTaxable * gstPct) / 100;
                  const lineTotal =
                    it.line_total !== undefined && it.line_total !== null && itemsOverride === undefined
                      ? Number(it.line_total)
                      : netTaxable + taxAmt;
                  return (
                    <tr key={it.id ?? idx} className="print-avoid-break">
                      <td className="muted mono">{idx + 1}</td>
                      <td>
                        <div className="invoice-item-desc">{it.description || '—'}</div>
                      </td>
                      <td className="mono muted">{it.hsn_sac || '—'}</td>
                      <td className="num mono">{qty}</td>
                      <td className="num mono">{inr(rate, 2)}</td>
                      <td className="num mono">{discPct > 0 ? `${discPct}%` : '—'}</td>
                      <td className="num mono">{inr(netTaxable, 2)}</td>
                      <td className="num mono">
                        <div>{inr(taxAmt, 2)}</div>
                        <div className="invoice-tax-sub">
                          {interstate ? `${gstPct}%` : `${gstPct / 2}%+${gstPct / 2}%`}
                        </div>
                      </td>
                      <td className="num mono font-semibold">{inr(lineTotal, 2)}</td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={9} className="text-center py-6 muted">
                    No line items attached to this document.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        {/* Bottom Split: Words + HSN Summary + Bank | Financial Totals */}
        <section className="invoice-summary-grid print-avoid-break">
          <div className="invoice-summary-left">
            <div className="invoice-words-box">
              <div className="invoice-section-kicker">Amount chargeable (in words)</div>
              <div className="invoice-words-val">{inrWords(total)}</div>
            </div>

            {showHsnSummary && hsnRows.length > 0 ? (
              <div className="mt-4">
                <div className="invoice-section-kicker mb-1.5">GST / HSN tax summary</div>
                <table className="invoice-hsn-table">
                  <thead>
                    <tr>
                      <th>HSN/SAC</th>
                      <th className="num">Taxable</th>
                      {interstate ? (
                        <th className="num">IGST</th>
                      ) : (
                        <>
                          <th className="num">CGST</th>
                          <th className="num">SGST</th>
                        </>
                      )}
                      <th className="num">Total tax</th>
                    </tr>
                  </thead>
                  <tbody>
                    {hsnRows.map((r, i) => (
                      <tr key={i}>
                        <td className="mono">{r.hsn} ({r.rate}%)</td>
                        <td className="num mono">{inr(r.taxable, 2)}</td>
                        {interstate ? (
                          <td className="num mono">{inr(r.igst, 2)}</td>
                        ) : (
                          <>
                            <td className="num mono">{inr(r.cgst, 2)}</td>
                            <td className="num mono">{inr(r.sgst, 2)}</td>
                          </>
                        )}
                        <td className="num mono font-medium">{inr(r.tax, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            {showBankDetails && hasBank ? (
              <div className="invoice-bank-box mt-4">
                <div className="invoice-section-kicker mb-1">Bank & remittance details</div>
                <dl className="invoice-bank-grid">
                  {settings.bank_account_name || legalName ? (
                    <>
                      <dt>Account name</dt>
                      <dd>{settings.bank_account_name || legalName}</dd>
                    </>
                  ) : null}
                  {settings.bank_name ? (
                    <>
                      <dt>Bank</dt>
                      <dd>{settings.bank_name}{settings.bank_branch ? `, ${settings.bank_branch}` : ''}</dd>
                    </>
                  ) : null}
                  {settings.bank_account_no ? (
                    <>
                      <dt>Account no.</dt>
                      <dd className="mono">{settings.bank_account_no}</dd>
                    </>
                  ) : null}
                  {settings.bank_ifsc ? (
                    <>
                      <dt>IFSC</dt>
                      <dd className="mono">{settings.bank_ifsc}</dd>
                    </>
                  ) : null}
                  {settings.upi_id ? (
                    <>
                      <dt>UPI ID</dt>
                      <dd className="mono">{settings.upi_id}</dd>
                    </>
                  ) : null}
                </dl>
              </div>
            ) : null}

            {showPayments && Array.isArray(inv.payments) && inv.payments.length > 0 ? (
              <div className="mt-4">
                <div className="invoice-section-kicker mb-1">Payments allocated</div>
                <div className="space-y-1 text-[11.5px]">
                  {inv.payments.map((p: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between gap-2">
                      <span className="muted">
                        <span className="mono font-medium" style={{ color: '#111827' }}>{p.code}</span> · {String(p.mode || '').toUpperCase()}
                        {p.reference ? ` (${p.reference})` : ''} · {fmtDate(p.received_on)}
                      </span>
                      <span className="mono font-medium">{inr(p.amount, 2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <div className="invoice-totals-col">
            <div className="invoice-totals-rows">
              <TotalRow label="Subtotal" value={inr(subtotal, 2)} />
              {discountTotal > 0 ? <TotalRow label="Discount" value={`− ${inr(discountTotal, 2)}`} /> : null}
              <TotalRow label="Taxable value" value={inr(taxableValue, 2)} />
              {interstate || igst > 0 ? (
                <TotalRow label="IGST" value={inr(igst, 2)} />
              ) : (
                <>
                  <TotalRow label="CGST" value={inr(cgst, 2)} />
                  <TotalRow label="SGST" value={inr(sgst, 2)} />
                </>
              )}
              <TotalRow label="Round off" value={inr(roundOff, 2)} />
            </div>

            <div className="invoice-grand-total" style={{ background: brandTint, borderColor: brandColor }}>
              <span>Invoice total</span>
              <span className="mono">{inr(total, 2)}</span>
            </div>

            <div className="invoice-balance-rows">
              <TotalRow label="Amount paid" value={inr(amountPaid, 2)} />
              <TotalRow label="Balance due" value={inr(balanceDue, 2)} strong />
            </div>
          </div>
        </section>

        {/* Notes, Terms & Authorised Signatory */}
        <footer className="invoice-footer print-avoid-break">
          <div className="invoice-declaration">
            <div className="invoice-section-kicker mb-1">Terms & declaration</div>
            {inv.notes ? <p className="mb-1.5">{inv.notes}</p> : null}
            <p className="mb-1.5">
              {settings.invoice_terms ||
                (inv.doc_type === 'proforma'
                  ? 'This is a proforma invoice for commercial reference only. It is not a statutory tax invoice and cannot be used to claim Input Tax Credit.'
                  : 'Payment is due within the agreed credit terms. All disputes are subject to local jurisdiction.')}
            </p>
            {inv.doc_type !== 'proforma' ? (
              <p className="muted">
                Declaration: We declare that this invoice shows the actual price of the goods or services described and that all particulars are true and correct.
              </p>
            ) : null}
          </div>

          <div className="invoice-signatory">
            <div className="text-[11px] font-medium">For {legalName}</div>
            <div className="invoice-sign-space" />
            <div className="invoice-sign-line">
              {settings.signatory_name ? (
                <div className="text-[11.5px] font-semibold">{settings.signatory_name}</div>
              ) : null}
              <div className="text-[10.5px] muted">
                {settings.signatory_title || 'Authorised Signatory'}
              </div>
            </div>
          </div>
        </footer>

        {/* Quiet Colophon */}
        <div className="invoice-colophon">
          <div className="flex items-center gap-2">
            {showFloColophon ? (
              <>
                <BrandLogo height={14} />
                <span aria-hidden="true">·</span>
                <span>Generated with Flo360</span>
                <span aria-hidden="true">·</span>
              </>
            ) : null}
            <span className="mono">{inv.code}</span>
          </div>
          <div>Computer-generated document</div>
        </div>
      </div>
    </article>
  );
}

function TotalRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1 text-[12px]">
      <span className={strong ? 'font-semibold text-[#111827]' : 'text-[#4b5563]'}>{label}</span>
      <span className={`mono ${strong ? 'font-bold text-[13.5px] text-[#111827]' : 'font-medium text-[#111827]'}`}>
        {value}
      </span>
    </div>
  );
}
