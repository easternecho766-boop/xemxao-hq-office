// Claude edition replacement for src/lib/firebase.ts. Same exports and record shapes,
// but the data lives in the Claude artifact's own database (the `db` capability), so it
// survives reloads with no Firebase project and no Google sign-in. If the database is not
// available (for example a preview outside Claude), it falls back to this browser's storage.

import { claudeAuth, GoogleAuthProvider, OWNER, signInWithPopup, signOut } from './shims/auth.ts';
import { useCapabilityWithin } from './runtime.ts';
import type {
  AgentId,
  AgentProfile,
  AuditEvent,
  BoardColumn,
  BoardTask,
  ConversationMessage,
  DefinitionOfDone,
  MemoryRecord,
  MissionStage,
  ModelProvider,
  OrchestrationRun,
  ProjectRecord,
  SupportedLanguage,
  TaskPriority,
  UsageLogRecord,
} from '../shared/types.ts';
import { DEFAULT_DOD } from '../shared/types.ts';

// ---------------------------------------------------------------------------
// Storage backends
// ---------------------------------------------------------------------------

type Data = Record<string, unknown>;
interface Row {
  id: string;
  data: Data;
}
interface Backend {
  kind: 'claude-db' | 'browser';
  list(col: string): Promise<{ rows: Row[]; confirmed: boolean }>;
  get(col: string, id: string): Promise<Data | null>;
  set(col: string, id: string, data: Data): Promise<void>;
  merge(col: string, id: string, patch: Data): Promise<void>;
  remove(col: string, id: string): Promise<void>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function makeDbBackend(db: any): Backend {
  const queues = new Map<string, Promise<unknown>>();
  const serial = <T>(key: string, job: () => Promise<T>): Promise<T> => {
    const prev = queues.get(key) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(job);
    queues.set(key, next);
    return next;
  };
  const retryOnce = async <T>(job: () => Promise<T>): Promise<T> => {
    try {
      return await job();
    } catch (err) {
      if ((err as { code?: string })?.code === 'unavailable') {
        await new Promise((r) => setTimeout(r, 400 + Math.random() * 600));
        return job();
      }
      throw err;
    }
  };
  return {
    kind: 'claude-db',
    async list(col) {
      const snap: any = await retryOnce(() => db.collection(col).limit(1000).get());
      return {
        rows: (snap.docs as any[]).filter((d) => d.exists).map((d) => ({ id: d.id, data: { ...(d.data() || {}) } })),
        confirmed: !snap.metadata?.fromCache,
      };
    },
    async get(col, id) {
      const snap: any = await retryOnce(() => db.doc(`${col}/${id}`).get());
      return snap.exists ? { ...(snap.data() || {}) } : null;
    },
    set(col, id, data) {
      return serial(`${col}/${id}`, () => retryOnce(() => db.doc(`${col}/${id}`).set(data)));
    },
    merge(col, id, patch) {
      return serial(`${col}/${id}`, () => retryOnce(() => db.doc(`${col}/${id}`).update(patch)));
    },
    remove(col, id) {
      return serial(`${col}/${id}`, () => retryOnce(() => db.doc(`${col}/${id}`).delete()));
    },
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

function makeBrowserBackend(): Backend {
  const mem = new Map<string, Map<string, Data>>();
  const key = (col: string) => `xemxao-hq:${col}`;
  const load = (col: string): Map<string, Data> => {
    if (!mem.has(col)) {
      let parsed: Record<string, Data> = {};
      try {
        parsed = JSON.parse(localStorage.getItem(key(col)) || '{}');
      } catch {
        parsed = {};
      }
      mem.set(col, new Map(Object.entries(parsed)));
    }
    return mem.get(col)!;
  };
  const save = (col: string) => {
    try {
      localStorage.setItem(key(col), JSON.stringify(Object.fromEntries(load(col))));
    } catch {
      // Storage full or blocked: keep the in-memory copy for this visit.
    }
  };
  return {
    kind: 'browser',
    async list(col) {
      return { rows: Array.from(load(col), ([id, data]) => ({ id, data: { ...data } })), confirmed: true };
    },
    async get(col, id) {
      const d = load(col).get(id);
      return d ? { ...d } : null;
    },
    async set(col, id, data) {
      load(col).set(id, JSON.parse(JSON.stringify(data)));
      save(col);
    },
    async merge(col, id, patch) {
      const cur = load(col).get(id);
      if (!cur) throw new Error(`Document ${col}/${id} does not exist.`);
      load(col).set(id, { ...cur, ...JSON.parse(JSON.stringify(patch)) });
      save(col);
    },
    async remove(col, id) {
      load(col).delete(id);
      save(col);
    },
  };
}

let backendPromise: Promise<Backend> | null = null;
function backend(): Promise<Backend> {
  if (!backendPromise) {
    backendPromise = useCapabilityWithin('db', 15000).then((db) => (db ? makeDbBackend(db) : makeBrowserBackend()));
  }
  return backendPromise;
}

export async function getStorageKind(): Promise<Backend['kind']> {
  return (await backend()).kind;
}

/** Low-level helpers for the in-page server (agent memory, seeding checks). */
export const storage = {
  list: async (col: string) => (await backend()).list(col),
  get: async (col: string, id: string) => (await backend()).get(col, id),
  set: async (col: string, id: string, data: Data) => (await backend()).set(col, id, data),
  merge: async (col: string, id: string, patch: Data) => (await backend()).merge(col, id, patch),
  remove: async (col: string, id: string) => (await backend()).remove(col, id),
};

// ---------------------------------------------------------------------------
// Same public surface as src/lib/firebase.ts
// ---------------------------------------------------------------------------

const VALID_STAGES = new Set<MissionStage>(['requirements', 'design', 'code', 'review', 'test', 'staging', 'uat', 'release']);

function parseDod(raw: unknown): DefinitionOfDone {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_DOD };
  const obj = raw as Record<string, unknown>;
  return {
    codeReviewed: Boolean(obj.codeReviewed),
    testsPass: Boolean(obj.testsPass),
    docsUpdated: Boolean(obj.docsUpdated),
    productOwnerApproved: Boolean(obj.productOwnerApproved),
  };
}

export const db = null;
export const auth = claudeAuth;
export const googleProvider = new GoogleAuthProvider();

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: Record<string, unknown>;
}

function describeStoreError(error: unknown): string {
  const e = error as { code?: string; message?: string };
  if (e?.code === 'quota_exceeded') return 'The HQ database is full. Delete old missions or memories, then try again.';
  if (e?.code === 'invalid_argument') return 'This item could not be saved (it may be too large, or you have view-only access).';
  if (e?.code === 'revoked' || e?.code === 'not_granted') return 'Saving is not available in this view of the HQ.';
  return e?.message || String(error);
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const msg = describeStoreError(error);
  console.error('HQ storage error:', operationType, path, msg);
  throw new Error(msg);
}

export async function signInWithGoogle() {
  return signInWithPopup();
}

export async function signOutUser() {
  return signOut();
}

function toMs(ts: unknown): number {
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  return Date.now();
}

const now = () => Date.now();

function cleanDocId(prefix: string, raw?: string): string {
  const safe = (raw || `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return safe || `${prefix}_${Date.now()}`;
}

async function upsert(col: string, id: string, payload: Data, onUpdate?: (existing: Data) => Data | null) {
  const b = await backend();
  const existing = await b.get(col, id);
  if (!existing) {
    await b.set(col, id, { ...payload, createdAt: now() });
    return;
  }
  const patch = onUpdate ? onUpdate(existing) : payload;
  if (patch) await b.merge(col, id, patch);
}

/** Drop the oldest documents of an ever-growing collection so it stays small. */
async function prune(col: string, rows: Row[], keep: number, confirmed: boolean) {
  if (!confirmed || rows.length <= keep) return;
  const b = await backend();
  const sorted = [...rows].sort((a, b2) => toMs(b2.data.createdAt) - toMs(a.data.createdAt));
  for (const row of sorted.slice(keep)) {
    try {
      await b.remove(col, row.id);
    } catch {
      break;
    }
  }
}

export async function syncUserProfile(uid: string, displayName: string, languagePref: SupportedLanguage) {
  try {
    await upsert('users', uid, {
      uid,
      displayName: (displayName || 'HQ Owner').slice(0, 120),
      languagePref,
      updatedAt: now(),
    });
  } catch (error) {
    // A view-only visitor cannot write; that should not block loading the HQ.
    console.warn('Profile sync skipped:', describeStoreError(error));
  }
}

const mapProject = (id: string, data: Data): ProjectRecord => ({
  id,
  name: String(data.name || ''),
  sourceType: data.sourceType === 'local' ? 'local' : 'github',
  repoFullName: String(data.repoFullName || ''),
  defaultBranch: String(data.defaultBranch || 'main'),
  stack: String(data.stack || ''),
  description: String(data.description || ''),
  architectureNotes: String(data.architectureNotes || ''),
  codingStandards: String(data.codingStandards || ''),
  projectRules: String(data.projectRules || ''),
  keyDecisions: String(data.keyDecisions || ''),
  createdAtMs: toMs(data.createdAt),
  updatedAtMs: toMs(data.updatedAt),
});

export async function loadUserProjects(_uid: string): Promise<ProjectRecord[]> {
  try {
    const { rows } = await (await backend()).list('projects');
    return rows.map((r) => mapProject(r.id, r.data)).sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 40);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'projects');
  }
}

export async function saveUserProject(uid: string, project: Omit<ProjectRecord, 'createdAtMs' | 'updatedAtMs'>) {
  const id = cleanDocId('proj', project.id);
  try {
    await upsert('projects', id, {
      ownerId: uid,
      name: project.name.trim().slice(0, 120) || 'Untitled Project',
      sourceType: project.sourceType,
      repoFullName: project.repoFullName.trim().slice(0, 200),
      defaultBranch: (project.defaultBranch.trim() || 'main').slice(0, 80),
      stack: project.stack.trim().slice(0, 200),
      description: project.description.trim().slice(0, 1000),
      architectureNotes: project.architectureNotes.trim().slice(0, 8000),
      codingStandards: project.codingStandards.trim().slice(0, 4000),
      projectRules: (project.projectRules || '').trim().slice(0, 4000),
      keyDecisions: (project.keyDecisions || '').trim().slice(0, 6000),
      updatedAt: now(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${id}`);
  }
}

