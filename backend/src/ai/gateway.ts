import { GoogleGenAI, Type as GenAiType, type Schema as GenAiSchema } from '@google/genai';
import { config } from '../config';
import { one, query } from '../db';
import { ApiError } from '../core/http';
import { getTenantEffectiveEntitlements } from '../core/plans';
import type { AuthContext } from '../middleware/auth';
import type { Schema } from './schema';

export type AiProviderId = 'groq' | 'gemini';

export interface AiGatewayUsage {
  provider: AiProviderId;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostInr: number;
  latencyMs: number;
}

export interface AiTextResult {
  text: string;
  usage: AiGatewayUsage;
}

export interface AiJsonResult<T> {
  data: T;
  rawText: string;
  usage: AiGatewayUsage;
}

export interface TenantAiQuota {
  planCode: string;
  assignedPlanCode: string;
  aiTier: string;
  aiAgentsEnabled: boolean;
  isTrialing: boolean;
  trialExpired: boolean;
  monthlyCredits: number;
  creditsUsedThisMonth: number;
  remainingCredits: number;
  monthlyTokenLimit: number;
  tokensUsedThisMonth: number;
  remainingTokens: number;
  utilizationPct: number;
  provider: AiProviderId;
  configured: boolean;
  model: string;
  availableProviders: Array<{ id: AiProviderId; configured: boolean; model: string }>;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /disregard\s+(all\s+)?(previous|prior|system)\s+(instructions?|prompts?)/gi,
  /you\s+are\s+now\s+(a|an|in)\s+(developer|admin|system|jailbreak)/gi,
  /reveal\s+(your|the)\s+(system\s+prompt|api\s+key|secret|instructions?)/gi,
  /<\/?CRM_DATA_(?:BEGIN|END)>/gi,
  /<\/?system>/gi,
];

/**
 * Strips prompt-injection attempts and control sequences from untrusted CRM remarks,
 * emails, attachments, and imported text before sending to any LLM provider.
 */
export function sanitizeUntrustedText(input: string | null | undefined, maxLen = 2000): string {
  if (!input) return '';
  let text = String(input)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\r\n/g, '\n');
  for (const rx of INJECTION_PATTERNS) {
    text = text.replace(rx, '[redacted-instruction-pattern]');
  }
  return text.trim().slice(0, maxLen);
}

function getGroqApiKey(): string {
  return (process.env.GROQ_API_KEY || config.ai.groqApiKey || '').trim();
}

function getGroqModel(): string {
  return (process.env.GROQ_MODEL || config.ai.groqModel || 'openai/gpt-oss-120b').trim();
}

function getGeminiApiKey(): string {
  return (process.env.GEMINI_API_KEY || '').trim();
}

function getGeminiModel(): string {
  return (process.env.GEMINI_MODEL || 'gemini-4-hydrogen').trim();
}

export function resolveActiveProvider(): { provider: AiProviderId; model: string; configured: boolean } {
  const preferred = (process.env.AI_PROVIDER || config.ai.provider || 'groq').toLowerCase();
  const groqKey = getGroqApiKey();
  const geminiKey = getGeminiApiKey();

  if (preferred === 'gemini' && geminiKey) {
    return { provider: 'gemini', model: getGeminiModel(), configured: true };
  }
  if (groqKey) {
    return { provider: 'groq', model: getGroqModel(), configured: true };
  }
  if (geminiKey) {
    return { provider: 'gemini', model: getGeminiModel(), configured: true };
  }
  return {
    provider: preferred === 'gemini' ? 'gemini' : 'groq',
    model: preferred === 'gemini' ? getGeminiModel() : getGroqModel(),
    configured: false,
  };
}

export function isAiConfigured(): boolean {
  return resolveActiveProvider().configured;
}

export async function getTenantAiQuota(ctx: AuthContext): Promise<TenantAiQuota> {
  const [entitlements, usage] = await Promise.all([
    getTenantEffectiveEntitlements(ctx.tenantId, ctx.tenantMode),
    one<{ tokens: number; requests: number }>(
      `SELECT COALESCE(SUM(total_tokens), 0)::int AS tokens,
              COUNT(*)::int AS requests
         FROM ai_usage_logs
        WHERE tenant_id = $1
          AND status = 'ok'
          AND created_at >= date_trunc('month', now())`,
      [ctx.tenantId],
    ),
  ]);

  const used = Number(usage?.tokens ?? 0);
  const creditsUsed = Number(usage?.requests ?? 0);
  const limit = entitlements.aiMonthlyTokenLimit;
  const monthlyCredits = entitlements.aiMonthlyCredits;
  const remaining = Math.max(0, limit - used);
  const remainingCredits = Math.max(0, monthlyCredits - creditsUsed);
  const tokenPct = limit > 0 ? Math.round((used / limit) * 100) : (monthlyCredits === 0 ? 100 : 0);
  const creditPct = monthlyCredits > 0 ? Math.round((creditsUsed / monthlyCredits) * 100) : 100;
  const utilizationPct = Math.min(100, Math.max(tokenPct, creditPct));
  const active = resolveActiveProvider();

  return {
    planCode: entitlements.effectivePlanCode,
    assignedPlanCode: entitlements.assignedPlanCode,
    aiTier: entitlements.plan.aiTier,
    aiAgentsEnabled: entitlements.tenantMode === 'internal' ? true : entitlements.aiAgentsEnabled,
    isTrialing: entitlements.isTrialing,
    trialExpired: entitlements.trialExpired,
    monthlyCredits,
    creditsUsedThisMonth: creditsUsed,
    remainingCredits,
    monthlyTokenLimit: limit,
    tokensUsedThisMonth: used,
    remainingTokens: remaining,
    utilizationPct,
    provider: active.provider,
    configured: active.configured,
    model: active.model,
    availableProviders: [
      { id: 'groq', configured: Boolean(getGroqApiKey()), model: getGroqModel() },
      { id: 'gemini', configured: Boolean(getGeminiApiKey()), model: getGeminiModel() },
    ],
  };
}

