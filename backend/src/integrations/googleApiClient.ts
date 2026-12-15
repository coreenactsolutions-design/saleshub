import crypto from 'crypto';
import { config } from '../config';

export const GOOGLE_REQUIRED_SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
];

const SPREADSHEET_ID_RE = /^[a-zA-Z0-9_-]{8,140}$/;

export type GoogleErrorCategory =
  | 'auth'
  | 'quota'
  | 'validation'
  | 'conflict'
  | 'permission'
  | 'network'
  | 'schema'
  | 'unknown';

export class GoogleApiError extends Error {
  status: number;
  category: GoogleErrorCategory;
  code: string;
  retryable: boolean;

  constructor(
    message: string,
    opts: { status?: number; category?: GoogleErrorCategory; code?: string; retryable?: boolean } = {},
  ) {
    super(message);
    this.name = 'GoogleApiError';
    this.status = opts.status ?? 500;
    this.category = opts.category ?? 'unknown';
    this.code = opts.code ?? 'google_api_error';
    this.retryable = opts.retryable ?? false;
  }
}

/* --------------------- AES-256-GCM token encryption -------------------- */
function getEncryptionKey(): Buffer {
  const raw = process.env.GOOGLE_TOKEN_ENCRYPTION_KEY?.trim() || config.jwtSecret;
  return crypto.createHash('sha256').update(raw).digest();
}

export function encryptToken(plaintext: string): { ciphertext: string; iv: string; tag: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
  };
}

export function decryptToken(ciphertext: string, ivB64: string, tagB64: string): string | null {
  try {
    const iv = Buffer.from(ivB64, 'base64');
    const tag = Buffer.from(tagB64, 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(ciphertext, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function validateSpreadsheetId(id: string): string {
  const cleaned = (id ?? '').trim();
  if (!SPREADSHEET_ID_RE.test(cleaned)) {
    throw new GoogleApiError('Invalid Google Spreadsheet ID format.', {
      status: 400,
      category: 'validation',
      code: 'invalid_spreadsheet_id',
      retryable: false,
    });
  }
  return cleaned;
}

function escapeSheetRangeName(title: string): string {
  return `'${title.replace(/'/g, "''")}'`;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const ALLOWED_GOOGLE_HOSTS = new Set([
  'www.googleapis.com',
  'sheets.googleapis.com',
  'oauth2.googleapis.com',
]);

async function googleFetch<T = any>(
  url: string,
  accessToken: string,
  init: RequestInit = {},
  maxAttempts = 4,
): Promise<T> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !ALLOWED_GOOGLE_HOSTS.has(parsed.hostname)) {
    throw new GoogleApiError('Outbound host is not in the Google API allowlist.', {
      status: 400,
      category: 'validation',
      code: 'disallowed_host',
    });
  }

  let lastErr: GoogleApiError | null = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          ...(init.headers ?? {}),
        },
      });

      const text = await res.text();
      let payload: any = null;
      try {
        payload = text ? JSON.parse(text) : {};
      } catch {
        payload = { raw: text };
      }

      if (res.ok) return payload as T;

      const googleMsg =
        payload?.error?.message ??
        payload?.error_description ??
        `Google API request failed (HTTP ${res.status})`;

      if (res.status === 401) {
        throw new GoogleApiError(
          'Google authorization token expired or was revoked. Please reconnect your Google account.',
          { status: 401, category: 'auth', code: 'google_token_expired', retryable: false },
        );
      }
      if (res.status === 403) {
        const isQuota = /quota|rateLimitExceeded|userRateLimitExceeded/i.test(googleMsg);
        lastErr = new GoogleApiError(googleMsg, {
          status: 403,
          category: isQuota ? 'quota' : 'permission',
          code: isQuota ? 'google_quota_exceeded' : 'google_permission_denied',
          retryable: isQuota,
        });
        if (!isQuota) throw lastErr;
      } else if (res.status === 429 || res.status >= 500) {
        lastErr = new GoogleApiError(googleMsg, {
          status: res.status,
          category: res.status === 429 ? 'quota' : 'network',
          code: res.status === 429 ? 'google_rate_limited' : 'google_upstream_error',
          retryable: true,
        });
      } else {
        throw new GoogleApiError(googleMsg, {
          status: res.status,
          category: res.status === 404 ? 'schema' : 'validation',
          code: `google_http_${res.status}`,
          retryable: false,
        });
      }
    } catch (err: any) {
      if (err instanceof GoogleApiError) {
        if (!err.retryable || attempt === maxAttempts) throw err;
        lastErr = err;
      } else {
        lastErr = new GoogleApiError(err?.message ?? 'Network error communicating with Google APIs.', {
          status: 503,
          category: 'network',
          code: 'google_network_error',
          retryable: true,
        });
        if (attempt === maxAttempts) throw lastErr;
      }
    }

    // Exponential backoff with jitter (300ms, 700ms, 1500ms)
    const backoff = Math.min(4000, 250 * 2 ** (attempt - 1)) + Math.floor(Math.random() * 150);
    await sleep(backoff);
  }

  throw lastErr ?? new GoogleApiError('Google API request failed after retries.');
}