export async function deleteUserProject(projectId: string) {
  try {
    await (await backend()).remove('projects', projectId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
  }
}

export async function loadAgentConfigs(_uid: string): Promise<Partial<Record<AgentId, Partial<AgentProfile>>>> {
  try {
    const { rows } = await (await backend()).list('agentConfigs');
    const result: Partial<Record<AgentId, Partial<AgentProfile>>> = {};
    for (const { data } of rows) {
      const agentId = data.agentId as AgentId;
      const model = String(data.model || '');
      result[agentId] = {
        name: String(data.displayName || ''),
        roleTitle: String(data.roleTitle || ''),
        provider: 'claude',
        model: model.startsWith('claude-') && !/\d{8}$/.test(model) ? model : 'claude-default',
        systemPrompt: String(data.systemPrompt || ''),
        enabled: Boolean(data.enabled),
        allowedTools: Array.isArray(data.allowedTools) ? data.allowedTools.map(String) : [],
      };
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'agentConfigs');
  }
}

export async function saveAgentConfig(uid: string, profile: AgentProfile) {
  const id = cleanDocId(`cfg_${profile.id}`, `cfg_${profile.id}`);
  try {
    await upsert('agentConfigs', id, {
      ownerId: uid,
      agentId: profile.id,
      displayName: profile.name.trim().slice(0, 80),
      roleTitle: profile.roleTitle.trim().slice(0, 100),
      provider: 'claude' as ModelProvider,
      model: profile.model.trim().slice(0, 80),
      systemPrompt: profile.systemPrompt.trim().slice(0, 4000),
      enabled: Boolean(profile.enabled),
      allowedTools: profile.allowedTools.slice(0, 12).map((t) => t.slice(0, 80)),
      updatedAt: now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `agentConfigs/${id}`);
  }
}

const mapMemory = (id: string, data: Data): MemoryRecord => ({
  id,
  scope: (data.scope || 'project') as MemoryRecord['scope'],
  projectId: String(data.projectId || ''),
  agentId: String(data.agentId || ''),
  category: (data.category || 'architecture') as MemoryRecord['category'],
  title: String(data.title || ''),
  content: String(data.content || ''),
  validated: Boolean(data.validated),
  embedding: Array.isArray(data.embedding) ? data.embedding.map(Number) : undefined,
  createdAtMs: toMs(data.createdAt),
  updatedAtMs: toMs(data.updatedAt),
});

export async function loadUserMemories(_uid: string): Promise<MemoryRecord[]> {
  try {
    const { rows } = await (await backend()).list('memories');
    return rows
      .map((r) => mapMemory(r.id, r.data))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, 300);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'memories');
  }
}

