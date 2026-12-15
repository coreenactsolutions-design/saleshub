import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { Request, Router } from 'express';
import { z } from 'zod';
import { asyncHandler, badRequest, forbidden, notFound } from '../core/http';
import { one, query } from '../db';
import { authenticate } from '../middleware/auth';
import { canAny } from '../core/permissions';
import { notify, recordAudit } from '../core/audit';
import { generateBase32Secret, hashBackupCode } from '../core/mfa';

const router = Router();
router.use(authenticate);

export interface UserPreferences {
  notifications: {
    channels: { in_app: boolean; email: boolean; whatsapp: boolean };
    digest_frequency: 'instant' | 'daily' | 'weekly';
    events: {
      task_assigned: string[];
      task_overdue: string[];
      lead_assigned: string[];
      deal_updates: string[];
      ticket_escalations: string[];
    };
  };
  appearance: {
    theme: 'light' | 'dark';
    sidebar_collapsed_default: boolean;
    dashboard_layout: 'comfortable' | 'compact';
    dashboard_widgets: {
      kpis: boolean;
      ai_recommendations: boolean;
      priority_tasks: boolean;
      commitments: boolean;
      role_pulse: boolean;
      top_leads_deals: boolean;
    };
  };
  locale: {
    language: string;
    date_format: string;
    time_format: '12h' | '24h';
    timezone: string;
    currency: 'INR' | 'USD' | 'EUR' | 'GBP' | 'AED' | 'SGD';
  };
  availability: {
    working_hours_start: string;
    working_hours_end: string;
    working_days: string[];
    ooo_enabled: boolean;
    ooo_start: string | null;
    ooo_end: string | null;
    ooo_message: string;
    delegate_user_id: string | null;
    default_calendar_view: 'day' | 'week' | 'month';
  };
}

const DEFAULT_PREFERENCES: UserPreferences = {
  notifications: {
    channels: { in_app: true, email: true, whatsapp: false },
    digest_frequency: 'daily',
    events: {
      task_assigned: ['in_app', 'email'],
      task_overdue: ['in_app', 'email'],
      lead_assigned: ['in_app', 'whatsapp'],
      deal_updates: ['in_app'],
      ticket_escalations: ['in_app', 'email'],
    },
  },
  appearance: {
    theme: 'light',
    sidebar_collapsed_default: false,
    dashboard_layout: 'comfortable',
    dashboard_widgets: {
      kpis: true,
      ai_recommendations: true,
      priority_tasks: true,
      commitments: true,
      role_pulse: true,
      top_leads_deals: true,
    },
  },
  locale: {
    language: 'en-IN',
    date_format: 'DD MMM YYYY',
    time_format: '12h',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
  },
  availability: {
    working_hours_start: '09:00',
    working_hours_end: '18:30',
    working_days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    ooo_enabled: false,
    ooo_start: null,
    ooo_end: null,
    ooo_message: '',
    delegate_user_id: null,
    default_calendar_view: 'week',
  },
};

function mergePreferences(raw: any): UserPreferences {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  return {
    notifications: {
      ...DEFAULT_PREFERENCES.notifications,
      ...(r.notifications ?? {}),
      channels: { ...DEFAULT_PREFERENCES.notifications.channels, ...(r.notifications?.channels ?? {}) },
      events: { ...DEFAULT_PREFERENCES.notifications.events, ...(r.notifications?.events ?? {}) },
    },
    appearance: {
      ...DEFAULT_PREFERENCES.appearance,
      ...(r.appearance ?? {}),
      dashboard_widgets: {
        ...DEFAULT_PREFERENCES.appearance.dashboard_widgets,
        ...(r.appearance?.dashboard_widgets ?? {}),
      },
    },
    locale: { ...DEFAULT_PREFERENCES.locale, ...(r.locale ?? {}) },
    availability: { ...DEFAULT_PREFERENCES.availability, ...(r.availability ?? {}) },
  };
}

function clientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const raw = Array.isArray(fwd) ? fwd[0] : fwd?.split(',')[0];
  return (raw ?? req.ip ?? '127.0.0.1').trim().slice(0, 64);
}

function maskEmail(email?: string | null): string | null {
  if (!email || !email.includes('@')) return null;
  const [local, domain] = email.split('@');
  const shown = local.slice(0, Math.min(2, local.length));
  return `${shown}${'*'.repeat(Math.max(2, local.length - shown.length))}@${domain}`;
}

function maskPhone(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\s+/g, '');
  if (digits.length < 4) return '****';
  return `${digits.slice(0, 3)}••••${digits.slice(-3)}`;
}

function isSafeAvatarUrl(value: string | null | undefined): boolean {
  if (value === null || value === undefined || value === '') return true;
  const trimmed = value.trim();
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed.length <= 1_500_000;
  }
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && trimmed.length <= 1024;
  } catch {
    return false;
  }
}

