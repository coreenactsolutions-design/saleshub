import crypto from 'crypto';
import * as XLSX from 'xlsx';

export interface BoqExtractedItem {
  line_no: number;
  equipment_type: string;
  standardized_type: string;
  model?: string | null;
  tag_no?: string | null;
  description: string;
  quantity: number;
  capacity?: string | null;
  capacity_cfm?: number | null;
  static_pressure?: string | null;
  static_pressure_mmwc?: number | null;
  motor_rating?: string | null;
  motor_hp?: number | null;
  motor_speed?: string | null;
  electrical_rating?: string | null;
  moc?: string | null;
  efficiency?: string | null;
  dimensions?: string | null;
  noise_level?: string | null;
  temperature?: string | null;
  humidity?: string | null;
  accessories?: string | null;
  standards?: string | null;
}

export interface BoqWeights {
  drawing_reference: number;
  equipment_specifications: number;
  airflow_capacity: number;
  static_pressure: number;
  motor_rating: number;
  equipment_quantity: number;
  equipment_tag_numbers: number;
  boq_line_item_similarity: number;
  project_location: number;
  tender_rfq_reference: number;
  customer_project_aliases: number;
}

export interface BoqThresholds {
  very_high: number;
  high: number;
  possible: number;
}

export const DEFAULT_BOQ_WEIGHTS: BoqWeights = {
  drawing_reference: 15,
  equipment_specifications: 15,
  airflow_capacity: 10,
  static_pressure: 8,
  motor_rating: 7,
  equipment_quantity: 8,
  equipment_tag_numbers: 10,
  boq_line_item_similarity: 10,
  project_location: 7,
  tender_rfq_reference: 5,
  customer_project_aliases: 5,
};

export const DEFAULT_BOQ_THRESHOLDS: BoqThresholds = {
  very_high: 90,
  high: 75,
  possible: 50,
};

export const DEFAULT_TERMINOLOGY_RULES: Array<{ uploaded: string; standardized: string }> = [
  { uploaded: 'AHU', standardized: 'Air Handling Unit' },
  { uploaded: 'Air Handling System', standardized: 'Air Handling Unit' },
  { uploaded: 'Air Handling Units', standardized: 'Air Handling Unit' },
  { uploaded: 'TFA', standardized: 'Treated Fresh Air Unit' },
  { uploaded: 'FAHU', standardized: 'Fresh Air Handling Unit' },
  { uploaded: 'CFM', standardized: 'Cubic feet per minute' },
  { uploaded: 'CMH', standardized: 'Cubic meter per hour (normalized to CFM)' },
  { uploaded: 'HP', standardized: 'Horsepower' },
  { uploaded: 'KW', standardized: 'Kilowatt (normalized to HP)' },
  { uploaded: 'ESP', standardized: 'External Static Pressure' },
  { uploaded: 'QTY', standardized: 'Quantity' },
];

/** Back-compat lookup map (lower-cased uploaded term -> standardized name). */
export const DEFAULT_TERMINOLOGY_MAP: Record<string, string> = Object.fromEntries(
  DEFAULT_TERMINOLOGY_RULES.map((r) => [r.uploaded.toLowerCase(), r.standardized]),
);

export const EDGETECH_PRODUCT_CATEGORIES = [
  'Air Handling Units',
  'Fans',
  'Blowers',
  'Ventilation systems',
  'Exhaust systems',
  'Industrial air systems',
  'Air filtration systems',
  'Dampers',
  'Air distribution equipment',
  'Spare parts',
  'Installation services',
];

export function standardizeEquipmentType(raw: string): string {
  const s = (raw || '').toLowerCase();
  if (/\bahu\b|air\s*handling/.test(s)) return 'Air Handling Unit';
  if (/\btfa\b|treated\s*fresh/.test(s)) return 'Treated Fresh Air Unit';
  if (/\bfahu\b|fresh\s*air\s*handling/.test(s)) return 'Fresh Air Handling Unit';
  if (/\bexhaust\b|scrubber/.test(s)) return 'Exhaust System';
  if (/\bblower\b|centrifugal\s*blower/.test(s)) return 'Blower';
  if (/\bfan\b|axial|jet\s*fan/.test(s)) return 'Fan';
  if (/\bfilter\b|hepa|filtration/.test(s)) return 'Air Filtration System';
  if (/\bdamper\b|vcd|fire\s*damper/.test(s)) return 'Damper';
  if (/\bdiffuser\b|grille|louvre|air\s*distribution/.test(s)) return 'Air Distribution Equipment';
  if (/\bventilation\b/.test(s)) return 'Ventilation System';
  if (/\bspare\b/.test(s)) return 'Spare Parts';
  return (raw || 'HVAC Equipment').trim();
}

