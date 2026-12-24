import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config';

let transporter: Transporter | null = null;

function getTransporter(): Transporter | null {
  if (!config.smtp.host) return null;
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: config.smtp.host,
      port: config.smtp.port,
      secure: config.smtp.secure,
      auth:
        config.smtp.user && config.smtp.pass
          ? { user: config.smtp.user, pass: config.smtp.pass }
          : undefined,
    });
  }
  return transporter;
}

export function isSmtpConfigured(): boolean {
  return Boolean(config.smtp.host && config.smtp.user && config.smtp.pass);
}

export async function sendMail(opts: {
  to: string | string[];
  subject: string;
  text: string;
  html: string;
}): Promise<boolean> {
  const recipients = Array.isArray(opts.to)
    ? opts.to.map((s) => s.trim()).filter(Boolean)
    : [opts.to.trim()].filter(Boolean);

  if (!recipients.length) return false;

  const tx = getTransporter();
  if (!tx) {
    console.warn('[mailer] SMTP_HOST not configured — skipped email:', opts.subject, '->', recipients.join(', '));
    return false;
  }

  try {
    await tx.sendMail({
      from: config.smtp.from || config.smtp.user || 'no-reply@flo360.in',
      to: recipients.join(', '),
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });
    console.log('[mailer] sent:', opts.subject, '->', recipients.join(', '));
    return true;
  } catch (err: any) {
    console.error('[mailer] failed to send email:', err?.message ?? err);
    return false;
  }
}

