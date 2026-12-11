import { IS_CLAUDE_EDITION } from '../lib/edition.ts';
import React, { useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileText,
  GitMerge,
  GitPullRequest,
  KanbanSquare,
  ListChecks,
  Loader2,
  Lock,
  Mic,
  MicOff,
  RefreshCw,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  Wrench,
  XCircle,
} from 'lucide-react';
import type {
  AgentId,
  AgentProfile,
  BoardTask,
  DefinitionOfDone,
  MissionStage,
  OrchestrationRun,
  ProjectRecord,
  ServerCapabilities,
  SupportedLanguage,
  TaskPriority,
  UploadedAttachment,
} from '../shared/types.ts';
import {
  countDodCompleted,
  DEFAULT_DOD,
  isDefinitionOfDoneComplete,
  MISSION_STAGES,
} from '../shared/types.ts';
import { FileAttachmentPicker } from './FileAttachmentPicker.tsx';
import { TaskBoard } from './TaskBoard.tsx';

interface TasksWorkspaceProps {
  runs: OrchestrationRun[];
  boardTasks: BoardTask[];
  capabilities: ServerCapabilities;
  selectedRunId: string | null;
  onSelectRun: (id: string) => void;
  projects: ProjectRecord[];
  activeProjectId: string;
  onChangeActiveProject: (id: string) => void;
  agents: AgentProfile[];
  language: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onStartMission: (prompt: string, priority: TaskPriority, attachments?: UploadedAttachment[]) => Promise<void>;
  onResolveApproval: (runId: string, approved: boolean) => Promise<void>;
  onCancelMission: (runId: string) => Promise<void>;
  onStopAgent: (agentId: AgentId) => Promise<void>;
  onSaveBoardTask: (task: Omit<BoardTask, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onDeleteBoardTask: (taskId: string) => Promise<void>;
  onApproveOpenPR: (runId: string) => Promise<void>;
  onRejectPR: (runId: string) => Promise<void>;
  onApproveMergePR: (runId: string) => Promise<void>;
  onRefreshCi: (runId: string, repo: string, branch: string, prNumber?: number) => Promise<void>;
  onFixCiFailures: (runId: string) => Promise<void>;
  onUpdateMissionStage: (runId: string, stage: MissionStage) => Promise<void>;
  onUpdateMissionDod: (runId: string, patch: Partial<DefinitionOfDone>) => Promise<void>;
  onCloseMissionTasks: (runId: string) => Promise<void>;
  onBannerError: (msg: string) => void;
  onSpeakText: (text: string, voiceName: string, language?: SupportedLanguage) => void;
  isRecording: boolean;
  onToggleVoice: () => void;
}

const EXAMPLE_MISSIONS = [
  'Build a notification history feature for my existing Laravel and Flutter application, including migration, REST endpoint, Flutter screen, PHPUnit tests, and security review.',
  'Investigate why my Laravel API returns a 500 error on POST /api/orders under high concurrency and propose a safe fix with regression tests.',
  'Review our Docker and Kubernetes deployment pipeline for security issues and prepare a production rollout plan (require approval before deploy).',
];

export const TasksWorkspace: React.FC<TasksWorkspaceProps> = ({
  runs,
  boardTasks,
  capabilities,
  selectedRunId,
  onSelectRun,
  projects,
  activeProjectId,
  onChangeActiveProject,
  agents,
  language,
  onChangeLanguage,
  onStartMission,
  onResolveApproval,
  onCancelMission,
  onStopAgent,
  onSaveBoardTask,
  onDeleteBoardTask,
  onApproveOpenPR,
  onRejectPR,
  onApproveMergePR,
  onRefreshCi,
  onFixCiFailures,
  onUpdateMissionStage,
  onUpdateMissionDod,
  onCloseMissionTasks,
  onBannerError,
  onSpeakText,
  isRecording,
  onToggleVoice,
}) => {
  const [subView, setSubView] = useState<'missions' | 'board'>('missions');
  const [prompt, setPrompt] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('high');
  const [attachments, setAttachments] = useState<UploadedAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);