const APP_CATALOG = [
  {
    provider: 'microsoft_365',
    name: 'Microsoft 365',
    category: 'Identity & Productivity',
    description: 'Connect your Microsoft 365 account for SSO, directory sync, and Teams meeting links.',
    defaultScopes: ['User.Read', 'Calendars.ReadWrite'],
  },
  {
    provider: 'outlook_calendar',
    name: 'Microsoft Outlook Calendar',
    category: 'Calendar Sync',
    description: 'Two-way sync between FLO360 Tasks & Activities and your Outlook calendar.',
    defaultScopes: ['Calendars.ReadWrite', 'OnlineMeetings.ReadWrite'],
  },
  {
    provider: 'whatsapp_business',
    name: 'WhatsApp Business',
    category: 'Customer Messaging',
    description: 'Log outbound customer check-ins and receive instant lead allocation alerts on WhatsApp.',
    defaultScopes: ['messages.send', 'alerts.receive'],
  },
  {
    provider: 'google_workspace',
    name: 'Google Workspace',
    category: 'Mail & Calendar',
    description: 'Sync Gmail activity threads and Google Calendar events with CRM records.',
    defaultScopes: ['calendar.events', 'gmail.readonly'],
  },
];

/* ============================ GET FULL PROFILE ============================ */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const ctx = req.ctx;
    const canEditWorkInfo = canAny(ctx.permissions, ['users:write', 'tenants:write']);
    const canManageApiTokens = canAny(ctx.permissions, ['tenants:write', 'workflows:write', 'ai:admin']);

    const [userRow, workRow, directReports, sessionsCount, connectedApps, tenantRow, prodSettings, hrDirectory] = await Promise.all([
      one<{
        id: string; email: string; full_name: string; phone: string | null; mobile: string | null;
        address: string | null; date_of_birth: string | null; bio: string | null;
        avatar_initials: string | null; avatar_url: string | null;
        mfa_enabled: boolean; mfa_method: string; recovery_email: string | null; recovery_phone: string | null;
        password_changed_at: string | null; preferences: Record<string, unknown> | null;
        is_platform_admin: boolean; status: string; last_login_at: string | null; created_at: string;
      }>(
        `SELECT id, email, full_name, phone, mobile, address, date_of_birth::text AS date_of_birth, bio,
                avatar_initials, avatar_url, mfa_enabled, mfa_method,
                recovery_email, recovery_phone, password_changed_at, preferences,
                is_platform_admin, status, last_login_at, created_at
           FROM users WHERE id = $1`,
        [ctx.userId],
      ),
      one<{
        employee_code: string | null; department: string | null; title: string | null;
        joining_date: string | null; employment_status: string; reporting_manager_id: string | null;
        manager_name: string | null; manager_email: string | null; manager_title: string | null;
        manager_avatar_initials: string | null; manager_avatar_url: string | null;
        role_id: string; role_code: string; role_name: string; role_description: string | null;
      }>(
        `SELECT tu.employee_code, tu.department, tu.title, tu.joining_date::text AS joining_date,
                tu.employment_status, tu.reporting_manager_id,
                mgr.full_name AS manager_name, mgr.email AS manager_email,
                mgr_tu.title AS manager_title, mgr.avatar_initials AS manager_avatar_initials, mgr.avatar_url AS manager_avatar_url,
                r.id AS role_id, r.code AS role_code, r.name AS role_name, r.description AS role_description
           FROM tenant_users tu
           JOIN roles r ON r.id = tu.role_id
           LEFT JOIN users mgr ON mgr.id = tu.reporting_manager_id
           LEFT JOIN tenant_users mgr_tu ON mgr_tu.tenant_id = tu.tenant_id AND mgr_tu.user_id = mgr.id
          WHERE tu.tenant_id = $1 AND tu.user_id = $2`,
        [ctx.tenantId, ctx.userId],
      ),
      query<{
        id: string; full_name: string; email: string; title: string | null; department: string | null;
        avatar_initials: string | null; avatar_url: string | null;
      }>(
        `SELECT u.id, u.full_name, u.email, tu.title, tu.department, u.avatar_initials, u.avatar_url
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
          WHERE tu.tenant_id = $1 AND tu.reporting_manager_id = $2 AND tu.status <> 'disabled'
          ORDER BY u.full_name`,
        [ctx.tenantId, ctx.userId],
      ),
      one<{ c: number }>(
        `SELECT COUNT(*)::int AS c FROM user_sessions WHERE user_id = $1 AND is_revoked = false AND expires_at > now()`,
        [ctx.userId],
      ),
      query<{
        provider: string; account_hint: string | null; status: string; scopes: string[]; config: Record<string, unknown>; last_synced_at: string | null;
      }>(
        `SELECT provider, account_hint, status, scopes, config, last_synced_at
           FROM user_connected_apps WHERE tenant_id = $1 AND user_id = $2`,
        [ctx.tenantId, ctx.userId],
      ),
      one(
        `SELECT id, code, name, legal_name, mode, plan, gstin, city, state, logo_initials, brand_color, status
           FROM tenants WHERE id = $1`,
        [ctx.tenantId],
      ),
      one<{ outlook_sync_config: Record<string, unknown> | null }>(
        'SELECT outlook_sync_config FROM productivity_settings WHERE tenant_id = $1',
        [ctx.tenantId],
      ),
      canEditWorkInfo
        ? query<{ id: string; full_name: string; title: string | null; department: string | null }>(
            `SELECT u.id, u.full_name, tu.title, tu.department
               FROM tenant_users tu JOIN users u ON u.id = tu.user_id
              WHERE tu.tenant_id = $1 AND tu.status <> 'disabled' AND u.id <> $2
              ORDER BY u.full_name`,
            [ctx.tenantId, ctx.userId],
          )
        : Promise.resolve([]),
    ]);

    if (!userRow) throw notFound('User identity not found');

    const appByProvider = new Map(connectedApps.map((a) => [a.provider, a]));
    const integrations = APP_CATALOG.map((spec) => {
      const saved = appByProvider.get(spec.provider);
      const workspaceOutlook = spec.provider === 'outlook_calendar' ? prodSettings?.outlook_sync_config : null;
      return {
        ...spec,
        status: saved?.status ?? (workspaceOutlook?.enabled ? 'connected' : 'disconnected'),
        account_hint: saved?.account_hint ?? (workspaceOutlook?.enabled ? userRow.email : null),
        scopes: saved?.scopes?.length ? saved.scopes : spec.defaultScopes,
        config: saved?.config ?? (workspaceOutlook ?? {}),
        last_synced_at: saved?.last_synced_at ?? (workspaceOutlook?.last_synced_at as string | null) ?? null,
      };
    });

    res.json({
      data: {
        identity: {
          id: userRow.id,
          email: userRow.email,
          full_name: userRow.full_name,
          phone: userRow.phone,
          mobile: userRow.mobile,
          address: userRow.address,
          date_of_birth: userRow.date_of_birth,
          bio: userRow.bio,
          avatar_initials: userRow.avatar_initials,
          avatar_url: userRow.avatar_url,
          is_platform_admin: userRow.is_platform_admin,
          status: userRow.status,
          last_login_at: userRow.last_login_at,
          created_at: userRow.created_at,
        },
        work: {
          tenant_id: ctx.tenantId,
          employee_code: workRow?.employee_code ?? null,
          department: workRow?.department ?? (ctx.isPlatformAdmin ? 'Executive Leadership' : null),
          title: workRow?.title ?? ctx.roleName,
          joining_date: workRow?.joining_date ?? null,
          employment_status: workRow?.employment_status ?? 'active',
          role_id: workRow?.role_id ?? null,
          role_code: workRow?.role_code ?? ctx.roleCode,
          role_name: workRow?.role_name ?? ctx.roleName,
          role_description: workRow?.role_description ?? null,
          permissions: ctx.permissions,
          reporting_manager: workRow?.reporting_manager_id
            ? {
                id: workRow.reporting_manager_id,
                full_name: workRow.manager_name,
                email: workRow.manager_email,
                title: workRow.manager_title,
                avatar_initials: workRow.manager_avatar_initials,
                avatar_url: workRow.manager_avatar_url,
              }
            : null,
          direct_reports: directReports,
        },
        capabilities: {
          canEditWorkInfo,
          canManageApiTokens,
        },
        security: {
          mfa_enabled: Boolean(userRow.mfa_enabled),
          mfa_method: userRow.mfa_method || 'totp',
          recovery_email: userRow.recovery_email,
          recovery_phone: userRow.recovery_phone,
          recovery_email_masked: maskEmail(userRow.recovery_email),
          recovery_phone_masked: maskPhone(userRow.recovery_phone),
          password_changed_at: userRow.password_changed_at,
          active_sessions_count: sessionsCount?.c ?? 0,
        },
        preferences: mergePreferences(userRow.preferences),
        workspace: tenantRow,
        connected_apps: integrations,
        hr_directory: hrDirectory,
      },
    });
  }),
);