export async function saveUserMemory(uid: string, memory: Omit<MemoryRecord, 'createdAtMs' | 'updatedAtMs'>) {
  const id = cleanDocId('mem', memory.id);
  try {
    const payload: Data = {
      ownerId: uid,
      scope: memory.scope,
      projectId: (memory.projectId || '').slice(0, 128),
      agentId: (memory.agentId || '').slice(0, 64),
      category: memory.category,
      title: memory.title.trim().slice(0, 200),
      content: memory.content.trim().slice(0, 8000),
      validated: Boolean(memory.validated),
      updatedAt: now(),
    };
    if (Array.isArray(memory.embedding) && memory.embedding.length > 0) {
      payload.embedding = memory.embedding.slice(0, 512);
    }
    await upsert('memories', id, payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `memories/${id}`);
  }
}

export async function deleteUserMemory(memoryId: string) {
  try {
    await (await backend()).remove('memories', memoryId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `memories/${memoryId}`);
  }
}

/** Keep a full copy of each mission (plan, every agent's output, messages) under the document limit. */
function compactRun(run: OrchestrationRun): Data {
  const clone = JSON.parse(JSON.stringify(run)) as OrchestrationRun & Data;
  const fit = (limit: number) => {
    clone.finalReport = String(clone.finalReport || '').slice(0, limit * 2);
    for (const s of clone.subtasks || []) {
      if (typeof s.output === 'string') s.output = s.output.slice(0, limit);
    }
    clone.messages = (clone.messages || []).slice(-40).map((m) => ({ ...m, content: String(m.content || '').slice(0, 1500) }));
    clone.auditEvents = (clone.auditEvents || []).slice(-40);
    if (clone.prProposal && Array.isArray(clone.prProposal.files)) {
      clone.prProposal.files = clone.prProposal.files.map((f) => ({ ...f, content: String(f.content || '').slice(0, limit * 2) }));
    }
  };
  for (const limit of [16000, 8000, 3000, 1200]) {
    fit(limit);
    if (JSON.stringify(clone).length < 180_000) break;
  }
  return clone as Data;
}

