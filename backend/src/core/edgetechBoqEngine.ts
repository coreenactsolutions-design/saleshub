import crypto from 'crypto';
import * as XLSX from 'xlsx';

export interface BoqWeights {
  drawing_ref: number;
  equipment_specs: number;
  airflow_capacity: number;
  static_pressure: number;
  motor_rating: number;
  equipment_qty: number;
  equipment_tags: number;
  line_item_similarity: number;
  project_location: number;
  tender_rfq_ref: number;
  customer_project_alias: number;
}

export interface BoqThresholds {
  very_high: number;
  high: number;
  possible: number;
}

export const DEFAULT_BOQ_WEIGHTS: BoqWeights = {
  drawing_ref: 15,
  equipment_specs: 15,
  airflow_capacity: 10,
  static_pressure: 8,
  motor_rating: 7,
  equipment_qty: 8,
  equipment_tags: 10,
  line_item_similarity: 10,
  project_location: 7,
  tender_rfq_ref: 5,
  customer_project_alias: 5,
};

export const DEFAULT_BOQ_THRESHOLDS: BoqThresholds = {
  very_high: 90,
  high: 75,
  possible: 50,
};

export const DEFAULT_TERMINOLOGY_MAP: Record<string, string> = {
  ahu: 'Air Handling Unit',
  'air handling system': 'Air Handling Unit',
  'air handling units': 'Air Handling Unit',
  fcu: 'Fan Coil Unit',
  tfa: 'Treated Fresh Air Unit',
  csu: 'Ceiling Suspended Unit',
  'double skin ahu': 'Air Handling Unit',
  fan: 'Industrial Fan',
  fans: 'Industrial Fan',
  'axial fan': 'Industrial Fan',
  'centrifugal fan': 'Centrifugal Blower',
  blower: 'Centrifugal Blower',
  blowers: 'Centrifugal Blower',
  'exhaust fan': 'Exhaust System',
  'exhaust system': 'Exhaust System',
  scrubber: 'Air Filtration System',
  'bag filter': 'Air Filtration System',
  'hepa filter': 'Air Filtration System',
  damper: 'Fire/Volume Control Damper',
  vcd: 'Fire/Volume Control Damper',
  cfm: 'Cubic Feet Per Minute',
  cmh: 'Cubic Meters Per Hour',
  hp: 'Horsepower',
  kw: 'Kilowatt',
  esp: 'External Static Pressure',
  mmwc: 'mm WC',
  qty: 'Quantity',
};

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