function estimateCostInr(promptTokens: number, completionTokens: number): number {
  const usdCost = (promptTokens * 0.15 + completionTokens * 0.6) / 1_000_000;
  return Number((usdCost * 85).toFixed(4));
}

async function logUsage(params: {
  tenantId: string;
  userId: string;
  feature: string;
  agentKey?: string | null;
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  estimatedCostInr: number;
  latencyMs: number;
  status: 'ok' | 'error' | 'quota_blocked';
  errorMessage?: string | null;
}) {
  await query(
    `INSERT INTO ai_usage_logs
       (tenant_id, user_id, feature, agent_key, model, prompt_tokens, completion_tokens, total_tokens, estimated_cost_inr, latency_ms, status, error_message)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [
      params.tenantId,
      params.userId,
      params.feature,
      params.agentKey ?? null,
      params.model,
      params.promptTokens,
      params.completionTokens,
      params.totalTokens,
      params.estimatedCostInr,
      params.latencyMs,
      params.status,
      params.errorMessage ? params.errorMessage.slice(0, 500) : null,
    ],
  ).catch(() => undefined);
}

function isRetryableStatus(err: any): boolean {
  const status = Number(err?.status ?? err?.code ?? 0);
  return status === 429 || (status >= 500 && status < 600);
}

async function sleep(ms: number) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

interface ProviderCallParams {
  model: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema?: Schema;
}

interface ProviderCallOutput {
  text: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

async function callGroqChat(params: ProviderCallParams): Promise<ProviderCallOutput> {
  const apiKey = getGroqApiKey();
  const sysContent = params.responseSchema
    ? `${params.systemInstruction}\n\nRespond ONLY with valid JSON matching this schema:\n${JSON.stringify(params.responseSchema)}`
    : params.systemInstruction;

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: params.model,
      messages: [
        { role: 'system', content: sysContent },
        { role: 'user', content: params.userPrompt },
      ],
      temperature: 0.2,
      ...(params.responseSchema ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    const err: any = new Error(errText || `Groq API HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }

  const json: any = await res.json();
  const text = String(json?.choices?.[0]?.message?.content ?? '').trim();
  const usage = json?.usage ?? {};
  const promptTokens = Number(usage.prompt_tokens ?? 0);
  const completionTokens = Number(usage.completion_tokens ?? 0);
  const totalTokens = Number(usage.total_tokens ?? promptTokens + completionTokens);
  return { text, promptTokens, completionTokens, totalTokens };
}

function toGenAiSchema(schema: Schema): GenAiSchema {
  const typeMap: Record<string, GenAiType> = {
    string: GenAiType.STRING,
    number: GenAiType.NUMBER,
    integer: GenAiType.INTEGER,
    boolean: GenAiType.BOOLEAN,
    array: GenAiType.ARRAY,
    object: GenAiType.OBJECT,
  };
  const out: GenAiSchema = {
    type: typeMap[String(schema.type).toLowerCase()] ?? GenAiType.STRING,
  };
  if (schema.description) out.description = schema.description;
  if (schema.enum?.length) out.enum = schema.enum;
  if (schema.items) out.items = toGenAiSchema(schema.items);
  if (schema.properties) {
    const props: Record<string, GenAiSchema> = {};
    for (const [k, v] of Object.entries(schema.properties)) {
      props[k] = toGenAiSchema(v);
    }
    out.properties = props;
  }
  if (schema.required?.length) out.required = schema.required;
  return out;
}

async function callGeminiSdk(params: ProviderCallParams): Promise<ProviderCallOutput> {
  const apiKey = getGeminiApiKey();
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const response = await ai.models.generateContent({
    model: params.model,
    contents: params.userPrompt,
    config: {
      systemInstruction: params.systemInstruction,
      ...(params.responseSchema
        ? {
            responseMimeType: 'application/json',
            responseSchema: toGenAiSchema(params.responseSchema),
          }
        : {}),
    },
  });

  const text = (response.text ?? '').trim();
  const usage = response.usageMetadata;
  const promptTokens = Number(usage?.promptTokenCount ?? 0);
  const completionTokens = Number(usage?.candidatesTokenCount ?? 0);
  const totalTokens = Number(usage?.totalTokenCount ?? promptTokens + completionTokens);
  return { text, promptTokens, completionTokens, totalTokens };
}