export function normalizeAirflowToCfm(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).replace(/,/g, '').trim();
  const numMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const v = Number(numMatch[1]);
  if (!Number.isFinite(v) || v <= 0) return null;
  if (/cmh|m3\/h|m³\/h/i.test(s)) return Math.round(v * 0.588578);
  if (/m3\/s|m³\/s/i.test(s)) return Math.round(v * 2118.88);
  if (/l\/s|lps/i.test(s)) return Math.round(v * 2.11888);
  return Math.round(v);
}

export function normalizePressureToMmwc(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).replace(/,/g, '').trim();
  const numMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const v = Number(numMatch[1]);
  if (!Number.isFinite(v) || v <= 0) return null;
  if (/\bpa\b|pascal/i.test(s)) return Math.round((v / 9.80665) * 10) / 10;
  if (/in\.?\s*wg|in\.?\s*wc|iwg/i.test(s)) return Math.round(v * 25.4 * 10) / 10;
  return Math.round(v * 10) / 10;
}

export function normalizeMotorToHp(raw?: string | null): number | null {
  if (!raw) return null;
  const s = String(raw).replace(/,/g, '').trim();
  const numMatch = s.match(/(\d+(?:\.\d+)?)/);
  if (!numMatch) return null;
  const v = Number(numMatch[1]);
  if (!Number.isFinite(v) || v <= 0) return null;
  if (/\bkw\b/i.test(s)) return Math.round((v / 0.7457) * 10) / 10;
  return Math.round(v * 10) / 10;
}

function sha256(data: string | Buffer): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

export function computeBoqFingerprints(params: {
  rawBuffer?: Buffer;
  rawText: string;
  items: BoqExtractedItem[];
}): { file_hash: string; content_hash: string; technical_hash: string } {
  const file_hash = sha256(params.rawBuffer ?? Buffer.from(params.rawText || '', 'utf8'));

  // Content fingerprint: lowercase, strip punctuation/whitespace, sort tokens so row reordering doesn't defeat match
  const normalizedTokens = (params.rawText || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1)
    .sort()
    .join(' ');
  const content_hash = sha256(normalizedTokens || 'empty');

  // Technical fingerprint: canonical normalized equipment signature independent of names/prices/order
  const techSignature = params.items
    .map((it) => [
      it.standardized_type.toLowerCase(),
      it.capacity_cfm ? Math.round(it.capacity_cfm / 50) * 50 : 0,
      it.static_pressure_mmwc ? Math.round(it.static_pressure_mmwc) : 0,
      it.motor_hp ? Math.round(it.motor_hp * 2) / 2 : 0,
      Math.round(it.quantity),
      (it.tag_no || '').toLowerCase().trim(),
    ].join(':'))
    .sort()
    .join('|');
  const technical_hash = sha256(techSignature || normalizedTokens || 'empty');

  return { file_hash, content_hash, technical_hash };
}

function extractMetaField(text: string, regex: RegExp): string | null {
  const m = text.match(regex);
  return m?.[1]?.trim() || null;
}

