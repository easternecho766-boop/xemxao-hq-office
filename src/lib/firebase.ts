import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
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

const VALID_STAGES = new Set<MissionStage>([
  'requirements',
  'design',
  'code',
  'review',
  'test',
  'staging',
  'uat',
  'release',
]);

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

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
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
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Mandatory startup connectivity check
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}
void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return signOut(auth);
}

function toMs(ts: unknown): number {
  if (ts instanceof Timestamp) return ts.toMillis();
  if (typeof ts === 'number') return ts;
  return Date.now();
}

function cleanDocId(prefix: string, raw?: string): string {
  const safe = (raw || `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return safe || `${prefix}_${Date.now()}`;
}

export async function syncUserProfile(uid: string, displayName: string, languagePref: SupportedLanguage) {
  const ref = doc(db, 'users', uid);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        displayName: (displayName || 'HQ Owner').slice(0, 120),
        languagePref,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: (displayName || 'HQ Owner').slice(0, 120),
        languagePref,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function loadUserProjects(uid: string): Promise<ProjectRecord[]> {
  const mapProjectDoc = (d: { id: string; data: () => Record<string, unknown> }): ProjectRecord => {
    const data = d.data();
    return {
      id: d.id,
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
    };
  };

  try {
    const q = query(collection(db, 'projects'), where('ownerId', '==', uid), orderBy('updatedAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map(mapProjectDoc);
  } catch {
    // Fallback query without composite index if index is still building
    try {
      const fallbackQ = query(collection(db, 'projects'), where('ownerId', '==', uid), limit(40));
      const snap = await getDocs(fallbackQ);
      return snap.docs.map(mapProjectDoc).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, 'projects');
    }
  }
}

export async function saveUserProject(uid: string, project: Omit<ProjectRecord, 'createdAtMs' | 'updatedAtMs'>) {
  const id = cleanDocId('proj', project.id);
  const ref = doc(db, 'projects', id);
  try {
    const existing = await getDoc(ref);
    const payload = {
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
      updatedAt: serverTimestamp(),
    };

    if (!existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const { ownerId: _o, ...updatable } = payload;
      await updateDoc(ref, updatable);
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `projects/${id}`);
  }
}

export async function deleteUserProject(projectId: string) {
  try {
    await deleteDoc(doc(db, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `projects/${projectId}`);
  }
}

export async function loadAgentConfigs(uid: string): Promise<Partial<Record<AgentId, Partial<AgentProfile>>>> {
  try {
    const q = query(collection(db, 'agentConfigs'), where('ownerId', '==', uid), limit(10));
    const snap = await getDocs(q);
    const result: Partial<Record<AgentId, Partial<AgentProfile>>> = {};
    for (const d of snap.docs) {
      const data = d.data();
      const agentId = data.agentId as AgentId;
      result[agentId] = {
        name: String(data.displayName || ''),
        roleTitle: String(data.roleTitle || ''),
        provider: data.provider === 'claude' ? 'claude' : 'gemini',
        model: String(data.model || 'gemini-4-hydrogen'),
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
  const id = cleanDocId(`cfg_${uid.slice(0, 12)}_${profile.id}`, `cfg_${uid.slice(0, 12)}_${profile.id}`);
  const ref = doc(db, 'agentConfigs', id);
  try {
    const existing = await getDoc(ref);
    const payload = {
      ownerId: uid,
      agentId: profile.id,
      displayName: profile.name.trim().slice(0, 80),
      roleTitle: profile.roleTitle.trim().slice(0, 100),
      provider: profile.provider,
      model: profile.model.trim().slice(0, 80),
      systemPrompt: profile.systemPrompt.trim().slice(0, 4000),
      enabled: Boolean(profile.enabled),
      allowedTools: profile.allowedTools.slice(0, 12).map((t) => t.slice(0, 80)),
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const { ownerId: _o, agentId: _a, ...updatable } = payload;
      await updateDoc(ref, updatable);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `agentConfigs/${id}`);
  }
}

export async function loadUserMemories(uid: string): Promise<MemoryRecord[]> {
  try {
    const q = query(collection(db, 'memories'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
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
        };
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'memories');
  }
}

export async function saveUserMemory(uid: string, memory: Omit<MemoryRecord, 'createdAtMs' | 'updatedAtMs'>) {
  const id = cleanDocId('mem', memory.id);
  const ref = doc(db, 'memories', id);
  try {
    const existing = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      scope: memory.scope,
      projectId: (memory.projectId || '').slice(0, 128),
      agentId: (memory.agentId || '').slice(0, 64),
      category: memory.category,
      title: memory.title.trim().slice(0, 200),
      content: memory.content.trim().slice(0, 8000),
      validated: Boolean(memory.validated),
      updatedAt: serverTimestamp(),
    };
    if (Array.isArray(memory.embedding) && memory.embedding.length > 0) {
      payload.embedding = memory.embedding.slice(0, 512);
    }

    if (!existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const { ownerId: _o, ...updatable } = payload;
      await updateDoc(ref, updatable);
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `memories/${id}`);
  }
}

export async function deleteUserMemory(memoryId: string) {
  try {
    await deleteDoc(doc(db, 'memories', memoryId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `memories/${memoryId}`);
  }
}

export async function loadUserTasks(uid: string): Promise<OrchestrationRun[]> {
  try {
    const q = query(collection(db, 'tasks'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const rawStage = String(data.currentStage || 'requirements') as MissionStage;
        return {
          id: d.id,
          title: String(data.title || 'Engineering Mission'),
          prompt: String(data.prompt || ''),
          language: (data.language === 'km' ? 'km' : 'en') as SupportedLanguage,
          priority: (data.priority || 'medium') as OrchestrationRun['priority'],
          projectId: String(data.projectId || ''),
          status: (data.status || 'completed') as OrchestrationRun['status'],
          currentStage: VALID_STAGES.has(rawStage) ? rawStage : 'requirements',
          dod: parseDod(data.dod),
          planSummary: '',
          assignedAgents: Array.isArray(data.assignedAgents)
            ? (data.assignedAgents as AgentId[])
            : (['manager'] as AgentId[]),
          subtasks: [],
          messages: [],
          finalReport: String(data.finalReport || ''),
          pendingApproval: null,
          tokenUsage: Number(data.tokenUsage || 0),
          estimatedCostUsd: Number(data.estimatedCostUsd || 0),
          durationMs: Number(data.durationMs || 0),
          startedAt: toMs(data.createdAt),
          completedAt: toMs(data.updatedAt),
          auditEvents: [],
        };
      })
      .sort((a, b) => b.startedAt - a.startedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tasks');
  }
}

export async function persistRunToFirestore(uid: string, run: OrchestrationRun) {
  const id = cleanDocId('run', run.id);
  const ref = doc(db, 'tasks', id);
  try {
    const existing = await getDoc(ref);
    const approvalStatus = run.pendingApproval
      ? 'pending'
      : run.auditEvents.some((a) => a.decision === 'approved')
        ? 'approved'
        : run.auditEvents.some((a) => a.decision === 'rejected')
          ? 'rejected'
          : 'none';

    const payload = {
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
      updatedAt: serverTimestamp(),
    };

    if (!existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      const existingStatus = existing.data()?.status;
      if (['completed', 'failed', 'cancelled'].includes(existingStatus)) {
        // Still allow updating post-completion stage / DoD checklist on completed missions
        await updateDoc(ref, {
          currentStage: payload.currentStage,
          dod: payload.dod,
          updatedAt: serverTimestamp(),
        });
        return;
      }
      await updateDoc(ref, {
        status: payload.status,
        currentStage: payload.currentStage,
        dod: payload.dod,
        assignedAgents: payload.assignedAgents,
        finalReport: payload.finalReport,
        approvalRequired: payload.approvalRequired,
        approvalReason: payload.approvalReason,
        approvalStatus: payload.approvalStatus,
        tokenUsage: payload.tokenUsage,
        estimatedCostUsd: payload.estimatedCostUsd,
        durationMs: payload.durationMs,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    // Log cleanly without breaking live orchestration
    console.warn('Task Firestore sync skipped:', error instanceof Error ? error.message : String(error));
  }
}

export async function loadConversations(uid: string): Promise<ConversationMessage[]> {
  try {
    const q = query(collection(db, 'conversations'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          taskId: String(data.taskId || ''),
          agentId: (data.agentId || 'manager') as AgentId,
          sender: (data.sender || 'user') as ConversationMessage['sender'],
          language: (data.language === 'km' ? 'km' : 'en') as SupportedLanguage,
          content: String(data.content || ''),
          timestamp: toMs(data.createdAt),
        };
      })
      .sort((a, b) => a.timestamp - b.timestamp);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversations');
  }
}

export async function appendConversationMessage(uid: string, msg: Omit<ConversationMessage, 'timestamp'>) {
  const id = cleanDocId('conv', msg.id);
  try {
    await setDoc(doc(db, 'conversations', id), {
      ownerId: uid,
      taskId: (msg.taskId || '').slice(0, 128),
      agentId: msg.agentId.slice(0, 64),
      sender: msg.sender,
      language: msg.language,
      content: msg.content.slice(0, 12000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Conversation sync warning:', error instanceof Error ? error.message : String(error));
  }
}

export async function loadAuditLogs(uid: string): Promise<AuditEvent[]> {
  try {
    const q = query(collection(db, 'auditLogs'), where('ownerId', '==', uid), limit(80));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          agentId: (data.agentId || 'system') as AgentId | 'system',
          taskId: String(data.taskId || ''),
          action: String(data.action || ''),
          riskLevel: (data.riskLevel || 'low') as AuditEvent['riskLevel'],
          decision: (data.decision || 'executed') as AuditEvent['decision'],
          detail: String(data.detail || ''),
          approvedBy: data.approvedBy ? String(data.approvedBy) : undefined,
          timestamp: toMs(data.createdAt),
        };
      })
      .sort((a, b) => b.timestamp - a.timestamp);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function appendAuditEvent(uid: string, ev: Omit<AuditEvent, 'timestamp'>) {
  const id = cleanDocId('aud', ev.id);
  try {
    const docData: Record<string, unknown> = {
      ownerId: uid,
      agentId: String(ev.agentId).slice(0, 64),
      taskId: (ev.taskId || '').slice(0, 128),
      action: ev.action.slice(0, 200),
      riskLevel: ev.riskLevel,
      decision: ev.decision,
      detail: ev.detail.slice(0, 2000),
      createdAt: serverTimestamp(),
    };
    if (ev.approvedBy) {
      docData.approvedBy = String(ev.approvedBy).slice(0, 160);
    }
    await setDoc(doc(db, 'auditLogs', id), docData);
  } catch (error) {
    console.warn('Audit log sync warning:', error instanceof Error ? error.message : String(error));
  }
}

export async function loadBoardTasks(uid: string): Promise<BoardTask[]> {
  try {
    const q = query(collection(db, 'boardTasks'), where('ownerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          title: String(data.title || 'Untitled Task'),
          description: String(data.description || ''),
          column: (['todo', 'in_progress', 'review', 'done'].includes(String(data.column))
            ? data.column
            : 'todo') as BoardColumn,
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
        };
      })
      .sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'boardTasks');
  }
}

export async function saveBoardTask(uid: string, task: Omit<BoardTask, 'createdAtMs' | 'updatedAtMs'>) {
  const id = cleanDocId('board', task.id);
  const ref = doc(db, 'boardTasks', id);
  try {
    const existing = await getDoc(ref);
    const payload = {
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
      updatedAt: serverTimestamp(),
    };
    if (!existing.exists()) {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        title: payload.title,
        description: payload.description,
        column: payload.column,
        assignedAgent: payload.assignedAgent,
        priority: payload.priority,
        projectId: payload.projectId,
        prUrl: payload.prUrl,
        ciStatus: payload.ciStatus,
        dod: payload.dod,
        updatedAt: serverTimestamp(),
      });
    }
    return id;
  } catch (error) {
    console.warn('Board task Firestore sync warning:', error instanceof Error ? error.message : String(error));
    return id;
  }
}

export async function deleteBoardTask(boardTaskId: string) {
  try {
    await deleteDoc(doc(db, 'boardTasks', boardTaskId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `boardTasks/${boardTaskId}`);
  }
}

export async function loadUsageLogs(uid: string): Promise<UsageLogRecord[]> {
  try {
    const q = query(collection(db, 'usageLogs'), where('ownerId', '==', uid), limit(250));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts = toMs(data.createdAt);
        return {
          id: d.id,
          agentId: (data.agentId || 'manager') as AgentId,
          provider: (data.provider === 'claude' ? 'claude' : 'gemini') as ModelProvider,
          model: String(data.model || 'gemini-4-hydrogen'),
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
    console.warn('Usage logs load warning:', error instanceof Error ? error.message : String(error));
    return [];
  }
}

export async function appendUsageLog(uid: string, entry: UsageLogRecord) {
  const id = cleanDocId('use', entry.id);
  try {
    await setDoc(doc(db, 'usageLogs', id), {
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
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Usage log sync warning:', error instanceof Error ? error.message : String(error));
  }
}