/* ============================ PERSONAL INFORMATION ============================ */
router.patch(
  '/personal',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      full_name: z.string().trim().min(2, 'Full name is required').max(120).optional(),
      phone: z.string().trim().max(32).nullable().optional(),
      mobile: z.string().trim().max(32).nullable().optional(),
      address: z.string().trim().max(400).nullable().optional(),
      date_of_birth: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format').nullable().optional(),
      bio: z.string().trim().max(500).nullable().optional(),
      avatar_url: z.string().nullable().optional(),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid profile data');
    const d = parsed.data;

    if (d.avatar_url !== undefined && !isSafeAvatarUrl(d.avatar_url)) {
      throw badRequest('Avatar must be a PNG/JPEG/WebP image under 1.5MB or a valid HTTPS image URL');
    }

    const existing = await one<{ full_name: string }>(
      'SELECT full_name FROM users WHERE id = $1',
      [req.ctx.userId],
    );
    if (!existing) throw notFound('User not found');

    const nextName = d.full_name ?? existing.full_name;
    const initials = nextName
      .split(' ')
      .filter(Boolean)
      .map((s) => s[0])
      .join('')
      .slice(0, 2)
      .toUpperCase();

    const updated = await one(
      `UPDATE users
          SET full_name = COALESCE($2, full_name),
              avatar_initials = $3,
              phone = CASE WHEN $4::boolean THEN $5 ELSE phone END,
              mobile = CASE WHEN $6::boolean THEN $7 ELSE mobile END,
              address = CASE WHEN $8::boolean THEN $9 ELSE address END,
              date_of_birth = CASE WHEN $10::boolean THEN $11::date ELSE date_of_birth END,
              bio = CASE WHEN $12::boolean THEN $13 ELSE bio END,
              avatar_url = CASE WHEN $14::boolean THEN $15 ELSE avatar_url END
        WHERE id = $1
        RETURNING id, email, full_name, phone, mobile, address, date_of_birth::text AS date_of_birth,
                  bio, avatar_initials, avatar_url`,
      [
        req.ctx.userId,
        d.full_name ?? null,
        initials || 'U',
        d.phone !== undefined,
        d.phone ? d.phone : null,
        d.mobile !== undefined,
        d.mobile ? d.mobile : null,
        d.address !== undefined,
        d.address ? d.address : null,
        d.date_of_birth !== undefined,
        d.date_of_birth ? d.date_of_birth : null,
        d.bio !== undefined,
        d.bio ? d.bio : null,
        d.avatar_url !== undefined,
        d.avatar_url ? d.avatar_url.trim() : null,
      ],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: nextName,
      entity: 'profile_personal',
      entityId: req.ctx.userId,
      action: 'update',
      summary: d.avatar_url !== undefined ? 'Updated personal profile & photo' : 'Updated personal profile details',
      changes: {
        fields: Object.keys(d).filter((k) => k !== 'avatar_url'),
        avatar_updated: d.avatar_url !== undefined,
      },
      ip: clientIp(req),
    });

    res.json({ data: updated });
  }),
);