export async function loadUserTasks(_uid: string): Promise<OrchestrationRun[]> {
  try {
    const { rows } = await (await backend()).list('tasks');
    return rows
      .map(({ id, data }) => {
        const rawStage = String(data.currentStage || 'requirements') as MissionStage;
        const full = (data.full && typeof data.full === 'object' ? data.full : null) as OrchestrationRun | null;
        let status = (data.status || 'completed') as OrchestrationRun['status'];
        let finalReport = String(data.finalReport || full?.finalReport || '');
        // A mission still marked as running was cut off when the page closed.
        if (['pending', 'planning', 'running'].includes(status)) {
          status = 'cancelled';
          finalReport = finalReport || 'This mission stopped when the HQ page was closed. Start it again to continue.';
        }
        const base: OrchestrationRun = {
          id,
          title: String(data.title || 'Engineering Mission'),
          prompt: String(data.prompt || ''),
          language: (data.language === 'km' ? 'km' : 'en') as SupportedLanguage,
          priority: (data.priority || 'medium') as OrchestrationRun['priority'],
          projectId: String(data.projectId || ''),
          status,
          currentStage: VALID_STAGES.has(rawStage) ? rawStage : 'requirements',
          dod: parseDod(data.dod),
          planSummary: '',
          assignedAgents: Array.isArray(data.assignedAgents) ? (data.assignedAgents as AgentId[]) : (['manager'] as AgentId[]),
          subtasks: [],
          messages: [],
          finalReport,
          pendingApproval: null,
          tokenUsage: Number(data.tokenUsage || 0),
          estimatedCostUsd: Number(data.estimatedCostUsd || 0),
          durationMs: Number(data.durationMs || 0),
          startedAt: toMs(data.createdAt),
          completedAt: toMs(data.updatedAt),
          auditEvents: [],
        };
        if (!full) return base;
        return {
          ...full,
          id,
          status,
          finalReport,
          currentStage: base.currentStage,
          dod: base.dod,
          pendingApproval: null,
        } as OrchestrationRun;
      })
      .sort((a, b) => b.startedAt - a.startedAt)
      .slice(0, 60);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tasks');
  }
}