export interface GoogleUserInfo {
  email: string;
  name?: string;
  sub?: string;
  picture?: string;
  expiresInSec?: number;
  grantedScopes?: string[];
}

export async function verifyGoogleAccessToken(accessToken: string): Promise<GoogleUserInfo> {
  const userInfo = await googleFetch<{
    email?: string;
    name?: string;
    sub?: string;
    picture?: string;
  }>('https://www.googleapis.com/oauth2/v3/userinfo', accessToken, { method: 'GET' }, 2);

  let expiresInSec = 3500;
  let grantedScopes: string[] = [...GOOGLE_REQUIRED_SCOPES];
  try {
    const tokenInfo = await googleFetch<{ expires_in?: string; scope?: string; email?: string }>(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`,
      accessToken,
      { method: 'GET' },
      1,
    );
    if (tokenInfo.expires_in) {
      const n = Number(tokenInfo.expires_in);
      if (Number.isFinite(n) && n > 0) expiresInSec = n;
    }
    if (tokenInfo.scope) {
      grantedScopes = tokenInfo.scope.split(/\s+/).filter(Boolean);
    }
  } catch {
    // Non-fatal: userinfo already succeeded
  }

  if (!userInfo.email) {
    throw new GoogleApiError('Unable to verify Google account email from access token.', {
      status: 401,
      category: 'auth',
      code: 'google_userinfo_missing_email',
    });
  }

  return {
    email: userInfo.email,
    name: userInfo.name,
    sub: userInfo.sub,
    picture: userInfo.picture,
    expiresInSec,
    grantedScopes,
  };
}

export interface GoogleTokenExchangeResult {
  accessToken: string;
  refreshToken?: string;
  expiresInSec: number;
  scope?: string;
}

export async function exchangeGoogleAuthCode(opts: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri?: string;
}): Promise<GoogleTokenExchangeResult> {
  const body = new URLSearchParams({
    code: opts.code.trim(),
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    redirect_uri: opts.redirectUri?.trim() || 'postmessage',
    grant_type: 'authorization_code',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok || !payload.access_token) {
    throw new GoogleApiError(
      payload?.error_description || payload?.error || 'Failed to exchange Google authorization code for tokens.',
      { status: res.status === 400 || res.status === 401 ? 401 : 502, category: 'auth', code: 'google_code_exchange_failed' },
    );
  }
  return {
    accessToken: String(payload.access_token),
    refreshToken: payload.refresh_token ? String(payload.refresh_token) : undefined,
    expiresInSec: Math.max(300, Number(payload.expires_in ?? 3500)),
    scope: typeof payload.scope === 'string' ? payload.scope : undefined,
  };
}

export async function refreshGoogleAccessToken(opts: {
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ accessToken: string; refreshToken?: string; expiresInSec: number; scope?: string }> {
  const body = new URLSearchParams({
    refresh_token: opts.refreshToken,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    grant_type: 'refresh_token',
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  const payload: any = await res.json().catch(() => ({}));
  if (!res.ok || !payload.access_token) {
    const isRevoked = payload?.error === 'invalid_grant' || res.status === 400 || res.status === 401;
    throw new GoogleApiError(
      payload?.error_description || 'Google refresh token expired or was revoked. Please reconnect Google Sheets.',
      {
        status: isRevoked ? 401 : res.status,
        category: isRevoked ? 'auth' : 'network',
        code: isRevoked ? 'google_refresh_revoked' : 'google_refresh_failed',
        retryable: !isRevoked,
      },
    );
  }
  return {
    accessToken: String(payload.access_token),
    refreshToken: payload.refresh_token ? String(payload.refresh_token) : undefined,
    expiresInSec: Math.max(300, Number(payload.expires_in ?? 3500)),
    scope: typeof payload.scope === 'string' ? payload.scope : undefined,
  };
}

export interface DriveSpreadsheetItem {
  spreadsheet_id: string;
  title: string;
  url: string;
  owner_email: string | null;
  drive_modified_at: string | null;
}

export async function listDriveSpreadsheets(
  accessToken: string,
  searchQuery?: string,
  pageSize = 50,
): Promise<DriveSpreadsheetItem[]> {
  const qParts = [
    "mimeType='application/vnd.google-apps.spreadsheet'",
    'trashed=false',
  ];
  if (searchQuery && searchQuery.trim()) {
    const safe = searchQuery.trim().replace(/['\\]/g, '');
    qParts.push(`name contains '${safe}'`);
  }
  const params = new URLSearchParams({
    q: qParts.join(' and '),
    pageSize: String(Math.min(100, Math.max(5, pageSize))),
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime,webViewLink,owners(emailAddress))',
  });
  const data = await googleFetch<{ files?: any[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken,
  );
  return (data.files ?? []).map((f) => ({
    spreadsheet_id: f.id,
    title: f.name ?? 'Untitled Spreadsheet',
    url: f.webViewLink ?? `https://docs.google.com/spreadsheets/d/${f.id}/edit`,
    owner_email: f.owners?.[0]?.emailAddress ?? null,
    drive_modified_at: f.modifiedTime ?? null,
  }));
}

