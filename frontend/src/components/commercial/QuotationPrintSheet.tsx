import { BrandLogo } from '@/components/ui/BrandLogo';
import { CompanyLogoMark, contrastOnHex, resolveBrandColor, resolveCompanyLogoUrl } from '@/components/ui/CompanyBrand';
import { fmtDate, gstStateLabel, inr, inrWords, titleCase } from '@/lib/format';
import {
  DOCUMENT_TYPE_LABELS,
  type DocumentType,
  filterSectionsForFormat,
  normalizeSections,
  type ProposalSection,
  type ScopeOfWorkItem,
} from '@/lib/proposalTemplates';

export interface PrintableQuotationItem {
  id?: string;
  description: string;
  hsn_sac?: string | null;
  quantity: number | string;
  unit_price: number | string;
  discount_pct?: number | string | null;
  gst_rate?: number | string | null;
}

export interface PrintableQuotationTotals {
  subtotal: number;
  discount: number;
  taxable: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  total: number;
  interstate: boolean;
}

export interface QuotationPrintSheetProps {
  quotation: any;
  itemsOverride?: PrintableQuotationItem[];
  totalsOverride?: PrintableQuotationTotals;
  sectionsOverride?: ProposalSection[];
  scopeItemsOverride?: ScopeOfWorkItem[];
  formatOverride?: DocumentType;
}