export async function persistRunToFirestore(uid: string, run: OrchestrationRun) {
  const id = cleanDocId('run', run.id);
  try {
    const approvalStatus = run.pendingApproval
      ? 'pending'
      : run.auditEvents.some((a) => a.decision === 'approved')
        ? 'approved'
        : run.auditEvents.some((a) => a.decision === 'rejected')
          ? 'rejected'
          : 'none';
    const payload: Data = {
      ownerId: uid,
      projectId: (run.projectId || '').slice(0, 128),
      title: (run.title || 'Engineering Mission').slice(0, 200),
      prompt: (run.prompt || '').slice(0, 4000),
      language: run.language,
      priority: run.priority,
      status: run.status,
      currentStage: VALID_STAGES.has(run.currentStage) ? run.currentStage : 'requirements',
      dod: parseDod(run.dod),
      assignedAgents: run.assignedAgents.slice(0, 10),
      finalReport: (run.finalReport || '').slice(0, 16000),
      approvalRequired: Boolean(run.pendingApproval || approvalStatus !== 'none'),
      approvalReason: (run.pendingApproval?.reason || '').slice(0, 600),
      approvalStatus,
      tokenUsage: Math.max(0, Math.round(run.tokenUsage || 0)),
      estimatedCostUsd: Math.max(0, Number(run.estimatedCostUsd || 0)),
      durationMs: Math.max(0, Math.round(run.durationMs || 0)),
      full: compactRun(run),
      updatedAt: now(),
    };
    await upsert('tasks', id, payload, (existing) => {
      if (['completed', 'failed', 'cancelled'].includes(String(existing.status))) {
        // Still allow updating post-completion stage / DoD checklist on finished missions
        return { currentStage: payload.currentStage, dod: payload.dod, full: payload.full, updatedAt: now() };
      }
      const { ownerId: _o, title: _t, prompt: _p, language: _l, priority: _pr, projectId: _pid, ...updatable } = payload;
      return updatable;
    });
  } catch (error) {
    console.warn('Mission save skipped:', describeStoreError(error));
  }
}

export async function loadConversations(_uid: string): Promise<ConversationMessage[]> {
  try {
    const { rows, confirmed } = await (await backend()).list('conversations');
    void prune('conversations', rows, 400, confirmed);
    return rows
      .map(({ id, data }) => ({
        id,
        taskId: String(data.taskId || ''),
        agentId: (data.agentId || 'manager') as AgentId,
        sender: (data.sender || 'user') as ConversationMessage['sender'],
        language: (data.language === 'km' ? 'km' : 'en') as SupportedLanguage,
        content: String(data.content || ''),
        timestamp: toMs(data.createdAt),
      }))
      .sort((a, b) => a.timestamp - b.timestamp)
      .slice(-400);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversations');
  }
}

export async function appendConversationMessage(uid: string, msg: Omit<ConversationMessage, 'timestamp'>) {
  const id = cleanDocId('conv', msg.id);
  try {
    await (await backend()).set('conversations', id, {
      ownerId: uid,
      taskId: (msg.taskId || '').slice(0, 128),
      agentId: msg.agentId.slice(0, 64),
      sender: msg.sender,
      language: msg.language,
      content: msg.content.slice(0, 12000),
      createdAt: now(),
    });
  } catch (error) {
    console.warn('Conversation save skipped:', describeStoreError(error));
  }
}

export async function loadAuditLogs(_uid: string): Promise<AuditEvent[]> {
  try {
    const { rows, confirmed } = await (await backend()).list('auditLogs');
    void prune('auditLogs', rows, 250, confirmed);
    return rows
      .map(({ id, data }) => ({
        id,
        agentId: (data.agentId || 'system') as AgentId | 'system',
        taskId: String(data.taskId || ''),
        action: String(data.action || ''),
        riskLevel: (data.riskLevel || 'low') as AuditEvent['riskLevel'],
        decision: (data.decision || 'executed') as AuditEvent['decision'],
        detail: String(data.detail || ''),
        approvedBy: data.approvedBy ? String(data.approvedBy) : undefined,
        timestamp: toMs(data.createdAt),
      }))
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, 250);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function appendAuditEvent(uid: string, ev: Omit<AuditEvent, 'timestamp'>) {
  const id = cleanDocId('aud', ev.id);
  try {
    const docData: Data = {
      ownerId: uid,
      agentId: String(ev.agentId).slice(0, 64),
      taskId: (ev.taskId || '').slice(0, 128),
      action: ev.action.slice(0, 200),
      riskLevel: ev.riskLevel,
      decision: ev.decision,
      detail: ev.detail.slice(0, 2000),
      createdAt: now(),
    };
    if (ev.approvedBy) docData.approvedBy = String(ev.approvedBy).slice(0, 160);
    await (await backend()).set('auditLogs', id, docData);
  } catch (error) {
    console.warn('Audit save skipped:', describeStoreError(error));
  }
}

export async function loadBoardTasks(_uid: string): Promise<BoardTask[]> {
  try {
    const { rows } = await (await backend()).list('boardTasks');
    return rows
      .map(({ id, data }) => ({
        id,
        title: String(data.title || 'Untitled Task'),
        description: String(data.description || ''),
        column: (['todo', 'in_progress', 'review', 'done'].includes(String(data.column)) ? data.column : 'todo') as BoardColumn,
        assignedAgent: (data.assignedAgent || 'developer') as AgentId,
        priority: (data.priority || 'medium') as TaskPriority,
        projectId: String(data.projectId || ''),
        missionId: String(data.missionId || ''),
        subtaskId: String(data.subtaskId || ''),
        prUrl: String(data.prUrl || ''),
        ciStatus: (['none', 'queued', 'in_progress', 'passed', 'failed'].includes(String(data.ciStatus))
          ? data.ciStatus
          : 'none') as BoardTask['ciStatus'],
        dod: parseDod(data.dod),
        createdAtMs: toMs(data.createdAt),
        updatedAtMs: toMs(data.updatedAt),
      }))
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
      .slice(0, 200);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'boardTasks');
  }
}