export interface SheetMetadataItem {
  sheet_id: number;
  title: string;
  row_count: number;
  column_count: number;
}

export async function getSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string,
): Promise<{ spreadsheet_id: string; title: string; url: string; worksheets: SheetMetadataItem[] }> {
  const safeId = validateSpreadsheetId(spreadsheetId);
  const params = new URLSearchParams({
    fields: 'spreadsheetId,spreadsheetUrl,properties.title,sheets(properties(sheetId,title,gridProperties(rowCount,columnCount)))',
  });
  const data = await googleFetch<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}?${params.toString()}`,
    accessToken,
  );
  return {
    spreadsheet_id: data.spreadsheetId ?? safeId,
    title: data.properties?.title ?? 'Untitled Spreadsheet',
    url: data.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${safeId}/edit`,
    worksheets: (data.sheets ?? []).map((s: any) => ({
      sheet_id: Number(s.properties?.sheetId ?? 0),
      title: String(s.properties?.title ?? 'Sheet1'),
      row_count: Number(s.properties?.gridProperties?.rowCount ?? 0),
      column_count: Number(s.properties?.gridProperties?.columnCount ?? 0),
    })),
  };
}

export interface SheetReadResult {
  headers: string[];
  rows: Array<{ rowNumber: number; values: Record<string, string>; raw: string[] }>;
  totalRows: number;
}

