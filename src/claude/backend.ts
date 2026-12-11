// Claude edition: the HQ "server", running inside the page. The React UI still calls
// fetch('/api/...') and opens a WebSocket to '/ws'; this module answers both locally with
// the same orchestrator the Node server uses, so the UI code stays as it is.

import type {
  AgentId,
  AgentProfile,
  DefinitionOfDone,
  MemoryRecord,
  MissionStage,
  OrchestrationRun,
  ProjectRecord,
  SupportedLanguage,
  TaskPriority,
  UploadedAttachment,
} from '../shared/types.ts';
import { DEFAULT_AGENTS } from '../shared/types.ts';
import { generateModelCompletion, generateTextEmbedding, getServerCapabilities } from './modelProvider.ts';
import { formatProjectBrief, MultiAgentOrchestrator } from '../server/orchestrator.ts';
import { buildGeminiToolsForAgent, createAgentToolExecutor, formatToolUsageGuidance } from '../server/agentTools.ts';
import { parseUploadedFilePayload, rankMemoriesByQuery, runStaticSecurityScan } from '../server/tools.ts';
import { OWNER, saveUserMemory } from './store.ts';

export const GITHUB_UNAVAILABLE =
  'GitHub cannot be reached from inside Claude, so the HQ cannot read repos, open pull requests or check Actions by itself. Copy the mission report or files into a Claude chat and ask Claude to push them, or open the PR yourself.';

// ---------------------------------------------------------------------------
// In-page WebSocket
// ---------------------------------------------------------------------------

type Packet = { event: string; payload: unknown; timestamp: number };
const sockets = new Set<InPageSocket>();
let orchestrator: MultiAgentOrchestrator;

class InPageSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  CONNECTING = 0;
  OPEN = 1;
  CLOSING = 2;
  CLOSED = 3;
  url: string;
  protocol = '';
  readyState = 0;
  binaryType = 'blob';
  bufferedAmount = 0;
  extensions = '';
  onopen: ((ev: Event) => void) | null = null;
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onclose: ((ev: CloseEvent) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    sockets.add(this);
    setTimeout(() => {
      if (this.readyState !== 0) return;
      this.readyState = 1;
      this.onopen?.(new Event('open'));
      this.deliver({ event: 'state:snapshot', payload: orchestrator.getSnapshot(), timestamp: Date.now() });
    }, 0);
  }

  send(raw: string) {
    try {
      const msg = JSON.parse(String(raw)) as { event?: string; clientTs?: number };
      if (msg.event === 'ping' && typeof msg.clientTs === 'number') {
        this.deliver({ event: 'pong', payload: { clientTs: msg.clientTs, serverTs: Date.now() }, timestamp: Date.now() });
      }
    } catch {
      // Ignore non-JSON frames, as the Node server does.
    }
  }

  deliver(packet: Packet) {
    if (this.readyState !== 1) return;
    const data = JSON.stringify(packet);
    setTimeout(() => {
      if (this.readyState === 1) this.onmessage?.(new MessageEvent('message', { data }));
    }, 0);
  }

  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    sockets.delete(this);
    setTimeout(() => this.onclose?.(new CloseEvent('close', { code: 1000, wasClean: true })), 0);
  }

  addEventListener() {}
  removeEventListener() {}
}

function broadcast(event: string, payload: unknown) {
  const packet = { event, payload, timestamp: Date.now() };
  for (const s of sockets) s.deliver(packet);
  if (event === 'run:update') void rememberFinishedRun(payload as OrchestrationRun);
}

// ---------------------------------------------------------------------------
// Agent memory: when a mission completes, each agent keeps a short note of what it did,
// so later missions and chats can recall it.
// ---------------------------------------------------------------------------

const remembered = new Set<string>();
let latestProjectId = '';

function firstLines(text: string, max: number): string {
  const clean = text.replace(/```[\s\S]*?```/g, '[code]').replace(/\n{3,}/g, '\n\n').trim();
  return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean;
}