/* ============================ WORK INFORMATION (HR / ADMIN GATED) ============================ */
router.patch(
  '/work',
  asyncHandler(async (req, res) => {
    if (!canAny(req.ctx.permissions, ['users:write', 'tenants:write'])) {
      throw forbidden('HR or Administrator permission is required to modify employee work information.');
    }

    const schema = z.object({
      employee_code: z.string().trim().max(40).nullable().optional(),
      department: z.string().trim().max(80).nullable().optional(),
      title: z.string().trim().max(100).nullable().optional(),
      reporting_manager_id: z.string().uuid().nullable().optional(),
      joining_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format').nullable().optional(),
      employment_status: z.enum(['active', 'probation', 'on_leave', 'notice', 'inactive']).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid work information');
    const d = parsed.data;

    if (d.reporting_manager_id) {
      if (d.reporting_manager_id === req.ctx.userId) {
        throw badRequest('You cannot set yourself as your own reporting manager');
      }
      const mgr = await one<{ id: string }>(
        'SELECT user_id AS id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2 AND status <> \'disabled\'',
        [req.ctx.tenantId, d.reporting_manager_id],
      );
      if (!mgr) throw badRequest('Selected reporting manager is not an active member of this workspace');
    }

    const membership = await one<{ id: string }>(
      'SELECT id FROM tenant_users WHERE tenant_id = $1 AND user_id = $2',
      [req.ctx.tenantId, req.ctx.userId],
    );
    if (!membership) {
      throw badRequest('Your account has platform-level access without a local employee record in this workspace.');
    }

    const updated = await one(
      `UPDATE tenant_users
          SET employee_code = CASE WHEN $3::boolean THEN $4 ELSE employee_code END,
              department = CASE WHEN $5::boolean THEN $6 ELSE department END,
              title = CASE WHEN $7::boolean THEN $8 ELSE title END,
              reporting_manager_id = CASE WHEN $9::boolean THEN $10::uuid ELSE reporting_manager_id END,
              joining_date = CASE WHEN $11::boolean THEN $12::date ELSE joining_date END,
              employment_status = COALESCE($13, employment_status)
        WHERE tenant_id = $1 AND user_id = $2
        RETURNING employee_code, department, title, reporting_manager_id, joining_date::text AS joining_date, employment_status`,
      [
        req.ctx.tenantId,
        req.ctx.userId,
        d.employee_code !== undefined,
        d.employee_code ? d.employee_code : null,
        d.department !== undefined,
        d.department ? d.department : null,
        d.title !== undefined,
        d.title ? d.title : null,
        d.reporting_manager_id !== undefined,
        d.reporting_manager_id ?? null,
        d.joining_date !== undefined,
        d.joining_date ? d.joining_date : null,
        d.employment_status ?? null,
      ],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_work',
      entityId: req.ctx.userId,
      action: 'update',
      summary: 'Updated work & organizational profile information',
      changes: d,
      ip: clientIp(req),
    });

    res.json({ data: updated });
  }),
);

/* ============================ PREFERENCES (NOTIFICATIONS / APPEARANCE / LOCALE / AVAILABILITY) ============================ */
router.patch(
  '/preferences',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      notifications: z
        .object({
          channels: z.object({ in_app: z.boolean(), email: z.boolean(), whatsapp: z.boolean() }).partial().optional(),
          digest_frequency: z.enum(['instant', 'daily', 'weekly']).optional(),
          events: z.record(z.string(), z.array(z.enum(['in_app', 'email', 'whatsapp']))).optional(),
        })
        .optional(),
      appearance: z
        .object({
          theme: z.enum(['light', 'dark']).optional(),
          sidebar_collapsed_default: z.boolean().optional(),
          dashboard_layout: z.enum(['comfortable', 'compact']).optional(),
          dashboard_widgets: z
            .object({
              kpis: z.boolean(),
              ai_recommendations: z.boolean(),
              priority_tasks: z.boolean(),
              commitments: z.boolean(),
              role_pulse: z.boolean(),
              top_leads_deals: z.boolean(),
            })
            .partial()
            .optional(),
        })
        .optional(),
      locale: z
        .object({
          language: z.string().trim().min(2).max(16).optional(),
          date_format: z.enum(['DD MMM YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD', 'MM/DD/YYYY']).optional(),
          time_format: z.enum(['12h', '24h']).optional(),
          timezone: z.string().trim().min(2).max(64).optional(),
          currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD']).optional(),
        })
        .optional(),
      availability: z
        .object({
          working_hours_start: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM').optional(),
          working_hours_end: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM').optional(),
          working_days: z.array(z.enum(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'])).min(1).optional(),
          ooo_enabled: z.boolean().optional(),
          ooo_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
          ooo_end: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
          ooo_message: z.string().trim().max(300).optional(),
          delegate_user_id: z.string().uuid().nullable().optional(),
          default_calendar_view: z.enum(['day', 'week', 'month']).optional(),
        })
        .optional(),
    });

    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid preference values');
    const patch = parsed.data;

    const currentRow = await one<{ preferences: Record<string, unknown> | null }>(
      'SELECT preferences FROM users WHERE id = $1',
      [req.ctx.userId],
    );
    const curr = mergePreferences(currentRow?.preferences);
    const nextAvailability = { ...curr.availability, ...(patch.availability ?? {}) };
    if (nextAvailability.ooo_start && nextAvailability.ooo_end && nextAvailability.ooo_end < nextAvailability.ooo_start) {
      throw badRequest('Out-of-office end date cannot be earlier than start date');
    }
    if (nextAvailability.delegate_user_id) {
      if (nextAvailability.delegate_user_id === req.ctx.userId) {
        throw badRequest('You cannot delegate approvals to yourself');
      }
      const delegateMember = await one<{ id: string }>(
        `SELECT tu.user_id AS id
           FROM tenant_users tu
           JOIN users u ON u.id = tu.user_id
          WHERE tu.tenant_id = $1 AND tu.user_id = $2 AND tu.status = 'active' AND u.status = 'active'`,
        [req.ctx.tenantId, nextAvailability.delegate_user_id],
      );
      if (!delegateMember) {
        throw badRequest('Selected approval delegate must be an active member of this workspace');
      }
    }

    const next: UserPreferences = {
      notifications: {
        ...curr.notifications,
        ...(patch.notifications ?? {}),
        channels: { ...curr.notifications.channels, ...(patch.notifications?.channels ?? {}) },
        events: { ...curr.notifications.events, ...(patch.notifications?.events ?? {}) },
      },
      appearance: {
        ...curr.appearance,
        ...(patch.appearance ?? {}),
        dashboard_widgets: {
          ...curr.appearance.dashboard_widgets,
          ...(patch.appearance?.dashboard_widgets ?? {}),
        },
      },
      locale: { ...curr.locale, ...(patch.locale ?? {}) },
      availability: nextAvailability,
    };

    await query('UPDATE users SET preferences = $2::jsonb WHERE id = $1', [req.ctx.userId, JSON.stringify(next)]);

    if (patch.availability) {
      await query(
        `UPDATE lead_allocation_weights
            SET working_hours_start = $3,
                working_hours_end = $4,
                is_available = $5,
                updated_at = now()
          WHERE tenant_id = $1 AND user_id = $2`,
        [
          req.ctx.tenantId,
          req.ctx.userId,
          next.availability.working_hours_start,
          next.availability.working_hours_end,
          !next.availability.ooo_enabled,
        ],
      ).catch(() => undefined);
    }

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_preferences',
      entityId: req.ctx.userId,
      action: 'update',
      summary: `Updated account preferences (${Object.keys(patch).join(', ')})`,
      changes: { sections: Object.keys(patch) },
      ip: clientIp(req),
    });

    res.json({ data: next });
  }),
);