  const [prBusy, setPrBusy] = useState<'open' | 'reject' | 'merge' | 'ci' | 'fix' | null>(null);
  const [expandedFileIdx, setExpandedFileIdx] = useState<number | null>(null);
  const [showCiLogs, setShowCiLogs] = useState(false);

  const selectedRun = runs.find((r) => r.id === selectedRunId) ?? runs[0] ?? null;
  const managerVoice = agents.find((a) => a.id === 'manager')?.voiceName ?? 'Charon';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = prompt.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await onStartMission(trimmed, priority, attachments);
      setPrompt('');
      setAttachments([]);
    } finally {
      setSubmitting(false);
    }
  };

  const runPrAction = async (kind: 'open' | 'reject' | 'merge' | 'ci' | 'fix', fn: () => Promise<void>) => {
    if (prBusy) return;
    setPrBusy(kind);
    try {
      await fn();
    } finally {
      setPrBusy(null);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-[1360px] mx-auto space-y-5">
        {/* Sub-view Switcher: Mission Runs | Task Board */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center rounded-lg border border-slate-800 bg-[#111827] p-1">
            <button
              type="button"
              onClick={() => setSubView('missions')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                subView === 'missions' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5" />
              <span>Mission Runs ({runs.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubView('board')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                subView === 'board' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:text-white'
              }`}
            >
              <KanbanSquare className="w-3.5 h-3.5" />
              <span>Task Board ({boardTasks.length})</span>
            </button>
          </div>

          <div className="text-xs text-slate-400">
            {subView === 'board'
              ? 'Vireak creates & assigns tasks automatically; engineers move cards as they build, test, and open PRs.'
              : IS_CLAUDE_EDITION
                ? 'Attach PDFs, Word docs, screenshots, or code. For GitHub pull requests, hand the result to Claude in a chat.'
                : 'Attach PDFs, Word docs, screenshots, or code — Marcus & Elena can propose GitHub PRs and fix CI failures.'}
          </div>
        </div>

        {subView === 'board' ? (
          <TaskBoard
            boardTasks={boardTasks}
            agents={agents}
            projects={projects}
            activeProjectId={activeProjectId}
            onSaveTask={onSaveBoardTask}
            onDeleteTask={onDeleteBoardTask}
            onOpenMission={(missionId) => {
              onSelectRun(missionId);
              setSubView('missions');
            }}
            onBlockedMove={onBannerError}
          />
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left Column: Mission Composer + History List */}
            <div className="lg:col-span-4 space-y-6">
              <form onSubmit={handleSubmit} className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <h1 className="font-display text-lg font-semibold text-white">Dispatch Engineering Mission</h1>
                  <div className="flex items-center rounded-md border border-slate-700 bg-[#0B101B] p-0.5">
                    <button
                      type="button"
                      onClick={() => onChangeLanguage('en')}
                      className={`px-2 py-0.5 text-xs rounded ${language === 'en' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
                    >
                      EN
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeLanguage('km')}
                      className={`px-2 py-0.5 text-xs rounded ${language === 'km' ? 'bg-slate-800 text-white' : 'text-slate-400'}`}
                    >
                      ខ្មែរ
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="mission-project" className="block text-xs text-slate-400 mb-1">
                      Target Project
                    </label>
                    <select
                      id="mission-project"
                      value={activeProjectId}
                      onChange={(e) => onChangeActiveProject(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                    >
                      <option value="">General HQ Workspace</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="mission-priority" className="block text-xs text-slate-400 mb-1">
                      Priority
                    </label>
                    <select
                      id="mission-priority"
                      value={priority}
                      onChange={(e) => setPriority(e.target.value as TaskPriority)}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="critical">Critical</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label htmlFor="mission-prompt" className="block text-xs text-slate-400 mb-1">
                    Instructions for AI Manager
                  </label>
                  <textarea
                    id="mission-prompt"
                    rows={4}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder={
                      language === 'km'
                        ? 'ពិពណ៌នាការងារដែលអ្នកចង់ឱ្យក្រុម AI អនុវត្ត...'
                        : 'Describe the engineering task, bug investigation, architecture review, or feature build...'
                    }
                    className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                  />
                </div>

                {/* File Attachments (PDF, Word .docx, Images, Code) */}
                <div className="flex flex-wrap items-center gap-2">
                  <FileAttachmentPicker
                    attachments={attachments}
                    onChange={setAttachments}
                    onError={onBannerError}
                    disabled={submitting}
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={onToggleVoice}
                    className={`h-9 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${
                      isRecording
                        ? 'bg-rose-600 border-rose-500 text-white'
                        : 'bg-[#0B101B] border-slate-700 text-slate-300 hover:text-white'
                    }`}
                  >
                    {isRecording ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                    <span>{isRecording ? 'Stop Recording' : 'Voice Input'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={submitting || !prompt.trim()}
                    className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{submitting ? 'Planning...' : 'Launch Mission'}</span>
                  </button>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-1.5">
                  <p className="text-[11px] text-slate-500">Example workflows:</p>
                  {EXAMPLE_MISSIONS.map((ex, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setPrompt(ex)}
                      className="block w-full text-left text-xs text-slate-400 hover:text-amber-400 truncate transition-colors"
                    >
                      · {ex}
                    </button>
                  ))}
                </div>
              </form>

              {/* Mission History */}
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2">
                <h2 className="font-display text-sm font-semibold text-white px-1">Mission History</h2>
                {runs.length === 0 ? (
                  <p className="text-xs text-slate-500 px-1 py-3">No missions recorded yet.</p>
                ) : (
                  <div className="space-y-1.5 max-h-[420px] overflow-y-auto">
                    {runs.map((run) => (
                      <button
                        key={run.id}
                        type="button"
                        onClick={() => onSelectRun(run.id)}
                        className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors ${
                          selectedRun?.id === run.id
                            ? 'bg-slate-800/80 border-amber-500/50 text-white'
                            : 'bg-[#0B101B] border-slate-800/80 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-medium truncate">{run.title}</p>
                          {run.prProposal && (
                            <GitPullRequest
                              className={`w-3.5 h-3.5 shrink-0 ${
                                run.prProposal.status === 'merged'
                                  ? 'text-emerald-400'
                                  : run.prProposal.status === 'opened'
                                    ? 'text-sky-400'
                                    : 'text-amber-400'
                              }`}
                            />
                          )}
                        </div>
                        <div className="mt-1 flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                          <span>
                            {run.status} · {MISSION_STAGES.find((s) => s.id === (run.currentStage || 'requirements'))?.label ?? 'Requirements'}
                          </span>
                          <span>{run.tokenUsage.toLocaleString()} tok</span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Active Orchestration Graph, PR & CI Panel, Approvals, Messages, and Final Report */}
            <div className="lg:col-span-8 space-y-6">
              {!selectedRun ? (
                <div className="rounded-xl border border-slate-800 bg-[#111827] p-10 text-center">
                  <h2 className="font-display text-lg font-semibold text-white">Multi-Agent Orchestration Graph</h2>
                  <p className="mt-2 text-sm text-slate-400 max-w-md mx-auto">
                    Submit a mission on the left or from the 3D Office bottom dock. Vireak will plan a minimal DAG, create Task Board cards, dispatch specialists, gate GitHub Pull Requests for your approval, and read GitHub Actions test results.
                  </p>
                </div>
              ) : (
                <>
                  {/* Mission Header */}
                  <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="min-w-0">
                        <h2 className="font-display text-xl font-semibold text-white">{selectedRun.title}</h2>
                        <p className="mt-1 text-xs text-slate-400 font-mono tabular-nums">
                          Status: {selectedRun.status} · Priority: {selectedRun.priority} · Tokens:{' '}
                          {selectedRun.tokenUsage.toLocaleString()} · Cost: ${selectedRun.estimatedCostUsd.toFixed(4)}
                        </p>
                      </div>
                      {['pending', 'planning', 'running', 'waiting_approval'].includes(selectedRun.status) && (
                        <button
                          type="button"
                          onClick={() => onCancelMission(selectedRun.id)}
                          className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Square className="w-3 h-3" />
                          <span>Cancel Mission</span>
                        </button>
                      )}
                    </div>

                    {selectedRun.attachments && selectedRun.attachments.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-1">
                        <span className="text-[11px] text-slate-500 mr-1">Attached files:</span>
                        {selectedRun.attachments.map((att, idx) => (
                          <span
                            key={`${att.name}-${idx}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 bg-[#0B101B] text-[11px] text-slate-300"
                          >
                            <FileText className="w-3 h-3 text-amber-400" />
                            <span>{att.name}</span>
                          </span>
                        ))}
                      </div>
                    )}

                    {selectedRun.planSummary && (
                      <p className="text-sm text-slate-300 leading-relaxed pt-2 border-t border-slate-800">
                        {selectedRun.planSummary}
                      </p>
                    )}

                    {selectedRun.error && (
                      <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-300">
                        {selectedRun.error}
                      </div>
                    )}

                    {/* Inline Approval Gate */}
                    {selectedRun.pendingApproval && (
                      <div className="rounded-lg border border-amber-500/50 bg-[#1A160D] p-4 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <p className="text-sm font-semibold text-amber-300">
                            Approval Required: {selectedRun.pendingApproval.action}
                          </p>
                          <p className="mt-0.5 text-xs text-amber-200/80">{selectedRun.pendingApproval.reason}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onResolveApproval(selectedRun.id, true)}
                            className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onResolveApproval(selectedRun.id, false)}
                            className="px-3.5 py-2 rounded-lg border border-rose-500/50 text-rose-300 hover:bg-rose-500/15 text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Reject</span>
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Standard 8-Stage Company Delivery Pipeline */}
                    {(() => {
                      const currentStage = selectedRun.currentStage || 'requirements';
                      const currentStageIdx = MISSION_STAGES.findIndex((s) => s.id === currentStage);
                      const dod = selectedRun.dod ?? DEFAULT_DOD;
                      const dodCount = countDodCompleted(dod);
                      const dodComplete = isDefinitionOfDoneComplete(dod);
                      const linkedTasks = boardTasks.filter((t) => t.missionId === selectedRun.id);
                      const allLinkedClosed = linkedTasks.length > 0 && linkedTasks.every((t) => t.column === 'done');

                      return (
                        <div className="pt-3 border-t border-slate-800 space-y-4">
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-slate-200">
                                Delivery Stage:{' '}
                                <span className="text-amber-400">
                                  {MISSION_STAGES[currentStageIdx]?.label ?? 'Requirements'}
                                </span>
                              </span>
                              <span className="text-[11px] text-slate-500">
                                Click any stage to advance (Release requires 4/4 Definition of Done)
                              </span>
                            </div>

                            <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
                              {MISSION_STAGES.map((stage, idx) => {
                                const isDone = idx < currentStageIdx;
                                const isCurrent = idx === currentStageIdx;
                                const isReleaseBlocked = stage.id === 'release' && !dodComplete;
                                return (
                                  <button
                                    key={stage.id}
                                    type="button"
                                    onClick={() => void onUpdateMissionStage(selectedRun.id, stage.id)}
                                    title={
                                      isReleaseBlocked
                                        ? 'Complete all 4 Definition of Done items before Release'
                                        : `Set stage to ${stage.label}`
                                    }
                                    className={`px-2 py-1.5 rounded-lg border text-[11px] font-medium whitespace-nowrap flex items-center justify-center gap-1 transition-colors ${
                                      isCurrent
                                        ? 'border-amber-500 bg-amber-500/15 text-amber-300 font-semibold'
                                        : isDone
                                          ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300 hover:border-emerald-400'
                                          : 'border-slate-800 bg-[#0B101B] text-slate-400 hover:border-slate-600 hover:text-slate-200'
                                    }`}
                                  >
                                    {isDone && <Check className="w-3 h-3 shrink-0" />}
                                    {isReleaseBlocked && !isCurrent && <Lock className="w-2.5 h-2.5 shrink-0 text-slate-500" />}
                                    <span className="truncate">{stage.shortLabel}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {/* Definition of Done Checklist Gate */}
                          <div className="pt-3 border-t border-slate-800/80 space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2 text-xs">
                                <span className="font-semibold text-slate-200">Definition of Done</span>
                                <span className="text-slate-500">·</span>
                                <span
                                  className={`font-mono tabular-nums ${
                                    dodComplete ? 'text-emerald-400' : 'text-amber-400'
                                  }`}
                                >
                                  {dodCount}/4 checked
                                </span>
                              </div>

                              <button
                                type="button"
                                disabled={!dodComplete || allLinkedClosed}
                                onClick={() => void onCloseMissionTasks(selectedRun.id)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                                  allLinkedClosed
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 cursor-default'
                                    : dodComplete
                                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                                      : 'bg-[#0B101B] border border-slate-700 text-slate-500 cursor-not-allowed'
                                }`}
                                title={
                                  dodComplete
                                    ? 'Allow Vireak to close linked tasks to Done'
                                    : 'Vireak cannot close tasks until all 4 items are checked'
                                }
                              >
                                {allLinkedClosed ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Tasks Closed (Done)</span>
                                  </>
                                ) : dodComplete ? (
                                  <>
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Close Tasks to Done</span>
                                  </>
                                ) : (
                                  <>
                                    <Lock className="w-3.5 h-3.5" />
                                    <span>Vireak Close Gate Locked ({dodCount}/4)</span>
                                  </>
                                )}
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                              {(
                                [
                                  ['codeReviewed', 'Code reviewed'],
                                  ['testsPass', 'Tests pass'],
                                  ['docsUpdated', 'Docs updated'],
                                  ['productOwnerApproved', 'Product owner approved'],
                                ] as Array<[keyof DefinitionOfDone, string]>
                              ).map(([key, label]) => {
                                const checked = Boolean(dod[key]);
                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    onClick={() => void onUpdateMissionDod(selectedRun.id, { [key]: !checked })}
                                    className={`px-3 py-2 rounded-lg border text-left text-xs inline-flex items-center gap-2 transition-colors ${
                                      checked
                                        ? 'border-emerald-500/40 bg-emerald-950/25 text-emerald-200'
                                        : 'border-slate-800 bg-[#0B101B] text-slate-300 hover:border-slate-600'
                                    }`}
                                  >
                                    {checked ? (
                                      <CheckSquare className="w-4 h-4 text-emerald-400 shrink-0" />
                                    ) : (
                                      <Square className="w-4 h-4 text-slate-500 shrink-0" />
                                    )}
                                    <span className="truncate">{label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* GitHub Pull Request & Actions CI Gate Panel */}
                  {selectedRun.prProposal && (
                    <div className="rounded-xl border border-sky-500/35 bg-[#0F172A] p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <GitPullRequest className="w-4 h-4 text-sky-400 shrink-0" />
                            <h3 className="font-display text-base font-semibold text-white truncate">
                              {selectedRun.prProposal.title}
                            </h3>
                          </div>
                          <p className="text-xs font-mono text-slate-400">
                            {selectedRun.prProposal.repoFullName} · {selectedRun.prProposal.branchName} →{' '}
                            {selectedRun.prProposal.baseBranch} · {selectedRun.prProposal.files.length} file
                            {selectedRun.prProposal.files.length === 1 ? '' : 's'}
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {selectedRun.prProposal.prUrl && (
                            <a
                              href={selectedRun.prProposal.prUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 rounded-md border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:text-white text-xs font-mono inline-flex items-center gap-1.5"
                            >
                              <span>PR #{selectedRun.prProposal.prNumber}</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                          <span
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold uppercase tracking-wide ${
                              selectedRun.prProposal.status === 'merged'
                                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                                : selectedRun.prProposal.status === 'opened'
                                  ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                                  : selectedRun.prProposal.status === 'rejected'
                                    ? 'bg-rose-500/15 text-rose-300 border border-rose-500/40'
                                    : 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                            }`}
                          >
                            {selectedRun.prProposal.status}
                          </span>
                        </div>
                      </div>

                      {!capabilities.githubTokenConfigured && selectedRun.prProposal.status === 'proposed' && (
                        <div className="rounded-lg border border-amber-500/40 bg-amber-950/25 px-3 py-2 text-xs text-amber-200 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            Add a <code className="font-mono text-amber-300">GITHUB_TOKEN</code> secret (Contents: Read &
                            Write, Pull requests: Read & Write, Actions: Read) before approving PR creation.
                          </span>
                        </div>
                      )}

                      {selectedRun.prProposal.securityFindingsCount > 0 && (
                        <div className="rounded-lg border border-rose-500/40 bg-rose-950/25 p-3 space-y-1">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                            <ShieldAlert className="w-3.5 h-3.5" />
                            <span>
                              Pre-Commit Security Scan ({selectedRun.prProposal.securityFindingsCount} finding
                              {selectedRun.prProposal.securityFindingsCount === 1 ? '' : 's'} detected — inspect files carefully before approving)
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Proposed File Changes Preview */}
                      <div className="space-y-1.5">
                        <p className="text-xs font-medium text-slate-300">Proposed File Changes:</p>
                        {selectedRun.prProposal.files.map((file, idx) => {
                          const isExpanded = expandedFileIdx === idx;
                          return (
                            <div key={file.path} className="rounded-lg border border-slate-800 bg-[#0B101B] overflow-hidden">
                              <button
                                type="button"
                                onClick={() => setExpandedFileIdx(isExpanded ? null : idx)}
                                className="w-full px-3 py-2 flex items-center justify-between text-xs font-mono text-slate-200 hover:bg-slate-800/40 transition-colors"
                              >
                                <span className="truncate">{file.path}</span>
                                <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400 shrink-0">
                                  <span>{file.content.split('\n').length} lines</span>
                                  {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                </span>
                              </button>
                              {isExpanded && (
                                <pre className="p-3 border-t border-slate-800 text-[11px] font-mono text-slate-300 overflow-x-auto max-h-64 overflow-y-auto">
                                  {file.content}
                                </pre>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {/* Vireak's Approval Gate: Open PR / Push Fix Commit OR Reject */}
                      {selectedRun.prProposal.status === 'proposed' && (
                        <div className="pt-2 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
                          <p className="text-xs text-slate-400">
                            Vireak Approval Gate: Nothing is pushed to GitHub or merged without your approval.
                          </p>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={prBusy !== null}
                              onClick={() => void runPrAction('open', () => onApproveOpenPR(selectedRun.id))}
                              className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              {prBusy === 'open' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <GitPullRequest className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {selectedRun.prProposal.prNumber
                                  ? 'Approve & Push Fix Commit'
                                  : 'Approve & Open Pull Request'}
                              </span>
                            </button>
                            <button
                              type="button"
                              disabled={prBusy !== null}
                              onClick={() => void runPrAction('reject', () => onRejectPR(selectedRun.id))}
                              className="px-3 py-2 rounded-lg border border-rose-500/50 text-rose-300 hover:bg-rose-500/15 disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              <span>Reject</span>
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Opened PR: GitHub Actions CI Reader + Separate Merge Approval Gate */}
                      {selectedRun.prProposal.status === 'opened' && (
                        <div className="pt-3 border-t border-slate-800 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs">
                              <span className="font-semibold text-slate-200">GitHub Actions CI:</span>
                              {selectedRun.ciSummary ? (
                                <span
                                  className={`font-mono font-semibold uppercase ${
                                    selectedRun.ciSummary.overallStatus === 'passed'
                                      ? 'text-emerald-400'
                                      : selectedRun.ciSummary.overallStatus === 'failed'
                                        ? 'text-rose-400'
                                        : selectedRun.ciSummary.overallStatus === 'in_progress' ||
                                            selectedRun.ciSummary.overallStatus === 'queued'
                                          ? 'text-amber-400'
                                          : 'text-slate-400'
                                  }`}
                                >
                                  {selectedRun.ciSummary.overallStatus}
                                  {selectedRun.ciSummary.workflowName ? ` · ${selectedRun.ciSummary.workflowName}` : ''}
                                </span>
                              ) : (
                                <span className="text-slate-400">Not checked yet</span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={prBusy !== null}
                                onClick={() =>
                                  void runPrAction('ci', () =>
                                    onRefreshCi(
                                      selectedRun.id,
                                      selectedRun.prProposal!.repoFullName,
                                      selectedRun.prProposal!.branchName,
                                      selectedRun.prProposal!.prNumber
                                    )
                                  )
                                }
                                className="px-3 py-1.5 rounded-lg border border-slate-700 bg-[#0B101B] hover:border-sky-500/60 text-xs text-slate-200 inline-flex items-center gap-1.5 transition-colors"
                              >
                                <RefreshCw className={`w-3.5 h-3.5 ${prBusy === 'ci' ? 'animate-spin text-sky-400' : ''}`} />
                                <span>Refresh CI</span>
                              </button>

                              {selectedRun.ciSummary?.overallStatus === 'failed' && (
                                <button
                                  type="button"
                                  disabled={prBusy !== null}
                                  onClick={() => void runPrAction('fix', () => onFixCiFailures(selectedRun.id))}
                                  className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
                                >
                                  {prBusy === 'fix' ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <Wrench className="w-3.5 h-3.5" />
                                  )}
                                  <span>Fix CI Failures with Marcus & Elena</span>
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={prBusy !== null}
                                onClick={() => void runPrAction('merge', () => onApproveMergePR(selectedRun.id))}
                                className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
                              >
                                {prBusy === 'merge' ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <GitMerge className="w-3.5 h-3.5" />
                                )}
                                <span>Approve & Merge PR</span>
                              </button>
                            </div>
                          </div>

                          {/* Job list + failure log excerpt */}
                          {selectedRun.ciSummary && selectedRun.ciSummary.jobs.length > 0 && (
                            <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-3 space-y-2">
                              <div className="space-y-1.5">
                                {selectedRun.ciSummary.jobs.map((job) => (
                                  <div
                                    key={job.id}
                                    className="flex flex-wrap items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {job.conclusion === 'success' ? (
                                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                      ) : job.conclusion === 'failure' ? (
                                        <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                                      ) : (
                                        <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
                                      )}
                                      <a
                                        href={job.htmlUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-slate-200 hover:text-sky-400 truncate"
                                      >
                                        {job.name}
                                      </a>
                                      {job.failedSteps.length > 0 && (
                                        <span className="text-[11px] font-mono text-rose-400">
                                          Failed: {job.failedSteps.join(', ')}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[11px] font-mono text-slate-400">
                                      {job.conclusion || job.status}
                                    </span>
                                  </div>
                                ))}
                              </div>

                              {selectedRun.ciSummary.failureLogsSummary && (
                                <div className="pt-2 border-t border-slate-800">
                                  <button
                                    type="button"
                                    onClick={() => setShowCiLogs((v) => !v)}
                                    className="text-[11px] font-medium text-amber-400 hover:text-amber-300 inline-flex items-center gap-1"
                                  >
                                    <span>{showCiLogs ? 'Hide Failure Logs' : 'Show Failure Logs'}</span>
                                    {showCiLogs ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                                  </button>
                                  {showCiLogs && (
                                    <pre className="mt-2 p-2.5 rounded bg-slate-950 text-[11px] font-mono text-rose-200 overflow-x-auto max-h-56 overflow-y-auto whitespace-pre-wrap">
                                      {selectedRun.ciSummary.failureLogsSummary}
                                    </pre>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Subtask DAG Nodes */}
                  {selectedRun.subtasks.length > 0 && (
                    <div className="space-y-3">
                      <h3 className="font-display text-base font-semibold text-white">Orchestration Graph Steps</h3>
                      <div className="space-y-3">
                        {selectedRun.subtasks.map((step, index) => {
                          const agentProfile = agents.find((a) => a.id === step.assignedAgent);
                          return (
                            <div key={step.id} className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs text-slate-500">{String(index + 1).padStart(2, '0')}.</span>
                                  <span
                                    className="w-2 h-2 rounded-sm"
                                    style={{ backgroundColor: agentProfile?.accentHex ?? '#94A3B8' }}
                                  />
                                  <span className="text-sm font-semibold text-white">{step.title}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                                    {agentProfile?.name ?? step.assignedAgent} · {step.status}
                                    {step.durationMs > 0 ? ` · ${(step.durationMs / 1000).toFixed(1)}s` : ''}
                                  </span>
                                  {(step.status === 'running' || step.status === 'waiting_approval') && (
                                    <button
                                      type="button"
                                      onClick={() => void onStopAgent(step.assignedAgent)}
                                      className="px-2 py-0.5 rounded border border-rose-500/50 bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                                      title={`Stop ${agentProfile?.name ?? step.assignedAgent}`}
                                    >
                                      <Square className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
                                      <span>{language === 'km' ? 'បញ្ឈប់' : 'Stop'}</span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {step.dependsOn.length > 0 && (
                                <p className="text-[11px] font-mono text-slate-500">
                                  Depends on: {step.dependsOn.join(', ')}
                                </p>
                              )}

                              {step.output && (
                                <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-3.5 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap max-h-72 overflow-y-auto">
                                  {step.output}
                                </div>
                              )}

                              {step.sources.length > 0 && (
                                <div className="pt-1 text-xs text-slate-400 space-y-1">
                                  <span className="text-slate-500">Grounded references:</span>
                                  <div className="flex flex-wrap gap-x-4 gap-y-1">
                                    {step.sources.map((src, i) => (
                                      <a
                                        key={i}
                                        href={src.uri}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="text-teal-400 hover:underline truncate max-w-xs"
                                      >
                                        {src.title}
                                      </a>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Final Consolidated Report */}
                  {selectedRun.finalReport && (
                    <div className="rounded-xl border border-slate-700 bg-[#111827] p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="font-display text-base font-semibold text-white">CTO Consolidated Report</h3>
                        <button
                          type="button"
                          onClick={() => onSpeakText(selectedRun.finalReport, managerVoice, selectedRun.language)}
                          className="px-3 py-1.5 rounded-lg border border-slate-700 bg-[#0B101B] hover:border-amber-500/60 text-xs text-slate-200 inline-flex items-center gap-1.5 transition-colors"
                        >
                          <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                          <span>Read Aloud</span>
                        </button>
                      </div>
                      <div className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap">
                        {selectedRun.finalReport}
                      </div>
                    </div>
                  )}

                  {/* Inter-Agent Message Feed */}
                  {selectedRun.messages.length > 0 && (
                    <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
                      <h3 className="font-display text-sm font-semibold text-white">Agent-to-Agent Communications</h3>
                      <div className="divide-y divide-slate-800/70 max-h-56 overflow-y-auto text-xs">
                        {selectedRun.messages.map((m) => (
                          <div key={m.id} className="py-2">
                            <div className="font-mono text-slate-400">
                              {m.fromAgent} → {m.toAgent} ·{' '}
                              {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                            </div>
                            <p className="mt-0.5 text-slate-300 line-clamp-3">{m.content}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