async function rememberFinishedRun(run: OrchestrationRun) {
  if (!run || run.status !== 'completed' || remembered.has(run.id)) return;
  remembered.add(run.id);
  const notes: Array<Omit<MemoryRecord, 'createdAtMs' | 'updatedAtMs'>> = [];
  for (const step of run.subtasks || []) {
    if (step.status !== 'completed' || !step.output) continue;
    notes.push({
      id: `mem_${run.id}_${step.id}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      scope: 'agent',
      projectId: run.projectId || latestProjectId,
      agentId: step.assignedAgent,
      category: 'solution',
      title: `${run.title} — ${step.title}`.slice(0, 200),
      content: firstLines(step.output, 1400),
      validated: false,
    });
  }
  if (run.finalReport) {
    notes.push({
      id: `mem_${run.id}_report`.replace(/[^a-zA-Z0-9_-]/g, '_'),
      scope: 'agent',
      projectId: run.projectId || latestProjectId,
      agentId: 'manager',
      category: 'decision',
      title: `Mission outcome: ${run.title}`.slice(0, 200),
      content: firstLines(run.finalReport, 1400),
      validated: false,
    });
  }
  for (const note of notes) {
    try {
      const embedding = await generateTextEmbedding(`${note.title}\n${note.content}`);
      const id = await saveUserMemory(OWNER.uid, { ...note, embedding });
      const now = Date.now();
      const record: MemoryRecord = { ...note, id: id || note.id, embedding, createdAtMs: now, updatedAtMs: now };
      const packet = { event: 'memory:saved', payload: record, timestamp: now };
      for (const s of sockets) s.deliver(packet);
    } catch (err) {
      console.warn('Agent memory note skipped:', err instanceof Error ? err.message : err);
    }
  }
}

// ---------------------------------------------------------------------------
// Direct chat with one agent (same flow as server.ts executeAgentDirectChat)
// ---------------------------------------------------------------------------

interface ChatInput {
  agentId: AgentId;
  message: string;
  language?: SupportedLanguage;
  history?: Array<{ sender: string; content: string }>;
  project?: ProjectRecord | null;
  memories?: MemoryRecord[];
  attachments?: UploadedAttachment[];
  override?: Partial<AgentProfile>;
}

async function directChat(input: ChatInput) {
  const baseProfile = DEFAULT_AGENTS.find((a) => a.id === input.agentId);
  if (!baseProfile) throw new Error('Unknown agent ID.');

  const message = input.message.trim();
  const language: SupportedLanguage = input.language === 'km' || /[ក-៿]/.test(message) ? 'km' : 'en';
  const profile: AgentProfile = { ...baseProfile, ...(input.override ?? {}), id: baseProfile.id };

  const historyText = (input.history ?? [])
    .slice(-8)
    .map((h) => `${h.sender.toUpperCase()}: ${h.content}`)
    .join('\n');

  const memories = Array.isArray(input.memories) ? input.memories : [];
  let memorySnippet = '';
  if (memories.length > 0) {
    const queryEmbedding = await generateTextEmbedding(message);
    const ranked = rankMemoriesByQuery(memories, message, queryEmbedding, 4);
    memorySnippet = ranked.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n');
  }
  const ownWork = memories
    .filter((m) => m.agentId === input.agentId)
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, 4)
    .map((m) => `- ${m.title}: ${m.content.slice(0, 500)}`)
    .join('\n');

  const functionDeclarations = buildGeminiToolsForAgent(profile.allowedTools, input.project);
  const toolGuidance = formatToolUsageGuidance(functionDeclarations, input.project);
  const executeAgentTool = createAgentToolExecutor({
    agentId: input.agentId,
    project: input.project,
    memories,
    onToolAudit: ({ toolName, ok, detail, riskLevel }) => {
      orchestrator.recordExternalAudit({
        agentId: input.agentId,
        taskId: '',
        action: `tool_${toolName}`,
        riskLevel: riskLevel ?? 'low',
        decision: ok ? 'executed' : 'blocked',
        detail,
      });
    },
  });

  const systemInstruction =
    language === 'km'
      ? `${profile.systemPrompt}${toolGuidance}\n\nMANDATORY LANGUAGE RULE: You MUST answer completely in natural, polite, clear Khmer (ភាសាខ្មែរ). Keep only code blocks, commands, file paths, and technical identifiers in English. NEVER reply in English prose.`
      : `${profile.systemPrompt}${toolGuidance}`;

  const snap = orchestrator.getSnapshot();
  const activeRuns = snap.runs.filter((r) => ['pending', 'planning', 'running', 'waiting_approval'].includes(r.status));
  const recentCompleted = snap.runs.filter((r) => r.status === 'completed').slice(0, 3);
  const dailyStatusSummary = `HQ Active Tasks: ${
    activeRuns.length > 0 ? activeRuns.map((r) => `"${r.title}" (${r.status})`).join('; ') : 'None (queue is clear)'
  }\nRecent Completed Tasks: ${recentCompleted.length > 0 ? recentCompleted.map((r) => `"${r.title}"`).join('; ') : 'None yet today'}`;

  const prompt = `
Live Xemxao Engineer HQ Status:
${dailyStatusSummary}
${input.project ? `${formatProjectBrief(input.project)}\n` : 'Active Project: None selected.\n'}
${ownWork ? `Your own recent work (from your memory):\n${ownWork}\n` : ''}
${memorySnippet ? `Shared Memory:\n${memorySnippet}\n` : ''}
${historyText ? `Recent Conversation:\n${historyText}\n` : ''}
User (${language === 'km' ? 'Khmer / ភាសាខ្មែរ' : 'English'}): ${message}

${
  language === 'km'
    ? 'MANDATORY: Respond helpfully, concisely, and completely in natural, polite Khmer (ភាសាខ្មែរ) so it sounds clear when spoken aloud. If asked what there is to do today, reference the Live HQ Status above and suggest 2-3 helpful tasks. Keep only code blocks, file paths, or technical identifiers in English.'
    : 'Respond helpfully and concisely in English. If asked what there is to do today, reference the Live HQ Status above and suggest 2-3 helpful tasks you can assist with today.'
}
Never claim you executed external deployments, git pushes, or tests on external servers if you only provided analysis or code.
`;

  const chatAbort = new AbortController();
  orchestrator.registerDirectChatAbort(input.agentId, chatAbort);
  orchestrator.markDirectChatActivity(input.agentId, true);
  const chatStartMs = Date.now();
  try {
    const result = await generateModelCompletion({
      provider: profile.provider,
      model: profile.model,
      systemInstruction,
      prompt,
      attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 4) : [],
      useSearch: input.agentId === 'researcher',
      functionDeclarations,
      onExecuteTool: executeAgentTool,
      maxToolRounds: 5,
      thinkingLevel: 'low',
      signal: chatAbort.signal,
    });
    const latencyMs = Date.now() - chatStartMs;
    orchestrator.clearDirectChatAbort(input.agentId, chatAbort);
    orchestrator.markDirectChatActivity(input.agentId, false, latencyMs);
    orchestrator.recordUsage({
      agentId: input.agentId,
      provider: result.providerUsed,
      model: result.modelUsed,
      source: 'direct_chat',
      taskId: '',
      tokens: result.totalTokens,
      estimatedCostUsd: result.estimatedCostUsd,
    });

    let replyText = result.text;
    const failedTools = result.toolTraces.filter((t) => !t.ok && t.error);
    const missingErrors = failedTools.filter((t) => !replyText.includes(t.error!));
    if (missingErrors.length > 0) {
      const errorBlock = missingErrors.map((t) => `[Tool Error — ${t.name}]: ${t.error}`).join('\n');
      replyText = replyText ? `${replyText}\n\n${errorBlock}` : errorBlock;
    }

    return {
      agentId: input.agentId,
      language,
      reply: replyText,
      tokenUsage: result.totalTokens,
      estimatedCostUsd: result.estimatedCostUsd,
      latencyMs,
      sources: result.sources,
      toolCalls: result.toolTraces.map((t) => ({ name: t.name, ok: t.ok, ...(t.error ? { error: t.error } : {}) })),
    };
  } catch (chatErr) {
    orchestrator.clearDirectChatAbort(input.agentId, chatAbort);
    orchestrator.markDirectChatActivity(input.agentId, false);
    if (chatAbort.signal.aborted) {
      return { agentId: input.agentId, language, stopped: true, reply: '', tokenUsage: 0, estimatedCostUsd: 0, latencyMs: Date.now() - chatStartMs };
    }
    throw chatErr;
  }
}

// ---------------------------------------------------------------------------
// PDF text (the shared parser hands PDFs to Gemini as files; Claude reads text here)
// ---------------------------------------------------------------------------

async function pdfToText(base64: string): Promise<string> {
  // Load the PDF engine's worker code on the page itself (no separate worker file to serve).
  await import('pdfjs-dist/build/pdf.worker.min.mjs');
  const pdfjs = await import('pdfjs-dist');
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const doc = await pdfjs.getDocument({ data: bytes }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, 60); p += 1) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    const line = content.items.map((it) => ('str' in it ? it.str : '')).join(' ');
    pages.push(`[Page ${p}] ${line.replace(/\s+/g, ' ').trim()}`);
    if (pages.join('\n').length > 24000) break;
  }
  return pages.join('\n').slice(0, 24000);
}

// ---------------------------------------------------------------------------
// Routes (same paths and answers as server.ts)
// ---------------------------------------------------------------------------

type Body = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Handler = (p: { params: string[]; body: Body; query: URLSearchParams }) => Promise<[number, unknown]> | [number, unknown];
const routes: Array<[string, RegExp, Handler]> = [];
const route = (method: string, pattern: RegExp, handler: Handler) => routes.push([method, pattern, handler]);
const approverOf = (b: Body) => (typeof b.approver === 'string' ? b.approver.trim().slice(0, 120) : undefined);

route('GET', /^\/api\/state$/, () => [200, { capabilities: getServerCapabilities(), ...orchestrator.getSnapshot() }]);

route('GET', /^\/api\/mcp\/info$/, () => [
  200,
  { endpointUrl: '', apiKeyConfigured: false, protocolVersions: [], authHeaders: [], tools: [], claudeEdition: true },
]);

route('GET', /^\/api\/missions$/, () => [200, { runs: orchestrator.getSnapshot().runs }]);

route('GET', /^\/api\/missions\/([^/]+)$/, ({ params }) => {
  const run = orchestrator.getRun(params[0]);
  return run ? [200, run] : [404, { error: 'Mission not found.' }];
});

route('POST', /^\/api\/missions$/, ({ body }) => {
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt || prompt.length > 4000) return [400, { error: 'Prompt must be between 1 and 4000 characters.' }];
  const language: SupportedLanguage = body.language === 'km' || /[ក-៿]/.test(prompt) ? 'km' : 'en';
  const allowed = new Set<TaskPriority>(['low', 'medium', 'high', 'critical']);
  const priority: TaskPriority = allowed.has(body.priority) ? body.priority : 'medium';
  if (body.project?.id) latestProjectId = String(body.project.id);
  const run = orchestrator.startMission({
    prompt,
    language,
    priority,
    project: body.project ?? null,
    memories: Array.isArray(body.memories) ? body.memories.slice(0, 60) : [],
    attachments: Array.isArray(body.attachments) ? body.attachments.slice(0, 4) : [],
    agentOverrides: body.agentOverrides,
  });
  return [201, run];
});

route('POST', /^\/api\/missions\/([^/]+)\/approve$/, ({ params, body }) => {
  const approved = Boolean(body.approved);
  const ok = orchestrator.resolveApproval(params[0], approved, approverOf(body));
  return ok ? [200, { ok: true, approved }] : [404, { error: 'No pending approval checkpoint found for this mission.' }];
});

route('POST', /^\/api\/missions\/([^/]+)\/stage$/, ({ params, body }) => {
  if (!body.stage) return [400, { error: 'stage is required.' }];
  const result = orchestrator.setMissionStage(params[0], body.stage as MissionStage, approverOf(body));
  return result.ok ? [200, { ok: true, run: result.run }] : [400, { error: result.error || 'Could not update mission stage.' }];
});

route('POST', /^\/api\/missions\/([^/]+)\/dod$/, ({ params, body }) => {
  if (!body.dod || typeof body.dod !== 'object') return [400, { error: 'dod object is required.' }];
  const result = orchestrator.updateMissionDod(params[0], body.dod as Partial<DefinitionOfDone>, approverOf(body));
  return result.ok ? [200, { ok: true, run: result.run }] : [404, { error: result.error || 'Could not update Definition of Done.' }];
});

route('POST', /^\/api\/missions\/([^/]+)\/close$/, ({ params, body }) => {
  const result = orchestrator.closeMissionTasks(params[0], approverOf(body));
  return result.ok
    ? [200, { ok: true, run: result.run }]
    : [400, { error: result.error || 'Cannot close tasks until Definition of Done is complete.' }];
});

route('POST', /^\/api\/missions\/([^/]+)\/cancel$/, ({ params }) => {
  const ok = orchestrator.cancelMission(params[0]);
  return ok ? [200, { ok: true }] : [404, { error: 'Active mission not found or already finished.' }];
});

route('POST', /^\/api\/missions\/([^/]+)\/fix-ci$/, () => [400, { error: GITHUB_UNAVAILABLE }]);

route('POST', /^\/api\/agents\/([^/]+)\/chat$/, async ({ params, body }) => {
  const agentId = params[0] as AgentId;
  if (!DEFAULT_AGENTS.some((a) => a.id === agentId)) return [404, { error: 'Unknown agent ID.' }];
  const message = typeof body.message === 'string' ? body.message.trim() : '';
  if (!message || message.length > 4000) return [400, { error: 'Message must be between 1 and 4000 characters.' }];
  try {
    const out = await directChat({
      agentId,
      message,
      language: body.language,
      history: body.history,
      project: body.project,
      memories: body.memories,
      attachments: body.attachments,
      override: body.override,
    });
    return [200, out];
  } catch (err) {
    return [500, { error: err instanceof Error ? err.message : 'Agent chat failed.' }];
  }
});

route('POST', /^\/api\/agents\/([^/]+)\/stop$/, ({ params }) => {
  const agentId = params[0] as AgentId;
  if (!DEFAULT_AGENTS.some((a) => a.id === agentId)) return [404, { error: 'Unknown agent ID.' }];
  return [200, { ok: true, agentId, stopped: orchestrator.stopAgent(agentId) }];
});

route('POST', /^\/api\/files\/parse$/, async ({ body }) => {
  const files = body.files as Array<{ name?: string; mimeType?: string; base64Data?: string }>;
  if (!Array.isArray(files) || files.length === 0 || files.length > 4) return [400, { error: 'Upload between 1 and 4 files at a time.' }];
  try {
    const parsed: UploadedAttachment[] = [];
    for (const f of files) {
      if (!f || typeof f.name !== 'string' || typeof f.base64Data !== 'string') return [400, { error: 'Invalid file upload payload.' }];
      const item = await parseUploadedFilePayload({ name: f.name, mimeType: f.mimeType, base64Data: f.base64Data });
      if (item.kind === 'pdf' && item.base64Data) {
        const text = await pdfToText(item.base64Data);
        if (!text.replace(/\[Page \d+\]/g, '').trim()) {
          return [400, { error: `"${item.name}" has no readable text (it may be a scan). Attach page images instead.` }];
        }
        item.textContent = text;
        delete item.base64Data;
      }
      parsed.push(item);
    }
    return [200, { attachments: parsed }];
  } catch (err) {
    return [400, { error: err instanceof Error ? err.message : 'Could not parse uploaded file.' }];
  }
});

route('POST', /^\/api\/github\/pr\/reject$/, ({ body }) => {
  if (!body.runId) return [400, { error: 'runId is required.' }];
  orchestrator.recordPullRequestRejected(String(body.runId), approverOf(body));
  return [200, { ok: true }];
});
route('POST', /^\/api\/github\/(inspect|pr|pr\/merge)$/, () => [400, { error: GITHUB_UNAVAILABLE }]);
route('GET', /^\/api\/github\/actions$/, () => [400, { error: GITHUB_UNAVAILABLE }]);

route('GET', /^\/api\/workspace$/, () => [403, { error: 'The local workspace is not available when the HQ runs inside Claude.' }]);

route('POST', /^\/api\/security\/scan$/, ({ body }) => {
  const code = body.code;
  if (typeof code !== 'string' || code.length === 0 || code.length > 50000) {
    return [400, { error: 'Provide source code between 1 and 50,000 characters.' }];
  }
  return [200, { findings: runStaticSecurityScan(code), scannedLines: code.split('\n').length }];
});

route('POST', /^\/api\/memory\/embed$/, async ({ body }) => {
  if (typeof body.text !== 'string' || !body.text.trim()) return [400, { error: 'Text is required for embedding.' }];
  return [200, { embedding: await generateTextEmbedding(body.text) }];
});

route('POST', /^\/api\/memory\/search$/, async ({ body }) => {
  if (!body.query || typeof body.query !== 'string') return [400, { error: 'Search query is required.' }];
  const list = Array.isArray(body.memories) ? body.memories : [];
  const queryEmbedding = await generateTextEmbedding(body.query);
  return [200, { results: rankMemoriesByQuery(list, body.query, queryEmbedding, 8), semanticUsed: true }];
});

route('POST', /^\/api\/voice\/(tts|transcribe)$/, () => [501, { error: 'Voice runs through Claude directly in this edition.' }]);

async function handle(method: string, url: URL, init?: RequestInit): Promise<Response> {
  let body: Body = {};
  if (init?.body && typeof init.body === 'string') {
    try {
      body = JSON.parse(init.body);
    } catch {
      body = {};
    }
  }
  for (const [m, re, h] of routes) {
    if (m !== method) continue;
    const match = url.pathname.match(re);
    if (!match) continue;
    try {
      const [status, data] = await h({ params: match.slice(1).map(decodeURIComponent), body, query: url.searchParams });
      return new Response(JSON.stringify(data ?? {}), { status, headers: { 'Content-Type': 'application/json' } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Request failed.';
      return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  }
  return new Response(JSON.stringify({ error: `No route for ${method} ${url.pathname}` }), {
    status: 404,
    headers: { 'Content-Type': 'application/json' },
  });
}

// ---------------------------------------------------------------------------
// Install
// ---------------------------------------------------------------------------

export function installInPageServer() {
  orchestrator = new MultiAgentOrchestrator(broadcast);

  const realFetch = window.fetch.bind(window);
  window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(href, window.location.href);
    if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) {
      const method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase();
      return handle(method, url, init);
    }
    if (/(^|\.)github(usercontent)?\.com$/.test(url.hostname)) {
      throw new TypeError(GITHUB_UNAVAILABLE);
    }
    return realFetch(input as RequestInfo, init);
  }) as typeof window.fetch;

  const RealWebSocket = window.WebSocket;
  const Patched = function (this: unknown, url: string | URL, protocols?: string | string[]) {
    const u = new URL(String(url), window.location.href);
    if (u.pathname === '/ws') return new InPageSocket(u.href);
    return new RealWebSocket(url, protocols);
  } as unknown as typeof WebSocket;
  Object.assign(Patched, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
  window.WebSocket = Patched;

  return orchestrator;
}