/* ============================ SECURITY: MFA & RECOVERY ============================ */
router.post(
  '/security/mfa',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      action: z.enum(['enable', 'update', 'disable']),
      method: z.enum(['totp', 'email', 'authenticator']).optional(),
      currentPassword: z.string().min(1, 'Current password verification is required'),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid MFA request');
    const d = parsed.data;

    const user = await one<{ password_hash: string; email: string; mfa_enabled: boolean; mfa_method: string | null }>(
      'SELECT password_hash, email, COALESCE(mfa_enabled, false) AS mfa_enabled, mfa_method FROM users WHERE id = $1',
      [req.ctx.userId],
    );
    if (!user || !(await bcrypt.compare(d.currentPassword, user.password_hash))) {
      throw badRequest('Current password is incorrect');
    }

    const currentMethod =
      user.mfa_method === 'email' || user.mfa_method === 'authenticator' || user.mfa_method === 'totp'
        ? user.mfa_method
        : 'totp';
    const targetMethod = d.method ?? currentMethod;

    if (d.action === 'disable') {
      await query(
        `UPDATE users
            SET mfa_enabled = false,
                mfa_secret = NULL,
                mfa_backup_codes_hash = '[]'::jsonb
          WHERE id = $1`,
        [req.ctx.userId],
      );
      await query(
        'UPDATE mfa_email_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
        [req.ctx.userId],
      ).catch(() => undefined);
      await recordAudit({
        tenantId: req.ctx.tenantId,
        userId: req.ctx.userId,
        userName: req.ctx.userName,
        entity: 'profile_security',
        entityId: req.ctx.userId,
        action: 'mfa_disabled',
        summary: 'Disabled Multi-Factor Authentication (MFA)',
        ip: clientIp(req),
      });
      return res.json({ data: { mfa_enabled: false, mfa_method: currentMethod } });
    }

    const wasEnabled = Boolean(user.mfa_enabled);
    const secret = generateBase32Secret(20);
    const backupCodes = Array.from({ length: 6 }, () =>
      `${crypto.randomBytes(2).toString('hex').toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    );
    const backupHashes = backupCodes.map((c) => hashBackupCode(c));
    const otpauthUri =
      targetMethod === 'email'
        ? null
        : `otpauth://totp/FLO360:${encodeURIComponent(user.email)}?secret=${secret}&issuer=FLO360`;

    await query(
      `UPDATE users
          SET mfa_enabled = true,
              mfa_method = $2,
              mfa_secret = $3,
              mfa_backup_codes_hash = $4::jsonb
        WHERE id = $1`,
      [req.ctx.userId, targetMethod, secret, JSON.stringify(backupHashes)],
    );
    await query(
      'UPDATE mfa_email_codes SET used_at = now() WHERE user_id = $1 AND used_at IS NULL',
      [req.ctx.userId],
    ).catch(() => undefined);

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_security',
      entityId: req.ctx.userId,
      action: wasEnabled ? 'mfa_updated' : 'mfa_enabled',
      summary: `${wasEnabled ? 'Updated' : 'Enabled'} Multi-Factor Authentication via ${targetMethod.toUpperCase()}`,
      ip: clientIp(req),
    });

    res.json({
      data: {
        mfa_enabled: true,
        mfa_method: targetMethod,
        delivery_email: targetMethod === 'email' ? user.email : null,
        setup_secret: targetMethod === 'email' ? null : secret,
        otpauth_uri: otpauthUri,
        backup_codes: backupCodes,
      },
    });
  }),
);

