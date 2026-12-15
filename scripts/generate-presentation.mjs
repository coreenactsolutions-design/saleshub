import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PptxGenJS from 'pptxgenjs';
import { Resvg } from '@resvg/resvg-js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DOCS_DIR = path.join(ROOT, 'docs');
const DIAGRAMS_DIR = path.join(DOCS_DIR, 'diagrams');
const PUBLIC_EXPORTS_DIR = path.join(ROOT, 'public', 'exports');

fs.mkdirSync(PUBLIC_EXPORTS_DIR, { recursive: true });

function svgToPngDataUri(svgFileName, width = 2200) {
  const svgPath = path.join(DIAGRAMS_DIR, svgFileName);
  const svg = fs.readFileSync(svgPath, 'utf8');
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    background: '#f8fafc',
  });
  const pngData = resvg.render();
  const buf = pngData.asPng();
  return {
    dataUri: `data:image/png;base64,${Buffer.from(buf).toString('base64')}`,
    svgRaw: svg,
    width: pngData.width,
    height: pngData.height,
  };
}

function fileToPngDataUri(absPath) {
  const buf = fs.readFileSync(absPath);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

const diagrams = {
  master: svgToPngDataUri('01-master-customer-lifecycle.svg'),
  arch: svgToPngDataUri('02-architecture-and-tenancy.svg'),
  leads: svgToPngDataUri('03-lead-allocation-and-conversion.svg'),
  o2c: svgToPngDataUri('04-order-to-cash-gst-engine.svg'),
  aiSync: svgToPngDataUri('05-ai-intelligence-and-sync.svg'),
  delivery: svgToPngDataUri('06-delivery-support-and-productivity.svg'),
};

const dashboardImgPath = path.join(DOCS_DIR, 'screenshots', '01-dashboard.png');
const dashboardScreenshot = fs.existsSync(dashboardImgPath) ? fileToPngDataUri(dashboardImgPath) : null;

const COLORS = {
  slate900: '0F172A',
  slate800: '1E293B',
  slate600: '475569',
  slate400: '94A3B8',
  slate200: 'E2E8F0',
  slate100: 'F1F5F9',
  bgLight: 'F8FAFC',
  white: 'FFFFFF',
  indigo: '4F46E5',
  indigoDark: '1E1B4B',
  emerald: '059669',
  emeraldSoft: 'ECFDF5',
  amber: 'D97706',
  amberSoft: 'FEF3C7',
  blue: '2563EB',
  blueSoft: 'EFF6FF',
  violet: '7C3AED',
  violetSoft: 'F5F3FF',
  teal: '0D9488',
  tealSoft: 'F0FDFA',
  rose: 'E11D48',
  roseSoft: 'FFF1F2',
};

function addChrome(slide, pptx, { title, category, slideNum, totalSlides = 12, accent = COLORS.indigo }) {
  slide.background = { color: COLORS.bgLight };

  // Top accent strip
  slide.addShape(pptx.ShapeType.rect, {
    x: 0, y: 0, w: 13.333, h: 0.08, fill: { color: accent }, line: { color: accent },
  });

  // Category pill / label
  slide.addShape(pptx.ShapeType.roundRect, {
    x: 0.45, y: 0.24, w: 2.8, h: 0.28, rectRadius: 0.14,
    fill: { color: COLORS.slate900 }, line: { color: COLORS.slate900 },
  });
  slide.addText(category.toUpperCase(), {
    x: 0.45, y: 0.24, w: 2.8, h: 0.28,
    fontSize: 8.5, bold: true, color: COLORS.white, align: 'center', valign: 'middle',
  });

  // Title
  slide.addText(title, {
    x: 0.45, y: 0.56, w: 12.4, h: 0.46,
    fontSize: 22, bold: true, color: COLORS.slate900, fontFace: 'Calibri',
  });

  // Divider line
  slide.addShape(pptx.ShapeType.line, {
    x: 0.45, y: 1.06, w: 12.43, h: 0, line: { color: COLORS.slate200, width: 1 },
  });

  // Footer
  slide.addShape(pptx.ShapeType.line, {
    x: 0.45, y: 7.08, w: 12.43, h: 0, line: { color: COLORS.slate200, width: 0.75 },
  });
  slide.addText('Flo360 (Peoplehub) · Functional Process Flows & Architecture · Coreenact Solutions', {
    x: 0.45, y: 7.14, w: 9.5, h: 0.26,
    fontSize: 9, color: COLORS.slate600,
  });
  slide.addText(`Slide ${slideNum} of ${totalSlides}`, {
    x: 10.8, y: 7.14, w: 2.08, h: 0.26,
    fontSize: 9, bold: true, color: COLORS.slate600, align: 'right',
  });
}

function addCard(slide, pptx, { x, y, w, h, title, bodyLines, accent = COLORS.indigo, fill = COLORS.white, titleColor = COLORS.slate900 }) {
  slide.addShape(pptx.ShapeType.roundRect, {
    x, y, w, h, rectRadius: 0.08,
    fill: { color: fill }, line: { color: COLORS.slate200, width: 1 },
  });
  slide.addShape(pptx.ShapeType.rect, {
    x: x + 0.01, y: y + 0.08, w: 0.07, h: h - 0.16,
    fill: { color: accent }, line: { color: accent },
  });
  slide.addText(title, {
    x: x + 0.18, y: y + 0.1, w: w - 0.28, h: 0.3,
    fontSize: 12, bold: true, color: titleColor,
  });
  const textItems = bodyLines.map((line) => ({
    text: line,
    options: { fontSize: 10, color: COLORS.slate600, breakLine: true, paraSpaceAfter: 3 },
  }));
  slide.addText(textItems, {
    x: x + 0.18, y: y + 0.4, w: w - 0.28, h: h - 0.48, valign: 'top',
  });
}

async function buildPptx() {
  const pptx = new PptxGenJS();
  pptx.layout = 'LAYOUT_WIDE';
  pptx.author = 'Coreenact Solutions';
  pptx.company = 'Flo360 (Peoplehub)';
  pptx.title = 'Flo360 (Peoplehub) — Functional Process Flows & Visual Architecture';
  pptx.subject = 'End-to-End Customer Lifecycle, GST Order-to-Cash, Delivery, Support SLA, AI & Sync';

  // ---------------- SLIDE 1: TITLE ----------------
  {
    const s = pptx.addSlide();
    s.background = { color: COLORS.slate900 };
    s.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: 0.18, h: 7.5, fill: { color: COLORS.teal } });

    s.addShape(pptx.ShapeType.roundRect, {
      x: 0.75, y: 0.9, w: 3.4, h: 0.38, rectRadius: 0.19,
      fill: { color: '134E4A' }, line: { color: COLORS.teal, width: 1 },
    });
    s.addText('PROCESS ARCHITECTURE DECK', {
      x: 0.75, y: 0.9, w: 3.4, h: 0.38,
      fontSize: 10, bold: true, color: '99F6E4', align: 'center', valign: 'middle',
    });

    s.addText('Flo360 (Peoplehub)\nFunctional Process Flows', {
      x: 0.75, y: 1.55, w: 11.8, h: 1.75,
      fontSize: 40, bold: true, color: COLORS.white, lineSpacingMultiple: 1.12,
    });

    s.addText(
      'End-to-end operational blueprint covering multi-tenant RBAC, lead scoring & allocation, deferred customer account materialization, GST order-to-cash, project milestones, SLA support, flo AI agents, and Google Sheets two-way sync.',
      { x: 0.75, y: 3.45, w: 10.6, h: 0.95, fontSize: 14, color: 'CBD5E1', lineSpacingMultiple: 1.3 },
    );

    const kpis = [
      { n: '15 Domains', sub: 'Unified CRM to Cash & Support', color: '10B981' },
      { n: '11 Roles', sub: 'Wildcard RBAC & Plan Gates', color: '6366F1' },
      { n: '10 flo Agents', sub: 'Approval-Gated AI Execution', color: '14B8A6' },
      { n: 'ACID Ledger', sub: 'CGST/SGST/IGST & Rollbacks', color: '3B82F6' },
    ];
    kpis.forEach((k, idx) => {
      const kx = 0.75 + idx * 3.0;
      s.addShape(pptx.ShapeType.roundRect, {
        x: kx, y: 4.85, w: 2.78, h: 1.35, rectRadius: 0.1,
        fill: { color: COLORS.slate800 }, line: { color: '334155', width: 1 },
      });
      s.addShape(pptx.ShapeType.rect, { x: kx + 0.18, y: 5.02, w: 0.65, h: 0.06, fill: { color: k.color } });
      s.addText(k.n, { x: kx + 0.18, y: 5.18, w: 2.4, h: 0.4, fontSize: 18, bold: true, color: COLORS.white });
      s.addText(k.sub, { x: kx + 0.18, y: 5.62, w: 2.4, h: 0.42, fontSize: 10.5, color: COLORS.slate400 });
    });

    s.addText('Coreenact Solutions · Grounded in Production Codebase (docs/PROCESS_FLOWS.md)', {
      x: 0.75, y: 6.85, w: 11.8, h: 0.3, fontSize: 10, color: COLORS.slate400,
    });
    s.addNotes('Opening executive overview of the Flo360 (Peoplehub) modular monolith platform and its 8-stage customer lifecycle.');
  }

  // ---------------- SLIDE 2: MASTER CUSTOMER LIFECYCLE ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'End-to-End Customer & Revenue Lifecycle',
      category: '1 · Master Process Map',
      slideNum: 2,
      accent: COLORS.emerald,
    });

    s.addImage({
      data: diagrams.master.dataUri,
      x: 0.45, y: 1.15, w: 12.43, h: 5.75,
      sizing: { type: 'contain', w: 12.43, h: 5.75 },
    });
    s.addNotes('All 8 stages operate inside one tenant-isolated PostgreSQL/PGlite schema with shared record linking across leads, opportunities, quotations, orders, invoices, projects, and support.');
  }

  // ---------------- SLIDE 3: DEFERRED CUSTOMER CREATION RULE ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Key Invariant: Deferred Customer Account Materialization',
      category: '2 · Lifecycle Rule',
      slideNum: 3,
      accent: COLORS.rose,
    });

    // Flow diagram built with native shapes
    addCard(s, pptx, {
      x: 0.45, y: 1.35, w: 3.7, h: 2.1,
      title: 'Lead Conversion (POST /leads/:id/convert)',
      accent: COLORS.emerald,
      bodyLines: [
        '• Requires non-empty product_interest (400 if blank)',
        '• Blocked if converted or disqualified (409)',
        '• Creates Contact (decision_maker = true)',
        '• Creates Opportunity (qualification, 20%)',
        '• Sets account_id = NULL intentionally',
      ],
    });

    s.addShape(pptx.ShapeType.rightArrow, {
      x: 4.3, y: 2.2, w: 0.5, h: 0.35, fill: { color: COLORS.slate600 },
    });

    addCard(s, pptx, {
      x: 4.95, y: 1.35, w: 3.9, h: 2.1,
      title: '3 Commercial Materialization Triggers',
      accent: COLORS.rose,
      fill: COLORS.roseSoft,
      titleColor: '9F1239',
      bodyLines: [
        '1. quotation_submitted → POST /quotations/:id/send',
        '2. quotation_approved → /approve or /decide',
        '3. deal_won → PATCH /opportunities/:id/stage (won)',
        '• Manual POST /accounts requires a sent/approved',
        '  quotation OR a won opportunity reference.',
      ],
    });

    s.addShape(pptx.ShapeType.rightArrow, {
      x: 9.0, y: 2.2, w: 0.5, h: 0.35, fill: { color: COLORS.rose },
    });

    addCard(s, pptx, {
      x: 9.65, y: 1.35, w: 3.23, h: 2.1,
      title: 'Transactional Back-Linking',
      accent: COLORS.blue,
      fill: COLORS.blueSoft,
      bodyLines: [
        'ensureCustomerAccountForDeal():',
        '• Matches existing GSTIN/legal name',
        '  or inserts active accounts row',
        '• Back-links account_id across:',
        '  Quotation, Opp, Contact, Lead,',
        '  Activities & Tasks atomically.',
      ],
    });

    // Bottom explanation panels
    addCard(s, pptx, {
      x: 0.45, y: 3.75, w: 6.05, h: 3.05,
      title: 'Why This Architectural Guardrail Exists',
      accent: COLORS.indigo,
      bodyLines: [
        '• Keeps the Customer Master (accounts) strictly limited to commercially engaged or contracted businesses — never polluted by unvalidated early prospects.',
        '• Eliminates orphan accounts when leads stall in early discovery or are lost before pricing.',
        '• Ensures GSTIN, state_code, and credit_terms_days are populated cleanly right before proforma or tax invoicing.',
      ],
    });

    addCard(s, pptx, {
      x: 6.83, y: 3.75, w: 6.05, h: 3.05,
      title: 'Opportunity Stage Governance & Deal Locking',
      accent: COLORS.amber,
      bodyLines: [
        '• qualification (20%) → discovery (35%) → proposal (55%) → negotiation (75%)',
        '• won (100%): Triggers deal_won account activation and locks opportunity against further stage changes (409 Conflict).',
        '• lost (0%): Enforces mandatory lostReason and records audit_log entry.',
        '• Active timeline events trigger async AI win/risk predictions.',
      ],
    });
    s.addNotes('Implemented in backend/src/core/customerLifecycle.ts. Guarantees clean customer accounting and prevents pre-commercial accounts.');
  }

  // ---------------- SLIDE 4: ARCHITECTURE & MULTI-TENANCY ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Multi-Tenant Architecture, Auth & RBAC Security Pipeline',
      category: '3 · Platform Security',
      slideNum: 4,
      accent: COLORS.indigo,
    });

    s.addImage({
      data: diagrams.arch.dataUri,
      x: 0.45, y: 1.15, w: 12.43, h: 5.75,
      sizing: { type: 'contain', w: 12.43, h: 5.75 },
    });
    s.addNotes('Every API route runs authenticate -> loadContext -> requireModule/requirePlanFeature -> requirePermission before touching tenant-scoped SQL.');
  }

  // ---------------- SLIDE 5: LEAD INTAKE, SCORING & ALLOCATION ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Lead Intake, BANT Auto-Scoring & 5-Method Allocation',
      category: '4 · Lead Management',
      slideNum: 5,
      accent: COLORS.emerald,
    });

    s.addImage({
      data: diagrams.leads.dataUri,
      x: 0.45, y: 1.15, w: 12.43, h: 5.75,
      sizing: { type: 'contain', w: 12.43, h: 5.75 },
    });
    s.addNotes('Covers manual/Excel (500-row)/Sheets intake, deterministic scoreLead (20–100), 5 allocation algorithms, OOO/capacity filtering, and conversion gating.');
  }

  // ---------------- SLIDE 6: PIPELINE & QUOTATION GOVERNANCE ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Quotation Builder, Approval Governance & Downstream Locks',
      category: '5 · Commercial Controls',
      slideNum: 6,
      accent: COLORS.amber,
    });

    // Pipeline stage table
    const stageRows = [
      [
        { text: 'Stage', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
        { text: 'Prob.', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
        { text: 'Commercial Behavior & Governance', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
      ],
      ['qualification', '20%', 'Created on lead conversion; BANT & product interest captured'],
      ['discovery', '35%', 'Call/meeting activities & AI timeline intelligence signals'],
      ['proposal', '55%', 'Draft quotations built from Products & Price Lists (HSN/SAC)'],
      ['negotiation', '75%', 'Quotation sent → activates Customer account & approval request'],
      ['won', '100%', 'Locks deal (409 on stage edit); ensures Customer account active'],
      ['lost', '0%', 'Requires mandatory lostReason; recorded in audit_log'],
    ];
    s.addTable(stageRows, {
      x: 0.45, y: 1.28, w: 6.1, h: 2.75,
      fontSize: 10, border: { pt: 0.5, color: COLORS.slate200 },
      colW: [1.35, 0.75, 4.0],
      fill: { color: COLORS.white },
    });

    addCard(s, pptx, {
      x: 6.8, y: 1.28, w: 6.08, h: 2.75,
      title: 'Quotation Lifecycle & Downstream Guardrails',
      accent: COLORS.rose,
      bodyLines: [
        '1. Draft (POST /quotations): Server calculates CGST/SGST/IGST & round-off.',
        '2. Send (POST /quotations/:id/send): Status → sent, activates Customer account, assigns pending approval to first quotations:approve member.',
        '3. Approve / Reject (/approve or /approvals/:id/decide): Approved locks direct edits.',
        '4. Exception Requests (/request-action): Supports edit, reverse, or delete via approval.',
        '5. Downstream Lock: Blocked (409) if an active Sales Order or non-void Invoice exists.',
      ],
    });

    addCard(s, pptx, {
      x: 0.45, y: 4.25, w: 4.0, h: 2.55,
      title: 'Sales Order Handoff',
      accent: COLORS.blue,
      fill: COLORS.blueSoft,
      bodyLines: [
        'POST /quotations/:id/convert-to-order',
        '• Requires quotation status = approved',
        '• Transitions quotation → accepted',
        '• Creates Sales Order (confirmed)',
        '• Spawns Draft Invoice or Project',
      ],
    });

    addCard(s, pptx, {
      x: 4.66, y: 4.25, w: 4.0, h: 2.55,
      title: 'Contracts & AMC Renewals',
      accent: COLORS.violet,
      fill: COLORS.violetSoft,
      bodyLines: [
        'GET /contracts/renewals/upcoming',
        '• Tracks start_on, end_on, contract value',
        '• Configurable renewal_notice_days',
        '• Feeds flo Renewal Agent 60-day radar',
        '• Links to Customer Portal view',
      ],
    });

    addCard(s, pptx, {
      x: 8.88, y: 4.25, w: 4.0, h: 2.55,
      title: 'Workflows & Approval Matrix',
      accent: COLORS.amber,
      fill: COLORS.amberSoft,
      bodyLines: [
        'Modules: automation (/workflows, /approvals)',
        '• Enforces entity permissions on decide:',
        '  quotations:approve / :reverse / :delete',
        '  invoices:approve / :reverse / :delete',
        '• Atomic execution + requester alerts',
      ],
    });
    s.addNotes('Quotation governance prevents revenue leakage and unauthorized post-approval modifications.');
  }

  // ---------------- SLIDE 7: ORDER TO CASH & GST ENGINE ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Order-to-Cash, Server-Side GST Engine & Collections',
      category: '6 · Finance & GST',
      slideNum: 7,
      accent: COLORS.blue,
    });

    s.addImage({
      data: diagrams.o2c.dataUri,
      x: 0.45, y: 1.15, w: 12.43, h: 5.75,
      sizing: { type: 'contain', w: 12.43, h: 5.75 },
    });
    s.addNotes('Covers proforma to statutory tax invoice conversion, CGST+SGST vs IGST calculation, transactional multi-invoice payment allocation, credit note reversal, ageing buckets, and GST summary.');
  }

  // ---------------- SLIDE 8: DELIVERY & SUPPORT SLA ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Implementation Delivery, Support SLA Desk & Pop-Card UX',
      category: '7 · Delivery & Support',
      slideNum: 8,
      accent: COLORS.violet,
    });

    s.addImage({
      data: diagrams.delivery.dataUri,
      x: 0.45, y: 1.15, w: 12.43, h: 5.75,
      sizing: { type: 'contain', w: 12.43, h: 5.75 },
    });
    s.addNotes('Projects seed 5 weighted milestones (30/20/25/15/10%). Support tickets enforce response/resolution SLAs and track CSAT.');
  }

  // ---------------- SLIDE 9: PRODUCTIVITY HUB & DASHBOARD POP CARD ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Productivity Hub, Universal Timeline & Dashboard Pop-Card Flow',
      category: '8 · Execution & UX',
      slideNum: 9,
      accent: COLORS.teal,
    });

    if (dashboardScreenshot) {
      s.addShape(pptx.ShapeType.roundRect, {
        x: 0.45, y: 1.25, w: 6.4, h: 3.9, rectRadius: 0.08,
        fill: { color: COLORS.white }, line: { color: COLORS.slate200, width: 1 },
      });
      s.addImage({
        data: dashboardScreenshot,
        x: 0.55, y: 1.35, w: 6.2, h: 3.7,
        sizing: { type: 'contain', w: 6.2, h: 3.7 },
      });
    }

    addCard(s, pptx, {
      x: 7.05, y: 1.25, w: 5.83, h: 2.45,
      title: 'Dashboard Pop-Card-First → Route UX',
      accent: COLORS.teal,
      fill: COLORS.tealSoft,
      bodyLines: [
        '1. Click Activity Heatmap card, day cell, or "Activities due" row on Dashboard.',
        '2. Opens Preview Pop Card Modal first (fetches GET /activities/:id or /tasks/:id) to inspect outcome, participants, priority & notes without leaving Dashboard.',
        '3. Optional CTA routes directly to /activities?id=... or /tasks?id=... with full detail drawer open.',
      ],
    });

    addCard(s, pptx, {
      x: 7.05, y: 3.85, w: 5.83, h: 1.3,
      title: 'Universal Record Timeline (GET /records/:entity/:id/timeline)',
      accent: COLORS.indigo,
      bodyLines: [
        'Merges 9 chronological streams: activities, tasks, lead ownership history, quotations, invoices, payments, project milestones, ticket comments & audit_log.',
      ],
    });

    addCard(s, pptx, {
      x: 0.45, y: 5.32, w: 6.05, h: 1.5,
      title: 'Activity Logging Side Effects',
      accent: COLORS.emerald,
      bodyLines: [
        '• 10 types (call, meeting, email, whatsapp, demo, site_visit, follow_up, note, document_shared, system_event) with visibility scopes.',
        '• Auto-promotes lead status (new/assigned → contacted) & creates optional follow-up task.',
      ],
    });

    addCard(s, pptx, {
      x: 6.83, y: 5.32, w: 6.05, h: 1.5,
      title: 'Task Engine Capabilities',
      accent: COLORS.violet,
      bodyLines: [
        '• Statuses: open → in_progress → waiting / blocked → completed / cancelled.',
        '• Supports checklists, dependencies, recurrence rules, templates, multi-assignees & AI meeting-notes-to-tasks extraction.',
      ],
    });
    s.addNotes('Highlights the Dashboard preview-first pop-card interaction and Universal Timeline backbone.');
  }

  // ---------------- SLIDE 10: FLO AI & GOOGLE SHEETS DIAGRAM ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'flo AI Intelligence Loop & Google Sheets Two-Way Sync',
      category: '9 · AI & Integrations',
      slideNum: 10,
      accent: COLORS.teal,
    });

    s.addImage({
      data: diagrams.aiSync.dataUri,
      x: 0.45, y: 1.15, w: 12.43, h: 5.75,
      sizing: { type: 'contain', w: 12.43, h: 5.75 },
    });
    s.addNotes('Dual Groq/Gemini AI gateway with prompt injection boundaries + quota tracking, paired with conflict-safe Google Sheets two-way synchronization.');
  }

  // ---------------- SLIDE 11: AI CONTROL MATRIX & SHEETS POLICIES ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'AI Control Matrix, 10 Specialist Agents & Sync Policies',
      category: '10 · AI & Sync Governance',
      slideNum: 11,
      accent: COLORS.indigo,
    });

    const agentRows = [
      [
        { text: 'Agent', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
        { text: 'Pillar', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
        { text: 'Allowed Queued Actions (Approval-Gated)', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
      ],
      ['lead', 'Lead Intelligence', 'assign_lead, create_task, draft_followup'],
      ['sales', 'Sales Copilot', 'draft_followup, create_task'],
      ['task', 'Task Management', 'create_task, draft_followup'],
      ['customer', 'Customer 360', 'create_task, draft_followup'],
      ['marketing', 'Marketing Assistant', 'create_campaign_draft, create_task'],
      ['project', 'Project Delivery', 'create_task'],
      ['support', 'Customer Support', 'escalate_ticket, draft_followup, create_task'],
      ['finance', 'Finance & Collections', 'flag_collection_followup, draft_followup, create_task'],
      ['renewal', 'Retention & Renewals', 'create_renewal_reminder, draft_followup, create_task'],
      ['management', 'Forecasting & BI', 'create_task'],
    ];
    s.addTable(agentRows, {
      x: 0.45, y: 1.25, w: 7.15, h: 4.2,
      fontSize: 9.5, border: { pt: 0.5, color: COLORS.slate200 },
      colW: [1.2, 2.15, 3.8],
      fill: { color: COLORS.white },
    });

    addCard(s, pptx, {
      x: 7.82, y: 1.25, w: 5.06, h: 2.0,
      title: 'flo AI Safety Guardrails',
      accent: COLORS.rose,
      fill: COLORS.roseSoft,
      bodyLines: [
        '• Zero delete tools (never deletes accounts/invoices/leads).',
        '• Never alters monetary totals silently.',
        '• Strict tenant_id & RBAC isolation + CRM_DATA boundaries.',
        '• Execution requires ai:approve + target module permission.',
      ],
    });

    addCard(s, pptx, {
      x: 7.82, y: 3.4, w: 5.06, h: 2.05,
      title: 'Google Sheets Sync Policies',
      accent: COLORS.blue,
      fill: COLORS.blueSoft,
      bodyLines: [
        '• Approvals: always_require, updates_and_sensitive, sensitive_only, auto_low_risk.',
        '• Conflicts: flo360_wins, sheets_wins, field_level, manual.',
        '• Global safeguard: allow_auto_deletions = false.',
        '• Supports full job retry & rollback (/sync/jobs/:id/rollback).',
      ],
    });

    addCard(s, pptx, {
      x: 0.45, y: 5.6, w: 12.43, h: 1.25,
      title: 'Customer Portal Preview & Append-Only Audit Backbone',
      accent: COLORS.violet,
      bodyLines: [
        '• GET /portal/:accountId renders non-draft invoices, tickets, projects, contracts, active contacts & documents; POST /portal/:accountId/tickets opens AMC support tickets.',
        '• Every login, approval, AI action execution, sync job, and commercial state transition records an immutable entry in audit_log.',
      ],
    });
    s.addNotes('Detailed control matrix for the 10 flo AI specialist agents and Google Sheets governance rules.');
  }

  // ---------------- SLIDE 12: DOCUMENTATION & EXPORT DIRECTORY ----------------
  {
    const s = pptx.addSlide();
    addChrome(s, pptx, {
      title: 'Process Documentation & Exported Deliverables',
      category: '11 · Summary & Exports',
      slideNum: 12,
      accent: COLORS.slate900,
    });

    const docRows = [
      [
        { text: 'Artifact / Path', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
        { text: 'Format', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
        { text: 'Purpose & Contents', options: { bold: true, color: COLORS.white, fill: COLORS.slate900 } },
      ],
      ['docs/PROCESS_FLOWS.md', 'Markdown + Mermaid', 'Detailed process documentation covering all 11 functional areas'],
      ['docs/diagrams/01..06-*.svg', 'Vector SVG (6 files)', 'High-resolution architecture, lifecycle, O2C, AI & delivery graphics'],
      ['docs/Flo360_Process_Flows_Presentation.pptx', 'PowerPoint (.pptx)', '12-slide widescreen deck with embedded diagrams, tables & notes'],
      ['docs/Flo360_Process_Flows_Presentation.html', 'Interactive HTML5', 'Self-contained slide presenter with keyboard nav & Print-to-PDF'],
      ['docs/ARCHITECTURE.md · DATABASE.md · API.md', 'Technical Docs', 'System design, schema reference & complete REST API catalogue'],
    ];
    s.addTable(docRows, {
      x: 0.45, y: 1.35, w: 12.43, h: 3.1,
      fontSize: 10.5, border: { pt: 0.5, color: COLORS.slate200 },
      colW: [4.6, 2.0, 5.83],
      fill: { color: COLORS.white },
    });

    addCard(s, pptx, {
      x: 0.45, y: 4.75, w: 6.05, h: 2.05,
      title: 'How to Export or Present',
      accent: COLORS.teal,
      fill: COLORS.tealSoft,
      bodyLines: [
        '• PowerPoint / Keynote / Google Slides: Open Flo360_Process_Flows_Presentation.pptx',
        '• Browser Presenter & PDF: Open /presentation in the app or /exports/Flo360_Process_Flows_Presentation.html',
        '• Print to PDF: Click "Export PDF" inside the HTML deck for 16:9 slide pages.',
      ],
    });

    addCard(s, pptx, {
      x: 6.83, y: 4.75, w: 6.05, h: 2.05,
      title: 'Regenerate Anytime',
      accent: COLORS.indigo,
      bodyLines: [
        '• Script: node scripts/generate-presentation.mjs',
        '• Rasterizes all 6 SVG diagrams cleanly via @resvg/resvg-js and rebuilds both .pptx and .html exports into docs/ and public/exports/.',
      ],
    });
    s.addNotes('Index of all documentation and presentation export files generated from the Flo360 codebase.');
  }

  const docsPptxPath = path.join(DOCS_DIR, 'Flo360_Process_Flows_Presentation.pptx');
  const publicPptxPath = path.join(PUBLIC_EXPORTS_DIR, 'Flo360_Process_Flows_Presentation.pptx');

  await pptx.writeFile({ fileName: docsPptxPath });
  fs.copyFileSync(docsPptxPath, publicPptxPath);
  console.log('Generated PPTX:', docsPptxPath);
}

function buildInteractiveHtml() {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svgEmbed = (raw) => raw.replace(/<\?xml[^>]*\?>\s*/g, '');

  const slidesHtml = [
    // Slide 1: Cover
    `<section class="slide slide-cover active" data-title="Overview">
      <div class="cover-accent"></div>
      <div class="cover-inner">
        <span class="pill-dark">PROCESS ARCHITECTURE DECK</span>
        <h1>Flo360 (Peoplehub)<br/>Functional Process Flows</h1>
        <p class="lead">End-to-end operational blueprint covering multi-tenant RBAC, lead scoring &amp; allocation, deferred customer account materialization, GST order-to-cash, project milestones, SLA support, <strong>flo</strong> AI agents, and Google Sheets two-way sync.</p>
        <div class="kpi-grid">
          <div class="kpi-card"><div class="bar emerald"></div><div class="kpi-val">15 Domains</div><div class="kpi-sub">Unified CRM to Cash &amp; Support</div></div>
          <div class="kpi-card"><div class="bar indigo"></div><div class="kpi-val">11 Roles</div><div class="kpi-sub">Wildcard RBAC &amp; Plan Gates</div></div>
          <div class="kpi-card"><div class="bar teal"></div><div class="kpi-val">10 flo Agents</div><div class="kpi-sub">Approval-Gated AI Execution</div></div>
          <div class="kpi-card"><div class="bar blue"></div><div class="kpi-val">ACID Ledger</div><div class="kpi-sub">CGST/SGST/IGST &amp; Rollbacks</div></div>
        </div>
      </div>
    </section>`,

    // Slide 2: Master Lifecycle
    `<section class="slide" data-title="Master Customer Lifecycle">
      <div class="slide-head"><span class="tag">1 · MASTER PROCESS MAP</span><h2>End-to-End Customer &amp; Revenue Lifecycle</h2></div>
      <div class="diagram-wrap">${svgEmbed(diagrams.master.svgRaw)}</div>
    </section>`,

    // Slide 3: Deferred Customer Creation
    `<section class="slide" data-title="Deferred Customer Rule">
      <div class="slide-head"><span class="tag">2 · KEY INVARIANT</span><h2>Deferred Customer Account Materialization (<code>core/customerLifecycle.ts</code>)</h2></div>
      <div class="grid-3">
        <div class="card border-emerald">
          <h3>1. Lead Conversion</h3>
          <p><code>POST /leads/:id/convert</code></p>
          <ul>
            <li>Requires non-empty <code>product_interest</code> (400 if blank)</li>
            <li>Blocked if converted or disqualified (409)</li>
            <li>Creates Contact (<code>decision_maker = true</code>)</li>
            <li>Creates Opportunity (<code>qualification</code>, 20%)</li>
            <li><strong>Keeps <code>account_id = NULL</code></strong></li>
          </ul>
        </div>
        <div class="card border-rose bg-rose">
          <h3>2. Three Commercial Triggers</h3>
          <p><code>ensureCustomerAccountForDeal()</code></p>
          <ul>
            <li><strong>quotation_submitted</strong> (<code>POST /quotations/:id/send</code>)</li>
            <li><strong>quotation_approved</strong> (<code>/approve</code> or <code>/decide</code>)</li>
            <li><strong>deal_won</strong> (<code>PATCH /opportunities/:id/stage</code>)</li>
            <li>Manual <code>POST /accounts</code> requires a sent/approved quote or won deal</li>
          </ul>
        </div>
        <div class="card border-blue bg-blue">
          <h3>3. Transactional Back-Linking</h3>
          <p>Inside <code>withTransaction()</code></p>
          <ul>
            <li>Matches existing account by GSTIN / legal name or inserts active <code>accounts</code> row</li>
            <li>Atomically back-links <code>account_id</code> onto Quotation, Opportunity, Contact, Lead, Activities &amp; Tasks</li>
          </ul>
        </div>
      </div>
      <div class="grid-2 mt-16">
        <div class="card border-indigo">
          <h3>Why This Rule Protects Data Integrity</h3>
          <p>Prevents early-stage, unvalidated leads from polluting the Customer Master and ensures GSTIN, state code, and credit terms are established cleanly right before proforma or tax invoicing.</p>
        </div>
        <div class="card border-amber">
          <h3>Opportunity Stage Progression</h3>
          <p><code>qualification (20%)</code> → <code>discovery (35%)</code> → <code>proposal (55%)</code> → <code>negotiation (75%)</code> → <code>won (100%, locked 409)</code> or <code>lost (0%, mandatory lostReason)</code>.</p>
        </div>
      </div>
    </section>`,

    // Slide 4: Architecture
    `<section class="slide" data-title="Architecture & RBAC">
      <div class="slide-head"><span class="tag">3 · PLATFORM SECURITY</span><h2>Multi-Tenant Architecture, Auth &amp; Request Pipeline</h2></div>
      <div class="diagram-wrap">${svgEmbed(diagrams.arch.svgRaw)}</div>
    </section>`,

    // Slide 5: Lead Allocation
    `<section class="slide" data-title="Lead Allocation & Conversion">
      <div class="slide-head"><span class="tag">4 · LEAD MANAGEMENT</span><h2>Lead Intake, BANT Auto-Scoring &amp; 5-Method Allocation</h2></div>
      <div class="diagram-wrap">${svgEmbed(diagrams.leads.svgRaw)}</div>
    </section>`,

    // Slide 6: Pipeline & Quotation Governance
    `<section class="slide" data-title="Pipeline & Quotation Governance">
      <div class="slide-head"><span class="tag">5 · COMMERCIAL CONTROLS</span><h2>Quotation Builder, Approval Governance &amp; Downstream Locks</h2></div>
      <div class="grid-2">
        <div class="card border-indigo">
          <h3>Opportunity Stage &amp; Probability Matrix</h3>
          <table>
            <thead><tr><th>Stage</th><th>Prob.</th><th>Governance Behavior</th></tr></thead>
            <tbody>
              <tr><td><code>qualification</code></td><td>20%</td><td>Created by lead conversion</td></tr>
              <tr><td><code>discovery</code></td><td>35%</td><td>Calls/meetings + AI timeline signals</td></tr>
              <tr><td><code>proposal</code></td><td>55%</td><td>Quotations drafted from Products &amp; Price Lists</td></tr>
              <tr><td><code>negotiation</code></td><td>75%</td><td>Sent quotation activates Customer &amp; approval</td></tr>
              <tr><td><code>won</code></td><td>100%</td><td>Locked (409); triggers <code>deal_won</code> account</td></tr>
              <tr><td><code>lost</code></td><td>0%</td><td>Requires mandatory <code>lostReason</code></td></tr>
            </tbody>
          </table>
        </div>
        <div class="card border-rose">
          <h3>Quotation Approval &amp; Downstream Guardrails</h3>
          <ul>
            <li><strong>Draft:</strong> Server computes line totals, CGST/SGST/IGST &amp; round-off.</li>
            <li><strong>Send:</strong> Sets <code>sent</code>, materializes Customer account, queues approval for first <code>quotations:approve</code> user.</li>
            <li><strong>Approve:</strong> Locks direct edits; requesters use <code>/request-action</code> (<code>edit</code>, <code>reverse</code>, <code>delete</code>).</li>
            <li><strong>Downstream Guard:</strong> <code>assertQuotationDownstreamClear()</code> blocks mutation once linked to an active Sales Order or non-void Invoice.</li>
            <li><strong>Convert to Order:</strong> Requires <code>approved</code>; sets quote <code>accepted</code> and creates <code>confirmed</code> Sales Order.</li>
          </ul>
        </div>
      </div>
      <div class="grid-3 mt-16">
        <div class="card border-blue bg-blue"><h3>Sales Orders</h3><p>Spawns Draft Tax/Proforma Invoices and Implementation Projects directly from confirmed commercial terms.</p></div>
        <div class="card border-violet bg-violet"><h3>Contracts &amp; AMC</h3><p>Tracks start/end dates, renewal notice windows (<code>/contracts/renewals/upcoming</code>), and Renewal AI radar.</p></div>
        <div class="card border-amber bg-amber"><h3>Approvals Engine</h3><p>Enforces entity-level rights (<code>:approve</code>, <code>:reverse</code>, <code>:delete</code>) atomically inside transactions.</p></div>
      </div>
    </section>`,

    // Slide 7: Order to Cash
    `<section class="slide" data-title="Order-to-Cash & GST">
      <div class="slide-head"><span class="tag">6 · FINANCE &amp; GST</span><h2>Order-to-Cash, Server-Side GST Engine &amp; Collections</h2></div>
      <div class="diagram-wrap">${svgEmbed(diagrams.o2c.svgRaw)}</div>
    </section>`,

    // Slide 8: Delivery & Support SLA
    `<section class="slide" data-title="Delivery & Support SLA">
      <div class="slide-head"><span class="tag">7 · DELIVERY &amp; SUPPORT</span><h2>Implementation Milestones, Support SLA Desk &amp; Pop-Card Flow</h2></div>
      <div class="diagram-wrap">${svgEmbed(diagrams.delivery.svgRaw)}</div>
    </section>`,

    // Slide 9: Productivity & Dashboard Pop Card
    `<section class="slide" data-title="Productivity & Pop-Card UX">
      <div class="slide-head"><span class="tag">8 · EXECUTION &amp; UX</span><h2>Productivity Hub, Universal Timeline &amp; Dashboard Pop-Card Flow</h2></div>
      <div class="grid-2-asym">
        <div class="card border-teal">
          ${dashboardScreenshot ? `<img class="shot" src="${dashboardScreenshot}" alt="Flo360 Dashboard"/>` : '<p>Dashboard Preview</p>'}
        </div>
        <div class="stack">
          <div class="card border-teal bg-teal">
            <h3>Dashboard Pop-Card-First → Route UX</h3>
            <ul>
              <li>Click <strong>Activity Heatmap</strong> card, day cell, or <strong>Activities due</strong> item on Dashboard.</li>
              <li>Opens a <strong>Preview Pop Card Modal</strong> first (fetches <code>/activities/:id</code> or <code>/tasks/:id</code>) without leaving the Dashboard.</li>
              <li>Primary buttons route directly to <code>/activities?id=...</code> or <code>/tasks?id=...</code> with the full drawer expanded.</li>
            </ul>
          </div>
          <div class="card border-indigo">
            <h3>Universal Timeline (<code>/records/:entity/:id/timeline</code>)</h3>
            <p>Unifies activities, tasks, lead ownership history, quotations, invoices, payments, project milestones, ticket replies &amp; <code>audit_log</code> into one chronological stream.</p>
          </div>
        </div>
      </div>
    </section>`,

    // Slide 10: AI & Google Sheets Diagram
    `<section class="slide" data-title="flo AI & Google Sheets Sync">
      <div class="slide-head"><span class="tag">9 · AI &amp; INTEGRATIONS</span><h2>flo AI Intelligence Loop &amp; Google Sheets Two-Way Sync</h2></div>
      <div class="diagram-wrap">${svgEmbed(diagrams.aiSync.svgRaw)}</div>
    </section>`,

    // Slide 11: AI Matrix & Sync Governance
    `<section class="slide" data-title="AI Matrix & Sync Policies">
      <div class="slide-head"><span class="tag">10 · GOVERNANCE</span><h2>10 Specialist AI Agents, Control Matrix &amp; Sheets Sync Policies</h2></div>
      <div class="grid-2-asym-rev">
        <div class="card border-indigo">
          <h3>10 Specialist AI Agents (<code>backend/src/ai/agents.ts</code>)</h3>
          <table>
            <thead><tr><th>Agent</th><th>Pillar</th><th>Allowed Queued Actions</th></tr></thead>
            <tbody>
              <tr><td><code>lead</code></td><td>Lead Intelligence</td><td><code>assign_lead</code>, <code>create_task</code>, <code>draft_followup</code></td></tr>
              <tr><td><code>sales</code></td><td>Sales Copilot</td><td><code>draft_followup</code>, <code>create_task</code></td></tr>
              <tr><td><code>task</code></td><td>Task Management</td><td><code>create_task</code>, <code>draft_followup</code></td></tr>
              <tr><td><code>customer</code></td><td>Customer 360</td><td><code>create_task</code>, <code>draft_followup</code></td></tr>
              <tr><td><code>marketing</code></td><td>Marketing Assistant</td><td><code>create_campaign_draft</code>, <code>create_task</code></td></tr>
              <tr><td><code>project</code></td><td>Project Delivery</td><td><code>create_task</code></td></tr>
              <tr><td><code>support</code></td><td>Customer Support</td><td><code>escalate_ticket</code>, <code>draft_followup</code>, <code>create_task</code></td></tr>
              <tr><td><code>finance</code></td><td>Finance &amp; Collections</td><td><code>flag_collection_followup</code>, <code>draft_followup</code>, <code>create_task</code></td></tr>
              <tr><td><code>renewal</code></td><td>Retention &amp; Renewals</td><td><code>create_renewal_reminder</code>, <code>draft_followup</code>, <code>create_task</code></td></tr>
              <tr><td><code>management</code></td><td>Forecasting &amp; BI</td><td><code>create_task</code></td></tr>
            </tbody>
          </table>
        </div>
        <div class="stack">
          <div class="card border-rose bg-rose">
            <h3>flo AI Safety Guardrails</h3>
            <ul>
              <li>Zero delete tools across all agents</li>
              <li>Never silently modifies deal/invoice rupee totals</li>
              <li>RBAC-scoped context + <code>&lt;CRM_DATA_BEGIN&gt;</code> prompt isolation</li>
              <li>Requires <code>ai:approve</code> + target module write permission</li>
            </ul>
          </div>
          <div class="card border-blue bg-blue">
            <h3>Google Sheets Governance</h3>
            <ul>
              <li>Approval modes: <code>always_require</code>, <code>updates_and_sensitive</code>, <code>sensitive_only</code>, <code>auto_low_risk</code></li>
              <li>Conflicts: <code>flo360_wins</code>, <code>sheets_wins</code>, <code>field_level</code>, <code>manual</code></li>
              <li>Supports full batch retry &amp; <code>/sync/jobs/:id/rollback</code></li>
            </ul>
          </div>
        </div>
      </div>
    </section>`,

    // Slide 12: Summary & Export Directory
    `<section class="slide" data-title="Summary & Export Files">
      <div class="slide-head"><span class="tag">11 · SUMMARY &amp; EXPORTS</span><h2>Process Documentation &amp; Exported Presentation Artifacts</h2></div>
      <div class="card border-indigo">
        <table>
          <thead><tr><th>File Path</th><th>Format</th><th>Description</th></tr></thead>
          <tbody>
            <tr><td><code>docs/PROCESS_FLOWS.md</code></td><td>Markdown + Mermaid</td><td>Detailed functional process flows across all 11 operational areas</td></tr>
            <tr><td><code>docs/diagrams/01..06-*.svg</code></td><td>Vector SVG (6 graphics)</td><td>Architecture, customer lifecycle, lead engine, GST O2C, AI/sync &amp; SLA visuals</td></tr>
            <tr><td><code>docs/Flo360_Process_Flows_Presentation.pptx</code></td><td>PowerPoint (.pptx)</td><td>12-slide widescreen deck with high-DPI diagrams, tables &amp; speaker notes</td></tr>
            <tr><td><code>docs/Flo360_Process_Flows_Presentation.html</code></td><td>Interactive HTML5</td><td>Self-contained slide presenter with Print-to-PDF &amp; offline SVG support</td></tr>
            <tr><td><code>docs/ARCHITECTURE.md</code> · <code>DATABASE.md</code> · <code>API.md</code></td><td>Technical Docs</td><td>Architecture overview, database schema &amp; full API endpoint reference</td></tr>
          </tbody>
        </table>
      </div>
      <div class="grid-2 mt-16">
        <div class="card border-teal bg-teal">
          <h3>Export Options From This Deck</h3>
          <p>Use the top toolbar to <strong>Download .pptx</strong> for PowerPoint/Google Slides, or click <strong>Export PDF</strong> to print all 12 widescreen slides cleanly to PDF.</p>
        </div>
        <div class="card border-emerald">
          <h3>Regenerate Command</h3>
          <p>Run <code>node scripts/generate-presentation.mjs</code> anytime after editing <code>docs/diagrams/*.svg</code> to rebuild both <code>.pptx</code> and <code>.html</code> artifacts.</p>
        </div>
      </div>
    </section>`,
  ];

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>Flo360 (Peoplehub) — Process Flows Presentation</title>
<style>
  :root {
    --bg: #0b1120;
    --slide-bg: #f8fafc;
    --ink: #0f172a;
    --muted: #475569;
    --border: #e2e8f0;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg);
    color: var(--ink);
    min-height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 20px;
    background: #0f172a;
    border-bottom: 1px solid #1e293b;
    color: #f8fafc;
    position: sticky;
    top: 0;
    z-index: 50;
  }
  .toolbar-left { display: flex; align-items: center; gap: 12px; font-size: 13px; font-weight: 600; }
  .toolbar-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
  .btn {
    appearance: none; border: 1px solid #334155; background: #1e293b; color: #f8fafc;
    padding: 7px 12px; border-radius: 8px; font-size: 12px; font-weight: 600; cursor: pointer;
    text-decoration: none; display: inline-flex; align-items: center; gap: 6px;
  }
  .btn:hover { background: #334155; }
  .btn-primary { background: #0d9488; border-color: #0d9488; color: #ffffff; }
  .btn-primary:hover { background: #0f766e; }
  .btn-indigo { background: #4f46e5; border-color: #4f46e5; color: #ffffff; }
  .btn-indigo:hover { background: #4338ca; }
  .stage {
    flex: 1;
    display: grid;
    place-items: center;
    padding: 20px;
  }
  .deck {
    width: min(1240px, 100%);
    aspect-ratio: 16 / 9;
    position: relative;
  }
  .slide {
    display: none;
    width: 100%;
    height: 100%;
    background: var(--slide-bg);
    border-radius: 14px;
    padding: 28px 34px 24px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.45);
    overflow: hidden;
    flex-direction: column;
  }
  .slide.active { display: flex; }
  .slide-cover {
    background: #0f172a;
    color: #ffffff;
    position: relative;
    justify-content: center;
    padding: 48px 56px;
  }
  .cover-accent { position: absolute; left: 0; top: 0; bottom: 0; width: 12px; background: #0d9488; }
  .pill-dark {
    display: inline-block; background: #134e4a; color: #99f6e4; border: 1px solid #0d9488;
    font-size: 11px; font-weight: 700; padding: 5px 12px; border-radius: 999px; letter-spacing: 0.05em;
  }
  .slide-cover h1 { font-size: clamp(28px, 3.6vw, 48px); line-height: 1.12; margin: 18px 0 14px; }
  .slide-cover .lead { color: #cbd5e1; font-size: clamp(13px, 1.3vw, 17px); max-width: 900px; line-height: 1.5; margin: 0 0 28px; }
  .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; }
  .kpi-card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 16px; }
  .kpi-card .bar { height: 4px; width: 42px; border-radius: 99px; margin-bottom: 10px; }
  .bar.emerald { background: #10b981; } .bar.indigo { background: #6366f1; } .bar.teal { background: #14b8a6; } .bar.blue { background: #3b82f6; }
  .kpi-val { font-size: 20px; font-weight: 700; color: #ffffff; }
  .kpi-sub { font-size: 12px; color: #94a3b8; margin-top: 4px; }

  .slide-head { border-bottom: 1px solid var(--border); padding-bottom: 10px; margin-bottom: 14px; }
  .tag { display: inline-block; background: #0f172a; color: #ffffff; font-size: 10px; font-weight: 700; padding: 3px 9px; border-radius: 999px; letter-spacing: 0.04em; }
  .slide-head h2 { margin: 6px 0 0; font-size: clamp(18px, 2vw, 25px); color: #0f172a; }

  .diagram-wrap { flex: 1; display: flex; align-items: center; justify-content: center; min-height: 0; }
  .diagram-wrap svg { width: 100%; height: 100%; max-height: 100%; object-fit: contain; }

  .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .grid-2-asym { display: grid; grid-template-columns: 1.15fr 1fr; gap: 16px; flex: 1; min-height: 0; }
  .grid-2-asym-rev { display: grid; grid-template-columns: 1.35fr 1fr; gap: 16px; flex: 1; min-height: 0; }
  .stack { display: flex; flex-direction: column; gap: 14px; }
  .mt-16 { margin-top: 14px; }

  .card {
    background: #ffffff; border: 1px solid var(--border); border-left-width: 5px;
    border-radius: 10px; padding: 14px 16px; font-size: 12.5px; line-height: 1.45;
  }
  .card h3 { margin: 0 0 6px; font-size: 14px; color: #0f172a; }
  .card p { margin: 0 0 6px; color: var(--muted); }
  .card ul { margin: 0; padding-left: 18px; color: #334155; }
  .card li { margin-bottom: 4px; }
  .border-emerald { border-left-color: #059669; } .border-rose { border-left-color: #e11d48; }
  .border-blue { border-left-color: #2563eb; } .border-indigo { border-left-color: #4f46e5; }
  .border-amber { border-left-color: #d97706; } .border-violet { border-left-color: #7c3aed; }
  .border-teal { border-left-color: #0d9488; }
  .bg-rose { background: #fff1f2; } .bg-blue { background: #eff6ff; }
  .bg-teal { background: #f0fdfa; } .bg-violet { background: #f5f3ff; } .bg-amber { background: #fef3c7; }

  table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
  th, td { border: 1px solid var(--border); padding: 6px 8px; text-align: left; }
  th { background: #0f172a; color: #ffffff; font-weight: 600; }
  code { background: #e2e8f0; color: #0f172a; padding: 1px 5px; border-radius: 4px; font-size: 0.92em; }
  img.shot { width: 100%; height: 100%; max-height: 410px; object-fit: contain; border-radius: 6px; }

  .overview-overlay {
    display: none; position: fixed; inset: 0; background: rgba(15, 23, 42, 0.94); z-index: 100;
    padding: 28px; overflow: auto;
  }
  .overview-overlay.open { display: block; }
  .overview-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 14px; max-width: 1200px; margin: 18px auto 0; }
  .ov-item {
    background: #1e293b; border: 1px solid #334155; border-radius: 10px; padding: 14px; color: #f8fafc; cursor: pointer;
  }
  .ov-item:hover { border-color: #14b8a6; }
  .ov-num { font-size: 11px; color: #5eead4; font-weight: 700; }
  .ov-title { font-size: 14px; font-weight: 600; margin-top: 4px; }

  @media print {
    @page { size: 13.333in 7.5in landscape; margin: 0; }
    body { background: #ffffff; }
    .toolbar, .overview-overlay { display: none !important; }
    .stage { padding: 0; display: block; }
    .deck { width: 100%; aspect-ratio: auto; }
    .slide {
      display: flex !important;
      width: 13.333in;
      height: 7.5in;
      border-radius: 0;
      box-shadow: none;
      page-break-after: always;
      break-after: page;
    }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <div class="toolbar-left">
      <span>Flo360 Process Flows Deck</span>
      <span id="counter" style="color:#94a3b8;font-weight:500;">Slide 1 / 12</span>
    </div>
    <div class="toolbar-actions">
      <button class="btn" onclick="prevSlide()">← Prev</button>
      <button class="btn" onclick="nextSlide()">Next →</button>
      <button class="btn" onclick="toggleOverview()">Grid (G)</button>
      <button class="btn" onclick="toggleFull()">Fullscreen (F)</button>
      <button class="btn btn-indigo" onclick="window.print()">Export PDF</button>
      <a class="btn btn-primary" id="pptxLink" href="Flo360_Process_Flows_Presentation.pptx" download="Flo360_Process_Flows_Presentation.pptx">Download PowerPoint (.pptx)</a>
    </div>
  </div>

  <main class="stage">
    <div class="deck" id="deck">
      ${slidesHtml.join('\n      ')}
    </div>
  </main>

  <div class="overview-overlay" id="overview">
    <div style="max-width:1200px;margin:0 auto;display:flex;justify-content:space-between;align-items:center;color:#fff;">
      <strong style="font-size:16px;">All 12 Slides</strong>
      <button class="btn" onclick="toggleOverview()">Close (Esc)</button>
    </div>
    <div class="overview-grid" id="ovGrid"></div>
  </div>

<script>
  const slides = Array.from(document.querySelectorAll('.slide'));
  const counter = document.getElementById('counter');
  const overview = document.getElementById('overview');
  const ovGrid = document.getElementById('ovGrid');
  let idx = 0;

  function show(n) {
    idx = (n + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === idx));
    counter.textContent = 'Slide ' + (idx + 1) + ' / ' + slides.length + ' · ' + (slides[idx].dataset.title || '');
  }
  function nextSlide() { show(idx + 1); }
  function prevSlide() { show(idx - 1); }
  function toggleOverview() { overview.classList.toggle('open'); }
  function toggleFull() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  }

  slides.forEach((s, i) => {
    const item = document.createElement('div');
    item.className = 'ov-item';
    item.innerHTML = '<div class="ov-num">SLIDE ' + (i + 1) + '</div><div class="ov-title">' + (s.dataset.title || '') + '</div>';
    item.onclick = () => { show(i); toggleOverview(); };
    ovGrid.appendChild(item);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); nextSlide(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); prevSlide(); }
    else if (e.key.toLowerCase() === 'g') toggleOverview();
    else if (e.key.toLowerCase() === 'f') toggleFull();
    else if (e.key === 'Escape' && overview.classList.contains('open')) toggleOverview();
  });
  show(0);
</script>
</body>
</html>`;

  const docsHtmlPath = path.join(DOCS_DIR, 'Flo360_Process_Flows_Presentation.html');
  const publicHtmlPath = path.join(PUBLIC_EXPORTS_DIR, 'Flo360_Process_Flows_Presentation.html');
  fs.writeFileSync(docsHtmlPath, html, 'utf8');
  fs.writeFileSync(publicHtmlPath, html, 'utf8');
  console.log('Generated HTML:', docsHtmlPath);
}

await buildPptx();
buildInteractiveHtml();
