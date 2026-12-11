import crypto from 'crypto';
import type {
  AgentId,
  AgentMessage,
  AgentProfile,
  AgentRuntimeState,
  AgentWorkingState,
  AuditEvent,
  BoardTask,
  DefinitionOfDone,
  GitHubActionsSummary,
  MemoryRecord,
  MissionStage,
  ModelProvider,
  OrchestrationRun,
  ProjectRecord,
  PullRequestProposal,
  SubtaskNode,
  SupportedLanguage,
  TaskPriority,
  UploadedAttachment,
  UsageLogRecord,
} from '../shared/types.ts';
import { DEFAULT_AGENTS, DEFAULT_DOD, isDefinitionOfDoneComplete } from '../shared/types.ts';
import {
  generateModelCompletion,
  generateTextEmbedding,
  PLANNER_RESPONSE_SCHEMA,
} from './modelProvider.ts';
import {
  buildGeminiToolsForAgent,
  createAgentToolExecutor,
  formatToolUsageGuidance,
} from './agentTools.ts';
import {
  extractProposedFilesFromText,
  inspectApprovedWorkspace,
  inspectGitHubRepository,
  rankMemoriesByQuery,
  requiresHumanApprovalCheck,
  runStaticSecurityScan,
} from './tools.ts';

type BroadcastFn = (event: string, payload: unknown) => void;

const ROLE_ACTIVE_STATE: Record<AgentId, AgentWorkingState> = {
  manager: 'planning',
  pm: 'planning',
  designer: 'reviewing',
  frontend: 'coding',
  developer: 'coding',
  qa: 'testing',
  security: 'reviewing',
  devops: 'reviewing',
  researcher: 'researching',
  writer: 'reviewing',
};

const STAGE_ORDER: MissionStage[] = [
  'requirements',
  'design',
  'code',
  'review',
  'test',
  'staging',
  'uat',
  'release',
];

const AGENT_STAGE_MAP: Record<AgentId, MissionStage> = {
  manager: 'requirements',
  pm: 'requirements',
  researcher: 'requirements',
  designer: 'design',
  frontend: 'code',
  developer: 'code',
  security: 'review',
  writer: 'review',
  qa: 'test',
  devops: 'staging',
};

export function formatProjectBrief(project?: ProjectRecord | null): string {
  if (!project) return 'No specific project attached.';
  const lines = [
    `=== MANDATORY PROJECT BRIEF (READ BEFORE WORKING) ===`,
    `Project: ${project.name} (${project.sourceType})`,
    `Repository: ${project.repoFullName || 'Local Workspace'} (Branch: ${project.defaultBranch || 'main'})`,
    `Tech Stack: ${project.stack || 'Not specified'}`,
  ];
  if (project.description?.trim()) {
    lines.push(`Overview: ${project.description.trim()}`);
  }
  if (project.projectRules?.trim()) {
    lines.push(`Project Rules & Constraints:\n${project.projectRules.trim()}`);
  }
  if (project.keyDecisions?.trim()) {
    lines.push(`Key Architectural & Product Decisions:\n${project.keyDecisions.trim()}`);
  }
  if (project.architectureNotes?.trim()) {
    lines.push(`Architecture Notes:\n${project.architectureNotes.trim()}`);
  }
  if (project.codingStandards?.trim()) {
    lines.push(`Coding Standards:\n${project.codingStandards.trim()}`);
  }
  lines.push(`=== END PROJECT BRIEF ===`);
  return lines.join('\n');
}

export interface StartMissionInput {
  prompt: string;
  language: SupportedLanguage;
  priority: TaskPriority;
  project?: ProjectRecord | null;
  memories?: MemoryRecord[];
  attachments?: UploadedAttachment[];
  fixPrTarget?: {
    repoFullName: string;
    baseBranch: string;
    branchName: string;
    prNumber: number;
    prUrl: string;
    failureLogs: string;
  };
  agentOverrides?: Partial<Record<AgentId, Partial<AgentProfile>>>;
}

export class MultiAgentOrchestrator {
  private runs = new Map<string, OrchestrationRun>();
  private boardTasks = new Map<string, BoardTask>();
  private usageLogs: UsageLogRecord[] = [];
  private abortControllers = new Map<string, AbortController>();
  private agentSubtaskControllers = new Map<AgentId, { controller: AbortController; runId: string; stepId: string }>();
  private directChatControllers = new Map<AgentId, AbortController>();
  private approvalResolvers = new Map<string, (approved: boolean) => void>();
  private agentStates: Record<AgentId, AgentRuntimeState>;
  private broadcast: BroadcastFn;

  constructor(broadcast: BroadcastFn) {
    this.broadcast = broadcast;
    this.agentStates = {
      manager: this.initialAgentState('manager'),
      pm: this.initialAgentState('pm'),
      designer: this.initialAgentState('designer'),
      frontend: this.initialAgentState('frontend'),
      developer: this.initialAgentState('developer'),
      qa: this.initialAgentState('qa'),
      security: this.initialAgentState('security'),
      devops: this.initialAgentState('devops'),
      researcher: this.initialAgentState('researcher'),
      writer: this.initialAgentState('writer'),
    };
  }

  private initialAgentState(agentId: AgentId): AgentRuntimeState {
    return {
      agentId,
      status: 'idle',
      currentTaskId: null,
      currentAction: 'Ready at workstation',
      progress: 0,
      location: agentId,
      targetLocation: agentId,
      lastUpdated: Date.now(),
      lastLatencyMs: null,
      activeSinceMs: null,
    };
  }

  public registerDirectChatAbort(agentId: AgentId, controller: AbortController) {
    const prev = this.directChatControllers.get(agentId);
    if (prev) prev.abort();
    this.directChatControllers.set(agentId, controller);
  }

  public clearDirectChatAbort(agentId: AgentId, controller: AbortController) {
    if (this.directChatControllers.get(agentId) === controller) {
      this.directChatControllers.delete(agentId);
    }
  }

  public stopAgent(agentId: AgentId): boolean {
    let stoppedAny = false;

    // 1. Stop any active direct chat for this agent
    const chatCtrl = this.directChatControllers.get(agentId);
    if (chatCtrl) {
      chatCtrl.abort();
      this.directChatControllers.delete(agentId);
      stoppedAny = true;
    }

    // 2. Stop any active subtask owned by this agent
    const activeSub = this.agentSubtaskControllers.get(agentId);
    if (activeSub) {
      activeSub.controller.abort();
      this.agentSubtaskControllers.delete(agentId);
      const run = this.runs.get(activeSub.runId);
      if (run) {
        const step = run.subtasks.find((s) => s.id === activeSub.stepId);
        if (step && (step.status === 'running' || step.status === 'pending' || step.status === 'waiting_approval')) {
          step.status = 'cancelled';
          step.output = run.language === 'km' ? 'ត្រូវបានបញ្ឈប់ដោយអ្នកប្រើប្រាស់។' : 'Stopped by user.';
        }
        if (run.pendingApproval?.agentId === agentId) {
          const resolver = this.approvalResolvers.get(run.id);
          if (resolver) {
            this.approvalResolvers.delete(run.id);
            resolver(false);
          }
          run.pendingApproval = null;
        }
        this.addAudit(run, agentId, 'agent_stopped', 'low', 'executed', `Agent ${agentId} stopped individually by user.`);
        this.emitRunUpdate(run);
      }
      stoppedAny = true;
    }

    // 3. If stopping manager while manager is actively orchestrating a run (planning / reviewing), cancel that run cleanly
    const currentState = this.agentStates[agentId];
    if (agentId === 'manager' && currentState?.currentTaskId) {
      const run = this.runs.get(currentState.currentTaskId);
      if (run && ['pending', 'planning', 'running', 'waiting_approval'].includes(run.status)) {
        const hasOtherActiveSubtasks = run.subtasks.some(
          (s) => s.assignedAgent !== 'manager' && (s.status === 'running' || s.status === 'pending')
        );
        if (!hasOtherActiveSubtasks || run.status === 'planning') {
          this.cancelMission(run.id);
          stoppedAny = true;
        }
      }
    }

    // 4. Always reset this agent to idle if they are currently in any working state
    if (currentState && currentState.status !== 'idle') {
      this.updateAgent(agentId, {
        status: 'idle',
        currentTaskId: null,
        currentAction: 'Stopped by user',
        progress: 0,
        targetLocation: agentId,
        location: agentId,
        activeSinceMs: null,
      });
      stoppedAny = true;
    }

    return stoppedAny;
  }

