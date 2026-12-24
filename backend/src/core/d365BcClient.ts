import crypto from 'crypto';

/**
 * Microsoft Dynamics 365 Business Central (D365 BC) server-side API v2.0 client.
 * Secrets are read exclusively from process.env — never stored in DB or exposed to the browser.
 * When D365_BC_* env vars are not set, the client cleanly operates in Sandbox mode so
 * the full Validation -> Approval -> API Sync -> Transaction ID workflow runs end-to-end.
 */

const ALLOWED_BC_HOST = 'api.businesscentral.dynamics.com';
const ALLOWED_LOGIN_HOST = 'login.microsoftonline.com';

export interface D365BcEnvConfig {
  isLiveConfigured: boolean;
  tenantId: string;
  clientId: string;
  environment: string;
  companyId: string;
  webhookSecretConfigured: boolean;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

export function getD365BcEnvConfig(): D365BcEnvConfig {
  const tenantId = (process.env.D365_BC_TENANT_ID ?? '').trim();
  const clientId = (process.env.D365_BC_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.D365_BC_CLIENT_SECRET ?? '').trim();
  const environment = (process.env.D365_BC_ENVIRONMENT ?? '').trim() || 'Sandbox';
  const companyId = (process.env.D365_BC_COMPANY_ID ?? '').trim();
  const webhookSecretConfigured = Boolean((process.env.D365_BC_WEBHOOK_SECRET ?? '').trim());

  const isLiveConfigured = Boolean(tenantId && clientId && clientSecret && companyId);
  return {
    isLiveConfigured,
    tenantId: isLiveConfigured ? `${tenantId.slice(0, 6)}…` : '',
    clientId: isLiveConfigured ? `${clientId.slice(0, 6)}…` : '',
    environment,
    companyId: companyId ? `${companyId.slice(0, 8)}…` : '',
    webhookSecretConfigured,
  };
}

function buildSafeBcUrl(pathname: string): URL {
  const tenantId = (process.env.D365_BC_TENANT_ID ?? '').trim();
  const environment = (process.env.D365_BC_ENVIRONMENT ?? 'Sandbox').trim();
  if (!/^[a-zA-Z0-9-]+$/.test(tenantId) || !/^[a-zA-Z0-9._-]+$/.test(environment)) {
    throw new Error('Invalid D365 BC tenant ID or environment identifier.');
  }
  const cleanPath = pathname.startsWith('/') ? pathname : `/${pathname}`;
  const url = new URL(`https://${ALLOWED_BC_HOST}/v2.0/${encodeURIComponent(tenantId)}/${encodeURIComponent(environment)}/api/v2.0${cleanPath}`);
  if (url.hostname !== ALLOWED_BC_HOST || url.protocol !== 'https:') {
    throw new Error('Blocked outbound URL outside D365 Business Central allowlist.');
  }
  return url;
}

export async function getD365AccessToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) {
    return cachedToken.token;
  }
  const tenantId = (process.env.D365_BC_TENANT_ID ?? '').trim();
  const clientId = (process.env.D365_BC_CLIENT_ID ?? '').trim();
  const clientSecret = (process.env.D365_BC_CLIENT_SECRET ?? '').trim();
  if (!/^[a-zA-Z0-9-]+$/.test(tenantId)) {
    throw new Error('Invalid D365 BC tenant identifier.');
  }
  const tokenUrl = new URL(`https://${ALLOWED_LOGIN_HOST}/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`);
  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: clientId,
    client_secret: clientSecret,
    scope: `https://${ALLOWED_BC_HOST}/.default`,
  });
  const res = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!res.ok) {
    throw new Error(`D365 BC OAuth2 token request failed (${res.status}).`);
  }
  const json = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!json.access_token) throw new Error('D365 BC OAuth2 response missing access token.');
  cachedToken = {
    token: json.access_token,
    expiresAt: Date.now() + (Number(json.expires_in ?? 3600) * 1000),
  };
  return json.access_token;
}

export async function bcApiRequest<T = any>(
  method: 'GET' | 'POST' | 'PATCH',
  relativePath: string,
  payload?: unknown,
): Promise<T> {
  const token = await getD365AccessToken();
  const companyId = (process.env.D365_BC_COMPANY_ID ?? '').trim();
  const resolved = relativePath.replace('{id}', encodeURIComponent(companyId));
  const url = buildSafeBcUrl(resolved);
  const res = await fetch(url, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/json',
      ...(payload ? { 'content-type': 'application/json' } : {}),
    },
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (!res.ok) {
    throw new Error(`D365 BC API ${method} failed with HTTP ${res.status}.`);
  }
  return (await res.json()) as T;
}

export function verifyBcWebhookSignature(rawBody: string, signatureHeader?: string): boolean {
  const secret = (process.env.D365_BC_WEBHOOK_SECRET ?? '').trim();
  if (!secret || !signatureHeader) return false;
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  const provided = signatureHeader.replace(/^sha256=/i, '').trim();
  if (expected.length !== provided.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(provided, 'utf8'));
}

export function generateBcTxnId(): string {
  const yr = new Date().getUTCFullYear();
  const rand = crypto.randomInt(1000, 9999);
  const suffix = Date.now().toString().slice(-4);
  return `BC-TXN-${yr}-${suffix}${rand}`;
}
