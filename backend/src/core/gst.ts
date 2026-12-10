/**
 * Indian GST engine. All money calculations happen here, server-side.
 *
 * Rules implemented:
 *  - Intra-state supply  -> CGST + SGST (half the GST rate each)
 *  - Inter-state supply  -> IGST (full GST rate)
 *  - Line level discount is applied before tax
 *  - Invoice total is rounded to the nearest rupee, difference booked as round off
 */
export interface LineInput {
  quantity: number;
  unit_price: number;
  discount_pct?: number;
  gst_rate?: number;
}

export interface LineTotals {
  gross: number;
  discount: number;
  taxable: number;
  gst: number;
  total: number;
}

export interface DocTotals {
  subtotal: number;
  discount_total: number;
  taxable_value: number;
  cgst: number;
  sgst: number;
  igst: number;
  round_off: number;
  total: number;
  lines: LineTotals[];
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function computeTotals(lines: LineInput[], interstate: boolean): DocTotals {
  let subtotal = 0;
  let discountTotal = 0;
  let taxableValue = 0;
  let cgst = 0;
  let sgst = 0;
  let igst = 0;

  const computed = lines.map((line) => {
    const qty = Number(line.quantity) || 0;
    const price = Number(line.unit_price) || 0;
    const discPct = Number(line.discount_pct) || 0;
    const rate = Number(line.gst_rate) || 0;

    const gross = round2(qty * price);
    const discount = round2((gross * discPct) / 100);
    const taxable = round2(gross - discount);
    const tax = round2((taxable * rate) / 100);

    subtotal = round2(subtotal + gross);
    discountTotal = round2(discountTotal + discount);
    taxableValue = round2(taxableValue + taxable);
    if (interstate) igst = round2(igst + tax);
    else {
      cgst = round2(cgst + tax / 2);
      sgst = round2(sgst + tax / 2);
    }

    return { gross, discount, taxable, gst: tax, total: round2(taxable + tax) };
  });

  const beforeRound = round2(taxableValue + cgst + sgst + igst);
  const total = Math.round(beforeRound);
  const roundOff = round2(total - beforeRound);

  return {
    subtotal,
    discount_total: discountTotal,
    taxable_value: taxableValue,
    cgst,
    sgst,
    igst,
    round_off: roundOff,
    total,
    lines: computed,
  };
}

export function isInterstate(supplierStateCode?: string | null, placeOfSupply?: string | null) {
  if (!supplierStateCode || !placeOfSupply) return false;
  return supplierStateCode !== placeOfSupply;
}

export const GST_STATES: { code: string; name: string }[] = [
  { code: '27', name: 'Maharashtra' },
  { code: '29', name: 'Karnataka' },
  { code: '07', name: 'Delhi' },
  { code: '33', name: 'Tamil Nadu' },
  { code: '36', name: 'Telangana' },
  { code: '24', name: 'Gujarat' },
  { code: '06', name: 'Haryana' },
  { code: '09', name: 'Uttar Pradesh' },
  { code: '19', name: 'West Bengal' },
  { code: '32', name: 'Kerala' },
  { code: '08', name: 'Rajasthan' },
  { code: '03', name: 'Punjab' },
  { code: '23', name: 'Madhya Pradesh' },
  { code: '37', name: 'Andhra Pradesh' },
  { code: '21', name: 'Odisha' },
  { code: '10', name: 'Bihar' },
  { code: '30', name: 'Goa' },
  { code: '34', name: 'Puducherry' },
  { code: '04', name: 'Chandigarh' },
  { code: '35', name: 'Andaman and Nicobar Islands' },
];