export async function sendAdminApprovalRequestEmail(params: {
  admins: string[];
  fullName: string;
  email: string;
  companyName: string;
  requestedPlan?: string | null;
  teamSize?: string | null;
  phone?: string | null;
  notes?: string | null;
}): Promise<boolean> {
  const targets = new Set<string>(params.admins.filter(Boolean));
  if (config.smtp.adminNotifyEmail) {
    for (const addr of config.smtp.adminNotifyEmail.split(',')) {
      const clean = addr.trim();
      if (clean) targets.add(clean);
    }
  }
  const to = [...targets];
  if (!to.length) return false;

  const baseUrl = (config.appUrl || config.webOrigin || 'http://localhost:5173').replace(/\/+$/, '');
  const reviewUrl = `${baseUrl}/admin/registrations`;
  const planLabel = params.requestedPlan ? params.requestedPlan.toUpperCase() : 'GROWTH';

  return sendMail({
    to,
    subject: `[Flo360] Trial approval request: ${params.companyName} (${params.fullName})`,
    text: [
      'A new workspace trial / demo registration is awaiting your approval.',
      '',
      `Applicant : ${params.fullName}`,
      `Email     : ${params.email}`,
      `Company   : ${params.companyName}`,
      `Plan      : ${planLabel}`,
      params.teamSize ? `Team size : ${params.teamSize}` : null,
      params.phone ? `Phone     : ${params.phone}` : null,
      params.notes ? `Notes     : ${params.notes}` : null,
      '',
      `Review and approve here: ${reviewUrl}`,
    ]
      .filter(Boolean)
      .join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">New Trial Approval Request</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px;">
          A new user has applied for a Flo360 workspace trial and is waiting for Super Admin approval.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:20px;">
          <tr><td style="padding:6px 0;color:#64748b;width:120px;">Applicant</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(params.fullName)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Work Email</td><td style="padding:6px 0;">${escapeHtml(params.email)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Company</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(params.companyName)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Plan</td><td style="padding:6px 0;">${escapeHtml(planLabel)}</td></tr>
          ${params.teamSize ? `<tr><td style="padding:6px 0;color:#64748b;">Team Size</td><td style="padding:6px 0;">${escapeHtml(params.teamSize)}</td></tr>` : ''}
          ${params.phone ? `<tr><td style="padding:6px 0;color:#64748b;">Phone</td><td style="padding:6px 0;">${escapeHtml(params.phone)}</td></tr>` : ''}
          ${params.notes ? `<tr><td style="padding:6px 0;color:#64748b;">Notes</td><td style="padding:6px 0;">${escapeHtml(params.notes)}</td></tr>` : ''}
        </table>
        <a href="${reviewUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px;">
          Review &amp; Approve in Flo360
        </a>
      </div>
    `,
  });
}

export async function sendApprovalAcceptedEmail(params: {
  to: string;
  fullName: string;
  workspaceName: string;
  planName?: string | null;
}): Promise<boolean> {
  const baseUrl = (config.appUrl || config.webOrigin || 'http://localhost:5173').replace(/\/+$/, '');
  const loginUrl = `${baseUrl}/login`;
  const planText = params.planName ? ` (${params.planName} plan)` : '';

  return sendMail({
    to: params.to,
    subject: `Your Flo360 trial has been approved — ${params.workspaceName}`,
    text: [
      `Hi ${params.fullName},`,
      '',
      `Great news! Your Flo360 workspace "${params.workspaceName}"${planText} has been approved and is ready to use.`,
      '',
      `Sign in at: ${loginUrl}`,
      `Work email: ${params.to}`,
      '',
      'Use the password you created when applying for your trial.',
      '',
      '— The Flo360 Team',
    ].join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">Your Flo360 Trial is Approved</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px;">
          Hi ${escapeHtml(params.fullName)},<br/><br/>
          Your workspace <strong>${escapeHtml(params.workspaceName)}</strong>${escapeHtml(planText)} has been approved by our administrator and is now active.
        </p>
        <p style="margin:0 0 20px;color:#475569;font-size:14px;">
          Sign in with your email (<strong>${escapeHtml(params.to)}</strong>) and the password you chose during registration.
        </p>
        <a href="${loginUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px;">
          Sign in to Flo360
        </a>
      </div>
    `,
  });
}

export async function sendApprovalRejectedEmail(params: {
  to: string;
  fullName: string;
  companyName: string;
  reason?: string | null;
}): Promise<boolean> {
  return sendMail({
    to: params.to,
    subject: `Update on your Flo360 trial request — ${params.companyName}`,
    text: [
      `Hi ${params.fullName},`,
      '',
      `Thank you for your interest in Flo360 for ${params.companyName}.`,
      'Your trial request was declined by the administrator.',
      params.reason ? `Reason: ${params.reason}` : null,
      '',
      'Please reply to this email or contact support if you have any questions.',
    ]
      .filter(Boolean)
      .join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">Flo360 Trial Request Update</h2>
        <p style="margin:0 0 12px;color:#475569;font-size:14px;">
          Hi ${escapeHtml(params.fullName)}, thank you for applying for Flo360 for <strong>${escapeHtml(params.companyName)}</strong>.
        </p>
        <p style="margin:0 0 12px;color:#475569;font-size:14px;">
          Unfortunately, your request was declined at this time.
        </p>
        ${params.reason ? `<p style="margin:0 0 12px;color:#0f172a;font-size:14px;"><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>` : ''}
      </div>
    `,
  });
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export async function sendPlanChangeRequestEmail(params: {
  admins: string[];
  tenantName: string;
  tenantCode: string;
  requesterName: string;
  requesterEmail: string;
  currentPlan: string;
  requestedPlan: string;
  requestedSeats: number;
}): Promise<boolean> {
  const targets = new Set<string>(params.admins.filter(Boolean));
  if (config.smtp.adminNotifyEmail) {
    for (const addr of config.smtp.adminNotifyEmail.split(',')) {
      const clean = addr.trim();
      if (clean) targets.add(clean);
    }
  }
  const to = [...targets];
  if (!to.length) return false;

  const baseUrl = (config.appUrl || config.webOrigin || 'http://localhost:5173').replace(/\/+$/, '');
  const reviewUrl = `${baseUrl}/admin/tenants`;

  return sendMail({
    to,
    subject: `[Flo360] Plan change request: ${params.tenantName} (${params.currentPlan} → ${params.requestedPlan})`,
    text: [
      'A SaaS workspace has requested a subscription plan change awaiting Super Admin approval.',
      '',
      `Workspace     : ${params.tenantName} (${params.tenantCode})`,
      `Requested by  : ${params.requesterName} <${params.requesterEmail}>`,
      `Current plan  : ${params.currentPlan.toUpperCase()}`,
      `Requested plan: ${params.requestedPlan.toUpperCase()} (${params.requestedSeats} seats)`,
      '',
      `Review and approve here: ${reviewUrl}`,
    ].join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">Plan Change Approval Request</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px;">
          A workspace administrator has requested a plan change that requires your approval.
        </p>
        <table style="width:100%;border-collapse:collapse;font-size:14px;margin-bottom:20px;">
          <tr><td style="padding:6px 0;color:#64748b;width:130px;">Workspace</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(params.tenantName)} (${escapeHtml(params.tenantCode)})</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Requested By</td><td style="padding:6px 0;">${escapeHtml(params.requesterName)} (${escapeHtml(params.requesterEmail)})</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Current Plan</td><td style="padding:6px 0;">${escapeHtml(params.currentPlan.toUpperCase())}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Requested Plan</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(params.requestedPlan.toUpperCase())} (${params.requestedSeats} seats)</td></tr>
        </table>
        <a href="${reviewUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px;">
          Review in Tenants Admin
        </a>
      </div>
    `,
  });
}

export async function sendPlanChangeDecisionEmail(params: {
  to: string;
  fullName: string;
  tenantName: string;
  requestedPlan: string;
  approved: boolean;
  reason?: string | null;
}): Promise<boolean> {
  const baseUrl = (config.appUrl || config.webOrigin || 'http://localhost:5173').replace(/\/+$/, '');
  const settingsUrl = `${baseUrl}/admin/settings`;
  const planUpper = params.requestedPlan.toUpperCase();

  return sendMail({
    to: params.to,
    subject: params.approved
      ? `[Flo360] Plan change approved — ${params.tenantName} is now on ${planUpper}`
      : `[Flo360] Plan change request declined — ${params.tenantName}`,
    text: params.approved
      ? `Hi ${params.fullName},\n\nYour request to switch ${params.tenantName} to the ${planUpper} plan has been approved by Super Admin and is now active.\n\nView your workspace settings: ${settingsUrl}`
      : `Hi ${params.fullName},\n\nYour request to switch ${params.tenantName} to the ${planUpper} plan was declined.${params.reason ? `\nReason: ${params.reason}` : ''}`,
    html: params.approved
      ? `
        <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 8px;color:#0f172a;">Plan Change Approved</h2>
          <p style="margin:0 0 16px;color:#475569;font-size:14px;">
            Hi ${escapeHtml(params.fullName)},<br/><br/>
            Your request to move <strong>${escapeHtml(params.tenantName)}</strong> to the <strong>${escapeHtml(planUpper)}</strong> plan has been approved and is now active.
          </p>
          <a href="${settingsUrl}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;font-size:14px;">
            Open Workspace Settings
          </a>
        </div>
      `
      : `
        <div style="font-family:Inter,system-ui,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
          <h2 style="margin:0 0 8px;color:#0f172a;">Plan Change Declined</h2>
          <p style="margin:0 0 12px;color:#475569;font-size:14px;">
            Hi ${escapeHtml(params.fullName)}, your request to move <strong>${escapeHtml(params.tenantName)}</strong> to <strong>${escapeHtml(planUpper)}</strong> was declined.
          </p>
          ${params.reason ? `<p style="margin:0;color:#0f172a;font-size:14px;"><strong>Reason:</strong> ${escapeHtml(params.reason)}</p>` : ''}
        </div>
      `,
  });
}

export async function sendPasswordResetEmail(params: {
  to: string;
  fullName: string;
  code: string;
}): Promise<boolean> {
  return sendMail({
    to: params.to,
    subject: 'Flo360 password reset verification code',
    text: [
      `Hi ${params.fullName},`,
      '',
      `Use the following verification code to reset your Flo360 password (valid for 15 minutes):`,
      '',
      `  ${params.code}`,
      '',
      'If you did not request a password reset, you can safely ignore this email.',
    ].join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">Reset Your Flo360 Password</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px;">
          Hi ${escapeHtml(params.fullName)}, use this 6-digit verification code within 15 minutes to reset your password:
        </p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;text-align:center;font-size:24px;font-weight:700;letter-spacing:6px;color:#0f172a;margin-bottom:16px;">
          ${escapeHtml(params.code)}
        </div>
        <p style="margin:0;color:#64748b;font-size:12px;">
          If you did not request this reset, no further action is required.
        </p>
      </div>
    `,
  });
}

export async function sendMfaCodeEmail(params: {
  to: string;
  fullName: string;
  code: string;
}): Promise<boolean> {
  return sendMail({
    to: params.to,
    subject: 'Flo360 two-factor verification code',
    text: [
      `Hi ${params.fullName},`,
      '',
      'Use this 6-digit verification code to complete your Flo360 sign-in (valid for 10 minutes):',
      '',
      `  ${params.code}`,
      '',
      'If you did not try to sign in, please change your password immediately.',
    ].join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">Two-Factor Verification Code</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px;">
          Hi ${escapeHtml(params.fullName)}, enter this 6-digit code within 10 minutes to finish signing in to Flo360:
        </p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;text-align:center;font-size:24px;font-weight:700;letter-spacing:6px;color:#0f172a;margin-bottom:16px;">
          ${escapeHtml(params.code)}
        </div>
        <p style="margin:0;color:#64748b;font-size:12px;">
          If you did not attempt to sign in, update your password immediately.
        </p>
      </div>
    `,
  });
}


export async function sendEmailChangeCodeEmail(params: {
  to: string;
  fullName: string;
  code: string;
}): Promise<boolean> {
  return sendMail({
    to: params.to,
    subject: 'Flo360 email change verification code',
    text: [
      `Hi ${params.fullName},`,
      '',
      'Use this 6-digit code to confirm this address as your Flo360 sign-in email (valid for 10 minutes):',
      '',
      `  ${params.code}`,
      '',
      'If you did not ask to change your sign-in email, ignore this message — nothing changes until the code is entered.',
    ].join('\n'),
    html: `
      <div style="font-family:Inter,system-ui,sans-serif;max-width:520px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">
        <h2 style="margin:0 0 8px;color:#0f172a;">Confirm your new sign-in email</h2>
        <p style="margin:0 0 16px;color:#475569;font-size:14px;">
          Hi ${escapeHtml(params.fullName)}, enter this 6-digit code within 10 minutes to use this address to sign in to Flo360:
        </p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 18px;text-align:center;font-size:24px;font-weight:700;letter-spacing:6px;color:#0f172a;margin-bottom:16px;">
          ${escapeHtml(params.code)}
        </div>
        <p style="margin:0;color:#64748b;font-size:12px;">
          If you did not ask to change your sign-in email, you can ignore this message — nothing changes until the code is entered.
        </p>
      </div>
    `,
  });
}