  public markDirectChatActivity(agentId: AgentId, active: boolean, latencyMs?: number) {
    const current = this.agentStates[agentId];
    if (!current || current.currentTaskId) {
      // Do not overwrite an active orchestrated mission state; still record measured latency if provided
      if (typeof latencyMs === 'number' && current) {
        this.updateAgent(agentId, { lastLatencyMs: latencyMs });
      }
      return;
    }
    if (active) {
      this.updateAgent(agentId, {
        status: 'thinking',
        currentAction: 'Responding to direct HQ message',
        progress: 50,
        activeSinceMs: Date.now(),
      });
    } else {
      this.updateAgent(agentId, {
        status: 'idle',
        currentAction: 'Ready at workstation',
        progress: 0,
        activeSinceMs: null,
        ...(typeof latencyMs === 'number' ? { lastLatencyMs: latencyMs } : {}),
      });
    }
  }

  public recordUsage(entry: {
    agentId: AgentId;
    provider: ModelProvider;
    model: string;
    source: UsageLogRecord['source'];
    taskId: string;
    tokens: number;
    estimatedCostUsd: number;
  }): UsageLogRecord {
    const now = Date.now();
    const record: UsageLogRecord = {
      id: `use_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      agentId: entry.agentId,
      provider: entry.provider,
      model: entry.model,
      source: entry.source,
      taskId: entry.taskId,
      calls: 1,
      tokens: Math.max(0, Math.round(entry.tokens || 0)),
      estimatedCostUsd: Math.max(0, Number((entry.estimatedCostUsd || 0).toFixed(6))),
      dayKey: new Date(now).toISOString().slice(0, 10),
      timestamp: now,
    };
    this.usageLogs.unshift(record);
    if (this.usageLogs.length > 400) {
      this.usageLogs.length = 400;
    }
    this.broadcast('usage:recorded', record);
    return record;
  }

  public recordExternalAudit(entry: {
    agentId: AgentId | 'system';
    taskId: string;
    action: string;
    riskLevel: AuditEvent['riskLevel'];
    decision: AuditEvent['decision'];
    detail: string;
    approvedBy?: string;
  }): AuditEvent {
    const ev: AuditEvent = {
      id: `aud_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
      agentId: entry.agentId,
      taskId: entry.taskId,
      action: entry.action,
      riskLevel: entry.riskLevel,
      decision: entry.decision,
      detail: entry.detail,
      approvedBy: entry.approvedBy,
      timestamp: Date.now(),
    };
    const run = entry.taskId ? this.runs.get(entry.taskId) : undefined;
    if (run) {
      run.auditEvents.push(ev);
    }
    this.broadcast('audit:event', ev);
    return ev;
  }

  public getSnapshot() {
    return {
      agents: Object.values(this.agentStates),
      runs: Array.from(this.runs.values()).sort((a, b) => b.startedAt - a.startedAt).slice(0, 25),
      boardTasks: Array.from(this.boardTasks.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs).slice(0, 80),
      usageLogs: this.usageLogs.slice(0, 200),
    };
  }

  private advanceRunStage(run: OrchestrationRun, targetStage: MissionStage) {
    const currentIdx = STAGE_ORDER.indexOf(run.currentStage || 'requirements');
    const targetIdx = STAGE_ORDER.indexOf(targetStage);
    if (targetIdx > currentIdx) {
      run.currentStage = targetStage;
    }
  }

  public setMissionStage(
    runId: string,
    stage: MissionStage,
    approver?: string
  ): { ok: boolean; error?: string; run?: OrchestrationRun } {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'Mission not found.' };
    if (!STAGE_ORDER.includes(stage)) return { ok: false, error: 'Invalid mission stage.' };

    if (stage === 'release' && !isDefinitionOfDoneComplete(run.dod)) {
      return {
        ok: false,
        error:
          'Vireak cannot release this mission until all 4 Definition of Done items (Code reviewed, Tests pass, Docs updated, Product owner approved) are checked.',
      };
    }