export function QuotationPrintSheet({
  quotation: q,
  itemsOverride,
  totalsOverride,
  sectionsOverride,
  scopeItemsOverride,
  formatOverride,
}: QuotationPrintSheetProps) {
  const supplier = q.supplier ?? {};
  const settings = (supplier.settings && typeof supplier.settings === 'object' ? supplier.settings : {}) as Record<string, any>;
  const brandColor = resolveBrandColor(supplier.brand_color);
  const _brandInk = contrastOnHex(brandColor);
  void _brandInk;
  const brandTint = `color-mix(in srgb, ${brandColor} 9%, #ffffff)`;

  const activeFormat: DocumentType =
    formatOverride ?? (q.document_type as DocumentType) ?? 'commercial_quotation';
  const showCommercialPricing = activeFormat !== 'technical_proposal';

  const normalizedSections = normalizeSections(
    sectionsOverride ?? q.sections_config,
    activeFormat,
  );
  const renderedSections = filterSectionsForFormat(normalizedSections, activeFormat);
  const scopeItems: ScopeOfWorkItem[] = Array.isArray(scopeItemsOverride ?? q.scope_items)
    ? (scopeItemsOverride ?? q.scope_items)
    : [];

  const legalName = supplier.legal_name || supplier.name || 'Workspace';
  const tradeName = supplier.name && supplier.name !== legalName ? supplier.name : null;
  const logoUrl = resolveCompanyLogoUrl(settings);
  const supplierAddress = [
    supplier.address_line1,
    [supplier.city, supplier.state, supplier.pincode].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const items: PrintableQuotationItem[] = itemsOverride ?? (Array.isArray(q.items) ? q.items : []);
  const interstate =
    totalsOverride?.interstate ??
    Boolean(q.place_of_supply && supplier.state_code && q.place_of_supply !== supplier.state_code);

  const subtotal = Number(totalsOverride?.subtotal ?? q.subtotal ?? 0);
  const discountTotal = Number(totalsOverride?.discount ?? q.discount_total ?? 0);
  const taxableValue = Number(totalsOverride?.taxable ?? q.taxable_value ?? 0);
  const cgst = Number(totalsOverride?.cgst ?? q.cgst ?? 0);
  const sgst = Number(totalsOverride?.sgst ?? q.sgst ?? 0);
  const igst = Number(totalsOverride?.igst ?? q.igst ?? 0);
  const roundOff = Number(totalsOverride?.roundOff ?? q.round_off ?? 0);
  const total = Number(totalsOverride?.total ?? q.total ?? 0);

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
    if (interstate) existing.igst += taxAmt;
    else {
      existing.cgst += taxAmt / 2;
      existing.sgst += taxAmt / 2;
    }
    existing.tax += taxAmt;
    hsnMap.set(key, existing);
  });
  const hsnRows = Array.from(hsnMap.values());

  const buyerAddress = [
    q.billing_address,
    [q.account_city, q.account_state].filter(Boolean).join(', '),
  ]
    .filter(Boolean)
    .join('\n');

  const showFloColophon = settings.show_flo_badge !== false;
  const docLabel = DOCUMENT_TYPE_LABELS[activeFormat];
  const mainTitle =
    activeFormat === 'technical_proposal'
      ? 'Technical Proposal'
      : activeFormat === 'combined'
        ? 'Proposal & Quotation'
        : 'Quotation';

  const hasCoverPage = renderedSections.some((s) => s.key === 'cover_page');
  const coverSection = renderedSections.find((s) => s.key === 'cover_page');
  const bodySections = renderedSections.filter((s) => s.key !== 'cover_page');
  const hasCommercialSectionInConfig = bodySections.some((s) => s.key === 'commercial_proposal');

  let secNumber = 0;

  const renderCommercialSchedule = (introText?: string) => (
    <>
      {introText ? <p className="proposal-body-text mb-3">{introText}</p> : null}
      <table className="invoice-table">
        <thead>
          <tr>
            <th style={{ width: 28 }}>#</th>
            <th>Item &amp; description</th>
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
              const lineTotal = netTaxable + taxAmt;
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
              <td colSpan={9} className="text-center py-5 muted">
                No commercial line items attached yet.
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <div className="invoice-summary-grid print-avoid-break">
        <div className="invoice-summary-left">
          <div className="invoice-words-box">
            <div className="invoice-section-kicker">Quoted value (in words)</div>
            <div className="invoice-words-val">{inrWords(total)}</div>
          </div>

          {hsnRows.length > 0 ? (
            <div className="mt-4">
              <div className="invoice-section-kicker mb-1.5">Estimated GST / HSN breakdown</div>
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
        </div>

        <div className="invoice-totals-col">
          <div className="invoice-totals-rows">
            <Row label="Subtotal" value={inr(subtotal, 2)} />
            {discountTotal > 0 ? <Row label="Discount" value={`− ${inr(discountTotal, 2)}`} /> : null}
            <Row label="Taxable value" value={inr(taxableValue, 2)} />
            {interstate || igst > 0 ? (
              <Row label="IGST" value={inr(igst, 2)} />
            ) : (
              <>
                <Row label="CGST" value={inr(cgst, 2)} />
                <Row label="SGST" value={inr(sgst, 2)} />
              </>
            )}
            <Row label="Round off" value={inr(roundOff, 2)} />
          </div>

          <div className="invoice-grand-total" style={{ background: brandTint, borderColor: brandColor }}>
            <span>Quotation total</span>
            <span className="mono">{inr(total, 2)}</span>
          </div>
        </div>
      </div>
    </>
  );

  return (
    <article
      className="invoice-sheet"
      style={{ ['--invoice-brand' as any]: brandColor, ['--invoice-brand-tint' as any]: brandTint }}
    >
      <div className="invoice-brand-bar" style={{ background: brandColor }} />

      <div className="invoice-sheet-body">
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
            <div className="invoice-copy-label">{docLabel}</div>
            <h1 className="invoice-doc-title">{mainTitle}</h1>
            <div className="invoice-doc-number mono">{q.code}</div>

            <dl className="invoice-meta-grid">
              <dt>Prepared on</dt>
              <dd className="mono">{fmtDate(q.created_at)}</dd>
              <dt>Valid until</dt>
              <dd className="mono">{fmtDate(q.valid_until)}</dd>
              <dt>Status</dt>
              <dd>{titleCase(q.status)}</dd>
              {q.linked_proposal_code ? (
                <>
                  <dt>Ref. Proposal</dt>
                  <dd className="mono">{q.linked_proposal_code}</dd>
                </>
              ) : null}
            </dl>
          </div>
        </header>

        {hasCoverPage && coverSection ? (
          <section className="proposal-cover-card print-avoid-break" style={{ background: brandTint, borderColor: brandColor }}>
            <div className="proposal-cover-kicker">{docLabel}</div>
            <h2 className="proposal-cover-title">{q.title}</h2>
            <div className="proposal-cover-meta">
              <span>Prepared for <strong>{q.account_name || q.opportunity_name || 'Customer'}</strong></span>
              <span aria-hidden="true">·</span>
              <span>Prepared by <strong>{legalName}</strong></span>
              {q.owner_name ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Account Lead: <strong>{q.owner_name}</strong></span>
                </>
              ) : null}
            </div>
            {coverSection.content ? (
              <p className="proposal-cover-note">{coverSection.content}</p>
            ) : null}
          </section>
        ) : null}

        <section className="invoice-parties">
          <div className="invoice-party-col">
            <div className="invoice-section-kicker">Prepared for</div>
            <div className="invoice-party-name">{q.account_name || q.opportunity_name || '—'}</div>
            {buyerAddress ? (
              <div className="invoice-address whitespace-pre-line">{buyerAddress}</div>
            ) : null}
            <div className="invoice-tax-ids mt-2">
              <span>GSTIN: <strong className="mono">{q.account_gstin || 'Unregistered / B2C'}</strong></span>
            </div>
          </div>

          <div className="invoice-party-col">
            <div className="invoice-section-kicker">
              {showCommercialPricing ? 'Commercial & supply details' : 'Proposal reference'}
            </div>
            <dl className="invoice-supply-grid">
              <dt>Document title</dt>
              <dd>{q.title || '—'}</dd>
              {showCommercialPricing ? (
                <>
                  <dt>Place of supply</dt>
                  <dd>{gstStateLabel(q.place_of_supply, q.account_state)}</dd>
                  <dt>Tax regime</dt>
                  <dd>{interstate ? 'Interstate (IGST)' : 'Intra-state (CGST + SGST)'}</dd>
                  <dt>Advance required</dt>
                  <dd className="mono">{Number(q.advance_pct ?? 100)}%</dd>
                </>
              ) : (
                <>
                  <dt>Scope phases</dt>
                  <dd className="mono">{scopeItems.length} phase(s)</dd>
                  <dt>Commercial quote</dt>
                  <dd>{q.linkedCommercialQuotations?.length ? q.linkedCommercialQuotations.map((c: any) => c.code).join(', ') : 'To be attached'}</dd>
                </>
              )}
              {q.owner_name ? (
                <>
                  <dt>Prepared by</dt>
                  <dd>{q.owner_name}</dd>
                </>
              ) : null}
            </dl>
          </div>
        </section>

        {/* Render configured sections in exact order */}
        {bodySections.map((sec) => {
          secNumber += 1;
          if (sec.key === 'commercial_proposal') {
            return (
              <section key={sec.key} className="proposal-section">
                <div className="proposal-section-header">
                  <span className="proposal-section-num">{String(secNumber).padStart(2, '0')}</span>
                  <h3>{sec.title}</h3>
                </div>
                {renderCommercialSchedule(sec.content)}
              </section>
            );
          }

          if (sec.key === 'scope_of_work') {
            return (
              <section key={sec.key} className="proposal-section">
                <div className="proposal-section-header">
                  <span className="proposal-section-num">{String(secNumber).padStart(2, '0')}</span>
                  <h3>{sec.title}</h3>
                </div>
                {sec.content ? <p className="proposal-body-text mb-3">{sec.content}</p> : null}
                {scopeItems.length > 0 ? (
                  <table className="proposal-sow-table">
                    <thead>
                      <tr>
                        <th style={{ width: '14%' }}>Phase</th>
                        <th style={{ width: '28%' }}>Activities &amp; Details</th>
                        <th style={{ width: '16%' }}>Responsible</th>
                        <th style={{ width: '11%' }}>Duration</th>
                        <th style={{ width: '16%' }}>Deliverable</th>
                        <th style={{ width: '15%' }}>Dependencies / Remarks</th>
                      </tr>
                    </thead>
                    <tbody>
                      {scopeItems.map((row, idx) => (
                        <tr key={row.id || idx} className="print-avoid-break">
                          <td className="font-semibold">{row.phase || `Phase ${idx + 1}`}</td>
                          <td>
                            <div className="font-medium text-[#111827]">{row.activity || '—'}</div>
                            {row.description ? <div className="proposal-sow-sub">{row.description}</div> : null}
                            {row.sub_description ? <div className="proposal-sow-sub muted">{row.sub_description}</div> : null}
                          </td>
                          <td>{row.responsible_party || '—'}</td>
                          <td className="mono">{row.duration || '—'}</td>
                          <td>{row.deliverable || '—'}</td>
                          <td>
                            {row.dependencies ? <div><strong>Dep:</strong> {row.dependencies}</div> : null}
                            {row.remarks ? <div className="mt-0.5"><strong>Note:</strong> {row.remarks}</div> : null}
                            {!row.dependencies && !row.remarks ? '—' : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </section>
            );
          }

          if (sec.key === 'acceptance') {
            return (
              <section key={sec.key} className="proposal-section print-avoid-break">
                <div className="proposal-section-header">
                  <span className="proposal-section-num">{String(secNumber).padStart(2, '0')}</span>
                  <h3>{sec.title}</h3>
                </div>
                {sec.content ? <p className="proposal-body-text mb-4">{sec.content}</p> : null}
                <div className="proposal-acceptance-grid">
                  <div className="proposal-sign-box">
                    <div className="invoice-section-kicker">For {legalName} (Supplier)</div>
                    <div className="invoice-sign-space" />
                    <div className="proposal-sign-meta">
                      <div><strong>{settings.signatory_name || q.owner_name || 'Authorised Signatory'}</strong></div>
                      <div>{settings.signatory_title || 'Authorised Representative'}</div>
                      <div className="mt-1">Date: ______________________</div>
                    </div>
                  </div>
                  <div className="proposal-sign-box">
                    <div className="invoice-section-kicker">For {q.account_name || 'Customer'} (Acceptance)</div>
                    <div className="invoice-sign-space" />
                    <div className="proposal-sign-meta">
                      <div><strong>Authorised Signatory &amp; Stamp</strong></div>
                      <div>Name &amp; Designation: ______________________</div>
                      <div className="mt-1">PO / Ref &amp; Date: ______________________</div>
                    </div>
                  </div>
                </div>
              </section>
            );
          }

          return (
            <section key={sec.key} className="proposal-section print-avoid-break">
              <div className="proposal-section-header">
                <span className="proposal-section-num">{String(secNumber).padStart(2, '0')}</span>
                <h3>{sec.title}</h3>
              </div>
              <div className="proposal-body-text whitespace-pre-line">{sec.content || '—'}</div>
              {sec.key === 'terms_conditions' && q.terms && q.terms !== sec.content ? (
                <div className="proposal-body-text whitespace-pre-line mt-2">{q.terms}</div>
              ) : null}
              {sec.key === 'terms_conditions' && q.notes ? (
                <div className="proposal-body-text whitespace-pre-line mt-2 muted">{q.notes}</div>
              ) : null}
            </section>
          );
        })}

        {/* Fallback if commercial format selected without commercial_proposal section enabled */}
        {showCommercialPricing && !hasCommercialSectionInConfig ? (
          <section className="proposal-section">
            <div className="proposal-section-header">
              <span className="proposal-section-num">{String(secNumber + 1).padStart(2, '0')}</span>
              <h3>Commercial Proposal</h3>
            </div>
            {renderCommercialSchedule()}
          </section>
        ) : null}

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
            <span className="mono">{q.code}</span>
          </div>
          <div>{docLabel} · Valid until {fmtDate(q.valid_until)}</div>
        </div>
      </div>
    </article>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1 text-[12px]">
      <span className="text-[#4b5563]">{label}</span>
      <span className="mono font-medium text-[#111827]">{value}</span>
    </div>
  );
}