router.patch(
  '/security/recovery',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      currentPassword: z.string().min(1, 'Current password verification is required'),
      recovery_email: z.string().trim().email('Enter a valid recovery email').nullable().optional(),
      recovery_phone: z.string().trim().max(32).nullable().optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid recovery options');
    const d = parsed.data;

    const user = await one<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [req.ctx.userId],
    );
    if (!user || !(await bcrypt.compare(d.currentPassword, user.password_hash))) {
      throw badRequest('Current password is incorrect');
    }

    await query(
      `UPDATE users
          SET recovery_email = CASE WHEN $2::boolean THEN $3 ELSE recovery_email END,
              recovery_phone = CASE WHEN $4::boolean THEN $5 ELSE recovery_phone END
        WHERE id = $1`,
      [
        req.ctx.userId,
        d.recovery_email !== undefined,
        d.recovery_email ?? null,
        d.recovery_phone !== undefined,
        d.recovery_phone ? d.recovery_phone : null,
      ],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_security',
      entityId: req.ctx.userId,
      action: 'recovery_updated',
      summary: 'Updated account recovery contact options',
      changes: {
        recovery_email_set: Boolean(d.recovery_email),
        recovery_phone_set: Boolean(d.recovery_phone),
      },
      ip: clientIp(req),
    });

    res.json({
      data: {
        recovery_email_masked: maskEmail(d.recovery_email ?? null),
        recovery_phone_masked: maskPhone(d.recovery_phone ?? null),
      },
    });
  }),
);

/* ============================ DEVICES & SESSIONS ============================ */
router.get(
  '/sessions',
  asyncHandler(async (req, res) => {
    const rows = await query<{
      id: string; tenant_id: string | null; tenant_name: string | null;
      device_name: string; browser: string | null; os: string | null;
      ip_address: string | null; is_revoked: boolean; revoked_at: string | null;
      last_seen_at: string; expires_at: string; created_at: string;
    }>(
      `SELECT s.id, s.tenant_id, t.name AS tenant_name,
              s.device_name, s.browser, s.os, s.ip_address,
              s.is_revoked, s.revoked_at, s.last_seen_at, s.expires_at, s.created_at
         FROM user_sessions s
         LEFT JOIN tenants t ON t.id = s.tenant_id
        WHERE s.user_id = $1
        ORDER BY s.is_revoked ASC, s.last_seen_at DESC
        LIMIT 30`,
      [req.ctx.userId],
    );
    res.json({
      data: rows.map((r) => ({
        ...r,
        is_current: r.id === req.ctx.sessionId,
      })),
    });
  }),
);

router.delete(
  '/sessions/:id',
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    if (id === req.ctx.sessionId) {
      throw badRequest('Use Sign Out to end your current session.');
    }
    const updated = await one<{ id: string; device_name: string }>(
      `UPDATE user_sessions
          SET is_revoked = true, revoked_at = now()
        WHERE id = $1 AND user_id = $2 AND is_revoked = false
        RETURNING id, device_name`,
      [id, req.ctx.userId],
    );
    if (!updated) throw notFound('Active session not found');

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_sessions',
      entityId: updated.id,
      action: 'revoke_session',
      summary: `Revoked active session (${updated.device_name})`,
      ip: clientIp(req),
    });

    res.json({ data: { ok: true, id: updated.id } });
  }),
);

router.post(
  '/sessions/revoke-others',
  asyncHandler(async (req, res) => {
    let rows: { id: string }[];
    if (req.ctx.sessionId) {
      rows = await query<{ id: string }>(
        `UPDATE user_sessions
            SET is_revoked = true, revoked_at = now()
          WHERE user_id = $1 AND id <> $2 AND is_revoked = false
          RETURNING id`,
        [req.ctx.userId, req.ctx.sessionId],
      );
    } else {
      rows = await query<{ id: string }>(
        `UPDATE user_sessions
            SET is_revoked = true, revoked_at = now()
          WHERE user_id = $1 AND is_revoked = false
          RETURNING id`,
        [req.ctx.userId],
      );
    }

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_sessions',
      entityId: req.ctx.userId,
      action: 'revoke_other_sessions',
      summary: `Signed out from ${rows.length} other device session(s)`,
      ip: clientIp(req),
    });

    res.json({ data: { revokedCount: rows.length } });
  }),
);

