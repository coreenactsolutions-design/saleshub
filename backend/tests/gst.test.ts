import { describe, expect, it } from 'vitest';
import { computeTotals, isInterstate } from '../src/core/gst';

describe('GST engine', () => {
  it('applies CGST + SGST on an intra-state supply', () => {
    const t = computeTotals([{ quantity: 10, unit_price: 18000, discount_pct: 5, gst_rate: 18 }], false);
    expect(t.subtotal).toBe(180000);
    expect(t.discount_total).toBe(9000);
    expect(t.taxable_value).toBe(171000);
    expect(t.cgst).toBe(15390);
    expect(t.sgst).toBe(15390);
    expect(t.igst).toBe(0);
    expect(t.total).toBe(201780);
  });

  it('applies IGST on an inter-state supply', () => {
    const t = computeTotals([{ quantity: 2, unit_price: 50000, gst_rate: 18 }], true);
    expect(t.taxable_value).toBe(100000);
    expect(t.igst).toBe(18000);
    expect(t.cgst).toBe(0);
    expect(t.total).toBe(118000);
  });

  it('rounds the document total to the nearest rupee and books the difference', () => {
    const t = computeTotals([{ quantity: 1, unit_price: 999.4, gst_rate: 18 }], false);
    expect(Number.isInteger(t.total)).toBe(true);
    expect(Math.abs(t.round_off)).toBeLessThanOrEqual(0.5);
  });

  it('mixes tax rates across lines', () => {
    const t = computeTotals(
      [
        { quantity: 1, unit_price: 10000, gst_rate: 18 },
        { quantity: 1, unit_price: 10000, gst_rate: 12 },
      ],
      false,
    );
    expect(t.taxable_value).toBe(20000);
    expect(t.cgst + t.sgst).toBe(3000);
  });

  it('detects interstate supply from state codes', () => {
    expect(isInterstate('29', '27')).toBe(true);
    expect(isInterstate('29', '29')).toBe(false);
    expect(isInterstate(undefined, '27')).toBe(false);
  });
});