export async function saveBoardTask(uid: string, task: Omit<BoardTask, 'createdAtMs' | 'updatedAtMs'>) {
  const id = cleanDocId('board', task.id);
  try {
    const payload: Data = {
      ownerId: uid,
      title: (task.title || 'Engineering Task').trim().slice(0, 200),
      description: (task.description || '').trim().slice(0, 2000),
      column: task.column,
      assignedAgent: task.assignedAgent,
      priority: task.priority,
      projectId: (task.projectId || '').slice(0, 128),
      missionId: (task.missionId || '').slice(0, 128),
      subtaskId: (task.subtaskId || '').slice(0, 128),
      prUrl: (task.prUrl || '').slice(0, 400),
      ciStatus: task.ciStatus || 'none',
      dod: parseDod(task.dod),
      updatedAt: now(),
    };
    await upsert('boardTasks', id, payload, () => {
      const { ownerId: _o, missionId: _m, subtaskId: _s, ...updatable } = payload;
      return updatable;
    });
    return id;
  } catch (error) {
    console.warn('Board task save skipped:', describeStoreError(error));
    return id;
  }
}

export async function deleteBoardTask(boardTaskId: string) {
  try {
    await (await backend()).remove('boardTasks', boardTaskId);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `boardTasks/${boardTaskId}`);
  }
}

export async function loadUsageLogs(_uid: string): Promise<UsageLogRecord[]> {
  try {
    const { rows, confirmed } = await (await backend()).list('usageLogs');
    void prune('usageLogs', rows, 500, confirmed);
    return rows
      .map(({ id, data }) => {
        const ts = toMs(data.createdAt);
        return {
          id,
          agentId: (data.agentId || 'manager') as AgentId,
          provider: 'claude' as ModelProvider,
          model: String(data.model || 'claude-default'),
          source: (['mission_plan', 'mission_subtask', 'mission_report', 'direct_chat'].includes(String(data.source))
            ? data.source
            : 'mission_subtask') as UsageLogRecord['source'],
          taskId: String(data.taskId || ''),
          calls: Math.max(1, Number(data.calls || 1)),
          tokens: Math.max(0, Number(data.tokens || 0)),
          estimatedCostUsd: Math.max(0, Number(data.estimatedCostUsd || 0)),
          dayKey: String(data.dayKey || new Date(ts).toISOString().slice(0, 10)),
          timestamp: ts,
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    console.warn('Usage logs load warning:', describeStoreError(error));
    return [];
  }
}

export async function appendUsageLog(uid: string, entry: UsageLogRecord) {
  const id = cleanDocId('use', entry.id);
  try {
    await (await backend()).set('usageLogs', id, {
      ownerId: uid,
      agentId: entry.agentId,
      provider: entry.provider,
      model: entry.model.slice(0, 80),
      source: entry.source,
      taskId: (entry.taskId || '').slice(0, 128),
      calls: Math.max(1, Math.round(entry.calls || 1)),
      tokens: Math.max(0, Math.round(entry.tokens || 0)),
      estimatedCostUsd: Math.max(0, Number(entry.estimatedCostUsd || 0)),
      dayKey: (entry.dayKey || new Date().toISOString().slice(0, 10)).slice(0, 16),
      createdAt: now(),
    });
  } catch (error) {
    console.warn('Usage log save skipped:', describeStoreError(error));
  }
}

export { OWNER };