/* ============================ LOGIN & ACTIVITY HISTORY ============================ */
router.get(
  '/activity',
  asyncHandler(async (req, res) => {
    const events = await query(
      `SELECT a.id, a.tenant_id, t.name AS tenant_name, a.entity, a.action, a.summary, a.ip, a.created_at
         FROM audit_log a
         LEFT JOIN tenants t ON t.id = a.tenant_id
        WHERE a.user_id = $1
        ORDER BY a.created_at DESC
        LIMIT 60`,
      [req.ctx.userId],
    );
    res.json({ data: events });
  }),
);

/* ============================ CONNECTED APPLICATIONS ============================ */
router.post(
  '/integrations/:provider',
  asyncHandler(async (req, res) => {
    const provider = req.params.provider;
    const spec = APP_CATALOG.find((a) => a.provider === provider);
    if (!spec) throw badRequest('Unsupported integration provider');

    const schema = z.object({
      action: z.enum(['connect', 'disconnect', 'sync']),
      account_hint: z.string().trim().max(120).nullable().optional(),
      config: z.record(z.string(), z.unknown()).optional(),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid integration action');
    const d = parsed.data;

    const nextStatus = d.action === 'disconnect' ? 'disconnected' : 'connected';
    const syncTime = d.action === 'sync' || d.action === 'connect' ? new Date().toISOString() : null;

    const row = await one(
      `INSERT INTO user_connected_apps (tenant_id, user_id, provider, account_hint, status, scopes, config, last_synced_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,now())
       ON CONFLICT (tenant_id, user_id, provider)
       DO UPDATE SET
         account_hint = COALESCE($4, user_connected_apps.account_hint),
         status = $5,
         config = CASE WHEN $7::jsonb = '{}'::jsonb THEN user_connected_apps.config ELSE $7::jsonb END,
         last_synced_at = COALESCE($8, user_connected_apps.last_synced_at),
         updated_at = now()
       RETURNING *`,
      [
        req.ctx.tenantId,
        req.ctx.userId,
        provider,
        d.account_hint ?? (d.action === 'disconnect' ? null : req.ctx.email),
        nextStatus,
        spec.defaultScopes,
        JSON.stringify(d.config ?? {}),
        syncTime,
      ],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_integrations',
      entityId: row?.id,
      action: d.action,
      summary: `${d.action === 'disconnect' ? 'Disconnected' : d.action === 'sync' ? 'Synced' : 'Connected'} ${spec.name}`,
      ip: clientIp(req),
    });

    res.json({ data: row });
  }),
);

/* ============================ PERSONAL API TOKENS (AUTHORIZED ROLES ONLY) ============================ */
router.get(
  '/api-tokens',
  asyncHandler(async (req, res) => {
    if (!canAny(req.ctx.permissions, ['tenants:write', 'workflows:write', 'ai:admin'])) {
      throw forbidden('Personal API token management is restricted to authorized roles.');
    }
    const rows = await query(
      `SELECT id, name, token_prefix, scopes, last_used_at, expires_at, revoked_at, created_at
         FROM user_api_tokens
        WHERE tenant_id = $1 AND user_id = $2
        ORDER BY created_at DESC`,
      [req.ctx.tenantId, req.ctx.userId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/api-tokens',
  asyncHandler(async (req, res) => {
    if (!canAny(req.ctx.permissions, ['tenants:write', 'workflows:write', 'ai:admin'])) {
      throw forbidden('Personal API token management is restricted to authorized roles.');
    }
    const schema = z.object({
      name: z.string().trim().min(2, 'Token label is required').max(80),
      scopes: z.array(z.string().trim().min(2).max(40)).min(1).max(10).default(['read:crm']),
      expires_in_days: z.coerce.number().int().min(7).max(365).optional().default(90),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid API token parameters');
    const d = parsed.data;

    const rawSecret = `flo_pat_${crypto.randomBytes(24).toString('hex')}`;
    const prefix = rawSecret.slice(0, 14);
    const hash = crypto.createHash('sha256').update(rawSecret).digest('hex');
    const expiresAt = new Date(Date.now() + d.expires_in_days * 86_400_000).toISOString();

    const created = await one<{
      id: string; name: string; token_prefix: string; scopes: string[]; expires_at: string; created_at: string;
    }>(
      `INSERT INTO user_api_tokens (tenant_id, user_id, name, token_prefix, token_hash, scopes, expires_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id, name, token_prefix, scopes, expires_at, created_at`,
      [req.ctx.tenantId, req.ctx.userId, d.name, prefix, hash, d.scopes, expiresAt],
    );

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_api_tokens',
      entityId: created?.id,
      action: 'create',
      summary: `Generated personal API token "${d.name}" (${prefix}...)`,
      ip: clientIp(req),
    });

    res.status(201).json({
      data: {
        ...created,
        plaintext_token: rawSecret,
      },
    });
  }),
);

router.delete(
  '/api-tokens/:id',
  asyncHandler(async (req, res) => {
    if (!canAny(req.ctx.permissions, ['tenants:write', 'workflows:write', 'ai:admin'])) {
      throw forbidden('Personal API token management is restricted to authorized roles.');
    }
    const revoked = await one<{ id: string; name: string }>(
      `UPDATE user_api_tokens
          SET revoked_at = now()
        WHERE id = $1 AND tenant_id = $2 AND user_id = $3 AND revoked_at IS NULL
        RETURNING id, name`,
      [req.params.id, req.ctx.tenantId, req.ctx.userId],
    );
    if (!revoked) throw notFound('Active API token not found');

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_api_tokens',
      entityId: revoked.id,
      action: 'revoke',
      summary: `Revoked personal API token "${revoked.name}"`,
      ip: clientIp(req),
    });

    res.json({ data: { ok: true, id: revoked.id } });
  }),
);

/* ============================ HELP & SUPPORT REQUESTS ============================ */
router.get(
  '/support',
  asyncHandler(async (req, res) => {
    const scopeWorkspace = req.query.scope === 'workspace';
    if (scopeWorkspace) {
      if (!canAny(req.ctx.permissions, ['users:write', 'tenants:write'])) {
        throw forbidden('Administrator permission is required to view all workspace support requests.');
      }
      const rows = await query(
        `SELECT sr.id, sr.user_id, u.full_name AS requester_name, u.email AS requester_email,
                sr.subject, sr.category, sr.priority, sr.description, sr.status, sr.created_at, sr.updated_at
           FROM user_support_requests sr
           JOIN users u ON u.id = sr.user_id
          WHERE sr.tenant_id = $1
          ORDER BY CASE WHEN sr.status IN ('open','in_review') THEN 0 ELSE 1 END, sr.created_at DESC
          LIMIT 50`,
        [req.ctx.tenantId],
      );
      return res.json({ data: rows });
    }

    const rows = await query(
      `SELECT id, subject, category, priority, description, status, created_at, updated_at
         FROM user_support_requests
        WHERE tenant_id = $1 AND user_id = $2
        ORDER BY created_at DESC
        LIMIT 25`,
      [req.ctx.tenantId, req.ctx.userId],
    );
    res.json({ data: rows });
  }),
);

router.post(
  '/support',
  asyncHandler(async (req, res) => {
    const schema = z.object({
      subject: z.string().trim().min(4, 'Subject is required').max(150),
      category: z.enum(['account', 'permissions', 'integrations', 'billing', 'bug', 'other']).default('account'),
      priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
      description: z.string().trim().min(10, 'Describe your question or issue (min 10 chars)').max(2000),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest(parsed.error.issues[0]?.message ?? 'Invalid support request');
    const d = parsed.data;

    const created = await one(
      `INSERT INTO user_support_requests (tenant_id, user_id, subject, category, priority, description, status)
       VALUES ($1,$2,$3,$4,$5,$6,'open')
       RETURNING *`,
      [req.ctx.tenantId, req.ctx.userId, d.subject, d.category, d.priority, d.description],
    );

    const admins = await query<{ user_id: string }>(
      `SELECT tu.user_id
         FROM tenant_users tu JOIN roles r ON r.id = tu.role_id
        WHERE tu.tenant_id = $1 AND tu.status = 'active' AND r.code IN ('platform_admin','tenant_admin')
        LIMIT 5`,
      [req.ctx.tenantId],
    );
    for (const adm of admins) {
      if (adm.user_id === req.ctx.userId) continue;
      await notify(
        req.ctx.tenantId,
        adm.user_id,
        `Support request from ${req.ctx.userName}`,
        `${d.subject} (${d.priority} · ${d.category})`,
        '/profile/support',
        d.priority === 'urgent' ? 'danger' : 'info',
      );
    }

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_support',
      entityId: created?.id,
      action: 'create',
      summary: `Submitted help & support request: ${d.subject}`,
      ip: clientIp(req),
    });

    res.status(201).json({ data: created });
  }),
);

router.patch(
  '/support/:id',
  asyncHandler(async (req, res) => {
    if (!canAny(req.ctx.permissions, ['users:write', 'tenants:write'])) {
      throw forbidden('Administrator permission is required to update support requests.');
    }
    const schema = z.object({
      status: z.enum(['open', 'in_review', 'resolved', 'closed']),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) throw badRequest('Valid support status is required');

    const updated = await one<{ id: string; user_id: string; subject: string; status: string }>(
      `UPDATE user_support_requests
          SET status = $3, updated_at = now()
        WHERE id = $1 AND tenant_id = $2
        RETURNING id, user_id, subject, status`,
      [req.params.id, req.ctx.tenantId, parsed.data.status],
    );
    if (!updated) throw notFound('Support request not found');

    if (updated.user_id !== req.ctx.userId) {
      await notify(
        req.ctx.tenantId,
        updated.user_id,
        `Support request updated: ${updated.subject}`,
        `Status changed to ${updated.status.replace('_', ' ')} by ${req.ctx.userName}`,
        '/profile/support',
        updated.status === 'resolved' ? 'success' : 'info',
      );
    }

    await recordAudit({
      tenantId: req.ctx.tenantId,
      userId: req.ctx.userId,
      userName: req.ctx.userName,
      entity: 'profile_support',
      entityId: updated.id,
      action: 'update',
      summary: `Marked support request "${updated.subject}" as ${updated.status}`,
      ip: clientIp(req),
    });

    res.json({ data: updated });
  }),
);

export default router;
