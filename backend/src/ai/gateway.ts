import { config } from '../config';
import { one, query } from '../db';
import { ApiError } from '../core/http';
import { getPlanSpec } from '../core/plans';
import type { AuthContext } from '../middleware/auth';
import type { Schema } from './schema';

export interface AiGatewayUsage {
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
  aiTier: string;
  aiAgentsEnabled: boolean;
  monthlyTokenLimit: number;
  tokensUsedThisMonth: number;
  remainingTokens: number;
  utilizationPct: number;
  provider: 'groq';
  configured: boolean;
  model: string;
}

function getGroqApiKey(): string {
  return (process.env.GROQ_API_KEY || config.ai.groqApiKey || '').trim();
}

function getGroqModel(): string {
  return (process.env.GROQ_MODEL || config.ai.groqModel || 'openai/gpt-oss-120b').trim();
}

export function isAiConfigured(): boolean {
  return Boolean(getGroqApiKey());
}

export async function getTenantAiQuota(ctx: AuthContext): Promise<TenantAiQuota> {
  const [sub, usage] = await Promise.all([
    one<{ plan: string }>('SELECT plan FROM subscriptions WHERE tenant_id = $1 LIMIT 1', [ctx.tenantId]),
    one<{ tokens: number }>(
      `SELECT COALESCE(SUM(total_tokens), 0)::int AS tokens
         FROM ai_usage_logs
        WHERE tenant_id = $1
          AND status = 'ok'
          AND created_at >= date_trunc('month', now())`,
      [ctx.tenantId],
    ),
  ]);

  const planCode = ctx.tenantMode === 'internal' ? 'enterprise' : (sub?.plan ?? 'growth');
  const spec = getPlanSpec(planCode);
  const used = Number(usage?.tokens ?? 0);
  const limit = spec.aiMonthlyTokenLimit;
  const remaining = Math.max(0, limit - used);
  const utilizationPct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;

  return {
    planCode: spec.code,
    aiTier: spec.aiTier,
    aiAgentsEnabled: ctx.tenantMode === 'internal' ? true : spec.aiAgentsEnabled,
    monthlyTokenLimit: limit,
    tokensUsedThisMonth: used,
    remainingTokens: remaining,
    utilizationPct,
    provider: 'groq',
    configured: isAiConfigured(),
    model: getGroqModel(),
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

async function callGroqChat(params: {
  model: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema?: Schema;
}): Promise<{ text: string; promptTokens: number; completionTokens: number; totalTokens: number }> {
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

async function invokeModel(params: {
  ctx: AuthContext;
  feature: string;
  agentKey?: string;
  systemInstruction: string;
  userPrompt: string;
  responseSchema?: Schema;
}): Promise<{ text: string; usage: AiGatewayUsage }> {
  const model = getGroqModel();
  const quota = await getTenantAiQuota(params.ctx);
  if (quota.remainingTokens <= 0) {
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
      errorMessage: 'Monthly tenant AI token quota reached',
    });
    throw new ApiError(
      429,
      `Monthly flo AI quota (${quota.monthlyTokenLimit.toLocaleString('en-IN')} tokens) reached for your ${quota.aiTier} plan. Upgrade plan to continue.`,
      'ai_quota_exceeded',
    );
  }

  if (!isAiConfigured()) {
    throw new ApiError(
      503,
      'flo AI is not connected yet. Add GROQ_API_KEY in .env (model: openai/gpt-oss-120b) to enable live AI generation.',
      'ai_not_configured',
    );
  }

  const started = Date.now();
  let lastErr: any = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const { text, promptTokens, completionTokens, totalTokens } = await callGroqChat({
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
  const errMsg = lastErr?.message ? String(lastErr.message) : 'flo AI Groq request failed';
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
    return {
      data: parsed,
      rawText: result.text,
      usage: result.usage,
    };
  } catch {
    throw new ApiError(502, 'flo AI returned malformed structured output. Please try again.', 'ai_invalid_json');
  }
}