export interface ParsedBoqItem {
  equipment_type: string;
  normalized_type: string;
  equipment_model?: string | null;
  equipment_tag?: string | null;
  description: string;
  quantity: number;
  capacity?: string | null;
  airflow_cfm?: number | null;
  static_pressure_mmwc?: number | null;
  motor_rating_hp?: number | null;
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

export interface BoqHeaderMeta {
  boq_reference?: string | null;
  project_name?: string | null;
  end_customer?: string | null;
  consultant_name?: string | null;
  contractor_name?: string | null;
  project_location?: string | null;
  drawing_number?: string | null;
  tender_number?: string | null;
  rfq_number?: string | null;
  revision?: string | null;
  document_date?: string | null;
  project_phase?: string | null;
}

export interface BoqFingerprints {
  fileFingerprint: string;
  contentFingerprint: string;
  technicalFingerprint: string;
}

export function normalizeEquipmentType(raw: string | null | undefined, terminologyMap = DEFAULT_TERMINOLOGY_MAP): string {
  const clean = String(raw ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return 'Air Handling Unit';
  if (terminologyMap[clean]) return terminologyMap[clean];
  for (const [abbr, standard] of Object.entries(terminologyMap)) {
    if (clean.includes(abbr) && abbr.length >= 3) return standard;
  }
  return clean.replace(/\b\w/g, (m) => m.toUpperCase());
}

/** Converts airflow strings/values (CFM, CMH, m3/hr, L/s) to normalized CFM */
export function parseAirflowToCfm(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.round(raw);
  const s = String(raw).toLowerCase().replace(/,/g, '');
  const m = /(\d+(?:\.\d+)?)\s*(cfm|cmh|m3\/hr|m³\/hr|m3\/h|ls|l\/s)?/.exec(s);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = m[2] ?? 'cfm';
  if (unit === 'cmh' || unit === 'm3/hr' || unit === 'm³/hr' || unit === 'm3/h') {
    return Math.round(val * 0.588578);
  }
  if (unit === 'ls' || unit === 'l/s') {
    return Math.round(val * 2.11888);
  }
  return Math.round(val);
}

/** Converts static pressure (mm WC, Pa, in WG) to normalized mm WC */
export function parsePressureToMmWc(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Number(raw.toFixed(1));
  const s = String(raw).toLowerCase().replace(/,/g, '');
  const m = /(\d+(?:\.\d+)?)\s*(mm\s*wc|mmwc|mm\s*wg|pa|in\s*wg|inch)?/.exec(s);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = (m[2] ?? 'mmwc').replace(/\s+/g, '');
  if (unit === 'pa') return Number((val / 9.80665).toFixed(1));
  if (unit === 'inwg' || unit === 'inch') return Number((val * 25.4).toFixed(1));
  return Number(val.toFixed(1));
}

/** Converts motor rating (HP, kW) to normalized HP */
export function parseMotorToHp(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Number(raw.toFixed(1));
  const s = String(raw).toLowerCase().replace(/,/g, '');
  const m = /(\d+(?:\.\d+)?)\s*(hp|kw|bhp)?/.exec(s);
  if (!m) return null;
  const val = Number(m[1]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const unit = m[2] ?? 'hp';
  if (unit === 'kw') return Number((val * 1.34102).toFixed(1));
  return Number(val.toFixed(1));
}

function sha256(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function stripPricingTokens(text: string): string {
  return text
    .toLowerCase()
    .replace(/(?:rs\.?|inr|₹|\$)\s*[\d,.]+/gi, '')
    .replace(/\b(rate|amount|price|cost|total|gst|discount|value|inr)\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function generateBoqFingerprints(
  fileBytes: Buffer | string,
  items: ParsedBoqItem[],
  rawText = '',
  terminologyMap = DEFAULT_TERMINOLOGY_MAP,
): BoqFingerprints {
  const fileFingerprint = sha256(fileBytes);

  // Content fingerprint ignores whitespace, case, pricing words, and line order
  const itemTextTokens = items
    .map((it) =>
      stripPricingTokens(
        `${it.normalized_type || normalizeEquipmentType(it.equipment_type, terminologyMap)} ${it.equipment_tag ?? ''} ${it.description} ${it.quantity} ${it.airflow_cfm ?? ''} ${it.static_pressure_mmwc ?? ''} ${it.motor_rating_hp ?? ''} ${it.moc ?? ''}`,
      ),
    )
    .filter(Boolean)
    .sort()
    .join('|');
  const contentBasis = itemTextTokens || stripPricingTokens(rawText);
  const contentFingerprint = sha256(contentBasis || fileFingerprint);

  // Technical fingerprint captures normalized equipment buckets independent of names/prices/order
  const techSignature = items
    .map((it) => {
      const t = normalizeEquipmentType(it.normalized_type || it.equipment_type, terminologyMap)
        .toLowerCase()
        .replace(/\s+/g, '_');
      const cfmBucket = it.airflow_cfm ? Math.round(it.airflow_cfm / 250) * 250 : 0;
      const pressBucket = it.static_pressure_mmwc ? Math.round(it.static_pressure_mmwc / 5) * 5 : 0;
      const hpBucket = it.motor_rating_hp ? Math.round(it.motor_rating_hp * 2) / 2 : 0;
      return `${t}:q${Math.max(1, Math.round(it.quantity || 1))}:cfm${cfmBucket}:p${pressBucket}:hp${hpBucket}`;
    })
    .sort()
    .join('|');
  const technicalFingerprint = sha256(techSignature || contentBasis || fileFingerprint);

  return { fileFingerprint, contentFingerprint, technicalFingerprint };
}

/** Parses free-form BOQ text into structured HVAC equipment line items */
export function parseBoqFromText(rawText: string, terminologyMap = DEFAULT_TERMINOLOGY_MAP): {
  meta: BoqHeaderMeta;
  items: ParsedBoqItem[];
} {
  const text = String(rawText ?? '');
  const meta: BoqHeaderMeta = {};
  const extractMeta = (rx: RegExp): string | null => {
    const m = rx.exec(text);
    return m?.[1]?.trim().slice(0, 140) || null;
  };
  meta.drawing_number = extractMeta(/(?:drawing|dwg)\s*(?:no|number|ref|#)?[:.\s-]+([A-Z0-9/_-]{3,})/i);
  meta.tender_number = extractMeta(/(?:tender)\s*(?:no|number|ref|#)?[:.\s-]+([A-Z0-9/_-]{3,})/i);
  meta.rfq_number = extractMeta(/(?:rfq)\s*(?:no|number|ref|#)?[:.\s-]+([A-Z0-9/_-]{3,})/i);
  meta.project_location = extractMeta(/(?:location|site|city)[:.\s-]+([A-Za-z][A-Za-z\s,.-]{2,45})/i);
  meta.project_name = extractMeta(/(?:project(?:\s*name)?)[:.\s-]+([^\n]{3,80})/i);
  meta.end_customer = extractMeta(/(?:end\s*customer|client)[:.\s-]+([^\n]{3,80})/i);
  meta.consultant_name = extractMeta(/(?:consultant)[:.\s-]+([^\n]{3,80})/i);
  meta.contractor_name = extractMeta(/(?:contractor|epc)[:.\s-]+([^\n]{3,80})/i);

  const lines = text
    .split(/\r?\n|;/)
    .map((l) => l.trim())
    .filter((l) => l.length > 3);

  const items: ParsedBoqItem[] = [];
  for (const line of lines) {
    const hasEquip = /(ahu|air handling|fan|blower|ventilation|exhaust|filter|damper|fcu|tfa|scrubber|cfm|cmh|mm\s*wc|hp|kw)/i.test(line);
    if (!hasEquip) continue;
    if (/^(project|end customer|client|consultant|contractor|drawing|tender|rfq|location|site)\s*:/i.test(line)) {
      continue;
    }

    const qtyMatch = /(?:qty[:.\s]*|^\s*)(\d+)\s*(?:nos?|units?|x|sets?|ahu|fan|blower)?/i.exec(line);
    const cfmMatch = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(cfm|cmh|m3\/hr|m³\/hr|m3\/h|l\/s)/i.exec(line);
    const pressMatch = /(\d+(?:\.\d+)?)\s*(mm\s*wc|mmwc|mm\s*wg|pa|in\s*wg)/i.exec(line);
    const motorMatch = /(\d+(?:\.\d+)?)\s*(hp|kw|bhp)/i.exec(line);
    const tagMatch = /\b([A-Z]{2,5}[-_]\d{1,3}[A-Z]?)\b/.exec(line);
    const mocMatch = /\b(GI|SS\s*304|SS\s*316|SS|Aluminium|Aluminum|MS|FRP|PP)\b/i.exec(line);
    const typeMatch = /(Double Skin AHU|Air Handling Unit|Air Handling System|AHU|FCU|TFA|Centrifugal Blower|Axial Fan|Exhaust Fan|Exhaust System|Industrial Fan|Blower|Air Filtration System|Bag Filter|HEPA Filter|Scrubber|Fire Damper|Damper|VCD|Fan)/i.exec(line);

    const equipRaw = typeMatch?.[1] ?? 'Air Handling Unit';
    const airflow = cfmMatch ? parseAirflowToCfm(`${cfmMatch[1]} ${cfmMatch[2]}`) : null;
    const pressure = pressMatch ? parsePressureToMmWc(`${pressMatch[1]} ${pressMatch[2]}`) : null;
    const motor = motorMatch ? parseMotorToHp(`${motorMatch[1]} ${motorMatch[2]}`) : null;

    items.push({
      equipment_type: equipRaw,
      normalized_type: normalizeEquipmentType(equipRaw, terminologyMap),
      equipment_tag: tagMatch?.[1] ?? null,
      description: line.slice(0, 240),
      quantity: Math.max(1, Number(qtyMatch?.[1] ?? 1)),
      capacity: airflow ? `${airflow.toLocaleString('en-IN')} CFM` : null,
      airflow_cfm: airflow,
      static_pressure_mmwc: pressure,
      motor_rating_hp: motor,
      moc: mocMatch?.[1]?.toUpperCase() ?? null,
    });
  }

  // Handle multi-line single-equipment specs (like bulleted summary in Section 8)
  if (items.length === 0 && /(cfm|cmh|mm\s*wc|hp|kw|ahu|fan|blower)/i.test(text)) {
    const qtyM = /(\d+)\s*(?:nos?|units?|ahus?|fans?|blowers?)/i.exec(text);
    const cfmM = /(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(cfm|cmh|m3\/hr|m³\/hr)/i.exec(text);
    const pM = /(\d+(?:\.\d+)?)\s*(mm\s*wc|mmwc|pa|in\s*wg)/i.exec(text);
    const mM = /(\d+(?:\.\d+)?)\s*(hp|kw)/i.exec(text);
    const tagM = /\b([A-Z]{2,5}[-_]\d{1,3}[A-Z]?)\b/.exec(text);
    const mocM = /\b(GI|SS\s*304|SS\s*316|SS|Aluminium|MS|FRP)\b/i.exec(text);
    const typeM = /(Double Skin AHU|Air Handling Unit|Air Handling System|AHU|Blower|Fan|Exhaust|Damper)/i.exec(text);
    const airflow = cfmM ? parseAirflowToCfm(`${cfmM[1]} ${cfmM[2]}`) : null;
    items.push({
      equipment_type: typeM?.[1] ?? 'Air Handling Unit',
      normalized_type: normalizeEquipmentType(typeM?.[1] ?? 'AHU', terminologyMap),
      equipment_tag: tagM?.[1] ?? null,
      description: text.replace(/\s+/g, ' ').slice(0, 220),
      quantity: Math.max(1, Number(qtyM?.[1] ?? 1)),
      capacity: airflow ? `${airflow.toLocaleString('en-IN')} CFM` : null,
      airflow_cfm: airflow,
      static_pressure_mmwc: pM ? parsePressureToMmWc(`${pM[1]} ${pM[2]}`) : null,
      motor_rating_hp: mM ? parseMotorToHp(`${mM[1]} ${mM[2]}`) : null,
      moc: mocM?.[1]?.toUpperCase() ?? null,
    });
  }

  return { meta, items };
}

/** Parses uploaded XLSX/XLS/CSV buffer into structured BOQ header + line items */
export function parseBoqFromSpreadsheet(buffer: Buffer, terminologyMap = DEFAULT_TERMINOLOGY_MAP): {
  meta: BoqHeaderMeta;
  items: ParsedBoqItem[];
  rawText: string;
} {
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const items: ParsedBoqItem[] = [];
  const rawParts: string[] = [];
  const meta: BoqHeaderMeta = {};

  for (const sheetName of wb.SheetNames.slice(0, 4)) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
    if (rows.length === 0) continue;
    rawParts.push(rows.map((r) => Object.values(r).join(' ')).join('\n'));

    for (const row of rows) {
      const lookup = (patterns: string[]): unknown => {
        for (const [k, v] of Object.entries(row)) {
          const nk = k.toLowerCase().replace(/[^a-z0-9]/g, '');
          if (patterns.some((p) => nk.includes(p)) && String(v).trim() !== '') return v;
        }
        return undefined;
      };

      const equip = String(lookup(['equipment', 'itemtype', 'category', 'product', 'type']) ?? '').trim();
      const desc = String(lookup(['desc', 'spec', 'particular', 'item']) ?? equip).trim();
      if (!equip && !desc) continue;

      const qtyRaw = lookup(['qty', 'quantity', 'nos', 'count']);
      const qty = Math.max(1, Math.round(Number(String(qtyRaw ?? '1').replace(/[^0-9.]/g, '')) || 1));
      const airflow = parseAirflowToCfm(lookup(['airflow', 'cfm', 'cmh', 'capacity', 'volume']));
      const pressure = parsePressureToMmWc(lookup(['pressure', 'esp', 'static', 'mmwc']));
      const motor = parseMotorToHp(lookup(['motor', 'hp', 'kw', 'power']));
      const tag = String(lookup(['tag', 'ref', 'mark']) ?? '').trim() || null;
      const moc = String(lookup(['moc', 'material', 'casing']) ?? '').trim() || null;
      const model = String(lookup(['model', 'series']) ?? '').trim() || null;

      if (!meta.drawing_number) meta.drawing_number = String(lookup(['drawing', 'dwg']) ?? '').trim() || null;
      if (!meta.tender_number) meta.tender_number = String(lookup(['tender']) ?? '').trim() || null;
      if (!meta.rfq_number) meta.rfq_number = String(lookup(['rfq']) ?? '').trim() || null;
      if (!meta.project_location) meta.project_location = String(lookup(['location', 'city', 'site']) ?? '').trim() || null;

      const eqType = equip || desc.slice(0, 60);
      items.push({
        equipment_type: eqType,
        normalized_type: normalizeEquipmentType(eqType, terminologyMap),
        equipment_model: model,
        equipment_tag: tag,
        description: desc.slice(0, 260),
        quantity: qty,
        capacity: airflow ? `${airflow.toLocaleString('en-IN')} CFM` : (lookup(['capacity']) ? String(lookup(['capacity'])) : null),
        airflow_cfm: airflow,
        static_pressure_mmwc: pressure,
        motor_rating_hp: motor,
        moc,
        efficiency: String(lookup(['efficiency', 'eff']) ?? '').trim() || null,
        dimensions: String(lookup(['dimension', 'size']) ?? '').trim() || null,
        noise_level: String(lookup(['noise', 'db']) ?? '').trim() || null,
        accessories: String(lookup(['accessor', 'coil', 'filter']) ?? '').trim() || null,
      });
    }
  }

  return { meta, items, rawText: rawParts.join('\n').slice(0, 12000) };
}

function normStr(v: string | null | undefined): string {
  return String(v ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();
}

function tokenJaccard(a: string, b: string): number {
  const ta = new Set(stripPricingTokens(a).split(' ').filter((w) => w.length > 1));
  const tb = new Set(stripPricingTokens(b).split(' ').filter((w) => w.length > 1));
  if (ta.size === 0 || tb.size === 0) return 0;
  let hit = 0;
  ta.forEach((w) => {
    if (tb.has(w)) hit += 1;
  });
  return hit / Math.max(1, ta.size + tb.size - hit);
}

function setOverlapRatio(a: string[], b: string[]): number | null {
  const sa = new Set(a.map(normStr).filter(Boolean));
  const sb = new Set(b.map(normStr).filter(Boolean));
  if (sa.size === 0 || sb.size === 0) return null; // Missing info is not treated as mismatch!
  let hit = 0;
  sa.forEach((x) => {
    if (sb.has(x)) hit += 1;
  });
  // Support partial BOQ matching using min size denominator blended with union
  const containment = hit / Math.min(sa.size, sb.size);
  const jaccard = hit / (sa.size + sb.size - hit);
  return Math.min(1, containment * 0.65 + jaccard * 0.35);
}

function numericListSimilarity(a: number[], b: number[], tolerance = 0.08): number | null {
  const fa = a.filter((n) => Number.isFinite(n) && n > 0).sort((x, y) => x - y);
  const fb = b.filter((n) => Number.isFinite(n) && n > 0).sort((x, y) => x - y);
  if (fa.length === 0 || fb.length === 0) return null;
  let matched = 0;
  const used = new Set<number>();
  for (const x of fa) {
    let bestIdx = -1;
    let bestScore = 0;
    for (let i = 0; i < fb.length; i++) {
      if (used.has(i)) continue;
      const diff = Math.abs(x - fb[i]) / Math.max(x, fb[i]);
      const sc = diff <= tolerance ? 1 : Math.max(0, 1 - diff * 1.6);
      if (sc > bestScore) {
        bestScore = sc;
        bestIdx = i;
      }
    }
    if (bestIdx >= 0 && bestScore > 0.25) {
      used.add(bestIdx);
      matched += bestScore;
    }
  }
  return Math.min(1, matched / Math.min(fa.length, fb.length));
}

export interface BoqCandidate {
  id: string;
  code: string;
  project_id: string | null;
  project_code: string | null;
  project_name: string | null;
  project_aliases: string[];
  end_customer: string | null;
  file_fingerprint: string;
  content_fingerprint: string;
  technical_fingerprint: string;
  drawing_number: string | null;
  tender_number: string | null;
  rfq_number: string | null;
  project_location: string | null;
  items: ParsedBoqItem[];
}

export interface MatchComparisonResult {
  score: number;
  severity: 'very_high' | 'high' | 'possible' | 'low';
  evidenceStrength: 'strong' | 'moderate' | 'weak';
  parameterScores: Record<string, { weight: number; score: number | null; status: 'match' | 'partial' | 'mismatch' | 'missing' }>;
  matchingEvidence: string[];
  conflictingEvidence: string[];
  missingEvidence: string[];
  explanation: string;
  diffRows: Array<{
    parameter: string;
    existingValue: string;
    newValue: string;
    status: 'match' | 'changed' | 'added' | 'removed' | 'missing';
  }>;
}

export function compareBoqWithCandidate(
  source: BoqCandidate,
  target: BoqCandidate,
  weights: BoqWeights = DEFAULT_BOQ_WEIGHTS,
  thresholds: BoqThresholds = DEFAULT_BOQ_THRESHOLDS,
): MatchComparisonResult {
  const matchingEvidence: string[] = [];
  const conflictingEvidence: string[] = [];
  const missingEvidence: string[] = [];

  const exactFile = Boolean(source.file_fingerprint && source.file_fingerprint === target.file_fingerprint);
  const exactContent = Boolean(source.content_fingerprint && source.content_fingerprint === target.content_fingerprint);
  const exactTech = Boolean(source.technical_fingerprint && source.technical_fingerprint === target.technical_fingerprint);

  if (exactFile) matchingEvidence.push('Identical file fingerprint (exact same binary file)');
  else if (exactContent) matchingEvidence.push('Identical normalized content fingerprint (reformatted/renamed file)');
  else if (exactTech) matchingEvidence.push('Identical technical fingerprint across equipment specs');

  const evaluateParam = (
    key: keyof BoqWeights,
    label: string,
    ratio: number | null,
    matchText: string,
    mismatchText: string,
  ) => {
    if (ratio === null) {
      missingEvidence.push(`${label} not disclosed in one or both BOQs`);
      return { weight: weights[key], score: null, status: 'missing' as const };
    }
    const pct = Math.round(ratio * 100);
    if (pct >= 80) {
      matchingEvidence.push(matchText);
      return { weight: weights[key], score: pct, status: 'match' as const };
    }
    if (pct >= 45) {
      matchingEvidence.push(`Partial match on ${label.toLowerCase()} (${pct}%)`);
      return { weight: weights[key], score: pct, status: 'partial' as const };
    }
    conflictingEvidence.push(mismatchText);
    return { weight: weights[key], score: pct, status: 'mismatch' as const };
  };

  // 1. Drawing reference
  const dwgRatio =
    source.drawing_number && target.drawing_number
      ? normStr(source.drawing_number) === normStr(target.drawing_number)
        ? 1
        : tokenJaccard(source.drawing_number, target.drawing_number)
      : null;

  // 2. Equipment specifications (normalized types + MOC)
  const srcSpecs = source.items.map((i) => `${i.normalized_type} ${i.moc ?? ''}`);
  const tgtSpecs = target.items.map((i) => `${i.normalized_type} ${i.moc ?? ''}`);
  const specRatio = setOverlapRatio(srcSpecs, tgtSpecs);

  // 3. Airflow capacity
  const airflowRatio = numericListSimilarity(
    source.items.map((i) => i.airflow_cfm ?? 0),
    target.items.map((i) => i.airflow_cfm ?? 0),
    0.05,
  );

  // 4. Static pressure
  const pressureRatio = numericListSimilarity(
    source.items.map((i) => i.static_pressure_mmwc ?? 0),
    target.items.map((i) => i.static_pressure_mmwc ?? 0),
    0.08,
  );

  // 5. Motor rating
  const motorRatio = numericListSimilarity(
    source.items.map((i) => i.motor_rating_hp ?? 0),
    target.items.map((i) => i.motor_rating_hp ?? 0),
    0.05,
  );

  // 6. Equipment quantity
  const srcTotalQty = source.items.reduce((s, i) => s + (i.quantity || 0), 0);
  const tgtTotalQty = target.items.reduce((s, i) => s + (i.quantity || 0), 0);
  const qtyRatio =
    srcTotalQty > 0 && tgtTotalQty > 0
      ? 1 - Math.abs(srcTotalQty - tgtTotalQty) / Math.max(srcTotalQty, tgtTotalQty)
      : null;

  // 7. Equipment tag numbers
  const tagRatio = setOverlapRatio(
    source.items.map((i) => i.equipment_tag ?? '').filter(Boolean),
    target.items.map((i) => i.equipment_tag ?? '').filter(Boolean),
  );

  // 8. BOQ line-item similarity
  const srcLineBlob = source.items.map((i) => `${i.normalized_type} ${i.airflow_cfm ?? ''} ${i.motor_rating_hp ?? ''} ${i.description}`).join(' ');
  const tgtLineBlob = target.items.map((i) => `${i.normalized_type} ${i.airflow_cfm ?? ''} ${i.motor_rating_hp ?? ''} ${i.description}`).join(' ');
  const lineRatio = srcLineBlob && tgtLineBlob ? Math.min(1, tokenJaccard(srcLineBlob, tgtLineBlob) * 1.45) : null;

  // 9. Project location
  const locRatio =
    source.project_location && target.project_location
      ? normStr(source.project_location) === normStr(target.project_location) ||
        normStr(source.project_location).includes(normStr(target.project_location)) ||
        normStr(target.project_location).includes(normStr(source.project_location))
        ? 1
        : tokenJaccard(source.project_location, target.project_location)
      : null;

  // 10. Tender / RFQ ref
  const sRef = [source.tender_number, source.rfq_number].filter(Boolean).join(' ');
  const tRef = [target.tender_number, target.rfq_number].filter(Boolean).join(' ');
  const refRatio = sRef && tRef ? (normStr(sRef) === normStr(tRef) ? 1 : tokenJaccard(sRef, tRef)) : null;

  // 11. Customer and project aliases
  const srcNames = [source.project_name, source.end_customer, ...source.project_aliases].filter(Boolean) as string[];
  const tgtNames = [target.project_name, target.end_customer, ...target.project_aliases].filter(Boolean) as string[];
  let aliasRatio: number | null = null;
  if (srcNames.length && tgtNames.length) {
    let best = 0;
    for (const a of srcNames) {
      for (const b of tgtNames) {
        if (normStr(a) === normStr(b)) best = 1;
        else best = Math.max(best, tokenJaccard(a, b));
      }
    }
    aliasRatio = best;
  }

  const parameterScores: MatchComparisonResult['parameterScores'] = {
    drawing_ref: evaluateParam('drawing_ref', 'Drawing reference', dwgRatio, 'Drawing reference matches', 'Different drawing reference'),
    equipment_specs: evaluateParam('equipment_specs', 'Equipment specifications', specRatio, 'Equipment type & specifications match', 'Different equipment categories'),
    airflow_capacity: evaluateParam('airflow_capacity', 'Airflow capacity', airflowRatio, 'Airflow capacity matches', 'Airflow capacity differs'),
    static_pressure: evaluateParam('static_pressure', 'Static pressure', pressureRatio, 'Static pressure matches', 'Static pressure differs'),
    motor_rating: evaluateParam('motor_rating', 'Motor rating', motorRatio, 'Motor rating matches', 'Motor rating differs'),
    equipment_qty: evaluateParam('equipment_qty', 'Equipment quantity', qtyRatio, 'Equipment quantity matches', `Equipment quantity changed (${tgtTotalQty} vs ${srcTotalQty})`),
    equipment_tags: evaluateParam('equipment_tags', 'Equipment tag numbers', tagRatio, 'Equipment tag numbers match', 'Different equipment tag series'),
    line_item_similarity: evaluateParam('line_item_similarity', 'BOQ line-item similarity', lineRatio, 'BOQ line-item descriptions align', 'Line-item wording diverges'),
    project_location: evaluateParam('project_location', 'Project location', locRatio, `Project location matches (${source.project_location})`, 'Different project locations'),
    tender_rfq_ref: evaluateParam('tender_rfq_ref', 'Tender/RFQ reference', refRatio, 'Tender/RFQ reference matches', 'Different tender/RFQ references'),
    customer_project_alias: evaluateParam('customer_project_alias', 'Customer & project aliases', aliasRatio, 'Project name/alias aligns', 'Different project/customer names'),
  };

  // Missing info is excluded from the denominator so undisclosed customer names do not penalize technical matches
  let availableWeight = 0;
  let weightedSum = 0;
  let totalWeight = 0;
  for (const ps of Object.values(parameterScores)) {
    totalWeight += ps.weight;
    if (ps.score !== null) {
      availableWeight += ps.weight;
      weightedSum += ps.score * ps.weight;
    }
  }

  let score = availableWeight > 0 ? Math.round(weightedSum / availableWeight) : 0;
  if (exactFile) score = 100;
  else if (exactContent) score = Math.max(score, 96);
  else if (exactTech && score >= 70) score = Math.max(score, 92);

  const coverageRatio = totalWeight > 0 ? availableWeight / totalWeight : 0;
  const evidenceStrength: MatchComparisonResult['evidenceStrength'] =
    exactFile || exactContent || coverageRatio >= 0.72
      ? 'strong'
      : coverageRatio >= 0.45
        ? 'moderate'
        : 'weak';

  const severity: MatchComparisonResult['severity'] =
    score >= thresholds.very_high
      ? 'very_high'
      : score >= thresholds.high
        ? 'high'
        : score >= thresholds.possible
          ? 'possible'
          : 'low';

  const firstSrc = source.items[0];
  const firstTgt = target.items[0];
  const fmt = (v: unknown) => (v === null || v === undefined || v === '' ? 'Not disclosed' : String(v));
  const diffRows: MatchComparisonResult['diffRows'] = [
    {
      parameter: 'Equipment',
      existingValue: fmt(firstTgt?.normalized_type),
      newValue: fmt(firstSrc?.normalized_type),
      status: !firstTgt || !firstSrc ? 'missing' : normStr(firstTgt.normalized_type) === normStr(firstSrc.normalized_type) ? 'match' : 'changed',
    },
    {
      parameter: 'Capacity / Airflow',
      existingValue: firstTgt?.airflow_cfm ? `${firstTgt.airflow_cfm.toLocaleString('en-IN')} CFM` : 'Not disclosed',
      newValue: firstSrc?.airflow_cfm ? `${firstSrc.airflow_cfm.toLocaleString('en-IN')} CFM` : 'Not disclosed',
      status: !firstTgt?.airflow_cfm || !firstSrc?.airflow_cfm ? 'missing' : firstTgt.airflow_cfm === firstSrc.airflow_cfm ? 'match' : 'changed',
    },
    {
      parameter: 'Static Pressure',
      existingValue: firstTgt?.static_pressure_mmwc ? `${firstTgt.static_pressure_mmwc} mm WC` : 'Not disclosed',
      newValue: firstSrc?.static_pressure_mmwc ? `${firstSrc.static_pressure_mmwc} mm WC` : 'Not disclosed',
      status: !firstTgt?.static_pressure_mmwc || !firstSrc?.static_pressure_mmwc ? 'missing' : firstTgt.static_pressure_mmwc === firstSrc.static_pressure_mmwc ? 'match' : 'changed',
    },
    {
      parameter: 'Motor Rating',
      existingValue: firstTgt?.motor_rating_hp ? `${firstTgt.motor_rating_hp} HP` : 'Not disclosed',
      newValue: firstSrc?.motor_rating_hp ? `${firstSrc.motor_rating_hp} HP` : 'Not disclosed',
      status: !firstTgt?.motor_rating_hp || !firstSrc?.motor_rating_hp ? 'missing' : firstTgt.motor_rating_hp === firstSrc.motor_rating_hp ? 'match' : 'changed',
    },
    {
      parameter: 'Quantity (Total)',
      existingValue: String(tgtTotalQty),
      newValue: String(srcTotalQty),
      status: tgtTotalQty === srcTotalQty ? 'match' : 'changed',
    },
    {
      parameter: 'Equipment Tag',
      existingValue: fmt(firstTgt?.equipment_tag),
      newValue: fmt(firstSrc?.equipment_tag),
      status: !firstTgt?.equipment_tag || !firstSrc?.equipment_tag ? 'missing' : normStr(firstTgt.equipment_tag) === normStr(firstSrc.equipment_tag) ? 'match' : 'changed',
    },
    {
      parameter: 'Drawing Ref',
      existingValue: fmt(target.drawing_number),
      newValue: fmt(source.drawing_number),
      status: !target.drawing_number || !source.drawing_number ? 'missing' : normStr(target.drawing_number) === normStr(source.drawing_number) ? 'match' : 'changed',
    },
    {
      parameter: 'Location',
      existingValue: fmt(target.project_location),
      newValue: fmt(source.project_location),
      status: !target.project_location || !source.project_location ? 'missing' : normStr(target.project_location) === normStr(source.project_location) ? 'match' : 'changed',
    },
  ];

  const matchedCount = Object.values(parameterScores).filter((p) => p.status === 'match').length;
  const changedCount = Object.values(parameterScores).filter((p) => p.status === 'mismatch' || p.status === 'partial').length;

  const explanation =
    exactFile
      ? `Exact same file uploaded as ${target.code}${target.project_code ? ` (${target.project_code})` : ''}. Independent quotation must be held pending manager verification.`
      : severity === 'very_high'
        ? `Very high technical similarity (${score}%) with ${evidenceStrength} evidence (${matchedCount} matching parameters, ${changedCount} changed). Note: similarity score is an indicator, not final proof — manager verification required.`
        : severity === 'high'
          ? `High technical similarity (${score}%) detected against ${target.code}. Review side-by-side differences and verify whether this is the same project via another intermediary or a separate requirement.`
          : `Possible overlap (${score}%) on ${matchedCount} technical parameter(s). Missing details were excluded from penalty.`;

  return {
    score,
    severity,
    evidenceStrength,
    parameterScores,
    matchingEvidence,
    conflictingEvidence,
    missingEvidence,
    explanation,
    diffRows,
  };
}

/** Calculates recommended selling price using Edgetech costing formula: Cost / (1 - Gross Margin) */
export function calculateEdgetechCosting(input: {
  raw_material: number;
  bought_out: number;
  motor_cost: number;
  electrical_cost: number;
  labour_cost: number;
  overhead_cost: number;
  engineering_cost: number;
  qc_cost: number;
  packing_cost: number;
  freight_cost: number;
  installation_cost: number;
  commissioning_cost: number;
  warranty_cost: number;
  other_cost: number;
  target_margin_pct: number;
  discount_pct: number;
  gst_pct: number;
}) {
  const num = (v: unknown) => Math.max(0, Number(v) || 0);
  const totalCost =
    num(input.raw_material) +
    num(input.bought_out) +
    num(input.motor_cost) +
    num(input.electrical_cost) +
    num(input.labour_cost) +
    num(input.overhead_cost) +
    num(input.engineering_cost) +
    num(input.qc_cost) +
    num(input.packing_cost) +
    num(input.freight_cost) +
    num(input.installation_cost) +
    num(input.commissioning_cost) +
    num(input.warranty_cost) +
    num(input.other_cost);

  const marginFrac = Math.min(0.85, Math.max(0, num(input.target_margin_pct) / 100));
  const sellingPriceBeforeDiscount = marginFrac >= 1 ? totalCost : totalCost / (1 - marginFrac);
  const discountAmt = sellingPriceBeforeDiscount * (Math.min(50, num(input.discount_pct)) / 100);
  const netSellingPrice = Math.max(0, sellingPriceBeforeDiscount - discountAmt);
  const grossProfit = netSellingPrice - totalCost;
  const effectiveMarginPct = netSellingPrice > 0 ? (grossProfit / netSellingPrice) * 100 : 0;
  const markupPct = totalCost > 0 ? (grossProfit / totalCost) * 100 : 0;
  const gstAmt = netSellingPrice * (Math.min(28, num(input.gst_pct)) / 100);
  const grandTotal = netSellingPrice + gstAmt;

  return {
    total_cost: Number(totalCost.toFixed(2)),
    recommended_price: Number(sellingPriceBeforeDiscount.toFixed(2)),
    discount_amount: Number(discountAmt.toFixed(2)),
    net_selling_price: Number(netSellingPrice.toFixed(2)),
    gross_profit: Number(grossProfit.toFixed(2)),
    effective_margin_pct: Number(effectiveMarginPct.toFixed(2)),
    markup_pct: Number(markupPct.toFixed(2)),
    gst_amount: Number(gstAmt.toFixed(2)),
    grand_total: Number(grandTotal.toFixed(2)),
  };
}
