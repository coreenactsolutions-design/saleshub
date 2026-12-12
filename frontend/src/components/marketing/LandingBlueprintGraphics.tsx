import { useState } from 'react';
import { inrShort } from '@/lib/format';

/* ============================================================================
   1. Proof Strip Geometric Glyphs (48x48 architectural schematics)
   ============================================================================ */

export function ProofGlyph({ kind, isDark }: { kind: 'batch' | 'velocity' | 'gst' | 'sla'; isDark: boolean }) {
  const stroke = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(30,32,36,0.18)';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#659418';
  const amber = isDark ? '#f6cc46' : '#c28b00';

  if (kind === 'batch') {
    return (
      <svg width="48" height="48" viewBox="0 0 48 48" className="shrink-0" aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="none" stroke={stroke} strokeWidth="1" strokeDasharray="3 4" className="flo-spin-slow" style={{ transformOrigin: '24px 24px' }} />
        <polygon points="24,6 39,15 39,33 24,42 9,33 9,15" fill="none" stroke={stroke} strokeWidth="1.4" />
        <polygon points="15,17 33,17 27,25 27,33 21,30 21,25" fill={lime} fillOpacity="0.18" stroke={lime} strokeWidth="1.6" strokeLinejoin="round" />
        <circle cx="18" cy="12.5" r="1.8" fill={lime} />
        <circle cx="24" cy="11" r="1.8" fill={sky} />
        <circle cx="30" cy="12.5" r="1.8" fill={amber} />
      </svg>
    );
  }

  if (kind === 'velocity') {
    return (
      <svg width="48" height="48" viewBox="0 0 48 48" className="shrink-0" aria-hidden="true">
        <rect x="4" y="4" width="40" height="40" rx="10" fill="none" stroke={stroke} strokeWidth="1.2" />
        <rect x="11" y="27" width="6" height="11" rx="1.5" fill={stroke} />
        <rect x="21" y="20" width="6" height="18" rx="1.5" fill={sky} fillOpacity="0.85" />
        <rect x="31" y="12" width="6" height="26" rx="1.5" fill={lime} />
        <path d="M 11 22 L 23 14 L 35 8" fill="none" stroke={lime} strokeWidth="1.5" strokeDasharray="3 3" />
      </svg>
    );
  }

  if (kind === 'gst') {
    return (
      <svg width="48" height="48" viewBox="0 0 48 48" className="shrink-0" aria-hidden="true">
        <polygon points="24,4 44,24 24,44 4,24" fill="none" stroke={stroke} strokeWidth="1.3" />
        <rect x="13" y="16" width="22" height="5" rx="1.5" fill={sky} fillOpacity="0.28" stroke={sky} strokeWidth="1.2" />
        <rect x="13" y="24" width="10" height="4.5" rx="1.5" fill={lime} />
        <rect x="25" y="24" width="10" height="4.5" rx="1.5" fill={amber} />
        <line x1="16" y1="32.5" x2="32" y2="32.5" stroke={stroke} strokeWidth="1.4" />
      </svg>
    );
  }

  return (
    <svg width="48" height="48" viewBox="0 0 48 48" className="shrink-0" aria-hidden="true">
      <polygon points="16,5 32,5 43,16 43,32 32,43 16,43 5,32 5,16" fill="none" stroke={stroke} strokeWidth="1.3" />
      <circle cx="24" cy="24" r="14" fill="none" stroke={lime} strokeWidth="2.2" strokeDasharray="72 16" strokeLinecap="round" />
      <polyline points="18,24.5 22.5,29 31,19.5" fill="none" stroke={lime} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/* ============================================================================
   2. 4-Act Circuit Bridge Connector (Desktop SVG Spine)
   ============================================================================ */

export function ActCircuitRail({ activeIndex, isDark }: { activeIndex: number; isDark: boolean }) {
  const stroke = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(30,32,36,0.13)';
  const nodeFill = isDark ? '#181b20' : '#ffffff';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#659418';
  const xs = [125, 375, 625, 875];
  const activeX = xs[activeIndex] ?? xs[0];

  return (
    <div className="hidden lg:block mb-4" aria-hidden="true">
      <svg viewBox="0 0 1000 34" className="w-full h-[34px] overflow-visible">
        <line x1="125" y1="17" x2="875" y2="17" stroke={stroke} strokeWidth="1.5" />
        <line
          x1="125"
          y1="17"
          x2={activeX}
          y2="17"
          stroke={sky}
          strokeWidth="2.2"
          style={{ transition: 'all 260ms cubic-bezier(0.16, 1, 0.3, 1)' }}
        />
        <line
          x1="125"
          y1="17"
          x2="875"
          y2="17"
          stroke={lime}
          strokeWidth="2"
          strokeDasharray="16 144"
          strokeLinecap="round"
          className="flo-geo-flow"
        />
        {xs.map((x, i) => {
          const reached = i <= activeIndex;
          const isCur = i === activeIndex;
          return (
            <g key={x} transform={`translate(${x}, 17)`}>
              <g transform="rotate(45)">
                <rect
                  x={isCur ? -7 : -5.5}
                  y={isCur ? -7 : -5.5}
                  width={isCur ? 14 : 11}
                  height={isCur ? 14 : 11}
                  fill={isCur ? lime : reached ? sky : nodeFill}
                  stroke={isCur ? lime : reached ? sky : stroke}
                  strokeWidth="1.6"
                  style={{ transition: 'all 220ms ease' }}
                />
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ============================================================================
   3. Act 01: Geometric Spreadsheet -> BANT Scoring Schematic
   ============================================================================ */

export function ExcelIngestionSchematic({ isDark }: { isDark: boolean }) {
  const bg = isDark ? '#14171c' : '#ffffff';
  const grid = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(30,32,36,0.05)';
  const stroke = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(30,32,36,0.14)';
  const ink = isDark ? '#f1f3f5' : '#1e2024';
  const muted = isDark ? '#8b919d' : '#6b707a';
  const cardBg = isDark ? '#1c2028' : '#f7f7f4';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#659418';
  const amber = isDark ? '#f6cc46' : '#c28b00';

  const leads = [
    { name: 'Vanguard Infra', city: 'Pune', score: 92, y: 66, color: lime },
    { name: 'Kaveri MedTech', city: 'Bengaluru', score: 85, y: 152, color: sky },
    { name: 'Indus ColdChain', city: 'Ahmedabad', score: 94, y: 238, color: lime },
  ];

  return (
    <div
      className="rounded-2xl overflow-hidden relative"
      style={{ background: bg, border: '1px solid var(--line)' }}
    >
      <svg viewBox="0 0 560 304" className="w-full h-auto block" role="img" aria-label="Geometric diagram showing Excel spreadsheet rows parsed through BANT deduplication into scored CRM leads">
        <defs>
          <pattern id="excelBlueprintGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke={grid} strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="560" height="304" fill="url(#excelBlueprintGrid)" />

        {/* Left: Isometric / Layered Spreadsheet Matrix */}
        <g transform="translate(22, 46)">
          <rect x="6" y="6" width="142" height="212" rx="12" fill="none" stroke={stroke} strokeDasharray="4 4" />
          <rect x="0" y="0" width="142" height="212" rx="12" fill={cardBg} stroke={stroke} strokeWidth="1.4" />
          <rect x="0" y="0" width="142" height="34" rx="12" fill={isDark ? '#242934' : '#212327'} />
          <rect x="0" y="20" width="142" height="14" fill={isDark ? '#242934' : '#212327'} />
          <text x="14" y="21" fill="#ffffff" fontSize="10.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            leads_q2.xlsx
          </text>
          <text x="128" y="21" textAnchor="end" fill="#b9e458" fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            500r
          </text>

          {/* Geometric grid rows */}
          {[0, 1, 2, 3, 4, 5].map((r) => (
            <g key={r} transform={`translate(12, ${48 + r * 26})`}>
              <rect x="0" y="0" width="118" height="18" rx="4" fill={bg} stroke={stroke} strokeWidth="1" />
              <rect x="6" y="6" width="44" height="6" rx="2" fill={r % 2 === 0 ? sky : stroke} fillOpacity={r % 2 === 0 ? 0.55 : 0.7} />
              <rect x="58" y="6" width="30" height="6" rx="2" fill={stroke} />
              <rect x="94" y="6" width="18" height="6" rx="2" fill={r % 2 === 0 ? lime : amber} fillOpacity="0.85" />
            </g>
          ))}
        </g>

        {/* Orthogonal circuit tracks: Sheet -> Hex Engine -> Scored Leads */}
        <path d="M 164 114 L 226 114 L 246 134" fill="none" stroke={stroke} strokeWidth="1.4" />
        <path d="M 164 152 L 236 152" fill="none" stroke={stroke} strokeWidth="1.4" />
        <path d="M 164 190 L 226 190 L 246 170" fill="none" stroke={stroke} strokeWidth="1.4" />
        <path d="M 164 152 L 236 152" fill="none" stroke={lime} strokeWidth="2.2" strokeDasharray="10 150" strokeLinecap="round" className="flo-geo-flow" />

        {/* Right output tracks */}
        {leads.map((l, idx) => (
          <g key={l.name}>
            <path
              d={`M 308 152 L 336 152 L 352 ${l.y} L 378 ${l.y}`}
              fill="none"
              stroke={stroke}
              strokeWidth="1.4"
            />
            <path
              d={`M 308 152 L 336 152 L 352 ${l.y} L 378 ${l.y}`}
              fill="none"
              stroke={l.color}
              strokeWidth="2.2"
              strokeDasharray="12 148"
              strokeLinecap="round"
              className={idx % 2 === 0 ? 'flo-geo-flow' : 'flo-geo-flow-slow'}
            />
          </g>
        ))}

        {/* Center: Hexagonal Deduplication & BANT Prism */}
        <g transform="translate(272, 152)">
          <circle cx="0" cy="0" r="46" fill="none" stroke={stroke} strokeWidth="1" strokeDasharray="4 6" className="flo-spin-slow" />
          <polygon
            points="0,-38 34,-19 34,19 0,38 -34,19 -34,-19"
            fill={cardBg}
            stroke={sky}
            strokeWidth="1.8"
          />
          <polygon
            points="-12,-10 12,-10 5,2 5,13 -5,9 -5,2"
            fill={lime}
            fillOpacity="0.22"
            stroke={lime}
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <text x="0" y="54" textAnchor="middle" fill={muted} fontSize="9.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            BANT ENGINE
          </text>
        </g>

        {/* Right: Scored Geometric Lead Cards with Radial Arc Gauges */}
        {leads.map((lead) => {
          const circumference = 2 * Math.PI * 14;
          const dash = (lead.score / 100) * circumference;
          return (
            <g key={lead.name} transform={`translate(378, ${lead.y - 30})`}>
              <rect x="0" y="0" width="160" height="60" rx="12" fill={cardBg} stroke={stroke} strokeWidth="1.3" />
              <text x="14" y="25" fill={ink} fontSize="11.5" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">
                {lead.name}
              </text>
              <text x="14" y="42" fill={muted} fontSize="10" fontFamily="DM Sans, sans-serif">
                {lead.city} · Routed
              </text>
              <g transform="translate(132, 30)">
                <circle cx="0" cy="0" r="14" fill="none" stroke={stroke} strokeWidth="2.5" />
                <circle
                  cx="0"
                  cy="0"
                  r="14"
                  fill="none"
                  stroke={lead.color}
                  strokeWidth="2.6"
                  strokeDasharray={`${dash} ${circumference}`}
                  strokeLinecap="round"
                  transform="rotate(-90)"
                />
                <text x="0" y="3.5" textAnchor="middle" fill={ink} fontSize="9.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                  {lead.score}
                </text>
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ============================================================================
   4. Act 02: Architectural Geometric Conversion Funnel & Kanban Prism
   ============================================================================ */

export function PipelineGeometrySchematic({ activeDeals, isDark }: { activeDeals: number; isDark: boolean }) {
  const bg = isDark ? '#14171c' : '#ffffff';
  const grid = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(30,32,36,0.05)';
  const stroke = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(30,32,36,0.14)';
  const ink = isDark ? '#f1f3f5' : '#1e2024';
  const muted = isDark ? '#8b919d' : '#6b707a';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#659418';
  const amber = isDark ? '#f6cc46' : '#c28b00';

  const cols = [
    { label: 'Contacted', prob: '20%', pct: 88, x: 46, h: 162, fill: isDark ? '#272c36' : '#e6eefc', border: sky },
    { label: 'Proposal', prob: '45%', pct: 68, x: 174, h: 128, fill: isDark ? '#1f2e4a' : '#b3cefc', border: sky },
    { label: 'Negotiate', prob: '75%', pct: 54, x: 302, h: 102, fill: '#212327', border: isDark ? '#8ab4f8' : '#212327', darkText: false },
    { label: 'Closed', prob: '100%', pct: 42, x: 430, h: 80, fill: '#b9e458', border: lime, darkText: true },
  ];

  const baseY = 236;

  return (
    <div
      className="rounded-2xl overflow-hidden relative"
      style={{ background: bg, border: '1px solid var(--line)' }}
    >
      <svg viewBox="0 0 560 304" className="w-full h-auto block" role="img" aria-label="Geometric conversion waterfall showing deals progressing from Contacted through Proposal and Negotiate to Closed">
        <defs>
          <pattern id="pipeBlueprintGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke={grid} strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="560" height="304" fill="url(#pipeBlueprintGrid)" />

        {/* Header metadata inside schematic */}
        <text x="26" y="30" fill={ink} fontSize="11.5" fontWeight="700" fontFamily="Plus Jakarta Sans, sans-serif">
          Weighted Stage Velocity
        </text>
        <text x="534" y="30" textAnchor="end" fill={muted} fontSize="10.5" fontWeight="600" fontFamily="JetBrains Mono, monospace">
          {activeDeals > 0 ? `${activeDeals} active deals` : '42 active deals'}
        </text>
        <line x1="26" y1="42" x2="534" y2="42" stroke={stroke} strokeWidth="1" />

        {/* Connecting geometric conversion ribbons between stepped stages */}
        {cols.slice(0, -1).map((c, idx) => {
          const next = cols[idx + 1];
          const y1 = baseY - c.h;
          const y2 = baseY - next.h;
          return (
            <g key={`rib-${c.label}`}>
              <polygon
                points={`${c.x + 86},${y1} ${next.x},${y2} ${next.x},${baseY} ${c.x + 86},${baseY}`}
                fill={idx === 2 ? lime : sky}
                fillOpacity={isDark ? 0.1 : 0.09}
              />
              <line
                x1={c.x + 86}
                y1={y1}
                x2={next.x}
                y2={y2}
                stroke={idx === 2 ? lime : sky}
                strokeWidth="1.5"
                strokeDasharray="4 4"
              />
            </g>
          );
        })}

        {/* Baseline axis */}
        <line x1="26" y1={baseY} x2="534" y2={baseY} stroke={stroke} strokeWidth="1.4" />

        {/* Stepped Geometric Columns */}
        {cols.map((col, idx) => {
          const topY = baseY - col.h;
          const textInside = col.label === 'Negotiate' ? '#ffffff' : col.label === 'Closed' ? '#142006' : ink;
          return (
            <g key={col.label}>
              {/* Precision top diamond marker */}
              <g transform={`translate(${col.x + 43}, ${topY - 14}) rotate(45)`}>
                <rect x="-4" y="-4" width="8" height="8" fill={idx === 3 ? lime : idx === 2 ? amber : sky} />
              </g>
              <text
                x={col.x + 43}
                y={topY - 24}
                textAnchor="middle"
                fill={ink}
                fontSize="11.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {col.pct}%
              </text>

              {/* Main architectural bar */}
              <rect
                x={col.x}
                y={topY}
                width="86"
                height={col.h}
                rx="10"
                fill={col.fill}
                stroke={col.border}
                strokeWidth="1.5"
              />
              {/* Subtle inner geometric wireframe lines */}
              <line x1={col.x + 12} y1={topY + 18} x2={col.x + 74} y2={topY + 18} stroke={textInside} strokeOpacity="0.22" strokeWidth="1.2" />
              <text
                x={col.x + 43}
                y={topY + 38}
                textAnchor="middle"
                fill={textInside}
                fontSize="10.5"
                fontWeight="700"
                fontFamily="JetBrains Mono, monospace"
              >
                {col.prob}
              </text>

              {/* Axis Label */}
              <text
                x={col.x + 43}
                y={baseY + 22}
                textAnchor="middle"
                fill={ink}
                fontSize="11"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {col.label}
              </text>
              <text
                x={col.x + 43}
                y={baseY + 38}
                textAnchor="middle"
                fill={muted}
                fontSize="9.5"
                fontFamily="JetBrains Mono, monospace"
              >
                0{idx + 1}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ============================================================================
   5. Act 03: Interactive Geometric GST Tax-Split Prism Schematic
   ============================================================================ */

export function GstTaxPrismSchematic({
  gstMode,
  onChangeMode,
  isDark,
}: {
  gstMode: 'intra' | 'inter';
  onChangeMode: (mode: 'intra' | 'inter') => void;
  isDark: boolean;
}) {
  const bg = isDark ? '#14171c' : '#ffffff';
  const grid = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(30,32,36,0.05)';
  const stroke = isDark ? 'rgba(255,255,255,0.16)' : 'rgba(30,32,36,0.14)';
  const ink = isDark ? '#f1f3f5' : '#1e2024';
  const muted = isDark ? '#8b919d' : '#6b707a';
  const cardBg = isDark ? '#1c2028' : '#f7f7f4';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#659418';
  const amber = isDark ? '#f6cc46' : '#c28b00';

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{ background: bg, border: '1px solid var(--line)' }}
    >
      {/* Interactive Mode Switcher Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap px-4 py-3" style={{ borderBottom: '1px solid var(--line)' }}>
        <span className="text-[12.5px] font-semibold">GST State Comparator · HSN 998314</span>
        <div className="flex items-center gap-1 p-1 rounded-lg" style={{ background: 'var(--surface-3)' }}>
          <button
            type="button"
            onClick={() => onChangeMode('intra')}
            className="px-2.5 py-1 rounded text-[11.5px] font-semibold transition-colors whitespace-nowrap"
            style={{ background: gstMode === 'intra' ? 'var(--brand)' : 'transparent', color: gstMode === 'intra' ? (isDark ? '#14171c' : '#fff') : 'var(--ink-soft)' }}
          >
            Intra-State (CGST + SGST)
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('inter')}
            className="px-2.5 py-1 rounded text-[11.5px] font-semibold transition-colors whitespace-nowrap"
            style={{ background: gstMode === 'inter' ? 'var(--brand)' : 'transparent', color: gstMode === 'inter' ? (isDark ? '#14171c' : '#fff') : 'var(--ink-soft)' }}
          >
            Inter-State (IGST 18%)
          </button>
        </div>
      </div>

      <svg viewBox="0 0 560 250" className="w-full h-auto block" role="img" aria-label="Geometric GST prism routing taxable base into CGST and SGST or IGST tax invoice">
        <defs>
          <pattern id="gstBlueprintGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke={grid} strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="560" height="250" fill="url(#gstBlueprintGrid)" />

        {/* Left: Taxable Base Node */}
        <g transform="translate(22, 84)">
          <rect x="0" y="0" width="136" height="82" rx="12" fill={cardBg} stroke={stroke} strokeWidth="1.4" />
          <text x="14" y="25" fill={muted} fontSize="10" fontWeight="600" fontFamily="DM Sans, sans-serif">
            Taxable Value
          </text>
          <text x="14" y="49" fill={ink} fontSize="16" fontWeight="700" fontFamily="JetBrains Mono, monospace">
            ₹4,20,000
          </text>
          <text x="14" y="68" fill={sky} fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            {gstMode === 'intra' ? 'KA 29 → KA 29' : 'KA 29 → MH 27'}
          </text>
        </g>

        {/* Input beam */}
        <line x1="158" y1="125" x2="218" y2="125" stroke={stroke} strokeWidth="1.6" />
        <line x1="158" y1="125" x2="218" y2="125" stroke={sky} strokeWidth="2.4" strokeDasharray="10 150" strokeLinecap="round" className="flo-geo-flow" />

        {/* Center: Tax Split Diamond Prism */}
        <g transform="translate(254, 125)">
          <polygon
            points="0,-36 36,0 0,36 -36,0"
            fill={cardBg}
            stroke={gstMode === 'intra' ? sky : amber}
            strokeWidth="1.8"
          />
          <text x="0" y="-2" textAnchor="middle" fill={ink} fontSize="11" fontWeight="700" fontFamily="JetBrains Mono, monospace">
            18%
          </text>
          <text x="0" y="12" textAnchor="middle" fill={muted} fontSize="9" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            {gstMode === 'intra' ? 'SPLIT' : 'UNIFIED'}
          </text>
        </g>

        {/* Split beams based on GST Mode */}
        {gstMode === 'intra' ? (
          <>
            {/* Dual beams: CGST 9% (top) + SGST 9% (bottom) */}
            <path d="M 290 112 L 320 74 L 386 74" fill="none" stroke={sky} strokeWidth="1.8" />
            <path d="M 290 112 L 320 74 L 386 74" fill="none" stroke={sky} strokeWidth="2.4" strokeDasharray="12 148" strokeLinecap="round" className="flo-geo-flow" />
            <path d="M 290 138 L 320 176 L 386 176" fill="none" stroke={lime} strokeWidth="1.8" />
            <path d="M 290 138 L 320 176 L 386 176" fill="none" stroke={lime} strokeWidth="2.4" strokeDasharray="12 148" strokeLinecap="round" className="flo-geo-flow-slow" />

            <g transform="translate(386, 44)">
              <rect x="0" y="0" width="152" height="60" rx="12" fill={cardBg} stroke={sky} strokeWidth="1.5" />
              <text x="14" y="24" fill={sky} fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">CGST · 9%</text>
              <text x="14" y="45" fill={ink} fontSize="14.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">₹37,800</text>
            </g>

            <g transform="translate(386, 146)">
              <rect x="0" y="0" width="152" height="60" rx="12" fill={cardBg} stroke={lime} strokeWidth="1.5" />
              <text x="14" y="24" fill={lime} fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">SGST · 9%</text>
              <text x="14" y="45" fill={ink} fontSize="14.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">₹37,800</text>
            </g>
          </>
        ) : (
          <>
            {/* Unified IGST 18% Beam */}
            <line x1="290" y1="125" x2="386" y2="125" stroke={amber} strokeWidth="2" />
            <line x1="290" y1="125" x2="386" y2="125" stroke={amber} strokeWidth="2.8" strokeDasharray="14 146" strokeLinecap="round" className="flo-geo-flow" />
            <g transform="translate(386, 84)">
              <rect x="0" y="0" width="152" height="82" rx="12" fill={cardBg} stroke={amber} strokeWidth="1.6" />
              <text x="14" y="28" fill={amber} fontSize="10.5" fontWeight="700" fontFamily="JetBrains Mono, monospace">IGST · 18%</text>
              <text x="14" y="52" fill={ink} fontSize="16" fontWeight="700" fontFamily="JetBrains Mono, monospace">₹75,600</text>
              <text x="14" y="70" fill={muted} fontSize="9.5" fontFamily="DM Sans, sans-serif">Inter-state tax ledger</text>
            </g>
          </>
        )}

        {/* Bottom Invoice Ledger Summary Strip */}
        <line x1="22" y1="218" x2="538" y2="218" stroke={stroke} strokeWidth="1" />
        <text x="22" y="238" fill={muted} fontSize="10.5" fontFamily="JetBrains Mono, monospace">
          INV-2026-0412 · Tax Invoice Ready
        </text>
        <text x="538" y="238" textAnchor="end" fill={ink} fontSize="12" fontWeight="700" fontFamily="JetBrains Mono, monospace">
          Total ₹4,95,600
        </text>
      </svg>
    </div>
  );
}

/* ============================================================================
   6. Act 04: Geometric Orbital Milestone & SLA Delivery Schematic
   ============================================================================ */

export function DeliveryOrbitalSchematic({ slaPct }: { slaPct: number }) {
  const milestones = [
    { num: '01', title: 'Kick-off & Account Handoff', pct: 100, status: 'Done', y: 74, color: '#b9e458' },
    { num: '02', title: 'Rate Card & UAT Sign-off', pct: 82, status: 'Active', y: 150, color: '#8ab4f8' },
    { num: '03', title: 'Customer Portal SLA Go-Live', pct: 48, status: 'Queued', y: 226, color: '#f6cc46' },
  ];

  const r = 56;
  const circ = 2 * Math.PI * r;
  const dash = (slaPct / 100) * circ;

  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{ background: '#181b20', color: '#f8fafc', border: '1px solid #2a2f3a' }}
    >
      <svg viewBox="0 0 560 304" className="w-full h-auto block" role="img" aria-label="Geometric SLA orbital gauge linked to delivery milestones">
        <defs>
          <pattern id="delBlueprintGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth="1" />
          </pattern>
        </defs>
        <rect width="560" height="304" fill="url(#delBlueprintGrid)" />

        {/* Left: Concentric SLA Orbital Gauge */}
        <g transform="translate(116, 152)">
          <circle cx="0" cy="0" r="82" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="5 7" className="flo-spin-slow" />
          <polygon points="0,-70 70,0 0,70 -70,0" fill="none" stroke="rgba(255,255,255,0.09)" strokeWidth="1" />
          <circle cx="0" cy="0" r={r} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="6" />
          <circle
            cx="0"
            cy="0"
            r={r}
            fill="none"
            stroke="#b9e458"
            strokeWidth="6"
            strokeDasharray={`${dash} ${circ}`}
            strokeLinecap="round"
            transform="rotate(-90)"
          />
          <text x="0" y="-2" textAnchor="middle" fill="#ffffff" fontSize="22" fontWeight="700" fontFamily="JetBrains Mono, monospace">
            {slaPct}%
          </text>
          <text x="0" y="16" textAnchor="middle" fill="#9ca3af" fontSize="10" fontWeight="600" fontFamily="DM Sans, sans-serif">
            SLA On-Time
          </text>
        </g>

        {/* Connecting circuit spine from SLA hub to milestones */}
        {milestones.map((m, i) => (
          <g key={m.num}>
            <path
              d={`M 186 152 L 220 152 L 236 ${m.y} L 260 ${m.y}`}
              fill="none"
              stroke="rgba(255,255,255,0.16)"
              strokeWidth="1.4"
            />
            <path
              d={`M 186 152 L 220 152 L 236 ${m.y} L 260 ${m.y}`}
              fill="none"
              stroke={m.color}
              strokeWidth="2.2"
              strokeDasharray="12 148"
              strokeLinecap="round"
              className={i % 2 === 0 ? 'flo-geo-flow' : 'flo-geo-flow-slow'}
            />

            <g transform={`translate(260, ${m.y - 28})`}>
              <rect x="0" y="0" width="276" height="56" rx="12" fill="rgba(255,255,255,0.05)" stroke="rgba(255,255,255,0.12)" strokeWidth="1.2" />
              <text x="14" y="23" fill="#ffffff" fontSize="11.5" fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">
                {m.num}. {m.title}
              </text>
              <text x="262" y="23" textAnchor="end" fill={m.color} fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
                {m.status}
              </text>
              <rect x="14" y="35" width="248" height="6" rx="3" fill="rgba(255,255,255,0.12)" />
              <rect x="14" y="35" width={2.48 * m.pct} height="6" rx="3" fill={m.color} />
            </g>
          </g>
        ))}
      </svg>
    </div>
  );
}

/* ============================================================================
   7. Architectural Hex-Grid Team Activity Cadence Graphic (Interactive SVG)
   ============================================================================ */

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const TIME_LABELS = ['09h', '10h', '11h', '12h', '13h', '14h', '15h', '16h', '17h', '18h'];

export function TeamCadenceBlueprintGraphic({
  rows,
  activeCell,
  onSelectCell,
  isDark,
}: {
  rows: number[][];
  activeCell: { r: number; c: number };
  onSelectCell: (cell: { r: number; c: number }) => void;
  isDark: boolean;
}) {
  const stroke = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(30,32,36,0.1)';
  const muted = isDark ? '#8b919d' : '#6b707a';
  const ink = isDark ? '#f1f3f5' : '#1e2024';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const lime = isDark ? '#b9e458' : '#78a81c';
  const amber = isDark ? '#f6cc46' : '#d49a00';

  const activeVal = rows[activeCell.r]?.[activeCell.c] ?? 3;
  const totalTouchpoints = activeVal * 7;
  const calls = Math.round(totalTouchpoints * 0.44);
  const proposals = Math.round(totalTouchpoints * 0.31);
  const followups = Math.max(1, totalTouchpoints - calls - proposals);

  const cellColor = (val: number) => {
    if (val === 5) return '#4e80e6';
    if (val === 4) return '#b9e458';
    if (val === 3) return '#8ab4f8';
    if (val === 2) return isDark ? '#25334d' : '#d7e5fc';
    return isDark ? '#22262e' : '#eaeae5';
  };

  const getCx = (r: number, c: number) => 62 + c * 48 + (r % 2 === 1 ? 14 : 0);
  const getCy = (r: number) => 38 + r * 36;

  const selCx = getCx(activeCell.r, activeCell.c);
  const selCy = getCy(activeCell.r);

  return (
    <div>
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h3 className="text-[18px] font-semibold tracking-tight" style={{ fontFamily: 'var(--display)' }}>
            Live Team Activity Cadence
          </h3>
          <p className="text-[12.5px] muted">Hover or tap any geometric node to inspect hourly outreach mix</p>
        </div>
        <div className="text-right shrink-0">
          <div className="text-[11.5px] muted mono">
            {DAYS[activeCell.r]} · {TIME_LABELS[activeCell.c]} IST
          </div>
          <div className="text-[16px] font-bold mono" style={{ fontFamily: 'var(--display)' }}>
            {totalTouchpoints} touchpoints
          </div>
        </div>
      </div>

      {/* Interactive Architectural Hex-Node Blueprint Canvas */}
      <div
        className="rounded-xl overflow-hidden"
        style={{ background: isDark ? '#14171c' : '#fafaf8', border: '1px solid var(--line)' }}
      >
        <svg
          viewBox="0 0 546 218"
          className="w-full h-auto block"
          role="img"
          aria-label="Interactive hexagonal blueprint matrix showing team sales outreach cadence across Monday through Friday"
        >
          {/* Subtle coordinate grid */}
          {DAYS.map((day, rIdx) => {
            const y = getCy(rIdx);
            return (
              <g key={day}>
                <line x1="42" y1={y} x2="528" y2={y} stroke={stroke} strokeWidth="0.9" strokeDasharray="3 5" />
                <text
                  x="14"
                  y={y + 4}
                  fill={activeCell.r === rIdx ? ink : muted}
                  fontSize="10.5"
                  fontWeight={activeCell.r === rIdx ? '700' : '500'}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {day}
                </text>
              </g>
            );
          })}

          {/* Crosshair guide lines locked onto selected node */}
          <line x1={selCx} y1="12" x2={selCx} y2="196" stroke={sky} strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="3 3" />
          <line x1="42" y1={selCy} x2="528" y2={selCy} stroke={sky} strokeOpacity="0.45" strokeWidth="1.2" strokeDasharray="3 3" />

          {/* Hexagonal prism nodes */}
          {rows.map((row, rIdx) =>
            row.map((val, cIdx) => {
              const cx = getCx(rIdx, cIdx);
              const cy = getCy(rIdx);
              const sel = activeCell.r === rIdx && activeCell.c === cIdx;
              const fill = cellColor(val);
              const rOuter = sel ? 16.5 : 14.5;
              const pts = Array.from({ length: 6 }, (_, i) => {
                const angle = (Math.PI / 3) * i - Math.PI / 6;
                return `${(cx + rOuter * Math.cos(angle)).toFixed(1)},${(cy + rOuter * Math.sin(angle)).toFixed(1)}`;
              }).join(' ');

              return (
                <g
                  key={`${rIdx}-${cIdx}`}
                  onMouseEnter={() => onSelectCell({ r: rIdx, c: cIdx })}
                  onClick={() => onSelectCell({ r: rIdx, c: cIdx })}
                  className="cursor-pointer"
                  role="button"
                  tabIndex={-1}
                >
                  {sel ? (
                    <circle cx={cx} cy={cy} r="21" fill="none" stroke={isDark ? '#f8fafc' : '#212327'} strokeWidth="1.4" strokeDasharray="4 3" />
                  ) : null}
                  <polygon
                    points={pts}
                    fill={fill}
                    stroke={sel ? (isDark ? '#ffffff' : '#181a1e') : stroke}
                    strokeWidth={sel ? '2' : '1'}
                    style={{ transition: 'all 140ms ease' }}
                  />
                  {val >= 4 ? (
                    <circle
                      cx={cx}
                      cy={cy}
                      r={sel ? 3 : 2.2}
                      fill={val === 5 ? '#ffffff' : '#1a2d08'}
                      opacity="0.85"
                    />
                  ) : null}
                </g>
              );
            }),
          )}

          {/* Bottom time axis coordinates */}
          {TIME_LABELS.map((t, cIdx) => (
            <text
              key={t}
              x={62 + cIdx * 48 + 7}
              y="209"
              textAnchor="middle"
              fill={activeCell.c === cIdx ? ink : muted}
              fontSize="9.5"
              fontWeight={activeCell.c === cIdx ? '700' : '500'}
              fontFamily="JetBrains Mono, monospace"
            >
              {t}
            </text>
          ))}
        </svg>
      </div>

      {/* Live Selected-Window Channel Mix Breakdown */}
      <div className="mt-4 pt-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3" style={{ borderTop: '1px solid var(--line)' }}>
        {[
          { label: 'Discovery calls', count: calls, pct: Math.round((calls / totalTouchpoints) * 100), color: sky },
          { label: 'Quote & follow-up', count: proposals, pct: Math.round((proposals / totalTouchpoints) * 100), color: lime },
          { label: 'Demos & reviews', count: followups, pct: Math.round((followups / totalTouchpoints) * 100), color: amber },
        ].map((item) => (
          <div key={item.label}>
            <div className="flex items-baseline justify-between text-[11.5px]">
              <span className="muted truncate">{item.label}</span>
              <span className="mono font-bold ml-1">{item.count}</span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full overflow-hidden" style={{ background: 'var(--surface-3)' }}>
              <div
                className="h-full rounded-full"
                style={{
                  width: `${item.pct}%`,
                  background: item.color,
                  transition: 'width 200ms cubic-bezier(0.16, 1, 0.3, 1)',
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
   8. Case Proof Architectural 90-Day Pipeline Inflection Diagram (+142%)
   ============================================================================ */

export function CaseInflectionGraphic({ isDark }: { isDark: boolean }) {
  const stroke = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(30,32,36,0.12)';
  const grid = isDark ? 'rgba(255,255,255,0.045)' : 'rgba(30,32,36,0.045)';
  const ink = isDark ? '#f1f3f5' : '#1e2024';
  const muted = isDark ? '#8b919d' : '#6b707a';
  const lime = isDark ? '#b9e458' : '#659418';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';

  const milestones = [
    { x: 48, y: 74, h: 24, label: 'Day 1', val: '42 deals', fill: isDark ? '#262b35' : '#e4e7ee', border: stroke },
    { x: 174, y: 58, h: 40, label: 'Day 30', val: '68 deals', fill: isDark ? '#1e2f4d' : '#d2e2fc', border: sky },
    { x: 300, y: 38, h: 60, label: 'Day 60', val: '91 deals', fill: isDark ? '#243c63' : '#9cc0fa', border: sky },
    { x: 426, y: 20, h: 78, label: 'Day 90', val: '102 deals', fill: '#b9e458', border: lime },
  ];

  return (
    <div
      className="mt-3.5 rounded-xl overflow-hidden"
      style={{ background: isDark ? '#14171c' : '#fafaf8', border: '1px solid var(--line)' }}
    >
      <svg viewBox="0 0 520 120" className="w-full h-auto block" role="img" aria-label="90-day geometric pipeline growth chart from 42 deals to 102 deals">
        <defs>
          <pattern id="caseGrid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M 20 0 L 0 0 0 20" fill="none" stroke={grid} strokeWidth="1" />
          </pattern>
          <linearGradient id="caseRibbon" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor={sky} stopOpacity="0.12" />
            <stop offset="100%" stopColor={lime} stopOpacity="0.24" />
          </linearGradient>
        </defs>
        <rect width="520" height="120" fill="url(#caseGrid)" />

        {/* Baseline */}
        <line x1="20" y1="98" x2="500" y2="98" stroke={stroke} strokeWidth="1.2" />
        {/* Day 1 reference dashed line */}
        <line x1="20" y1="74" x2="500" y2="74" stroke={stroke} strokeWidth="1" strokeDasharray="4 4" />

        {/* Area ribbon beneath geometric step curve */}
        <polygon
          points="78,98 78,74 204,58 330,38 456,20 456,98"
          fill="url(#caseRibbon)"
        />
        <polyline
          points="78,74 204,58 330,38 456,20"
          fill="none"
          stroke={lime}
          strokeWidth="2.2"
          strokeLinejoin="round"
        />

        {/* Stepped Geometric Prism Columns */}
        {milestones.map((m, idx) => (
          <g key={m.label}>
            <rect
              x={m.x}
              y={m.y}
              width="60"
              height={m.h}
              rx="6"
              fill={m.fill}
              stroke={m.border}
              strokeWidth="1.3"
            />
            <g transform={`translate(${m.x + 30}, ${m.y}) rotate(45)`}>
              <rect x="-3.5" y="-3.5" width="7" height="7" fill={idx === 3 ? lime : sky} />
            </g>
            <text
              x={m.x + 30}
              y={m.y - 7}
              textAnchor="middle"
              fill={idx === 3 ? (isDark ? '#b9e458' : '#1a531b') : ink}
              fontSize="10"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {m.val}
            </text>
            <text
              x={m.x + 30}
              y="112"
              textAnchor="middle"
              fill={muted}
              fontSize="9.5"
              fontFamily="JetBrains Mono, monospace"
            >
              {m.label}
            </text>
          </g>
        ))}

        {/* +142% Vertical Lift Callout Bracket on Day 90 */}
        <g stroke={lime} strokeWidth="1.4" fill="none">
          <path d="M 494 20 L 500 20 L 500 74 L 494 74" />
        </g>
      </svg>
    </div>
  );
}

/* ============================================================================
   9. Live Interactive Quarterly Prism + Compounding Curve ROI Graphic
   ============================================================================ */

export function RoiTrajectoryGraphic({
  currentMonthly,
  projectedMonthly,
}: {
  currentMonthly: number;
  projectedMonthly: number;
}) {
  const quarters = [
    { label: 'Q1', mult: 3 },
    { label: 'Q2', mult: 6 },
    { label: 'Q3', mult: 9 },
    { label: 'Q4', mult: 12 },
  ];

  const maxAnnual = Math.max(1, projectedMonthly * 12);
  const baseY = 176;
  const maxH = 122;

  const qData = quarters.map((q, idx) => {
    const baseVal = currentMonthly * q.mult;
    const liftVal = projectedMonthly * q.mult;
    const baseH = Math.max(14, (baseVal / maxAnnual) * maxH);
    const liftH = Math.max(20, (liftVal / maxAnnual) * maxH);
    const groupX = 48 + idx * 120;
    return {
      ...q,
      baseVal,
      liftVal,
      baseH,
      liftH,
      groupX,
      curveX: groupX + 46,
      curveY: baseY - liftH,
      baseCurveY: baseY - baseH,
    };
  });

  const liftCurve = qData.map((d) => `${d.curveX},${d.curveY}`).join(' ');
  const baseCurve = qData.map((d) => `${d.curveX},${d.baseCurveY}`).join(' ');
  const monthlyDelta = projectedMonthly - currentMonthly;

  return (
    <div
      className="mt-6 rounded-2xl p-4 overflow-hidden"
      style={{ background: 'rgba(255,255,255,0.035)', border: '1px solid rgba(255,255,255,0.1)' }}
    >
      <div className="flex items-center justify-between gap-2 flex-wrap text-[11.5px] mb-3">
        <span className="font-medium" style={{ color: '#cbd5e1' }}>
          Quarterly Cumulative Revenue Architecture
        </span>
        <div className="flex items-center gap-4 mono text-[11px]">
          <span className="inline-flex items-center gap-1.5" style={{ color: '#8ab4f8' }}>
            <span className="w-2.5 h-2.5 rounded-[2px] inline-block" style={{ background: 'rgba(138,180,248,0.45)', border: '1px solid #8ab4f8' }} />
            18% {inrShort(currentMonthly * 12)}
          </span>
          <span className="inline-flex items-center gap-1.5" style={{ color: '#b9e458' }}>
            <span className="w-2.5 h-2.5 rounded-[2px] inline-block" style={{ background: '#b9e458' }} />
            25% {inrShort(projectedMonthly * 12)}
          </span>
        </div>
      </div>

      <svg
        viewBox="0 0 536 206"
        className="w-full h-auto block"
        role="img"
        aria-label="Quarterly geometric prism bar and curve comparison between 18 percent baseline conversion and 25 percent with Flo360"
      >
        <defs>
          <pattern id="roiDarkGrid" width="24" height="24" patternUnits="userSpaceOnUse">
            <path d="M 24 0 L 0 0 0 24" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="1" />
          </pattern>
          <linearGradient id="roiBarLime" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#b9e458" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#8ab4f8" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id="roiRibbon" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#8ab4f8" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#b9e458" stopOpacity="0.22" />
          </linearGradient>
        </defs>

        <rect width="536" height="206" rx="10" fill="url(#roiDarkGrid)" />

        {/* Horizontal blueprint calibration rails */}
        {[54, 95, 136, baseY].map((y) => (
          <line key={y} x1="22" y1={y} x2="514" y2={y} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
        ))}

        {/* Shaded lift ribbon connecting Q1 -> Q4 tops */}
        <polygon
          points={`${liftCurve} ${[...qData].reverse().map((d) => `${d.curveX},${d.baseCurveY}`).join(' ')}`}
          fill="url(#roiRibbon)"
        />

        {/* Paired Quarterly Geometric Prisms */}
        {qData.map((d) => (
          <g key={d.label}>
            {/* Baseline 18% wireframe prism */}
            <rect
              x={d.groupX}
              y={baseY - d.baseH}
              width="32"
              height={d.baseH}
              rx="6"
              fill="rgba(138,180,248,0.18)"
              stroke="#8ab4f8"
              strokeWidth="1.25"
              style={{ transition: 'all 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
            {/* Flo360 25% solid gradient prism */}
            <rect
              x={d.groupX + 38}
              y={baseY - d.liftH}
              width="32"
              height={d.liftH}
              rx="6"
              fill="url(#roiBarLime)"
              stroke="#b9e458"
              strokeWidth="1.35"
              style={{ transition: 'all 220ms cubic-bezier(0.16, 1, 0.3, 1)' }}
            />
            {/* Tabular revenue readout above projected prism */}
            <text
              x={d.groupX + 54}
              y={baseY - d.liftH - 12}
              textAnchor="middle"
              fill="#b9e458"
              fontSize="10"
              fontWeight="700"
              fontFamily="JetBrains Mono, monospace"
            >
              {inrShort(d.liftVal)}
            </text>
            {/* Quarter axis label */}
            <text
              x={d.groupX + 35}
              y="196"
              textAnchor="middle"
              fill="#9ca3af"
              fontSize="10.5"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              {d.label}
            </text>
          </g>
        ))}

        {/* Trajectory curves across quarter vertices */}
        <polyline points={baseCurve} fill="none" stroke="#8ab4f8" strokeWidth="1.6" strokeDasharray="4 4" opacity="0.85" />
        <polyline points={liftCurve} fill="none" stroke="#b9e458" strokeWidth="2.2" strokeLinejoin="round" />

        {qData.map((d) => (
          <g key={`pt-${d.label}`} transform={`translate(${d.curveX}, ${d.curveY}) rotate(45)`}>
            <rect x="-4" y="-4" width="8" height="8" fill="#181b20" stroke="#b9e458" strokeWidth="1.8" />
          </g>
        ))}
      </svg>

      {/* Bottom 3-Column Tabular Delta Strip */}
      <div
        className="mt-3 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11.5px]"
        style={{ borderTop: '1px solid rgba(255,255,255,0.09)' }}
      >
        <div>
          <div style={{ color: '#9ca3af' }}>Current / mo</div>
          <div className="mono font-semibold text-white mt-0.5">{inrShort(currentMonthly)}</div>
        </div>
        <div>
          <div style={{ color: '#9ca3af' }}>With Flo360 / mo</div>
          <div className="mono font-semibold mt-0.5" style={{ color: '#8ab4f8' }}>{inrShort(projectedMonthly)}</div>
        </div>
        <div className="sm:text-right">
          <div style={{ color: '#9ca3af' }}>Monthly lift</div>
          <div className="mono font-bold mt-0.5" style={{ color: '#b9e458' }}>+{inrShort(monthlyDelta)}</div>
        </div>
      </div>
    </div>
  );
}

/* ============================================================================
   10. 7-Day Guided Launch Interactive Geometric Blueprint Schematic
   ============================================================================ */

export interface LaunchPhase {
  day: string;
  span: string;
  title: string;
  detail: string;
  deliverable: string;
}

const DEFAULT_LAUNCH_PHASES: LaunchPhase[] = [
  {
    day: 'Day 01',
    span: 'D1 – D2',
    title: 'Data & Lead Migration',
    detail: 'Excel lead sheets & customer master imported with deduplication and BANT scoring',
    deliverable: '500-row sheets mapped',
  },
  {
    day: 'Day 03',
    span: 'D3 – D5',
    title: 'GST & Approval Matrix',
    detail: 'HSN/SAC rate cards, intra/inter-state GST splits & discount approval rules calibrated',
    deliverable: 'CGST/SGST & IGST live',
  },
  {
    day: 'Day 07',
    span: 'D6 – D7',
    title: 'Live Team Launch',
    detail: 'Role-based workspaces, pipeline Kanban & SLA customer portal activated across branches',
    deliverable: 'All reps onboarded',
  },
];

export function LaunchTimelineGraphic({
  isDark,
  phases = DEFAULT_LAUNCH_PHASES,
}: {
  isDark: boolean;
  phases?: LaunchPhase[];
}) {
  const [activeIdx, setActiveIdx] = useState<number>(2);

  const bg = isDark ? '#14171c' : '#fafaf8';
  const grid = isDark ? 'rgba(255,255,255,0.045)' : 'rgba(30,32,36,0.048)';
  const stroke = isDark ? 'rgba(255,255,255,0.14)' : 'rgba(30,32,36,0.13)';
  const nodeFill = isDark ? '#1c2028' : '#ffffff';
  const ink = isDark ? '#f1f3f5' : '#1e2024';
  const muted = isDark ? '#8b919d' : '#6b707a';
  const lime = isDark ? '#b9e458' : '#659418';
  const sky = isDark ? '#8ab4f8' : '#4e80e6';
  const amber = isDark ? '#f6cc46' : '#c28b00';

  const colors = [lime, sky, amber];
  const nodeXs = [56, 205, 504];
  const barSpans = [
    { x: 36, w: 156, y: 122 },
    { x: 198, w: 174, y: 90 },
    { x: 378, w: 158, y: 58 },
  ];
  const dayCoords = [
    { label: 'D1', x: 56 },
    { label: 'D2', x: 131 },
    { label: 'D3', x: 205 },
    { label: 'D4', x: 280 },
    { label: 'D5', x: 355 },
    { label: 'D6', x: 429 },
    { label: 'D7', x: 504 },
  ];

  const safeIdx = Math.min(activeIdx, phases.length - 1);
  const activePhase = phases[safeIdx] ?? DEFAULT_LAUNCH_PHASES[0];
  const activeColor = colors[safeIdx] ?? lime;
  const activeNodeX = nodeXs[safeIdx] ?? nodeXs[0];

  return (
    <div className="mt-5">
      {/* Architectural 7-Day Blueprint Canvas */}
      <div
        className="rounded-2xl overflow-hidden"
        style={{ background: bg, border: '1px solid var(--line)' }}
      >
        <svg
          viewBox="0 0 560 210"
          className="w-full h-auto block"
          role="img"
          aria-label="Interactive 7-day guided rollout geometric blueprint from Day 1 data migration through Day 3 GST calibration to Day 7 live launch"
        >
          <defs>
            <pattern id="launchBlueprintGrid" width="24" height="24" patternUnits="userSpaceOnUse">
              <path d="M 24 0 L 0 0 0 24" fill="none" stroke={grid} strokeWidth="1" />
            </pattern>
            <linearGradient id="launchSpineGrad" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor={lime} />
              <stop offset="52%" stopColor={sky} />
              <stop offset="100%" stopColor={amber} />
            </linearGradient>
          </defs>

          <rect width="560" height="210" fill="url(#launchBlueprintGrid)" />

          {/* Header calibration bar */}
          <text x="24" y="26" fill={muted} fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
            ROLLOUT BLUEPRINT · 7 DAYS
          </text>
          <text x="536" y="26" textAnchor="end" fill={activeColor} fontSize="10" fontWeight="700" fontFamily="JetBrains Mono, monospace">
            {activePhase.span} · {activePhase.deliverable}
          </text>
          <line x1="24" y1="36" x2="536" y2="36" stroke={stroke} strokeWidth="1" />

          {/* Vertical day coordinate ticks */}
          {dayCoords.map((d) => {
            const isMajor = d.label === 'D1' || d.label === 'D3' || d.label === 'D7';
            return (
              <g key={d.label}>
                <line
                  x1={d.x}
                  y1="44"
                  x2={d.x}
                  y2="174"
                  stroke={stroke}
                  strokeWidth={isMajor ? '1.1' : '0.8'}
                  strokeDasharray={isMajor ? '3 4' : '2 6'}
                  opacity={isMajor ? 0.9 : 0.55}
                />
                <text
                  x={d.x}
                  y="196"
                  textAnchor="middle"
                  fill={isMajor ? ink : muted}
                  fontSize={isMajor ? '10.5' : '9.5'}
                  fontWeight={isMajor ? '700' : '500'}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {d.label}
                </text>
              </g>
            );
          })}

          {/* Stepped Architectural Gantt Elevation Bars */}
          {phases.slice(0, 3).map((phase, idx) => {
            const bar = barSpans[idx];
            const col = colors[idx];
            const isSel = idx === safeIdx;
            return (
              <g
                key={phase.day}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx(idx)}
                className="cursor-pointer"
                role="button"
                tabIndex={-1}
              >
                {/* Connector bridge to next phase step */}
                {idx < 2 ? (
                  <path
                    d={`M ${bar.x + bar.w} ${bar.y + 11} L ${barSpans[idx + 1].x} ${bar.y + 11} L ${barSpans[idx + 1].x} ${barSpans[idx + 1].y + 11}`}
                    fill="none"
                    stroke={col}
                    strokeOpacity="0.45"
                    strokeWidth="1.2"
                    strokeDasharray="3 3"
                  />
                ) : null}

                <rect
                  x={bar.x}
                  y={bar.y}
                  width={bar.w}
                  height="22"
                  rx="6"
                  fill={col}
                  fillOpacity={isSel ? (isDark ? 0.28 : 0.22) : isDark ? 0.1 : 0.08}
                  stroke={col}
                  strokeWidth={isSel ? '1.7' : '1.15'}
                  style={{ transition: 'all 180ms ease' }}
                />
                {/* Precision corner accent tab */}
                <rect
                  x={bar.x + 5}
                  y={bar.y + 5}
                  width="4"
                  height="12"
                  rx="1.5"
                  fill={col}
                />
                <text
                  x={bar.x + 15}
                  y={bar.y + 14.5}
                  fill={ink}
                  fontSize="9.5"
                  fontWeight={isSel ? '700' : '600'}
                  fontFamily="Plus Jakarta Sans, sans-serif"
                >
                  {phase.title}
                </text>
              </g>
            );
          })}

          {/* Active Vertical Lock-On Beam */}
          <line
            x1={activeNodeX}
            y1={barSpans[safeIdx].y + 22}
            x2={activeNodeX}
            y2="164"
            stroke={activeColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
          />

          {/* Main 7-Day Circuit Spine */}
          <line x1="36" y1="166" x2="528" y2="166" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
          <line x1="56" y1="166" x2={activeNodeX} y2="166" stroke="url(#launchSpineGrad)" strokeWidth="2.6" strokeLinecap="round" style={{ transition: 'all 220ms ease' }} />
          <line
            x1="56"
            y1="166"
            x2="504"
            y2="166"
            stroke={activeColor}
            strokeWidth="2.4"
            strokeDasharray="16 144"
            strokeLinecap="round"
            className="flo-geo-flow"
          />

          {/* 3 Geometric Polyhedron Milestone Nodes on Spine */}
          {phases.slice(0, 3).map((phase, idx) => {
            const cx = nodeXs[idx];
            const cy = 166;
            const col = colors[idx];
            const isSel = idx === safeIdx;
            return (
              <g
                key={`node-${phase.day}`}
                transform={`translate(${cx}, ${cy})`}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => setActiveIdx(idx)}
                className="cursor-pointer"
                role="button"
                tabIndex={-1}
              >
                {isSel ? (
                  <circle
                    cx="0"
                    cy="0"
                    r="21"
                    fill="none"
                    stroke={col}
                    strokeWidth="1.2"
                    strokeDasharray="4 4"
                    className="flo-spin-slow"
                  />
                ) : null}

                {/* Distinct geometric prism per milestone: Hex -> Oct -> Diamond */}
                {idx === 0 ? (
                  <polygon
                    points="0,-15 13,-7.5 13,7.5 0,15 -13,7.5 -13,-7.5"
                    fill={isSel ? col : nodeFill}
                    stroke={col}
                    strokeWidth="1.8"
                  />
                ) : idx === 1 ? (
                  <polygon
                    points="-6,-14 6,-14 14,-6 14,6 6,14 -6,14 -14,6 -14,-6"
                    fill={isSel ? col : nodeFill}
                    stroke={col}
                    strokeWidth="1.8"
                  />
                ) : (
                  <polygon
                    points="0,-16 16,0 0,16 -16,0"
                    fill={isSel ? col : nodeFill}
                    stroke={col}
                    strokeWidth="1.8"
                  />
                )}

                <text
                  x="0"
                  y="3.5"
                  textAnchor="middle"
                  fill={isSel ? (isDark ? '#14171c' : '#ffffff') : col}
                  fontSize="9"
                  fontWeight="700"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {idx === 0 ? '01' : idx === 1 ? '03' : '07'}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive 3-Phase Architectural Selector Strip */}
      <div className="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        {phases.slice(0, 3).map((phase, idx) => {
          const isSel = idx === safeIdx;
          const col = colors[idx];
          return (
            <button
              key={phase.day}
              type="button"
              onMouseEnter={() => setActiveIdx(idx)}
              onClick={() => setActiveIdx(idx)}
              className="text-left rounded-xl p-3 transition-all duration-150"
              style={{
                background: isSel ? (isDark ? '#1c2028' : '#ffffff') : 'var(--surface-3)',
                border: `1px solid ${isSel ? col : 'var(--line)'}`,
              }}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold mono" style={{ color: col }}>
                  {phase.day}
                </span>
                <span className="text-[10.5px] muted mono">{phase.span}</span>
              </div>
              <div className="text-[12.5px] font-semibold mt-1 leading-snug" style={{ fontFamily: 'var(--display)' }}>
                {phase.title}
              </div>
              <div className="text-[11.5px] mt-1 leading-relaxed" style={{ color: 'var(--ink-soft)' }}>
                {phase.detail}
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
