// Claude edition: access to the page capabilities that Claude provides when this
// app runs as a Claude artifact (sample = the agents' brains, db = saved data,
// tts / dictation = voice). Outside Claude every capability resolves to null.

type ClaudeGlobal = { use?: (name: string) => Promise<unknown> };

const cache = new Map<string, Promise<any>>();

export function hasClaudeRuntime(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { claude?: ClaudeGlobal }).claude?.use === 'function';
}

export function useCapability<T = any>(name: string): Promise<T | null> {
  if (!cache.has(name)) {
    const runtime = (window as unknown as { claude?: ClaudeGlobal }).claude;
    const p = runtime?.use
      ? runtime.use(name).then(
          (v) => (v ?? null) as T | null,
          () => null
        )
      : Promise.resolve(null);
    cache.set(name, p);
  }
  return cache.get(name)!;
}

/** Resolves a capability but gives up after `ms` (the runtime can take long to answer when no viewer is attached). */
export function useCapabilityWithin<T = any>(name: string, ms: number): Promise<T | null> {
  return Promise.race([useCapability<T>(name), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

export type SampleFn = ((input: unknown, opts?: Record<string, unknown>) => Promise<{ text: string; truncated: boolean }>) & {
  json: <T = unknown>(input: unknown, opts?: Record<string, unknown>) => Promise<T>;
  limits: () => Promise<{ images?: { maxCount: number; mediaTypes: string[] }; tools?: { maxCount: number } }>;
};

export interface SampleErrorLike {
  code?: string;
  message?: string;
  text?: string;
  reason?: string;
}

export function describeSampleError(err: unknown): string {
  const e = (err ?? {}) as SampleErrorLike;
  switch (e.code) {
    case 'not_granted':
      return 'Claude is not allowed for this page yet. Reload and choose Allow when Claude asks.';
    case 'sampling_disabled':
      return 'Claude is not available on this account right now.';
    case 'rate_limited':
      return e.reason === 'usage_limit'
        ? 'You have reached your Claude usage limit for now. Try again later.'
        : 'Claude is busy with too many requests from this page. Wait a moment and try again.';
    case 'session_expired':
      return 'Your Claude session expired. Sign in again and reload.';
    case 'refused':
      return 'Claude declined this request. Rephrase it and try again.';
    case 'prompt_too_large':
      return 'This request is too large for one Claude call. Attach less or ask for a smaller step.';
    case 'cancelled':
      return 'Task cancelled';
    case 'empty_completion':
      return 'Claude returned an empty answer. Ask for a smaller step.';
    case 'invalid_json':
      return 'Claude replied in an unexpected format. Try again.';
    default:
      if (err instanceof Error) return err.message;
      return e.message || 'Claude could not answer right now. Try again.';
  }
}