export async function readWorksheetRows(
  accessToken: string,
  spreadsheetId: string,
  worksheetTitle: string,
  maxRows = 500,
): Promise<SheetReadResult> {
  const safeId = validateSpreadsheetId(spreadsheetId);
  const endRow = Math.min(2000, Math.max(2, maxRows + 1));
  const range = encodeURIComponent(`${escapeSheetRangeName(worksheetTitle)}!A1:AZ${endRow}`);
  const data = await googleFetch<{ values?: string[][] }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${range}?valueRenderOption=FORMATTED_VALUE`,
    accessToken,
  );
  const rawValues = data.values ?? [];
  if (rawValues.length === 0) {
    return { headers: [], rows: [], totalRows: 0 };
  }
  const headers = rawValues[0].map((h, idx) => String(h ?? '').trim() || `Column_${idx + 1}`);
  const rows: SheetReadResult['rows'] = [];
  for (let i = 1; i < rawValues.length; i++) {
    const raw = rawValues[i] ?? [];
    const hasContent = raw.some((cell) => String(cell ?? '').trim() !== '');
    if (!hasContent) continue;
    const values: Record<string, string> = {};
    headers.forEach((h, colIdx) => {
      values[h] = String(raw[colIdx] ?? '').trim();
    });
    rows.push({ rowNumber: i + 1, values, raw: raw.map((c) => String(c ?? '')) });
  }
  return { headers, rows, totalRows: rows.length };
}

export async function createGoogleSpreadsheet(
  accessToken: string,
  title: string,
  firstSheetTitle = 'FLO360_Data',
): Promise<{ spreadsheet_id: string; title: string; url: string; sheet_id: number; worksheet_title: string }> {
  const data = await googleFetch<any>(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: { title },
        sheets: [{ properties: { title: firstSheetTitle } }],
      }),
    },
  );
  const firstSheet = data.sheets?.[0]?.properties;
  return {
    spreadsheet_id: data.spreadsheetId,
    title: data.properties?.title ?? title,
    url: data.spreadsheetUrl ?? `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheet_id: Number(firstSheet?.sheetId ?? 0),
    worksheet_title: String(firstSheet?.title ?? firstSheetTitle),
  };
}

export async function createGoogleWorksheet(
  accessToken: string,
  spreadsheetId: string,
  worksheetTitle: string,
): Promise<SheetMetadataItem> {
  const safeId = validateSpreadsheetId(spreadsheetId);
  const data = await googleFetch<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        requests: [{ addSheet: { properties: { title: worksheetTitle } } }],
      }),
    },
  );
  const props = data.replies?.[0]?.addSheet?.properties ?? {};
  return {
    sheet_id: Number(props.sheetId ?? 0),
    title: String(props.title ?? worksheetTitle),
    row_count: Number(props.gridProperties?.rowCount ?? 1000),
    column_count: Number(props.gridProperties?.columnCount ?? 26),
  };
}

export async function writeWorksheetRows(
  accessToken: string,
  spreadsheetId: string,
  worksheetTitle: string,
  headers: string[],
  rows: string[][],
  mode: 'replace' | 'append' = 'replace',
): Promise<{ updatedRows: number; updatedRange?: string }> {
  const safeId = validateSpreadsheetId(spreadsheetId);
  const sheetRange = escapeSheetRangeName(worksheetTitle);

  if (mode === 'replace') {
    const clearRange = encodeURIComponent(`${sheetRange}!A1:AZ5000`);
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${clearRange}:clear`,
      accessToken,
      { method: 'POST', body: JSON.stringify({}) },
    );

    const values = [headers, ...rows];
    const writeRange = encodeURIComponent(`${sheetRange}!A1`);
    const res = await googleFetch<any>(
      `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${writeRange}?valueInputOption=USER_ENTERED`,
      accessToken,
      {
        method: 'PUT',
        body: JSON.stringify({ majorDimension: 'ROWS', values }),
      },
    );
    return {
      updatedRows: Number(res.updatedRows ?? rows.length),
      updatedRange: res.updatedRange,
    };
  }

  const appendRange = encodeURIComponent(`${sheetRange}!A1`);
  const res = await googleFetch<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values/${appendRange}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ majorDimension: 'ROWS', values: rows }),
    },
  );
  return {
    updatedRows: Number(res.updates?.updatedRows ?? rows.length),
    updatedRange: res.updates?.updatedRange,
  };
}

export async function updateSheetRowValues(
  accessToken: string,
  spreadsheetId: string,
  worksheetTitle: string,
  rowUpdates: Array<{ rowNumber: number; values: string[] }>,
): Promise<number> {
  if (rowUpdates.length === 0) return 0;
  const safeId = validateSpreadsheetId(spreadsheetId);
  const sheetRange = escapeSheetRangeName(worksheetTitle);
  const dataPayload = rowUpdates.map((u) => ({
    range: `${sheetRange}!A${u.rowNumber}`,
    majorDimension: 'ROWS',
    values: [u.values],
  }));
  const res = await googleFetch<any>(
    `https://sheets.googleapis.com/v4/spreadsheets/${safeId}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataPayload,
      }),
    },
  );
  return Number(res.totalUpdatedRows ?? rowUpdates.length);
}