    const prevStage = run.currentStage;
    run.currentStage = stage;
    const isApprovalStage = stage === 'uat' || stage === 'release';
    this.addAudit(
      run,
      'manager',
      `stage_changed_${stage}`,
      stage === 'release' ? 'high' : 'low',
      isApprovalStage ? 'approved' : 'executed',
      `Mission "${run.title}" moved from ${prevStage} to ${stage}.`,
      approver || 'HQ Owner'
    );
    this.emitRunUpdate(run);
    return { ok: true, run };
  }

  public updateMissionDod(
    runId: string,
    patch: Partial<DefinitionOfDone>,
    approver?: string
  ): { ok: boolean; error?: string; run?: OrchestrationRun } {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'Mission not found.' };

    const prevPoApproved = run.dod.productOwnerApproved;
    run.dod = {
      ...run.dod,
      ...(typeof patch.codeReviewed === 'boolean' ? { codeReviewed: patch.codeReviewed } : {}),
      ...(typeof patch.testsPass === 'boolean' ? { testsPass: patch.testsPass } : {}),
      ...(typeof patch.docsUpdated === 'boolean' ? { docsUpdated: patch.docsUpdated } : {}),
      ...(typeof patch.productOwnerApproved === 'boolean' ? { productOwnerApproved: patch.productOwnerApproved } : {}),
    };

    // Keep linked board cards synchronized with mission DoD checklist
    this.updateMissionBoardTasks(run.id, { dod: { ...run.dod } });

    if (typeof patch.productOwnerApproved === 'boolean' && patch.productOwnerApproved !== prevPoApproved) {
      this.addAudit(
        run,
        'manager',
        'dod_product_owner_signoff',
        'high',
        patch.productOwnerApproved ? 'approved' : 'rejected',
        patch.productOwnerApproved
          ? `Product Owner signed off Definition of Done for "${run.title}".`
          : `Product Owner removed Definition of Done sign-off for "${run.title}".`,
        approver || 'HQ Owner'
      );
    }

    this.emitRunUpdate(run);
    return { ok: true, run };
  }

  public closeMissionTasks(
    runId: string,
    approver?: string
  ): { ok: boolean; error?: string; run?: OrchestrationRun } {
    const run = this.runs.get(runId);
    if (!run) return { ok: false, error: 'Mission not found.' };

    if (!isDefinitionOfDoneComplete(run.dod)) {
      return {
        ok: false,
        error:
          'Vireak cannot close tasks until all 4 Definition of Done items (Code reviewed, Tests pass, Docs updated, Product owner approved) are checked.',
      };
    }

    this.updateMissionBoardTasks(run.id, { column: 'done', dod: { ...run.dod } });
    this.addAudit(
      run,
      'manager',
      'dod_tasks_closed',
      'medium',
      'approved',
      `All 4 Definition of Done checks verified. Vireak closed tasks for "${run.title}" to Done.`,
      approver || 'HQ Owner'
    );
    this.emitRunUpdate(run);
    return { ok: true, run };
  }

  private upsertBoardTask(task: BoardTask) {
    this.boardTasks.set(task.id, task);
    this.broadcast('board:task', task);
  }

  private moveBoardTask(taskId: string, patch: Partial<BoardTask>) {
    const existing = this.boardTasks.get(taskId);
    if (!existing) return;
    const updated: BoardTask = {
      ...existing,
      ...patch,
      updatedAtMs: Date.now(),
    };
    this.boardTasks.set(taskId, updated);
    this.broadcast('board:task', updated);
  }

  private updateMissionBoardTasks(missionId: string, patch: Partial<BoardTask>) {
    for (const [id, task] of this.boardTasks.entries()) {
      if (task.missionId === missionId) {
        const updated: BoardTask = {
          ...task,
          ...patch,
          updatedAtMs: Date.now(),
        };
        this.boardTasks.set(id, updated);
        this.broadcast('board:task', updated);
      }
    }
  }

  public recordPullRequestOpened(
    runId: string,
    info: { prNumber: number; prUrl: string; branchName: string; baseBranch: string; headSha: string; isFixCommit?: boolean },
    approver?: string
  ) {
    const run = this.runs.get(runId);
    if (!run || !run.prProposal) return;
    run.prProposal = {
      ...run.prProposal,
      branchName: info.branchName,
      baseBranch: info.baseBranch,
      prNumber: info.prNumber,
      prUrl: info.prUrl,
      headSha: info.headSha,
      status: 'opened',
    };
    this.advanceRunStage(run, 'review');
    this.addAudit(
      run,
      run.prProposal.proposedBy,
      info.isFixCommit ? 'github_pr_fix_commit' : 'github_pr_opened',
      'high',
      'approved',
      info.isFixCommit
        ? `Owner approved pushing fix commit to PR #${info.prNumber} (${info.branchName}).`
        : `Owner approved opening PR #${info.prNumber} (${info.branchName} -> ${info.baseBranch}): ${info.prUrl}`,
      approver || 'HQ Owner'
    );
    this.updateMissionBoardTasks(run.id, { column: 'review', prUrl: info.prUrl });
    this.emitRunUpdate(run);
  }

  public recordPullRequestMerged(runId: string, prNumber: number, sha: string, approver?: string) {
    const run = this.runs.get(runId);
    if (!run || !run.prProposal) return;
    run.prProposal = {
      ...run.prProposal,
      status: 'merged',
      headSha: sha || run.prProposal.headSha,
    };
    run.dod = { ...run.dod, codeReviewed: true };
    this.advanceRunStage(run, 'staging');
    this.addAudit(
      run,
      'manager',
      'github_pr_merged',
      'high',
      'approved',
      `Owner approved and merged PR #${prNumber} on ${run.prProposal.repoFullName}.`,
      approver || 'HQ Owner'
    );
    // Vireak only moves board cards to Done if all 4 Definition of Done checks are complete
    const nextCol = isDefinitionOfDoneComplete(run.dod) ? 'done' : 'review';
    this.updateMissionBoardTasks(run.id, { column: nextCol, prUrl: run.prProposal.prUrl || '', dod: { ...run.dod } });
    this.emitRunUpdate(run);
  }

  public recordPullRequestRejected(runId: string, approver?: string) {
    const run = this.runs.get(runId);
    if (!run || !run.prProposal) return;
    run.prProposal = {
      ...run.prProposal,
      status: 'rejected',
    };
    this.addAudit(
      run,
      'manager',
      'github_pr_rejected',
      'medium',
      'rejected',
      `Owner rejected Pull Request proposal for branch ${run.prProposal.branchName}.`,
      approver || 'HQ Owner'
    );
    this.emitRunUpdate(run);
  }

  public updateRunCiSummary(runId: string, summary: GitHubActionsSummary) {
    const run = this.runs.get(runId);
    if (!run) return;
    run.ciSummary = summary;
    this.advanceRunStage(run, 'test');
    if (summary.overallStatus === 'passed') {
      run.dod = { ...run.dod, testsPass: true };
    } else if (summary.overallStatus === 'failed') {
      run.dod = { ...run.dod, testsPass: false };
    }
    this.updateMissionBoardTasks(run.id, { ciStatus: summary.overallStatus, dod: { ...run.dod } });
    this.emitRunUpdate(run);
  }

  public getRun(runId: string): OrchestrationRun | undefined {
    return this.runs.get(runId);
  }

  private resolveProfile(agentId: AgentId, overrides?: Partial<Record<AgentId, Partial<AgentProfile>>>): AgentProfile {
    const base = DEFAULT_AGENTS.find((a) => a.id === agentId) ?? DEFAULT_AGENTS[0];
    const custom = overrides?.[agentId];
    return {
      ...base,
      ...(custom ?? {}),
      id: base.id,
      workstationPos: base.workstationPos,
      chairFacingYaw: base.chairFacingYaw,
    };
  }

  private updateAgent(agentId: AgentId, patch: Partial<AgentRuntimeState>) {
    const next: AgentRuntimeState = {
      ...this.agentStates[agentId],
      ...patch,
      lastUpdated: Date.now(),
    };
    this.agentStates[agentId] = next;
    this.broadcast('agent:update', next);
  }

  private emitMessage(run: OrchestrationRun, fromAgent: AgentId | 'user', toAgent: AgentId | 'user' | 'all', content: string) {
    const msg: AgentMessage = {
      id: `msg_${crypto.randomBytes(4).toString('hex')}`,
      taskId: run.id,
      fromAgent,
      toAgent,
      content,
      timestamp: Date.now(),
    };
    run.messages.push(msg);
    this.broadcast('agent:message', msg);
  }

  private addAudit(
    run: OrchestrationRun,
    agentId: AgentId | 'system',
    action: string,
    riskLevel: 'low' | 'medium' | 'high',
    decision: 'executed' | 'blocked' | 'approved' | 'rejected',
    detail: string,
    approvedBy?: string
  ) {
    const ev: AuditEvent = {
      id: `aud_${crypto.randomBytes(4).toString('hex')}`,
      agentId,
      taskId: run.id,
      action,
      riskLevel,
      decision,
      detail,
      ...(approvedBy ? { approvedBy } : {}),
      timestamp: Date.now(),
    };
    run.auditEvents.push(ev);
    this.broadcast('audit:event', ev);
  }

  private emitRunUpdate(run: OrchestrationRun) {
    this.broadcast('run:update', run);
  }

  public startMission(input: StartMissionInput): OrchestrationRun {
    const id = `run_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
    const trimmedPrompt = input.prompt.trim();
    const cleanTitle = trimmedPrompt.split('\n')[0].slice(0, 90) || 'Engineering Mission';
    const effectiveLanguage: SupportedLanguage =
      input.language === 'km' || /[\u1780-\u17FF]/.test(trimmedPrompt) ? 'km' : 'en';

    const run: OrchestrationRun = {
      id,
      title: cleanTitle,
      prompt: trimmedPrompt,
      language: effectiveLanguage,
      priority: input.priority,
      projectId: input.project?.id ?? '',
      status: 'planning',
      currentStage: 'requirements',
      dod: { ...DEFAULT_DOD },
      planSummary: '',
      assignedAgents: ['manager'],
      subtasks: [],
      messages: [],
      finalReport: '',
      pendingApproval: null,
      tokenUsage: 0,
      estimatedCostUsd: 0,
      durationMs: 0,
      startedAt: Date.now(),
      completedAt: null,
      auditEvents: [],
      attachments: (input.attachments ?? []).map((a) => ({
        name: a.name,
        kind: a.kind,
        sizeBytes: a.sizeBytes,
      })),
      prProposal: null,
      ciSummary: null,
    };

    const controller = new AbortController();
    this.runs.set(id, run);
    this.abortControllers.set(id, controller);
    this.emitMessage(run, 'user', 'manager', run.prompt);
    this.emitRunUpdate(run);

    // Execute orchestration graph asynchronously while streaming updates over WebSocket
    void this.executeGraph(run, input, controller.signal);
    return run;
  }

  public resolveApproval(runId: string, approved: boolean, approver?: string): boolean {
    const resolver = this.approvalResolvers.get(runId);
    const run = this.runs.get(runId);
    if (!resolver || !run || !run.pendingApproval) return false;

    const actor = approver || 'HQ Owner';
    this.addAudit(
      run,
      run.pendingApproval.agentId,
      run.pendingApproval.action,
      run.pendingApproval.riskLevel,
      approved ? 'approved' : 'rejected',
      approved
        ? `Approved by ${actor} via Command Center checkpoint.`
        : `Rejected by ${actor} via Command Center checkpoint.`,
      actor
    );

    this.approvalResolvers.delete(runId);
    resolver(approved);
    return true;
  }

  public cancelMission(runId: string): boolean {
    const run = this.runs.get(runId);
    if (!run || ['completed', 'failed', 'cancelled'].includes(run.status)) return false;

    const controller = this.abortControllers.get(runId);
    controller?.abort();

    for (const [agentId, entry] of this.agentSubtaskControllers.entries()) {
      if (entry.runId === runId) {
        entry.controller.abort();
        this.agentSubtaskControllers.delete(agentId);
      }
    }

    const resolver = this.approvalResolvers.get(runId);
    if (resolver) {
      this.approvalResolvers.delete(runId);
      resolver(false);
    }

    run.status = 'cancelled';
    run.pendingApproval = null;
    run.completedAt = Date.now();
    run.durationMs = run.completedAt - run.startedAt;
    for (const step of run.subtasks) {
      if (step.status === 'pending' || step.status === 'running' || step.status === 'waiting_approval') {
        step.status = 'cancelled';
      }
    }
    this.addAudit(run, 'system', 'mission_cancel', 'low', 'executed', 'Mission cancelled by user.');
    this.resetAssignedAgents(run);
    this.emitRunUpdate(run);
    return true;
  }

  private resetAssignedAgents(run: OrchestrationRun) {
    for (const agentId of run.assignedAgents) {
      if (this.agentStates[agentId]?.currentTaskId === run.id) {
        this.updateAgent(agentId, {
          status: 'idle',
          currentTaskId: null,
          currentAction: 'Ready at workstation',
          progress: 0,
          targetLocation: agentId,
          location: agentId,
          activeSinceMs: null,
        });
      }
    }
  }

  private async executeGraph(run: OrchestrationRun, input: StartMissionInput, signal: AbortSignal) {
    const managerProfile = this.resolveProfile('manager', input.agentOverrides);

    try {
      this.updateAgent('manager', {
        status: 'thinking',
        currentTaskId: run.id,
        currentAction: 'Analyzing request & retrieving project memory',
        progress: 12,
        location: 'manager',
        targetLocation: 'manager',
        activeSinceMs: Date.now(),
      });

      // 1. Gather context: semantic memory + optional GitHub / workspace context
      let memoryContext = 'No saved project memory entries matched.';
      if (input.memories && input.memories.length > 0) {
        let queryEmbedding: number[] | null = null;
        try {
          queryEmbedding = await generateTextEmbedding(run.prompt);
        } catch {
          queryEmbedding = null;
        }
        const relevant = rankMemoriesByQuery(input.memories, run.prompt, queryEmbedding, 5);
        if (relevant.length > 0) {
          memoryContext = relevant
            .map((m) => `- [${m.category.toUpperCase()} / ${m.scope}] ${m.title}: ${m.content}`)
            .join('\n');
          this.addAudit(run, 'manager', 'memory_retrieve', 'low', 'executed', `Retrieved ${relevant.length} relevant memory records.`);
        }
      }

      let projectContext = formatProjectBrief(input.project);
      if (input.project) {

        if (input.project.sourceType === 'github' && input.project.repoFullName) {
          try {
            const gh = await inspectGitHubRepository(input.project.repoFullName);
            const fileSample = gh.tree
              .filter((t) => t.type === 'blob')
              .slice(0, 35)
              .map((t) => t.path)
              .join(', ');
            const recentCommits = gh.commits
              .slice(0, 4)
              .map((c) => `${c.sha}: ${c.message}`)
              .join('; ');
            projectContext += `\nLive GitHub Files (sample): ${fileSample}\nRecent Commits: ${recentCommits}`;
            this.addAudit(run, 'manager', 'github_inspect', 'low', 'executed', `Inspected live GitHub repository ${input.project.repoFullName}.`);
          } catch (ghErr) {
            projectContext += `\n(Note: Live GitHub fetch skipped: ${ghErr instanceof Error ? ghErr.message : 'unavailable'})`;
          }
        } else if (input.project.sourceType === 'local') {
          try {
            const ws = inspectApprovedWorkspace('');
            projectContext += `\nApproved Local Workspace Files: ${ws.files.slice(0, 35).join(', ')}`;
            this.addAudit(run, 'manager', 'workspace_inspect', 'low', 'executed', 'Inspected approved workspace directory safely.');
          } catch {
            // Safe fallback
          }
        }
      }

      if (signal.aborted) return;

      // 2. Manager Planning Node (structured JSON DAG)
      this.updateAgent('manager', {
        status: 'planning',
        currentAction: 'Building multi-agent execution graph',
        progress: 26,
      });

      const enabledAgents = DEFAULT_AGENTS.map((a) => this.resolveProfile(a.id, input.agentOverrides))
        .filter((a) => a.enabled && a.id !== 'manager');

      const rosterDescription = enabledAgents
        .map((a) => `- ${a.id} (${a.name}, ${a.roleTitle}): ${a.responsibilities.join('; ')}`)
        .join('\n');

      const isKhmer = run.language === 'km';
      const khmerSystemSuffix = isKhmer
        ? '\n\nMANDATORY LANGUAGE RULE: You MUST write EVERY prose explanation, title, summary, and reply strictly in natural, polite, clear Khmer (ភាសាខ្មែរ). Keep only code blocks, commands, file paths, and technical identifiers in English. NEVER reply in English prose.'
        : '';

      // Summarize live HQ status (active runs, pending approvals, recent completed work) so daily check-ins get real answers
      const otherRuns = Array.from(this.runs.values())
        .filter((r) => r.id !== run.id)
        .sort((a, b) => b.startedAt - a.startedAt);
      const activeRuns = otherRuns.filter((r) => ['pending', 'planning', 'running', 'waiting_approval'].includes(r.status));
      const pendingApprovals = otherRuns.filter((r) => r.pendingApproval);
      const recentCompleted = otherRuns.filter((r) => r.status === 'completed').slice(0, 3);

      const hqDailyStatus = [
        `Active/In-Progress Missions: ${activeRuns.length > 0 ? activeRuns.map((r) => `"${r.title}" (${r.status})`).join('; ') : 'None (queue is clear)'}`,
        `Pending Human Approvals: ${pendingApprovals.length > 0 ? pendingApprovals.map((r) => `"${r.pendingApproval!.action}"`).join('; ') : 'None'}`,
        `Recent Completed Missions: ${recentCompleted.length > 0 ? recentCompleted.map((r) => `"${r.title}"`).join('; ') : 'None yet today'}`,
      ].join('\n');

      const planningPrompt = `
User Request (${isKhmer ? 'Khmer / ភាសាខ្មែរ — ALL team responses must be in Khmer' : 'English'}):
${run.prompt}

Priority: ${run.priority}

Live Xemxao Engineer HQ Daily Status:
${hqDailyStatus}

Active Project Context:
${projectContext}

Retrieved Knowledge Base / Shared Memory:
${memoryContext}

Available Specialized Agents:
${rosterDescription}

Rules:
1. FAST DIRECT-REPLY CHECK: If the user is asking a conversational question, greeting, status check (e.g. "is there anything to do today?", "what are we working on?", "hello", "what can the team do?"), or simple question that does NOT require dispatching engineering specialists, put your complete, friendly, concrete answer directly in "directReply" (referencing the Live Xemxao Engineer HQ Daily Status above and suggesting 2-3 helpful tasks the team can do today if the queue is clear) and return an EMPTY "subtasks" array [].
2. Otherwise (for real product features, UI design, frontend/backend coding, debugging, testing, security audits, DevOps, documentation, or research tasks), leave "directReply" as "" and create the smallest effective DAG of subtasks (1 to 6 steps).
3. PRODUCT & DESIGN FIRST FOR NEW FEATURES: When the user asks to build a new feature or product idea, assign "pm" (Product Manager) first to define requirements, user stories, and acceptance criteria BEFORE coding starts. If the feature has user-facing screens or UX flows, assign "designer" (UI/UX Designer) for screen layouts, flows, and WCAG 2.1 AA review before frontend implementation.
4. SPLIT FRONTEND & BACKEND CLEANLY: Assign React/TypeScript/Tailwind/Flutter UI tasks to "frontend" (Kiran Patel) and backend APIs, database migrations, and server architecture to "developer" (Marcus Chen) — they can run in parallel once requirements/design are ready.
5. QA, SECURITY & DOCS: QA validation ("qa") or Security review ("security") should depend on implementation steps when code is being produced. Assign READMEs, API docs, user guides, or release notes to "writer" (Nadia Okafor).
6. Set requiresApproval = true ONLY if a step would perform a sensitive operation (git push, PR merge, production deployment, destructive DB change).
7. ${
        isKhmer
          ? 'STRICT REQUIREMENT: Write directReply (if used), planSummary, every subtask title, and every subtask description in clear, natural, polite Khmer (ភាសាខ្មែរ), keeping only technical terms or identifiers in English where natural.'
          : 'Write directReply (if used), planSummary, subtask titles, and descriptions in English.'
      }
`;

      const planStartMs = Date.now();
      const planResult = await generateModelCompletion({
        provider: managerProfile.provider,
        model: managerProfile.model,
        systemInstruction: `${managerProfile.systemPrompt}${khmerSystemSuffix}`,
        prompt: planningPrompt,
        attachments: input.attachments,
        responseSchema: PLANNER_RESPONSE_SCHEMA,
        thinkingLevel: 'low',
        signal,
      });
      const planLatencyMs = Date.now() - planStartMs;
      this.updateAgent('manager', { lastLatencyMs: planLatencyMs });

      run.tokenUsage += planResult.totalTokens;
      run.estimatedCostUsd = Number((run.estimatedCostUsd + planResult.estimatedCostUsd).toFixed(6));
      this.recordUsage({
        agentId: 'manager',
        provider: planResult.providerUsed,
        model: planResult.modelUsed,
        source: 'mission_plan',
        taskId: run.id,
        tokens: planResult.totalTokens,
        estimatedCostUsd: planResult.estimatedCostUsd,
      });

      let parsedPlan: {
        directReply?: string;
        planSummary?: string;
        subtasks?: Array<{
          id: string;
          title: string;
          description: string;
          assignedAgent: string;
          dependsOn?: string[];
          requiresApproval?: boolean;
          approvalReason?: string;
        }>;
      } = {};

      try {
        parsedPlan = JSON.parse(planResult.text);
      } catch {
        parsedPlan = {
          directReply: '',
          planSummary: isKhmer ? 'បានបង្កើតផែនការវិភាគវិស្វកម្ម។' : 'Direct engineering analysis plan created.',
          subtasks: [
            {
              id: 'step_1',
              title: isKhmer ? 'វិភាគសំណើ និងរៀបចំដំណោះស្រាយ' : 'Analyze request and prepare implementation',
              description: run.prompt,
              assignedAgent: 'developer',
              dependsOn: [],
              requiresApproval: false,
              approvalReason: '',
            },
          ],
        };
      }

      // Fast 1-turn Direct Reply path for conversational questions & daily check-ins
      const directReplyText = typeof parsedPlan.directReply === 'string' ? parsedPlan.directReply.trim() : '';
      if (directReplyText && (!parsedPlan.subtasks || parsedPlan.subtasks.length === 0)) {
        run.planSummary = parsedPlan.planSummary || (isKhmer ? 'ឆ្លើយតបផ្ទាល់ដោយ CTO Manager' : 'Direct reply from CTO Manager');
        run.subtasks = [];
        run.assignedAgents = ['manager'];
        run.finalReport = directReplyText;
        run.status = 'completed';
        run.completedAt = Date.now();
        run.durationMs = run.completedAt - run.startedAt;

        this.emitMessage(run, 'manager', 'user', directReplyText);
        this.updateAgent('manager', {
          status: 'completed',
          currentAction: isKhmer ? 'បានឆ្លើយតបរួចរាល់' : 'Replied to HQ owner',
          progress: 100,
          lastLatencyMs: planLatencyMs,
          activeSinceMs: null,
        });
        this.emitRunUpdate(run);

        setTimeout(() => {
          this.resetAssignedAgents(run);
        }, 2500);
        return;
      }

      const validAgentIds = new Set<AgentId>([
        'manager',
        'pm',
        'designer',
        'frontend',
        'developer',
        'qa',
        'security',
        'devops',
        'researcher',
        'writer',
      ]);
      const enabledIds = new Set<AgentId>(['manager', ...enabledAgents.map((a) => a.id)]);

      const rawSteps = (parsedPlan.subtasks ?? []).slice(0, 6);
      if (rawSteps.length === 0) {
        rawSteps.push({
          id: 'step_1',
          title: isKhmer ? 'វិភាគវិស្វកម្ម' : 'Engineering Analysis',
          description: run.prompt,
          assignedAgent: 'developer',
          dependsOn: [],
          requiresApproval: false,
          approvalReason: '',
        });
      }

      run.planSummary = parsedPlan.planSummary || (isKhmer ? 'ផែនការប្រតិបត្តិការបានត្រៀមរួចរាល់។' : 'Execution plan ready.');
      run.subtasks = rawSteps.map((s, idx) => {
        const candidateAgent = validAgentIds.has(s.assignedAgent as AgentId)
          ? (s.assignedAgent as AgentId)
          : 'developer';
        const assignedAgent = enabledIds.has(candidateAgent) ? candidateAgent : 'manager';
        const safetyCheck = requiresHumanApprovalCheck(`${s.title} ${s.description} ${run.prompt}`);
        const requiresApproval = Boolean(s.requiresApproval || safetyCheck.required);
        return {
          id: s.id || `step_${idx + 1}`,
          title: s.title || `Task Step ${idx + 1}`,
          description: s.description || run.prompt,
          assignedAgent,
          dependsOn: Array.isArray(s.dependsOn) ? s.dependsOn : [],
          status: 'pending',
          requiresApproval,
          approvalReason: s.approvalReason || safetyCheck.reason,
          output: '',
          tokenUsage: 0,
          durationMs: 0,
          retries: 0,
          toolsUsed: [],
          sources: [],
        };
      });

      // Prune invalid dependency IDs so DAG never deadlocks
      const stepIdSet = new Set(run.subtasks.map((s) => s.id));
      for (const step of run.subtasks) {
        step.dependsOn = step.dependsOn.filter((dep) => dep !== step.id && stepIdSet.has(dep));
      }

      run.assignedAgents = Array.from(new Set<AgentId>(['manager', ...run.subtasks.map((s) => s.assignedAgent)]));
      run.status = 'running';

      this.emitMessage(
        run,
        'manager',
        'all',
        isKhmer
          ? `ផែនការត្រូវបានអនុម័ត (${run.subtasks.length} ជំហាន)៖ ${run.planSummary}`
          : `Plan approved (${run.subtasks.length} step${run.subtasks.length === 1 ? '' : 's'}): ${run.planSummary}`
      );
      this.addAudit(
        run,
        'manager',
        'task_plan_created',
        'low',
        'executed',
        `Dispatched ${run.subtasks.length} subtask(s) across: ${run.assignedAgents.join(', ')}.`
      );

      // Vireak automatically populates the Kanban Task Board in "To Do" for each planned subtask
      const nowBoardMs = Date.now();
      for (const step of run.subtasks) {
        this.upsertBoardTask({
          id: `board_${run.id}_${step.id}`,
          title: step.title.slice(0, 180),
          description: step.description.slice(0, 1000),
          column: 'todo',
          assignedAgent: step.assignedAgent,
          priority: run.priority,
          projectId: run.projectId,
          missionId: run.id,
          subtaskId: step.id,
          prUrl: input.fixPrTarget?.prUrl || '',
          ciStatus: 'none',
          dod: { ...DEFAULT_DOD },
          createdAtMs: nowBoardMs,
          updatedAtMs: nowBoardMs,
        });
      }

      this.emitRunUpdate(run);

      // 3. Wave-based DAG Execution (supports sequential dependencies & parallel waves)
      const completedOutputs = new Map<string, SubtaskNode>();
      let safetyIterations = 0;

      while (safetyIterations < 12) {
        safetyIterations += 1;
        if (signal.aborted) return;

        const readyNodes = run.subtasks.filter(
          (step) =>
            step.status === 'pending' &&
            step.dependsOn.every((depId) => {
              const dep = run.subtasks.find((n) => n.id === depId);
              return !dep || dep.status === 'completed' || dep.status === 'failed' || dep.status === 'cancelled';
            })
        );

        if (readyNodes.length === 0) break;

        // Run ready wave in parallel
        await Promise.all(
          readyNodes.map((step) =>
            this.executeSubtask(run, step, input, projectContext, memoryContext, completedOutputs, signal)
          )
        );
      }

      if (signal.aborted) return;

      // If all subtasks were manually stopped/cancelled, mark the mission cancelled cleanly
      if (run.subtasks.length > 0 && run.subtasks.every((s) => s.status === 'cancelled')) {
        run.status = 'cancelled';
        run.completedAt = Date.now();
        run.durationMs = run.completedAt - run.startedAt;
        this.resetAssignedAgents(run);
        this.emitRunUpdate(run);
        return;
      }

      // 4. Manager Consolidation & Final Report
      const consolidationStartMs = Date.now();
      this.updateAgent('manager', {
        status: 'reviewing',
        currentTaskId: run.id,
        currentAction: 'Reviewing specialist outputs & preparing final report',
        progress: 85,
        targetLocation: 'manager',
        location: 'manager',
        activeSinceMs: consolidationStartMs,
      });

      const specialistDigest = run.subtasks
        .map(
          (s) =>
            `### ${s.title} (${s.assignedAgent.toUpperCase()} — ${s.status})\n${s.output || '(No output)'}`
        )
        .join('\n\n');

      const consolidationPrompt = `
You are consolidating the engineering team's work for the HQ owner.
Original Request: ${run.prompt}
MANDATORY Response Language: ${isKhmer ? 'Khmer (ភាសាខ្មែរ) ONLY for all explanations, headings, summaries, and next steps — keep only code blocks and technical identifiers in English' : 'English'}

Specialist Reports:
${specialistDigest}

Instructions:
- Provide a clear, executive-ready engineering report summarizing concrete findings, code/architecture recommendations, QA test coverage, security audit results, and next steps.
- Be strictly truthful: do NOT claim tests were executed on external infrastructure or code was pushed to git if those steps were only generated or awaiting approval.
- Keep formatting crisp with clear section headings.
${isKhmer ? '- CRITICAL: Write the ENTIRE report in natural, polite, clear Khmer (ភាសាខ្មែរ) so it reads and sounds great when spoken aloud in Khmer.' : ''}
`;

      // Assemble GitHub PR Proposal whenever Backend, Frontend, QA, or Technical Writer produced concrete file blocks for a GitHub project
      const targetRepo = input.fixPrTarget?.repoFullName || (input.project?.sourceType === 'github' ? input.project.repoFullName : '');
      if (targetRepo) {
        const prContributingAgents = new Set<AgentId>(['developer', 'frontend', 'qa', 'writer']);
        const candidateSteps = run.subtasks.filter(
          (s) => prContributingAgents.has(s.assignedAgent) && s.status === 'completed' && s.output
        );
        const combinedCodeOutput = candidateSteps.map((s) => s.output).join('\n\n');
        const extractedFiles = extractProposedFilesFromText(combinedCodeOutput);

        if (extractedFiles.length > 0) {
          let securityFindingsCount = 0;
          for (const f of extractedFiles) {
            securityFindingsCount += runStaticSecurityScan(f.content).length;
          }
          const slug = run.title
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '')
            .slice(0, 36) || 'update';
          const proposedBy: AgentId = candidateSteps.some((s) => s.assignedAgent === 'developer')
            ? 'developer'
            : candidateSteps.some((s) => s.assignedAgent === 'frontend')
              ? 'frontend'
              : candidateSteps.some((s) => s.assignedAgent === 'qa')
                ? 'qa'
                : 'writer';

          const proposal: PullRequestProposal = {
            id: `prp_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`,
            repoFullName: targetRepo,
            baseBranch: input.fixPrTarget?.baseBranch || input.project?.defaultBranch || 'main',
            branchName: input.fixPrTarget?.branchName || `hq/${slug}-${crypto.randomBytes(2).toString('hex')}`,
            title: input.fixPrTarget
              ? `Fix CI failures for PR #${input.fixPrTarget.prNumber}: ${run.title.slice(0, 90)}`
              : `[Xemxao HQ] ${run.title.slice(0, 110)}`,
            body: `### Summary\n${run.planSummary || run.title}\n\n### Files Included\n${extractedFiles
              .map((f) => `- \`${f.path}\``)
              .join('\n')}`,
            commitMessage: input.fixPrTarget
              ? `fix(ci): resolve failing GitHub Actions checks`
              : `feat(hq): ${run.title.slice(0, 72)}`,
            proposedBy,
            files: extractedFiles,
            securityFindingsCount,
            status: 'proposed',
            ...(input.fixPrTarget ? { prNumber: input.fixPrTarget.prNumber, prUrl: input.fixPrTarget.prUrl } : {}),
            createdAt: Date.now(),
          };

          run.prProposal = proposal;
          this.addAudit(
            run,
            proposedBy,
            'github_pr_proposed',
            'medium',
            'executed',
            `Prepared PR proposal with ${extractedFiles.length} file(s) for ${targetRepo} (branch: ${proposal.branchName}). Waiting for owner approval.`
          );
        }
      }

      const finalResult = await generateModelCompletion({
        provider: managerProfile.provider,
        model: managerProfile.model,
        systemInstruction: `${managerProfile.systemPrompt}${khmerSystemSuffix}`,
        prompt: consolidationPrompt,
        attachments: input.attachments,
        thinkingLevel: 'low',
        signal,
      });

      const finalLatencyMs = Date.now() - consolidationStartMs;
      run.tokenUsage += finalResult.totalTokens;
      run.estimatedCostUsd = Number((run.estimatedCostUsd + finalResult.estimatedCostUsd).toFixed(6));
      this.recordUsage({
        agentId: 'manager',
        provider: finalResult.providerUsed,
        model: finalResult.modelUsed,
        source: 'mission_report',
        taskId: run.id,
        tokens: finalResult.totalTokens,
        estimatedCostUsd: finalResult.estimatedCostUsd,
      });
      run.finalReport = finalResult.text;
      run.status = run.subtasks.some((s) => s.status === 'failed') && run.subtasks.every((s) => s.status !== 'completed')
        ? 'failed'
        : 'completed';
      run.completedAt = Date.now();
      run.durationMs = run.completedAt - run.startedAt;

      // Auto-populate verified Definition of Done items (Product Owner sign-off always remains unchecked until human approves)
      const hasReviewStep = run.subtasks.some(
        (s) => (s.assignedAgent === 'security' || s.assignedAgent === 'manager') && s.status === 'completed'
      );
      const hasQaPassed =
        run.ciSummary?.overallStatus === 'passed' ||
        (!run.prProposal && run.subtasks.some((s) => s.assignedAgent === 'qa' && s.status === 'completed'));
      const hasDocsStep = run.subtasks.some((s) => s.assignedAgent === 'writer' && s.status === 'completed');

      run.dod = {
        codeReviewed: run.dod.codeReviewed || hasReviewStep,
        testsPass: run.dod.testsPass || hasQaPassed,
        docsUpdated: run.dod.docsUpdated || hasDocsStep,
        productOwnerApproved: run.dod.productOwnerApproved,
      };

      if (run.prProposal) {
        this.advanceRunStage(run, 'review');
      }

      // Enforce Definition of Done gate: Vireak CANNOT close tasks to Done until all 4 DoD items are checked
      if (run.status === 'completed') {
        const canCloseToDone = isDefinitionOfDoneComplete(run.dod);
        this.updateMissionBoardTasks(run.id, {
          column: canCloseToDone ? 'done' : 'review',
          dod: { ...run.dod },
        });
        if (!canCloseToDone && run.subtasks.length > 0) {
          this.addAudit(
            run,
            'manager',
            'dod_gate_hold',
            'low',
            'blocked',
            'Vireak kept board tasks in Review until all 4 Definition of Done checks (Code reviewed, Tests pass, Docs updated, Product owner approved) are verified.'
          );
        }
      }

      this.emitMessage(run, 'manager', 'user', run.finalReport);
      this.updateAgent('manager', {
        status: 'completed',
        currentAction: 'Report delivered to HQ owner',
        progress: 100,
        lastLatencyMs: finalLatencyMs,
        activeSinceMs: null,
      });
      this.emitRunUpdate(run);

      // Return agents to idle calmly after completion
      setTimeout(() => {
        this.resetAssignedAgents(run);
      }, 3500);
    } catch (err) {
      if (signal.aborted || run.status === 'cancelled') return;
      const message = err instanceof Error ? err.message : String(err);
      run.status = 'failed';
      run.error = message;
      run.completedAt = Date.now();
      run.durationMs = run.completedAt - run.startedAt;
      this.addAudit(run, 'manager', 'mission_error', 'medium', 'blocked', message);
      this.updateAgent('manager', {
        status: 'failed',
        currentAction: `Error: ${message.slice(0, 60)}`,
        progress: 0,
        activeSinceMs: null,
      });
      this.emitRunUpdate(run);
    } finally {
      this.abortControllers.delete(run.id);
    }
  }

  private async executeSubtask(
    run: OrchestrationRun,
    step: SubtaskNode,
    input: StartMissionInput,
    projectContext: string,
    memoryContext: string,
    completedOutputs: Map<string, SubtaskNode>,
    signal: AbortSignal
  ) {
    const profile = this.resolveProfile(step.assignedAgent, input.agentOverrides);
    const startTime = Date.now();
    const isKhmer = run.language === 'km';

    // Per-agent child AbortController so user can stop this individual agent without cancelling others
    const agentController = new AbortController();
    const onParentAbort = () => agentController.abort();
    if (signal.aborted) {
      agentController.abort();
    } else {
      signal.addEventListener('abort', onParentAbort, { once: true });
    }
    const stepSignal = agentController.signal;
    this.agentSubtaskControllers.set(step.assignedAgent, {
      controller: agentController,
      runId: run.id,
      stepId: step.id,
    });

    const cleanupAgentCtrl = () => {
      signal.removeEventListener('abort', onParentAbort);
      const current = this.agentSubtaskControllers.get(step.assignedAgent);
      if (current?.controller === agentController) {
        this.agentSubtaskControllers.delete(step.assignedAgent);
      }
    };

    try {
      // Agent walks to Manager hub briefly for briefing, then returns to workstation
      if (step.assignedAgent !== 'manager') {
        this.updateAgent(step.assignedAgent, {
          status: 'thinking',
          currentTaskId: run.id,
          currentAction: isKhmer ? `ទទួលភារកិច្ច៖ ${step.title}` : `Receiving brief: ${step.title}`,
          progress: 15,
          targetLocation: 'manager',
          activeSinceMs: startTime,
        });
        this.emitMessage(
          run,
          'manager',
          step.assignedAgent,
          isKhmer ? `បានចាត់ចែងភារកិច្ច៖ ${step.title} — ${step.description}` : `Assigned: ${step.title} — ${step.description}`
        );
        await this.delay(900, stepSignal);
      }

      if (stepSignal.aborted) return;

    // Human Approval Checkpoint for sensitive actions
    if (step.requiresApproval) {
      step.status = 'waiting_approval';
      run.status = 'waiting_approval';
      run.pendingApproval = {
        subtaskId: step.id,
        agentId: step.assignedAgent,
        action: step.title,
        reason: step.approvalReason || 'Sensitive engineering action requires owner authorization.',
        riskLevel: 'high',
        requestedAt: Date.now(),
      };
      this.updateAgent(step.assignedAgent, {
        status: 'waiting_approval',
        currentTaskId: run.id,
        currentAction: `Waiting for approval: ${step.title}`,
        progress: 35,
        targetLocation: 'manager',
      });
      this.emitMessage(
        run,
        step.assignedAgent,
        'user',
        `Approval required before "${step.title}": ${run.pendingApproval.reason}`
      );
      this.emitRunUpdate(run);

      const approved = await new Promise<boolean>((resolve) => {
        this.approvalResolvers.set(run.id, resolve);
      });

      run.pendingApproval = null;
      if (stepSignal.aborted) return;

      if (!approved) {
        step.status = 'cancelled';
        step.output = 'Action skipped because human approval was declined by the HQ owner.';
        run.status = 'running';
        this.updateAgent(step.assignedAgent, {
          status: 'idle',
          currentAction: 'Action declined by owner',
          progress: 0,
          targetLocation: step.assignedAgent,
          activeSinceMs: null,
        });
        this.emitRunUpdate(run);
        return;
      }

      run.status = 'running';
      this.emitRunUpdate(run);
    }

    // Move agent back to their specialist workstation and start active execution
    step.status = 'running';
    const execStartMs = Date.now();
    this.advanceRunStage(run, AGENT_STAGE_MAP[step.assignedAgent] || 'code');
    this.moveBoardTask(`board_${run.id}_${step.id}`, { column: 'in_progress' });
    this.updateAgent(step.assignedAgent, {
      status: ROLE_ACTIVE_STATE[step.assignedAgent],
      currentTaskId: run.id,
      currentAction: step.title,
      progress: 45,
      targetLocation: step.assignedAgent,
      activeSinceMs: execStartMs,
    });
    this.emitRunUpdate(run);

    // Gather upstream outputs from dependency subtasks
    const upstreamContext = step.dependsOn
      .map((depId) => completedOutputs.get(depId))
      .filter((n): n is SubtaskNode => Boolean(n))
      .map((n) => `Output from ${n.assignedAgent.toUpperCase()} (${n.title}):\n${n.output}`)
      .join('\n\n');

    // Run real role-specific deterministic tools when applicable
    let toolEvidence = '';
    if (step.assignedAgent === 'security') {
      const scanTarget = `${run.prompt}\n${upstreamContext}`;
      const findings = runStaticSecurityScan(scanTarget);
      step.toolsUsed.push('static_security_scan', 'secret_detector');
      this.addAudit(
        run,
        'security',
        'static_security_scan',
        'low',
        'executed',
        `Scanned context with static security rules; ${findings.length} pattern hit(s) detected.`
      );
      toolEvidence =
        findings.length > 0
          ? `Automated Static Security Scan Findings:\n${findings
              .map((f) => `- [${f.severity.toUpperCase()} ${f.ruleId}] Line ${f.line}: ${f.title} -> ${f.recommendation}`)
              .join('\n')}`
          : 'Automated Static Security Scan: 0 hardcoded secret or high-risk regex patterns detected in the inspected snippet.';
    } else if (step.assignedAgent === 'researcher') {
      step.toolsUsed.push('google_search_grounding');
    } else if (step.assignedAgent === 'pm') {
      step.toolsUsed.push('requirements_writer', 'user_story_mapper', 'acceptance_criteria');
    } else if (step.assignedAgent === 'designer') {
      step.toolsUsed.push('screen_layout_spec', 'user_flow_designer', 'wcag_aa_auditor');
    } else if (step.assignedAgent === 'frontend') {
      step.toolsUsed.push('ui_component_builder', 'code_generator', 'memory_retrieve');
    } else if (step.assignedAgent === 'developer') {
      step.toolsUsed.push('code_generator', 'memory_retrieve');
    } else if (step.assignedAgent === 'qa') {
      step.toolsUsed.push('test_suite_designer', 'api_validator');
    } else if (step.assignedAgent === 'devops') {
      step.toolsUsed.push('docker_k8s_analyzer', 'ci_pipeline_inspector');
    } else if (step.assignedAgent === 'writer') {
      step.toolsUsed.push('api_doc_generator', 'release_notes_writer');
    }

    const functionDeclarations = buildGeminiToolsForAgent(profile.allowedTools, input.project);
    const toolGuidance = formatToolUsageGuidance(functionDeclarations, input.project);
    const executeSubtaskTool = createAgentToolExecutor({
      agentId: step.assignedAgent,
      project: input.project,
      memories: input.memories,
      onToolAudit: ({ toolName, ok, detail, riskLevel }) => {
        if (!step.toolsUsed.includes(toolName)) {
          step.toolsUsed.push(toolName);
        }
        this.addAudit(
          run,
          step.assignedAgent,
          `tool_${toolName}`,
          riskLevel ?? 'low',
          ok ? 'executed' : 'blocked',
          detail
        );
      },
    });

    const specialistSystemInstruction = isKhmer
      ? `${profile.systemPrompt}${toolGuidance}\n\nMANDATORY LANGUAGE RULE: You MUST write your ENTIRE engineering response in natural, clear, polite Khmer (ភាសាខ្មែរ). Keep only code blocks, commands, file paths, and technical identifiers in English. NEVER reply in English prose.`
      : `${profile.systemPrompt}${toolGuidance}`;

    const githubPrFormattingNote =
      (step.assignedAgent === 'developer' ||
        step.assignedAgent === 'frontend' ||
        step.assignedAgent === 'qa' ||
        step.assignedAgent === 'writer') &&
      (input.project?.sourceType === 'github' || input.fixPrTarget)
        ? `\nGITHUB PR FILE FORMAT: Whenever you create or modify repository files for a Pull Request, output EVERY complete file using this exact header immediately before the fenced code block so Xemxao HQ can commit it cleanly after owner approval:\n### FILE: relative/path/to/file.ext\n\`\`\`language\n<complete file content>\n\`\`\`\n`
        : '';

    const ciFixNote = input.fixPrTarget
      ? `\nFAILING GITHUB ACTIONS CI LOGS (Target PR #${input.fixPrTarget.prNumber} on branch ${input.fixPrTarget.branchName}):\n${input.fixPrTarget.failureLogs}\nAnalyze the exact errors above and provide complete corrected files using the ### FILE: path format.\n`
      : '';

    const specialistPrompt = `
Mission: ${run.prompt}
Your Assigned Subtask: ${step.title}
Instructions: ${step.description}
MANDATORY Response Language: ${isKhmer ? 'Khmer (ភាសាខ្មែរ) ONLY for all explanations, headings, and recommendations — keep only code/identifiers in English' : 'English'}

Project Context:
${projectContext}

Relevant Shared Memory:
${memoryContext}

${upstreamContext ? `Upstream Specialist Outputs:\n${upstreamContext}\n` : ''}
${toolEvidence ? `Verified Tool Output:\n${toolEvidence}\n` : ''}
${ciFixNote}
${githubPrFormattingNote}

Deliver a thorough, concrete, production-quality engineering contribution for your specialty.
Use your attached executable tools (such as github_read to inspect repository files) whenever you need real repository code before proposing changes.
Never pretend you executed external deployments, git pushes, or live production tests—clearly label generated code, test cases, and audit findings.
${isKhmer ? 'CRITICAL: Write your entire response in natural, clear Khmer (ភាសាខ្មែរ).' : ''}
`;

    // Bounded retry loop (max 2 attempts)
    let lastError: Error | null = null;
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      if (stepSignal.aborted) return;
      try {
        const attemptStartMs = Date.now();
        const result = await generateModelCompletion({
          provider: profile.provider,
          model: profile.model,
          systemInstruction: specialistSystemInstruction,
          prompt: specialistPrompt,
          attachments: input.attachments,
          useSearch: step.assignedAgent === 'researcher',
          functionDeclarations,
          onExecuteTool: executeSubtaskTool,
          maxToolRounds: 5,
          thinkingLevel: 'medium',
          signal: stepSignal,
        });
        if (stepSignal.aborted) return;
        const inferenceLatencyMs = Date.now() - attemptStartMs;

        let outputText = result.text;
        const failedTools = result.toolTraces.filter((t) => !t.ok && t.error);
        if (failedTools.length > 0) {
          const missingErrors = failedTools.filter((t) => !outputText.includes(t.error!));
          if (missingErrors.length > 0) {
            const errorBlock = missingErrors
              .map((t) => `[Tool Error — ${t.name}]: ${t.error}`)
              .join('\n');
            outputText = outputText ? `${outputText}\n\n${errorBlock}` : errorBlock;
          }
        }

        step.output = outputText;
        step.tokenUsage = result.totalTokens;
        step.sources = result.sources;
        step.durationMs = Date.now() - startTime;
        step.status = 'completed';
        step.retries = attempt - 1;

        run.tokenUsage += result.totalTokens;
        run.estimatedCostUsd = Number((run.estimatedCostUsd + result.estimatedCostUsd).toFixed(6));
        this.recordUsage({
          agentId: step.assignedAgent,
          provider: result.providerUsed,
          model: result.modelUsed,
          source: 'mission_subtask',
          taskId: run.id,
          tokens: result.totalTokens,
          estimatedCostUsd: result.estimatedCostUsd,
        });
        completedOutputs.set(step.id, step);

        // Agent moves their own Kanban board card to Review upon completing their work
        this.moveBoardTask(`board_${run.id}_${step.id}`, { column: 'review' });

        // Agent reports back to manager (or QA reports bugs to developer)
        const handoffTarget: AgentId = step.assignedAgent === 'qa' ? 'developer' : 'manager';
        this.emitMessage(
          run,
          step.assignedAgent,
          handoffTarget,
          isKhmer
            ? `បានបញ្ចប់ "${step.title}" (${result.totalTokens} tokens)។ សង្ខេប៖ ${result.text.slice(0, 220)}...`
            : `Completed "${step.title}" (${result.totalTokens} tokens). Summary: ${result.text.slice(0, 220)}...`
        );

        this.updateAgent(step.assignedAgent, {
          status: 'completed',
          currentAction: `Finished: ${step.title}`,
          progress: 100,
          targetLocation: step.assignedAgent,
          lastLatencyMs: inferenceLatencyMs,
          activeSinceMs: null,
        });
        this.emitRunUpdate(run);
        return;
      } catch (err) {
        if (stepSignal.aborted) return;
        lastError = err instanceof Error ? err : new Error(String(err));
        step.retries = attempt;
        if (attempt < 2 && !stepSignal.aborted) {
          await this.delay(700, stepSignal);
        }
      }
    }

    if (stepSignal.aborted) return;
    step.status = 'failed';
    step.durationMs = Date.now() - startTime;
    step.output = `Execution failed: ${lastError?.message ?? 'Unknown error'}`;
    this.updateAgent(step.assignedAgent, {
      status: 'failed',
      currentAction: `Failed: ${step.title}`,
      progress: 0,
      lastLatencyMs: step.durationMs,
      activeSinceMs: null,
    });
    this.addAudit(run, step.assignedAgent, step.title, 'medium', 'blocked', step.output);
    this.emitRunUpdate(run);
    } finally {
      cleanupAgentCtrl();
    }
  }

  private delay(ms: number, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const timer = setTimeout(resolve, ms);
      signal.addEventListener(
        'abort',
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true }
      );
    });
  }
}