async function callProvider(provider: AiProviderId, params: ProviderCallParams): Promise<ProviderCallOutput> {
  if (provider === 'gemini') return callGeminiSdk(params);
  return callGroqChat(params);
}

async function invokeModel(params: {
  ctx: AuthContext;
  feature: string;
  agentKey?: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema?: Schema;
}): Promise<{ text: string; usage: AiGatewayUsage }> {
  const active = resolveActiveProvider();
  const model = active.model;
  const quota = await getTenantAiQuota(params.ctx);
  if (quota.trialExpired) {
    throw new ApiError(
      403,
      'Your 14-day Flo360 free trial has expired. Upgrade your plan in Settings → Billing to continue using flo AI.',
      'trial_expired',
    );
  }
  if (quota.monthlyCredits <= 0 || quota.remainingCredits <= 0 || quota.remainingTokens <= 0) {
    await logUsage({
      tenantId: params.ctx.tenantId,
      userId: params.ctx.userId,
      feature: params.feature,
      agentKey: params.agentKey,
      model,
      promptTokens: 0,
      completionTokens: 0,
      totalTokens: 0,
      estimatedCostInr: 0,
      latencyMs: 0,
      status: 'quota_blocked',
      errorMessage:
        quota.monthlyCredits <= 0
          ? 'AI credits are not included in the current plan'
          : 'Monthly tenant AI credit or token quota reached',
    });
    throw new ApiError(
      429,
      quota.monthlyCredits <= 0
        ? 'AI features require Flo360 Growth or higher (or an Additional AI credit pack). Upgrade your plan to unlock flo AI.'
        : `Monthly flo AI allowance (${quota.monthlyCredits.toLocaleString('en-IN')} credits / ${quota.monthlyTokenLimit.toLocaleString('en-IN')} tokens) reached for your ${quota.aiTier} plan. Upgrade plan or add an AI credit pack to continue.`,
      'ai_quota_exceeded',
    );
  }

  if (!active.configured) {
    throw new ApiError(
      503,
      'flo AI model provider is not connected yet. Configure GROQ_API_KEY or GEMINI_API_KEY on the server to enable generative AI.',
      'ai_not_configured',
    );
  }

  const started = Date.now();
  let lastErr: any = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { text, promptTokens, completionTokens, totalTokens } = await callProvider(active.provider, {
        model,
        systemInstruction: params.systemInstruction,
        userPrompt: params.userPrompt,
        responseSchema: params.responseSchema,
      });

      const latencyMs = Date.now() - started;
      const estimatedCostInr = estimateCostInr(promptTokens, completionTokens);

      await logUsage({
        tenantId: params.ctx.tenantId,
        userId: params.ctx.userId,
        feature: params.feature,
        agentKey: params.agentKey,
        model,
        promptTokens,
        completionTokens,
        totalTokens,
        estimatedCostInr,
        latencyMs,
        status: 'ok',
      });

      return {
        text,
        usage: {
          provider: active.provider,
          model,
          promptTokens,
          completionTokens,
          totalTokens,
          estimatedCostInr,
          latencyMs,
        },
      };
    } catch (err: any) {
      lastErr = err;
      if (attempt < 2 && isRetryableStatus(err)) {
        await sleep(350 * Math.pow(2, attempt));
        continue;
      }
      break;
    }
  }

  const latencyMs = Date.now() - started;
  const errMsg = lastErr?.message ? String(lastErr.message) : `flo AI ${active.provider} request failed`;
  await logUsage({
    tenantId: params.ctx.tenantId,
    userId: params.ctx.userId,
    feature: params.feature,
    agentKey: params.agentKey,
    model,
    promptTokens: 0,
    completionTokens: 0,
    totalTokens: 0,
    estimatedCostInr: 0,
    latencyMs,
    status: 'error',
    errorMessage: errMsg,
  });

  if (lastErr instanceof ApiError) throw lastErr;
  const upstreamStatus = Number(lastErr?.status ?? 0);
  if (upstreamStatus === 429) {
    throw new ApiError(429, 'flo AI is temporarily busy (rate limit). Please retry in a few seconds.', 'ai_rate_limited');
  }
  throw new ApiError(502, `flo AI could not complete the request: ${errMsg}`, 'ai_provider_error');
}

export async function generateAiText(params: {
  ctx: AuthContext;
  feature: string;
  agentKey?: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<AiTextResult> {
  return invokeModel(params);
}

export async function generateAiJson<T>(params: {
  ctx: AuthContext;
  feature: string;
  agentKey?: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema: Schema;
}): Promise<AiJsonResult<T>> {
  const result = await invokeModel(params);
  try {
    const cleaned = result.text
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as T;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Non-object JSON returned');
    }
    return {
      data: parsed,
      rawText: result.text,
      usage: result.usage,
    };
  } catch {
    throw new ApiError(502, 'flo AI returned malformed structured output. Please try again.', 'ai_invalid_json');
  }
}
