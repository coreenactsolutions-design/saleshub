import { api, qs } from './api';
import { getGoogleAccessToken, getGoogleAuthUser } from './googleAuth';

function withGoogleToken(extra?: Record<string, string>): Record<string, string> | undefined {
  const token = getGoogleAccessToken();
  const email = getGoogleAuthUser()?.email;
  if (!token && !extra) return undefined;
  return {
    ...(extra ?? {}),
    ...(token ? { 'X-Google-Access-Token': token } : {}),
    ...(token && email ? { 'X-Google-Account-Email': email } : {}),
  };
}

export const googleSheetsApi = {
  status: () => api<{ data: any }>('/integrations/google/status'),
  entities: () => api<{ data: any[] }>('/integrations/google/entities'),

  connect: (payload: {
    accessToken: string;
    google_email?: string;
    google_name?: string;
    avatar_url?: string;
    scopes?: string[];
    reassign_configurations?: boolean;
    replace_previous?: boolean;
  }) =>
    api<{ data: any }>('/integrations/google/connect', {
      method: 'POST',
      headers: { 'X-Google-Access-Token': payload.accessToken },
      body: {
        google_email: payload.google_email,
        google_name: payload.google_name,
        avatar_url: payload.avatar_url,
        scopes: payload.scopes,
        reassign_configurations: payload.reassign_configurations,
        replace_previous: payload.replace_previous,
      },
    }),

  exchangeCode: (payload: {
    code: string;
    redirect_uri?: string;
    reassign_configurations?: boolean;
    replace_previous?: boolean;
  }) =>
    api<{ data: any }>('/integrations/google/exchange-code', {
      method: 'POST',
      body: payload,
    }),

  configureSyncEmail: (payload: {
    google_email: string;
    google_name?: string;
    set_primary?: boolean;
    reassign_configurations?: boolean;
  }) =>
    api<{ data: any }>('/integrations/google/connections/configure', {
      method: 'POST',
      body: payload,
    }),

  setPrimaryConnection: (connectionId: string, reassignConfigurations = true) =>
    api<{ data: any }>(`/integrations/google/connections/${encodeURIComponent(connectionId)}/set-primary`, {
      method: 'POST',
      body: { reassign_configurations: reassignConfigurations },
    }),

  disconnect: (connectionId?: string) =>
    api<{ data: any }>('/integrations/google/disconnect', {
      method: 'POST',
      body: connectionId ? { connection_id: connectionId } : {},
    }),

  spreadsheets: (params: { q?: string; live?: boolean } = {}) =>
    api<{ data: any[]; live_count: number; live_error: string | null }>(
      `/integrations/google/spreadsheets${qs({ q: params.q, live: params.live === false ? 'false' : undefined })}`,
      { headers: withGoogleToken() },
    ),

  createSpreadsheet: (title: string, worksheetTitle?: string) =>
    api<{ data: any }>('/integrations/google/spreadsheets', {
      method: 'POST',
      headers: withGoogleToken(),
      body: { title, worksheet_title: worksheetTitle },
    }),

  worksheets: (spreadsheetId: string, previewWorksheet?: string) =>
    api<{ spreadsheet: any; data: any[]; preview: any; live_error: string | null }>(
      `/integrations/google/spreadsheets/${encodeURIComponent(spreadsheetId)}/worksheets${qs({ preview: previewWorksheet })}`,
      { headers: withGoogleToken() },
    ),

  createWorksheet: (spreadsheetId: string, title: string) =>
    api<{ data: any }>(`/integrations/google/spreadsheets/${encodeURIComponent(spreadsheetId)}/worksheets`, {
      method: 'POST',
      headers: withGoogleToken(),
      body: { title },
    }),

  configurations: () => api<{ data: any[] }>('/integrations/google/configurations'),
  createConfiguration: (body: any) =>
    api<{ data: any }>('/integrations/google/configurations', { method: 'POST', body }),
  updateConfiguration: (id: string, body: any) =>
    api<{ data: any }>(`/integrations/google/configurations/${id}`, { method: 'PATCH', body }),
  deleteConfiguration: (id: string) =>
    api<{ data: any }>(`/integrations/google/configurations/${id}`, { method: 'DELETE' }),

  getMappings: (configId: string) =>
    api<{ configuration: any; data: any[] }>(`/integrations/google/configurations/${configId}/mappings`),
  saveMappings: (configId: string, mappings: any[]) =>
    api<{ data: any[] }>(`/integrations/google/configurations/${configId}/mappings`, {
      method: 'PUT',
      body: { mappings },
    }),

  schedules: () => api<{ data: any[] }>('/integrations/google/schedules'),
  createSchedule: (body: any) =>
    api<{ data: any }>('/integrations/google/schedules', { method: 'POST', body }),
  updateSchedule: (id: string, body: any) =>
    api<{ data: any }>(`/integrations/google/schedules/${id}`, { method: 'PATCH', body }),
  deleteSchedule: (id: string) =>
    api<{ data: any }>(`/integrations/google/schedules/${id}`, { method: 'DELETE' }),

  importPreview: (body: any) =>
    api<{ data: any }>('/integrations/google/import/preview', {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),
  importExecute: (body: any) =>
    api<{ data: any }>('/integrations/google/import/execute', {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),

  exportPreview: (body: any) =>
    api<{ data: any }>('/integrations/google/export/preview', {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),
  exportExecute: (body: any) =>
    api<{ data: any }>('/integrations/google/export/execute', {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),

  syncPreview: (body: any) =>
    api<{ data: any }>('/integrations/google/sync/preview', {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),
  syncExecute: (body: any) =>
    api<{ data: any }>('/integrations/google/sync/execute', {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),

  history: (params: Record<string, unknown> = {}) =>
    api<{ data: any[]; meta: { page: number; pageSize: number; total: number } }>(
      `/integrations/google/sync/history${qs(params)}`,
    ),
  jobDetail: (id: string) => api<{ data: { job: any; records: any[]; logs: any[]; errors: any[] } }>(`/integrations/google/sync/jobs/${id}`),
  retryJob: (id: string) => api<{ data: any }>(`/integrations/google/sync/jobs/${id}/retry`, { method: 'POST' }),
  rollbackJob: (id: string) => api<{ data: any }>(`/integrations/google/sync/jobs/${id}/rollback`, { method: 'POST' }),

  conflicts: (params: Record<string, unknown> = {}) =>
    api<{ data: any[] }>(`/integrations/google/sync/conflicts${qs(params)}`),
  resolveConflict: (id: string, body: { resolution: string; custom_value?: string; notes?: string }) =>
    api<{ data: any }>(`/integrations/google/sync/conflicts/${id}/resolve`, {
      method: 'POST',
      headers: withGoogleToken(),
      body,
    }),

  approvals: (params: Record<string, unknown> = {}) =>
    api<{ data: any[] }>(`/integrations/google/approvals${qs(params)}`),
  approveRequest: (id: string, notes?: string) =>
    api<{ data: any }>(`/integrations/google/approvals/${id}/approve`, { method: 'POST', body: { notes } }),
  rejectRequest: (id: string, notes?: string) =>
    api<{ data: any }>(`/integrations/google/approvals/${id}/reject`, { method: 'POST', body: { notes } }),

  errors: (params: Record<string, unknown> = {}) =>
    api<{ data: any[] }>(`/integrations/google/errors${qs(params)}`),
  resolveError: (id: string) =>
    api<{ data: any }>(`/integrations/google/errors/${id}/resolve`, { method: 'POST' }),

  settings: () => api<{ data: any }>('/integrations/google/settings'),
  updateSettings: (body: any) =>
    api<{ data: any }>('/integrations/google/settings', { method: 'PATCH', body }),
};
