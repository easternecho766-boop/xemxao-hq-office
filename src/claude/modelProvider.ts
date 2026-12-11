// Claude edition replacement for src/server/modelProvider.ts. Every agent call goes to
// Claude through the artifact's `sample` capability, on the viewer's own Claude plan:
// no API key, no server. Same exports, so the orchestrator and tools run unchanged.

import type { FunctionDeclaration } from './shims/genai.ts';
import { Type } from './shims/genai.ts';
import type { GroundingSource, ModelProvider, UploadedAttachment } from '../shared/types.ts';
import { MODEL_CATALOG } from '../shared/types.ts';
import { describeSampleError, useCapabilityWithin, type SampleFn } from './runtime.ts';

/** Tools that need GitHub or a local disk. A page inside Claude can reach neither. */
const UNAVAILABLE_TOOLS = new Set(['github_read', 'github_actions_read', 'github_pr_write', 'workspace_inspect']);

export const CLAUDE_TIER_BY_MODEL: Record<string, 'quick' | 'default' | 'complex'> = {
  'claude-quick': 'quick',
  'claude-default': 'default',
  'claude-complex': 'complex',
};

export function getServerCapabilities() {
  return {
    geminiConfigured: false,
    claudeConfigured: true,
    githubTokenConfigured: false,
    mcpConfigured: false,
    mcpApiKeyConfigured: false,
    mcpServerUrl: '',
  };
}

export function estimateCostUsd(provider: ModelProvider, model: string, totalTokens: number): number {
  const catalog = MODEL_CATALOG[provider] ?? MODEL_CATALOG.claude;
  const entry = catalog.find((item) => item.id === model) ?? catalog[0];
  return Number((((totalTokens / 1_000_000) * (entry?.costPer1MTokens ?? 0)) || 0).toFixed(6));
}

export interface ToolCallTrace {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  error?: string;
}

export interface CompletionRequest {
  provider: ModelProvider;
  model: string;
  systemInstruction: string;
  prompt: string;
  attachments?: UploadedAttachment[];
  responseSchema?: Record<string, unknown>;
  useSearch?: boolean;
  functionDeclarations?: FunctionDeclaration[];
  onExecuteTool?: (name: string, args: Record<string, unknown>) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
  maxToolRounds?: number;
  thinkingLevel?: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
}

export interface CompletionResult {
  text: string;
  totalTokens: number;
  estimatedCostUsd: number;
  sources: GroundingSource[];
  providerUsed: ModelProvider;
  modelUsed: string;
  toolTraces: ToolCallTrace[];
}

// ---------------------------------------------------------------------------
// Call pacing: Claude runs a couple of page calls at once per viewer, so missions
// with parallel steps queue here instead of flooding. A permission refusal stops all
// further calls for this visit; a rate limit pauses them for a minute.
// ---------------------------------------------------------------------------

const MAX_CONCURRENT = 2;
let running = 0;
const waiting: Array<() => void> = [];
let blockedError: string | null = null;
let pausedUntil = 0;