export function parseStructuredItemsFromText(rawText: string): {
  items: BoqExtractedItem[];
  metadata: {
    drawing_no: string | null;
    tender_no: string | null;
    rfq_no: string | null;
    project_name_extracted: string | null;
    end_customer_extracted: string | null;
    consultant_extracted: string | null;
    location_extracted: string | null;
  };
} {
  const text = (rawText || '').trim();
  const metadata = {
    drawing_no: extractMetaField(text, /(?:drawing|dwg)(?:\s*(?:no|ref|#))?[\s:.-]+([A-Z0-9][A-Z0-9/_-]{2,})/i),
    tender_no: extractMetaField(text, /tender(?:\s*(?:no|ref|#))?[\s:.-]+([A-Z0-9][A-Z0-9/_-]{2,})/i),
    rfq_no: extractMetaField(text, /rfq(?:\s*(?:no|ref|#))?[\s:.-]+([A-Z0-9][A-Z0-9/_-]{2,})/i),
    project_name_extracted: extractMetaField(text, /project(?:\s*name)?[\s:]+([^\n,;|]{3,60})/i),
    end_customer_extracted: extractMetaField(text, /(?:end\s*customer|client)[\s:]+([^\n,;|]{3,60})/i),
    consultant_extracted: extractMetaField(text, /consultant[\s:]+([^\n,;|]{3,60})/i),
    location_extracted: extractMetaField(text, /(?:location|site|city)[\s:]+([^\n,;|]{2,50})/i),
  };

  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const items: BoqExtractedItem[] = [];

  for (const line of lines) {
    if (!/(ahu|air\s*handling|tfa|fahu|blower|fan|damper|filter|hepa|ventilation|exhaust|cfm|cmh|mm\s*wc|pa\b|hp\b|kw\b)/i.test(line)) {
      continue;
    }
    const qtyMatch = line.match(/(?:qty|nos?|units?|quantity)?[\s:]*\b(\d{1,3})\s*(?:nos?|units?|x|ahu|tfa|fahu|air\s*handling|blower|fan|damper|filter)/i)
      || line.match(/(?:qty|quantity)[\s:=-]*(\d{1,3})/i);
    const cfmMatch = line.match(/([\d,]+(?:\.\d+)?\s*(?:cfm|cmh|m3\/h|m³\/h|lps|l\/s))/i);
    const pressMatch = line.match(/([\d,]+(?:\.\d+)?\s*(?:mm\s*wc|mmwc|pa|in\.?\s*wg|in\.?\s*wc))/i);
    const motorMatch = line.match(/([\d,]+(?:\.\d+)?\s*(?:hp|kw))/i);
    const tagMatch = line.match(/\b((?:AHU|TFA|FAHU|EF|SF|BLW|FD|VCD|HEPA)[-_ ]?\d{1,3}[A-Z]?)\b/i);
    const mocMatch = line.match(/\b(GI|SS\s*304|SS\s*316|SS|MS|Alumini?um|PUF|Epoxy)\b/i);

    const eqType = standardizeEquipmentType(line);
    items.push({
      line_no: items.length + 1,
      equipment_type: eqType,
      standardized_type: eqType,
      tag_no: tagMatch ? tagMatch[1].toUpperCase().replace(/\s+/g, '-') : null,
      description: line.slice(0, 220),
      quantity: qtyMatch ? Math.max(1, Number(qtyMatch[1])) : 1,
      capacity: cfmMatch ? cfmMatch[1].trim() : null,
      capacity_cfm: normalizeAirflowToCfm(cfmMatch?.[1]),
      static_pressure: pressMatch ? pressMatch[1].trim() : null,
      static_pressure_mmwc: normalizePressureToMmwc(pressMatch?.[1]),
      motor_rating: motorMatch ? motorMatch[1].trim() : null,
      motor_hp: normalizeMotorToHp(motorMatch?.[1]),
      moc: mocMatch ? mocMatch[1].toUpperCase() : null,
    });
  }

  return { items, metadata };
}

export function parseSpreadsheetBuffer(buffer: Buffer): { rawText: string; items: BoqExtractedItem[]; metadata: ReturnType<typeof parseStructuredItemsFromText>['metadata'] } {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const textParts: string[] = [];
  const items: BoqExtractedItem[] = [];

  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, { defval: '' });
    if (!rows.length) continue;

    for (const row of rows) {
      const joined = Object.entries(row)
        .filter(([, v]) => String(v).trim() !== '')
        .map(([k, v]) => `${k}: ${v}`)
        .join(' | ');
      if (joined) textParts.push(joined);

      const getField = (patterns: RegExp[]) => {
        for (const [k, v] of Object.entries(row)) {
          if (patterns.some((p) => p.test(k)) && String(v).trim() !== '') return String(v).trim();
        }
        return null;
      };

      const desc = getField([/desc/i, /equipment/i, /item/i, /particular/i, /name/i]) ?? joined;
      if (!desc) continue;
      const cap = getField([/cfm/i, /cmh/i, /air\s*flow/i, /capacity/i]);
      const press = getField([/pressure/i, /esp/i, /static/i, /wc/i]);
      const motor = getField([/motor/i, /\bhp\b/i, /\bkw\b/i, /rating/i]);
      const qtyRaw = getField([/qty/i, /quantity/i, /nos/i, /count/i]);
      const tag = getField([/tag/i, /code/i, /ref/i]);
      const moc = getField([/moc/i, /material/i]);
      const model = getField([/model/i]);

      if (cap || press || motor || /(ahu|fan|blower|ventilation|exhaust|filter|damper|tfa|fahu)/i.test(desc)) {
        const eqType = standardizeEquipmentType(desc);
        items.push({
          line_no: items.length + 1,
          equipment_type: eqType,
          standardized_type: eqType,
          model,
          tag_no: tag ? tag.toUpperCase() : null,
          description: desc.slice(0, 220),
          quantity: qtyRaw ? Math.max(1, Number(String(qtyRaw).replace(/[^\d.]/g, '')) || 1) : 1,
          capacity: cap,
          capacity_cfm: normalizeAirflowToCfm(cap ?? desc),
          static_pressure: press,
          static_pressure_mmwc: normalizePressureToMmwc(press ?? desc),
          motor_rating: motor,
          motor_hp: normalizeMotorToHp(motor ?? desc),
          moc,
        });
      }
    }
  }

  const rawText = textParts.join('\n');
  const fallback = parseStructuredItemsFromText(rawText);
  return {
    rawText,
    items: items.length > 0 ? items : fallback.items,
    metadata: fallback.metadata,
  };
}

function jaccard(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 && b.size === 0) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter += 1;
  return inter / (a.size + b.size - inter);
}

function numericCloseness(a: number[], b: number[]): number | null {
  if (!a.length || !b.length) return null;
  let matches = 0;
  const used = new Set<number>();
  for (const x of a) {
    let bestIdx = -1;
    let bestRatio = 0;
    for (let i = 0; i < b.length; i++) {
      if (used.has(i)) continue;
      const y = b[i];
      const ratio = Math.min(x, y) / Math.max(x, y);
      if (ratio > bestRatio) {
        bestRatio = ratio;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0) {
      used.add(bestIdx);
      matches += bestRatio >= 0.95 ? 1 : bestRatio >= 0.85 ? 0.75 : bestRatio >= 0.7 ? 0.45 : 0;
    }
  }
  return matches / Math.max(a.length, b.length);
}

export interface BoqComparisonCandidate {
  id: string;
  boq_no: string;
  project_id: string | null;
  project_code?: string | null;
  project_name?: string | null;
  zone_id?: string | null;
  file_hash: string;
  content_hash: string;
  technical_hash: string;
  drawing_no?: string | null;
  tender_no?: string | null;
  rfq_no?: string | null;
  project_name_extracted?: string | null;
  end_customer_extracted?: string | null;
  location_extracted?: string | null;
  aliases?: string[];
  items: BoqExtractedItem[];
}

export interface DuplicateEvaluation {
  similarity_score: number;
  band: 'very_high' | 'high' | 'possible' | 'low';
  evidence_strength: 'strong' | 'moderate' | 'weak';
  parameter_scores: Array<{ parameter: string; weight: number; score: number; status: 'match' | 'partial' | 'mismatch' | 'missing'; detail: string }>;
  matching_evidence: string[];
  conflicting_evidence: string[];
  missing_info: string[];
  line_item_diff: {
    matching: Array<Record<string, any>>;
    changed: Array<Record<string, any>>;
    added: Array<Record<string, any>>;
    removed: Array<Record<string, any>>;
    rows: Array<{ parameter: string; existing: string; incoming: string; status: 'match' | 'changed' | 'missing' }>;
  };
  ai_explanation: string;
}

export function evaluateDuplicateMatch(
  incoming: {
    file_hash: string;
    content_hash: string;
    technical_hash: string;
    drawing_no?: string | null;
    tender_no?: string | null;
    rfq_no?: string | null;
    project_name_extracted?: string | null;
    end_customer_extracted?: string | null;
    location_extracted?: string | null;
    zone_id?: string | null;
    items: BoqExtractedItem[];
  },
  existing: BoqComparisonCandidate,
  weights: BoqWeights = DEFAULT_BOQ_WEIGHTS,
  thresholds: BoqThresholds = DEFAULT_BOQ_THRESHOLDS,
): DuplicateEvaluation {
  const exactFile = incoming.file_hash && existing.file_hash && incoming.file_hash === existing.file_hash;
  const exactContent = incoming.content_hash && existing.content_hash && incoming.content_hash === existing.content_hash;
  const exactTech = incoming.technical_hash && existing.technical_hash && incoming.technical_hash === existing.technical_hash;

  const incTypes = new Set(incoming.items.map((i) => i.standardized_type.toLowerCase()));
  const extTypes = new Set(existing.items.map((i) => i.standardized_type.toLowerCase()));
  const incTags = new Set(incoming.items.map((i) => (i.tag_no || '').toLowerCase()).filter(Boolean));
  const extTags = new Set(existing.items.map((i) => (i.tag_no || '').toLowerCase()).filter(Boolean));

  const incCfm = incoming.items.map((i) => i.capacity_cfm).filter((v): v is number => typeof v === 'number' && v > 0);
  const extCfm = existing.items.map((i) => i.capacity_cfm).filter((v): v is number => typeof v === 'number' && v > 0);
  const incPress = incoming.items.map((i) => i.static_pressure_mmwc).filter((v): v is number => typeof v === 'number' && v > 0);
  const extPress = existing.items.map((i) => i.static_pressure_mmwc).filter((v): v is number => typeof v === 'number' && v > 0);
  const incHp = incoming.items.map((i) => i.motor_hp).filter((v): v is number => typeof v === 'number' && v > 0);
  const extHp = existing.items.map((i) => i.motor_hp).filter((v): v is number => typeof v === 'number' && v > 0);
  const incQty = incoming.items.map((i) => Number(i.quantity)).filter((v) => v > 0);
  const extQty = existing.items.map((i) => Number(i.quantity)).filter((v) => v > 0);

  const matchingEvidence: string[] = [];
  const conflictingEvidence: string[] = [];
  const missingInfo: string[] = [];
  const paramScores: DuplicateEvaluation['parameter_scores'] = [];

  if (exactFile) matchingEvidence.push('Identical uploaded file fingerprint (SHA-256 exact match)');
  if (exactContent && !exactFile) matchingEvidence.push('Identical normalized document content (format/order changed)');
  if (exactTech && !exactFile) matchingEvidence.push('Identical normalized technical equipment fingerprint');

  const pushParam = (
    parameter: string,
    weight: number,
    ratio: number | null,
    detail: string,
    matchMsg?: string,
    conflictMsg?: string,
    missingMsg?: string,
  ) => {
    if (ratio === null) {
      paramScores.push({ parameter, weight, score: 0, status: 'missing', detail });
      if (missingMsg) missingInfo.push(missingMsg);
      return;
    }
    const status = ratio >= 0.85 ? 'match' : ratio >= 0.45 ? 'partial' : 'mismatch';
    paramScores.push({ parameter, weight, score: Math.round(ratio * weight * 10) / 10, status, detail });
    if (status === 'match' && matchMsg) matchingEvidence.push(matchMsg);
    if (status === 'mismatch' && conflictMsg) conflictingEvidence.push(conflictMsg);
  };

  // 1. Drawing reference
  const incDwg = (incoming.drawing_no || '').toLowerCase().trim();
  const extDwg = (existing.drawing_no || '').toLowerCase().trim();
  pushParam(
    'Drawing reference',
    weights.drawing_reference,
    !incDwg || !extDwg ? null : incDwg === extDwg ? 1 : 0,
    incDwg && extDwg ? `${extDwg.toUpperCase()} vs ${incDwg.toUpperCase()}` : 'Drawing reference not provided in one or both BOQs',
    'Drawing reference matches',
    'Different drawing reference numbers',
    'Drawing reference missing in BOQ',
  );

  // 2. Equipment specifications / types
  const eqRatio = incTypes.size && extTypes.size ? jaccard(incTypes, extTypes) : null;
  pushParam(
    'Equipment specifications',
    weights.equipment_specifications,
    eqRatio,
    `${[...extTypes].join(', ') || '—'} vs ${[...incTypes].join(', ') || '—'}`,
    'Equipment type matches',
    'Equipment types differ',
    'Equipment type missing',
  );

  // 3. Airflow capacity
  const cfmRatio = numericCloseness(incCfm, extCfm);
  pushParam(
    'Airflow capacity',
    weights.airflow_capacity,
    cfmRatio,
    incCfm.length && extCfm.length ? `${extCfm.join('/')} CFM vs ${incCfm.join('/')} CFM` : 'Not extracted',
    'Airflow capacity matches',
    'Airflow capacities differ',
    'Airflow capacity not specified in one BOQ',
  );

  // 4. Static pressure
  const pressRatio = numericCloseness(incPress, extPress);
  pushParam(
    'Static pressure',
    weights.static_pressure,
    pressRatio,
    incPress.length && extPress.length ? `${extPress.join('/')} mm WC vs ${incPress.join('/')} mm WC` : 'Not extracted',
    'Static pressure matches',
    'Static pressure ratings differ',
    'Static pressure not specified in one BOQ',
  );

  // 5. Motor rating
  const hpRatio = numericCloseness(incHp, extHp);
  pushParam(
    'Motor rating',
    weights.motor_rating,
    hpRatio,
    incHp.length && extHp.length ? `${extHp.join('/')} HP vs ${incHp.join('/')} HP` : 'Not extracted',
    'Motor rating matches',
    'Motor HP ratings differ',
    'Motor rating not specified in one BOQ',
  );

  // 6. Equipment quantity
  const qtyRatio = numericCloseness(incQty, extQty);
  pushParam(
    'Equipment quantity',
    weights.equipment_quantity,
    qtyRatio,
    incQty.length && extQty.length ? `Qty ${extQty.reduce((a, b) => a + b, 0)} vs ${incQty.reduce((a, b) => a + b, 0)}` : 'Not extracted',
    'Equipment quantity matches',
    'Equipment quantities modified',
    'Equipment quantity missing',
  );

  // 7. Equipment tag numbers
  const tagRatio = incTags.size && extTags.size ? jaccard(incTags, extTags) : null;
  pushParam(
    'Equipment tag numbers',
    weights.equipment_tag_numbers,
    tagRatio,
    incTags.size && extTags.size ? `${[...extTags].slice(0, 4).join(', ')} vs ${[...incTags].slice(0, 4).join(', ')}` : 'Tags missing',
    'Equipment tag numbers match',
    'Equipment tag numbers differ',
    'Equipment tag numbers missing in one BOQ',
  );

  // 8. BOQ line-item similarity (combined equipment + capacity + motor)
  const incTokens = new Set(incoming.items.map((i) => `${i.standardized_type}|${i.capacity_cfm ?? ''}|${i.motor_hp ?? ''}`));
  const extTokens = new Set(existing.items.map((i) => `${i.standardized_type}|${i.capacity_cfm ?? ''}|${i.motor_hp ?? ''}`));
  const lineRatio = incTokens.size && extTokens.size ? jaccard(incTokens, extTokens) : null;
  pushParam(
    'BOQ line-item similarity',
    weights.boq_line_item_similarity,
    lineRatio,
    `${existing.items.length} existing lines vs ${incoming.items.length} incoming lines`,
    'Line-item configurations align closely',
    'Line-item configurations differ',
    'Insufficient line items to compare',
  );

  // 9. Project location
  const incLoc = (incoming.location_extracted || '').toLowerCase().trim();
  const extLoc = (existing.location_extracted || '').toLowerCase().trim();
  const locRatio = !incLoc || !extLoc ? null : incLoc.includes(extLoc) || extLoc.includes(incLoc) ? 1 : 0;
  pushParam(
    'Project location',
    weights.project_location,
    locRatio,
    incLoc && extLoc ? `${existing.location_extracted} vs ${incoming.location_extracted}` : 'Location undisclosed or missing',
    'Project location matches',
    'Project locations differ',
    'Project location not disclosed',
  );

  // 10. Tender / RFQ reference
  const incRef = [incoming.tender_no, incoming.rfq_no].filter(Boolean).map((s) => s!.toLowerCase().trim());
  const extRef = [existing.tender_no, existing.rfq_no].filter(Boolean).map((s) => s!.toLowerCase().trim());
  const refRatio = !incRef.length || !extRef.length ? null : incRef.some((r) => extRef.includes(r)) ? 1 : 0;
  pushParam(
    'Tender/RFQ reference',
    weights.tender_rfq_reference,
    refRatio,
    incRef.length && extRef.length ? `${extRef.join(', ')} vs ${incRef.join(', ')}` : 'No Tender/RFQ ref in one or both BOQs',
    'Tender/RFQ reference matches',
    'Tender/RFQ reference differs',
    'Tender/RFQ reference missing',
  );

  // 11. Customer & project aliases
  const incNames = new Set(
    [incoming.project_name_extracted, incoming.end_customer_extracted]
      .filter(Boolean)
      .map((s) => s!.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim())
      .filter(Boolean),
  );
  const extNames = new Set(
    [existing.project_name, existing.project_name_extracted, existing.end_customer_extracted, ...(existing.aliases ?? [])]
      .filter(Boolean)
      .map((s) => s!.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim())
      .filter(Boolean),
  );
  let aliasRatio: number | null = null;
  if (incNames.size && extNames.size) {
    let best = 0;
    for (const a of incNames) {
      for (const b of extNames) {
        if (a === b || a.includes(b) || b.includes(a)) best = 1;
        else {
          const j = jaccard(new Set(a.split(/\s+/)), new Set(b.split(/\s+/)));
          if (j > best) best = j;
        }
      }
    }
    aliasRatio = best;
  }
  pushParam(
    'Customer and project aliases',
    weights.customer_project_aliases,
    aliasRatio,
    incNames.size && extNames.size ? `${existing.project_name || existing.project_name_extracted} vs ${incoming.project_name_extracted || incoming.end_customer_extracted}` : 'End customer / project name not disclosed',
    'Customer/project name alias matches',
    'Customer/project name differs (may be different intermediary)',
    'End customer not disclosed',
  );

  // Weighted normalized score over AVAILABLE parameters (missing info must NOT automatically be penalized as mismatch)
  const availableWeight = paramScores.filter((p) => p.status !== 'missing').reduce((s, p) => s + p.weight, 0);
  const earnedScore = paramScores.filter((p) => p.status !== 'missing').reduce((s, p) => s + p.score, 0);

  let similarity_score = availableWeight > 0 ? Math.round((earnedScore / availableWeight) * 100) : 0;
  if (exactFile) similarity_score = 100;
  else if (exactContent) similarity_score = Math.max(similarity_score, 96);
  else if (exactTech) similarity_score = Math.max(similarity_score, 92);

  similarity_score = Math.max(0, Math.min(100, similarity_score));

  const band: DuplicateEvaluation['band'] =
    similarity_score >= thresholds.very_high
      ? 'very_high'
      : similarity_score >= thresholds.high
        ? 'high'
        : similarity_score >= thresholds.possible
          ? 'possible'
          : 'low';

  const evidence_strength: DuplicateEvaluation['evidence_strength'] =
    availableWeight >= 60 || exactFile || exactTech
      ? 'strong'
      : availableWeight >= 35
        ? 'moderate'
        : 'weak';

  // Side-by-side summary rows for the manager comparison screen
  const firstExt = existing.items[0];
  const firstInc = incoming.items[0];
  const summaryRows: DuplicateEvaluation['line_item_diff']['rows'] = [
    {
      parameter: 'Equipment',
      existing: firstExt?.standardized_type ?? '—',
      incoming: firstInc?.standardized_type ?? '—',
      status: firstExt && firstInc ? (firstExt.standardized_type === firstInc.standardized_type ? 'match' : 'changed') : 'missing',
    },
    {
      parameter: 'Capacity',
      existing: firstExt?.capacity_cfm ? `${firstExt.capacity_cfm.toLocaleString('en-IN')} CFM` : (firstExt?.capacity ?? '—'),
      incoming: firstInc?.capacity_cfm ? `${firstInc.capacity_cfm.toLocaleString('en-IN')} CFM` : (firstInc?.capacity ?? '—'),
      status: firstExt?.capacity_cfm && firstInc?.capacity_cfm ? (Math.abs(firstExt.capacity_cfm - firstInc.capacity_cfm) <= firstExt.capacity_cfm * 0.05 ? 'match' : 'changed') : 'missing',
    },
    {
      parameter: 'Pressure',
      existing: firstExt?.static_pressure_mmwc ? `${firstExt.static_pressure_mmwc} mm WC` : (firstExt?.static_pressure ?? '—'),
      incoming: firstInc?.static_pressure_mmwc ? `${firstInc.static_pressure_mmwc} mm WC` : (firstInc?.static_pressure ?? '—'),
      status: firstExt?.static_pressure_mmwc && firstInc?.static_pressure_mmwc ? (Math.abs(firstExt.static_pressure_mmwc - firstInc.static_pressure_mmwc) <= 2 ? 'match' : 'changed') : 'missing',
    },
    {
      parameter: 'Motor',
      existing: firstExt?.motor_hp ? `${firstExt.motor_hp} HP` : (firstExt?.motor_rating ?? '—'),
      incoming: firstInc?.motor_hp ? `${firstInc.motor_hp} HP` : (firstInc?.motor_rating ?? '—'),
      status: firstExt?.motor_hp && firstInc?.motor_hp ? (Math.abs(firstExt.motor_hp - firstInc.motor_hp) <= 0.5 ? 'match' : 'changed') : 'missing',
    },
    {
      parameter: 'Quantity',
      existing: String(existing.items.reduce((s, i) => s + Number(i.quantity || 0), 0) || '—'),
      incoming: String(incoming.items.reduce((s, i) => s + Number(i.quantity || 0), 0) || '—'),
      status: existing.items.length && incoming.items.length
        ? (existing.items.reduce((s, i) => s + Number(i.quantity || 0), 0) === incoming.items.reduce((s, i) => s + Number(i.quantity || 0), 0) ? 'match' : 'changed')
        : 'missing',
    },
    {
      parameter: 'Tag',
      existing: [...extTags].slice(0, 2).join(', ').toUpperCase() || '—',
      incoming: [...incTags].slice(0, 2).join(', ').toUpperCase() || '—',
      status: extTags.size && incTags.size ? (jaccard(extTags, incTags) > 0.5 ? 'match' : 'changed') : 'missing',
    },
    {
      parameter: 'Location',
      existing: existing.location_extracted ?? '—',
      incoming: incoming.location_extracted ?? '—',
      status: existing.location_extracted && incoming.location_extracted
        ? (existing.location_extracted.toLowerCase().includes(incoming.location_extracted.toLowerCase()) || incoming.location_extracted.toLowerCase().includes(existing.location_extracted.toLowerCase()) ? 'match' : 'changed')
        : 'missing',
    },
  ];

  // Line-item diff
  const matching: Array<Record<string, any>> = [];
  const changed: Array<Record<string, any>> = [];
  const added: Array<Record<string, any>> = [];
  const removed: Array<Record<string, any>> = [];
  const matchedExtIdx = new Set<number>();

  for (const inc of incoming.items) {
    const idx = existing.items.findIndex((ext, i) =>
      !matchedExtIdx.has(i) &&
      ((inc.tag_no && ext.tag_no && inc.tag_no.toLowerCase() === ext.tag_no.toLowerCase()) ||
        (inc.standardized_type === ext.standardized_type &&
          (!inc.capacity_cfm || !ext.capacity_cfm || Math.abs(inc.capacity_cfm - ext.capacity_cfm) <= ext.capacity_cfm * 0.1))),
    );
    if (idx === -1) {
      added.push(inc);
    } else {
      matchedExtIdx.add(idx);
      const ext = existing.items[idx];
      if (
        Number(inc.quantity) === Number(ext.quantity) &&
        inc.capacity_cfm === ext.capacity_cfm &&
        inc.motor_hp === ext.motor_hp &&
        inc.static_pressure_mmwc === ext.static_pressure_mmwc
      ) {
        matching.push({ existing: ext, incoming: inc });
      } else {
        changed.push({ existing: ext, incoming: inc });
      }
    }
  }
  existing.items.forEach((ext, i) => {
    if (!matchedExtIdx.has(i)) removed.push(ext);
  });

  const matchCount = summaryRows.filter((r) => r.status === 'match').length;
  const changedCount = summaryRows.filter((r) => r.status === 'changed').length;
  const ai_explanation = exactFile
    ? `Exact file fingerprint match with ${existing.boq_no} (${existing.project_code ?? 'unassigned project'}). Hold independent quotation until manager verification.`
    : `${similarity_score}% technical similarity (${band.replace('_', ' ')}, ${evidence_strength} evidence). ${matchCount} matching parameters and ${changedCount} changed parameters vs ${existing.boq_no}. Missing fields are treated as unknown, not mismatches. Manual verification is required before linking or merging.`;

  return {
    similarity_score,
    band,
    evidence_strength,
    parameter_scores: paramScores,
    matching_evidence: matchingEvidence,
    conflicting_evidence: conflictingEvidence,
    missing_info: missingInfo,
    line_item_diff: { matching, changed, added, removed, rows: summaryRows },
    ai_explanation,
  };
}