async function acquireSlot(signal?: AbortSignal) {
  if (running < MAX_CONCURRENT) {
    running += 1;
    return;
  }
  await new Promise<void>((resolve, reject) => {
    const go = () => {
      signal?.removeEventListener('abort', onAbort);
      running += 1;
      resolve();
    };
    const onAbort = () => {
      const i = waiting.indexOf(go);
      if (i >= 0) waiting.splice(i, 1);
      reject(new Error('Task cancelled'));
    };
    waiting.push(go);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function releaseSlot() {
  running = Math.max(0, running - 1);
  const next = waiting.shift();
  if (next) next();
}

let samplePromise: Promise<SampleFn | null> | null = null;
function getSample(): Promise<SampleFn | null> {
  if (!samplePromise) samplePromise = useCapabilityWithin<SampleFn>('sample', 20000);
  return samplePromise;
}

let limitsPromise: Promise<{ images?: { maxCount: number; mediaTypes: string[] }; tools?: { maxCount: number } } | null> | null = null;
function getLimits(sample: SampleFn) {
  if (!limitsPromise) limitsPromise = sample.limits().catch(() => null);
  return limitsPromise;
}

function tierFor(req: CompletionRequest): 'quick' | 'default' | 'complex' {
  const fromModel = CLAUDE_TIER_BY_MODEL[req.model];
  if (fromModel) return fromModel;
  if (req.thinkingLevel === 'high') return 'complex';
  return 'default';
}

function approxTokens(...parts: string[]): number {
  return Math.ceil(parts.reduce((n, p) => n + (p?.length || 0), 0) / 4);
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Turns the planner's Gemini-style schema into a short JSON shape description for Claude. */
function describeSchema(schema: unknown, depth = 0): string {
  if (!schema || typeof schema !== 'object' || depth > 4) return 'any';
  const s = schema as { type?: string; properties?: Record<string, unknown>; items?: unknown; description?: string };
  if (s.type === Type.OBJECT || s.properties) {
    const fields = Object.entries(s.properties || {}).map(([k, v]) => {
      const d = (v as { description?: string }).description;
      return `"${k}": ${describeSchema(v, depth + 1)}${d ? `  // ${d}` : ''}`;
    });
    return `{\n${fields.map((f) => '  '.repeat(depth + 1) + f).join(',\n')}\n${'  '.repeat(depth)}}`;
  }
  if (s.type === Type.ARRAY) return `[ ${describeSchema(s.items, depth + 1)} ]`;
  return String(s.type || 'any');
}

function compactToolResult(data: unknown): unknown {
  if (data === undefined || data === null) return { ok: true };
  const text = typeof data === 'string' ? data : JSON.stringify(data);
  if (text.length <= 30000) return typeof data === 'string' ? data : data;
  return `${text.slice(0, 30000)}\n…(truncated)`;
}

export async function generateModelCompletion(req: CompletionRequest): Promise<CompletionResult> {
  if (req.signal?.aborted) throw new Error('Task cancelled');
  if (blockedError) throw new Error(blockedError);
  if (Date.now() < pausedUntil) {
    throw new Error('Claude asked this page to slow down. Wait a minute, then try again.');
  }

  const sample = await getSample();
  if (!sample) {
    throw new Error('Claude is not available here. Open the HQ from claude.ai (or the Claude app) to run the agents.');
  }

  const attachments = (req.attachments ?? []).slice(0, 4);
  const textAttachmentBlocks = attachments
    .filter((a) => a.textContent && a.textContent.trim().length > 0)
    .map((a) => `\n\n--- ATTACHED FILE: ${a.name} (${a.kind.toUpperCase()}) ---\n${a.textContent}\n--- END FILE: ${a.name} ---`)
    .join('');

  const limits = await getLimits(sample);
  const imageAtts = attachments.filter((a) => a.kind === 'image' && a.base64Data);
  const images = limits?.images
    ? imageAtts.slice(0, limits.images.maxCount).map((a) => base64ToBlob(a.base64Data!, a.mimeType || 'image/png'))
    : [];
  const unreadable = attachments.filter((a) => !a.textContent && !(a.kind === 'image' && images.length));

  const allDecls = (req.functionDeclarations ?? []).filter((d) => d.name);
  const usableDecls = allDecls.filter((d) => !UNAVAILABLE_TOOLS.has(d.name!));
  const droppedGitHub = allDecls.some((d) => UNAVAILABLE_TOOLS.has(d.name!));
  const canUseTools = Boolean(limits?.tools) && usableDecls.length > 0 && typeof req.onExecuteTool === 'function';

  const notes: string[] = [];
  if (droppedGitHub || /github_read|github_actions_read/.test(req.prompt)) {
    notes.push(
      'Environment note: this HQ runs inside Claude as a web page, so it cannot reach GitHub or a local disk. Do not call or pretend to call GitHub tools. When repository access is needed, work from the brief and attachments, and tell the owner they can ask Claude in a chat to read the repository or open the pull request.'
    );
  }
  if (req.useSearch) {
    notes.push('Environment note: live web search is not available here. Answer from your own knowledge and say which facts should be checked.');
  }
  if (unreadable.length) {
    notes.push(`Note: these attachments could not be read here: ${unreadable.map((a) => a.name).join(', ')}.`);
  }

  let input = `${req.systemInstruction.trim()}\n\n${notes.join('\n')}\n\n---\n\n${req.prompt.trim()}${textAttachmentBlocks}`;
  if (req.responseSchema) {
    input += `\n\n---\nOUTPUT FORMAT: Reply with only one JSON object, no prose before or after it, in exactly this shape:\n${describeSchema(
      req.responseSchema
    )}`;
  }

  const toolTraces: ToolCallTrace[] = [];
  const tools = canUseTools
    ? usableDecls.map((d) => ({
        name: d.name!,
        description: String(d.description || d.name).slice(0, 1000),
        inputSchema: (d.parameters as Record<string, unknown>) || { type: 'object', properties: {} },
        execute: async (args: Record<string, unknown>) => {
          const outcome = await req.onExecuteTool!(d.name!, args || {});
          toolTraces.push({ name: d.name!, args: args || {}, ok: outcome.ok, error: outcome.error });
          if (!outcome.ok) throw new Error(outcome.error || `${d.name} failed`);
          return compactToolResult(outcome.data);
        },
      }))
    : undefined;

  // One controller per call, linked to the mission's signal.
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  req.signal?.addEventListener('abort', onAbort, { once: true });

  const modelTier = tierFor(req);
  const opts: Record<string, unknown> = { signal: ctl.signal, modelTier };
  if (tools) opts.tools = tools;
  else opts.cache = false;
  if (images.length) opts.images = images;

  await acquireSlot(ctl.signal);
  try {
    let text: string;
    if (req.responseSchema) {
      const value = await sample.json(input, opts);
      text = JSON.stringify(value);
    } else {
      const result = await sample(input, opts);
      text = result.text + (result.truncated ? '\n\n_(Answer was cut short — ask for a smaller step to get the rest.)_' : '');
    }
    const totalTokens = approxTokens(input, text);
    return {
      text,
      totalTokens,
      estimatedCostUsd: estimateCostUsd('claude', req.model, totalTokens),
      sources: [],
      providerUsed: 'claude',
      modelUsed: CLAUDE_TIER_BY_MODEL[req.model] ? req.model : `claude-${modelTier}`,
      toolTraces,
    };
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'not_granted' || code === 'sampling_disabled' || code === 'not_declared') {
      blockedError = describeSampleError(err);
    } else if (code === 'rate_limited') {
      pausedUntil = Date.now() + 60_000;
    }
    if (code === 'cancelled' || req.signal?.aborted) throw new Error('Task cancelled');
    throw new Error(describeSampleError(err));
  } finally {
    releaseSlot();
    req.signal?.removeEventListener('abort', onAbort);
  }
}

// ---------------------------------------------------------------------------
// Memory search: a local hashed word vector stands in for cloud embeddings, so
// memory ranking works offline and costs nothing.
// ---------------------------------------------------------------------------

const DIM = 256;

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function features(text: string): string[] {
  const out: string[] = [];
  const lower = text.toLowerCase();
  for (const m of lower.matchAll(/[\p{L}\p{N}_]+/gu)) {
    const w = m[0];
    if (/[ក-៿]/.test(w)) {
      // Khmer is written without spaces between words: use character pairs.
      for (let i = 0; i < w.length - 1; i += 1) out.push(w.slice(i, i + 2));
    } else if (w.length > 1) {
      out.push(w);
    }
  }
  return out;
}

export async function generateTextEmbedding(text: string): Promise<number[]> {
  const v = new Array<number>(DIM).fill(0);
  for (const f of features(text)) {
    const h = fnv1a(f);
    v[h % DIM] += (h & 0x100) ? 1 : -1;
  }
  const norm = Math.sqrt(v.reduce((n, x) => n + x * x, 0)) || 1;
  return v.map((x) => Number((x / norm).toFixed(5)));
}

export async function transcribeAudioBase64(): Promise<string> {
  throw new Error('In the Claude edition the mic uses Claude dictation directly.');
}

export async function synthesizeSpeechWavBase64(): Promise<string> {
  throw new Error('In the Claude edition replies are spoken with Claude voice directly.');
}

export const PLANNER_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    directReply: {
      type: Type.STRING,
      description:
        'If the user is asking a conversational question, greeting, daily status check, or quick clarification that does NOT need multi-agent engineering subtasks, write the complete helpful answer here in the user language and leave subtasks empty. Otherwise "".',
    },
    planSummary: {
      type: Type.STRING,
      description: 'Concise 1-2 sentence summary of the execution plan (or brief greeting summary if directReply is used) in the user language.',
    },
    subtasks: {
      type: Type.ARRAY,
      description: '0 items if directReply answers completely, or 1 to 6 items for real engineering work.',
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: 'Short id like step_1' },
          title: { type: Type.STRING, description: 'Short action title' },
          description: { type: Type.STRING, description: 'Concrete instructions for the specialist agent' },
          assignedAgent: {
            type: Type.STRING,
            description: 'One of: manager, pm, designer, frontend, developer, qa, security, devops, researcher, writer',
          },
          dependsOn: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'ids of steps that must finish first' },
          requiresApproval: {
            type: Type.BOOLEAN,
            description: 'True ONLY for sensitive operations like git push, PR merge, production deployment, destructive DB change.',
          },
          approvalReason: { type: Type.STRING, description: 'Why approval is needed ("" if not)' },
        },
        required: ['id', 'title', 'description', 'assignedAgent', 'dependsOn', 'requiresApproval', 'approvalReason'],
      },
    },
  },
  required: ['directReply', 'planSummary', 'subtasks'],
};
