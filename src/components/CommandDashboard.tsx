import { AI_NAME, IS_CLAUDE_EDITION } from '../lib/edition.ts';
import { ClaudeEditionPanel } from './ClaudeEditionPanel.tsx';
import React, { useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, LayoutGrid, Plug, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import type {
  AgentId,
  AgentProfile,
  AgentRuntimeState,
  AuditEvent,
  OrchestrationRun,
  ProjectRecord,
  SecurityFinding,
  ServerCapabilities,
  UsageLogRecord,
} from '../shared/types.ts';
import { countDodCompleted, MISSION_STAGES } from '../shared/types.ts';
import { AnalyticsPanel } from './AnalyticsPanel.tsx';
import { McpConnectPanel } from './McpConnectPanel.tsx';

interface CommandDashboardProps {
  agents: AgentProfile[];
  agentStates: Record<AgentId, AgentRuntimeState>;
  runs: OrchestrationRun[];
  projects: ProjectRecord[];
  auditLogs: AuditEvent[];
  usageLogs: UsageLogRecord[];
  capabilities: ServerCapabilities;
  userEmail: string | null;
  onSignOut: () => void;
  onInspectAgent: (id: AgentId) => void;
  onOpenTask: (runId: string) => void;
  onLaunchMission: () => void;
  onResolveApproval: (runId: string, approved: boolean) => Promise<void>;
}

const STAGE_LABEL_BY_ID = new Map(MISSION_STAGES.map((s) => [s.id, s.shortLabel]));

function isApprovalAuditEvent(ev: AuditEvent): boolean {
  if (ev.decision === 'approved' || ev.decision === 'rejected' || ev.decision === 'blocked') {
    return true;
  }
  return Boolean(ev.approvedBy) || /approval|pr_|dod_|stage_|release|close/.test(ev.action);
}

function formatAuditTimestamp(ts: number): string {
  return new Date(ts).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export const CommandDashboard: React.FC<CommandDashboardProps> = ({
  agents,
  agentStates,
  runs,
  projects,
  auditLogs,
  usageLogs,
  capabilities,
  userEmail,
  onSignOut,
  onInspectAgent,
  onOpenTask,
  onLaunchMission,
  onResolveApproval,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'approvals' | 'analytics' | 'mcp'>('overview');
  const [auditFilter, setAuditFilter] = useState<'approvals' | 'all'>('approvals');
  const [scanCode, setScanCode] = useState('');
  const [scanResults, setScanResults] = useState<SecurityFinding[] | null>(null);
  const [scanning, setScanning] = useState(false);

  const activeAgentsCount = Object.values(agentStates).filter((a) => a.status !== 'idle').length;
  const pendingCount = runs.filter((r) => ['pending', 'planning', 'running', 'waiting_approval'].includes(r.status)).length;
  const completedCount = runs.filter((r) => r.status === 'completed').length;
  const failedCount = runs.filter((r) => r.status === 'failed').length;

  const totalTokens =
    usageLogs.length > 0
      ? usageLogs.reduce((sum, u) => sum + (u.tokens || 0), 0)
      : runs.reduce((sum, r) => sum + (r.tokenUsage || 0), 0);
  const totalCost =
    usageLogs.length > 0
      ? usageLogs.reduce((sum, u) => sum + (u.estimatedCostUsd || 0), 0)
      : runs.reduce((sum, r) => sum + (r.estimatedCostUsd || 0), 0);
  const totalCalls = usageLogs.reduce((sum, u) => sum + Math.max(1, u.calls || 1), 0);

  const avgDurationSec =
    completedCount > 0
      ? (runs.filter((r) => r.status === 'completed').reduce((s, r) => s + r.durationMs, 0) / completedCount / 1000).toFixed(1)
      : '0.0';
  const successRate =
    completedCount + failedCount > 0 ? Math.round((completedCount / (completedCount + failedCount)) * 100) : 100;

  const waitingApprovals = runs.filter((r) => r.status === 'waiting_approval' && r.pendingApproval);

  const approvalAuditLogs = useMemo(() => auditLogs.filter(isApprovalAuditEvent), [auditLogs]);
  const visibleAuditLogs = auditFilter === 'approvals' ? approvalAuditLogs : auditLogs;

  const auditCounts = useMemo(() => {
    let approved = 0;
    let rejected = 0;
    let blocked = 0;
    for (const ev of auditLogs) {
      if (ev.decision === 'approved') approved += 1;
      else if (ev.decision === 'rejected') rejected += 1;
      else if (ev.decision === 'blocked') blocked += 1;
    }
    return { approved, rejected, blocked };
  }, [auditLogs]);

  const handleRunScan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scanCode.trim() || scanning) return;
    setScanning(true);
    try {
      const resp = await fetch('/api/security/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: scanCode }),
      });
      const data = (await resp.json()) as { findings?: SecurityFinding[] };
      setScanResults(data.findings ?? []);
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-[1320px] mx-auto space-y-8">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="font-display text-2xl font-semibold text-white">Engineering Command Center</h1>
            <p className="mt-1 text-sm text-slate-400">
              Operational overview across ten AI product, design, engineering, and documentation specialists, approval governance, and {AI_NAME} usage.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400 font-mono">
            <span>
              {IS_CLAUDE_EDITION ? (
                <>Agents: Claude (your plan) · Memory: saved in this page · GitHub: via Claude chat</>
              ) : (
                <>
                  Gemini: {capabilities.geminiConfigured ? 'Ready' : 'Unset'} · MCP:{' '}
                  {capabilities.mcpApiKeyConfigured ? 'Protected' : 'Key Unset'} · GitHub API: Ready
                </>
              )}
            </span>
            {userEmail && (
              <button
                type="button"
                onClick={onSignOut}
                className="px-2.5 py-1 rounded-md border border-slate-700 text-slate-300 hover:text-white hover:border-slate-500 font-sans transition-colors"
              >
                Sign Out ({userEmail})
              </button>
            )}
          </div>
        </div>

        {/* Pending Human Approval Checkpoints */}
        {waitingApprovals.length > 0 && (
          <section className="rounded-xl border border-amber-500/50 bg-[#1A160D] p-5 space-y-4">
            <div className="flex items-center gap-2 text-amber-400">
              <ShieldAlert className="w-5 h-5 shrink-0" />
              <h2 className="font-display text-base font-semibold">Human Approval Checkpoints Pending</h2>
            </div>
            <div className="divide-y divide-amber-500/20">
              {waitingApprovals.map((run) => (
                <div key={run.id} className="pt-3 first:pt-0 flex flex-wrap items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-white">{run.pendingApproval?.action}</p>
                    <p className="mt-0.5 text-xs text-amber-200/80">
                      Mission: {run.title} · Agent: {run.pendingApproval?.agentId} · {run.pendingApproval?.reason}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onResolveApproval(run.id, true)}
                      className="px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onResolveApproval(run.id, false)}
                      className="px-3.5 py-2 rounded-lg border border-rose-500/50 text-rose-300 hover:bg-rose-500/15 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Dashboard View Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div
            role="tablist"
            aria-label="Command Dashboard views"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B101B] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'overview'}
              onClick={() => setActiveTab('overview')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeTab === 'overview' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Overview</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'approvals'}
              onClick={() => setActiveTab('approvals')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeTab === 'approvals' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
              <span>Approvals Audit ({approvalAuditLogs.length})</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'analytics'}
              onClick={() => setActiveTab('analytics')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeTab === 'analytics'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>Usage & Analytics</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'mcp'}
              onClick={() => setActiveTab('mcp')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                activeTab === 'mcp'
                  ? 'bg-slate-800 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Plug className="w-3.5 h-3.5 shrink-0" />
              <span>{IS_CLAUDE_EDITION ? 'Inside Claude' : 'Claude MCP'}</span>
            </button>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {runs.length} mission{runs.length === 1 ? '' : 's'} · {totalCalls} API call{totalCalls === 1 ? '' : 's'}
          </span>
        </div>

        {activeTab === 'analytics' ? (
          <AnalyticsPanel
            runs={runs}
            agents={agents}
            usageLogs={usageLogs}
            onLaunchMission={onLaunchMission}
          />
        ) : activeTab === 'mcp' ? (
          IS_CLAUDE_EDITION ? <ClaudeEditionPanel /> : <McpConnectPanel capabilities={capabilities} />
        ) : activeTab === 'approvals' ? (
          <section className="space-y-5">
            {/* Approvals Summary Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: 'Approved Decisions', value: String(auditCounts.approved), tone: 'text-emerald-400' },
                { label: 'Rejected Decisions', value: String(auditCounts.rejected), tone: 'text-rose-400' },
                { label: 'Gate Holds / Blocked', value: String(auditCounts.blocked), tone: 'text-amber-400' },
                { label: 'Total Audit Entries', value: String(auditLogs.length), tone: 'text-white' },
              ].map((stat) => (
                <div key={stat.label} className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                  <p className="text-xs text-slate-400">{stat.label}</p>
                  <p className={`mt-2 font-mono text-2xl font-semibold tabular-nums ${stat.tone}`}>{stat.value}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Approvals & Governance Audit Log
                  </h2>
                  <p className="text-xs text-slate-400">
                    Immutable record of who approved or rejected PR writes, merges, release gates, Definition of Done sign-offs, and high-risk actions.
                  </p>
                </div>
                <div className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-[#0B101B] p-1">
                  <button
                    type="button"
                    onClick={() => setAuditFilter('approvals')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      auditFilter === 'approvals' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Approvals & Gates ({approvalAuditLogs.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAuditFilter('all')}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                      auditFilter === 'all' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    All Events ({auditLogs.length})
                  </button>
                </div>
              </div>

              {visibleAuditLogs.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-400">
                  No approval decisions recorded yet. Approve a PR, sign off a Definition of Done item, or resolve a checkpoint to populate this log.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400">
                        <th className="py-2.5 pr-3 font-medium">When</th>
                        <th className="py-2.5 px-3 font-medium">Who (Approved By)</th>
                        <th className="py-2.5 px-3 font-medium">What (Action & Details)</th>
                        <th className="py-2.5 px-3 font-medium">Agent</th>
                        <th className="py-2.5 px-3 font-medium">Risk</th>
                        <th className="py-2.5 pl-3 font-medium text-right">Decision</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {visibleAuditLogs.map((ev) => (
                        <tr key={ev.id} className="hover:bg-slate-800/30 transition-colors">
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-400 whitespace-nowrap">
                            {formatAuditTimestamp(ev.timestamp)}
                          </td>
                          <td className="py-2.5 px-3 text-slate-200 whitespace-nowrap">
                            {ev.approvedBy || (ev.decision === 'blocked' ? 'Vireak Gate' : 'HQ System')}
                          </td>
                          <td className="py-2.5 px-3 max-w-[420px]">
                            <div className="font-mono text-slate-100">{ev.action}</div>
                            <p className="mt-0.5 text-slate-400 break-words">{ev.detail}</p>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-300 whitespace-nowrap">{ev.agentId}</td>
                          <td
                            className={`py-2.5 px-3 font-mono whitespace-nowrap ${
                              ev.riskLevel === 'high'
                                ? 'text-rose-400'
                                : ev.riskLevel === 'medium'
                                  ? 'text-amber-400'
                                  : 'text-slate-400'
                            }`}
                          >
                            {ev.riskLevel}
                          </td>
                          <td
                            className={`py-2.5 pl-3 text-right font-mono font-medium whitespace-nowrap ${
                              ev.decision === 'approved'
                                ? 'text-emerald-400'
                                : ev.decision === 'rejected'
                                  ? 'text-rose-400'
                                  : ev.decision === 'blocked'
                                    ? 'text-amber-400'
                                    : 'text-slate-300'
                            }`}
                          >
                            {ev.decision}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>
        ) : (
          <>
            {/* Primary Metrics Row */}
            <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
              {[
                { label: 'Total Agents', value: String(agents.length), sub: `${activeAgentsCount} active now` },
                { label: 'Active Missions', value: String(pendingCount), sub: `${waitingApprovals.length} awaiting approval` },
                { label: 'Completed Tasks', value: String(completedCount), sub: `${failedCount} failed` },
                { label: 'Managed Projects', value: String(projects.length), sub: 'GitHub & local' },
                {
                  label: 'Token Consumption',
                  value: totalTokens.toLocaleString(),
                  sub: `${totalCalls} calls · $${totalCost.toFixed(4)}`,
                },
                { label: 'Success Rate', value: `${successRate}%`, sub: `${avgDurationSec}s avg run` },
              ].map((kpi) => (
                <div key={kpi.label} className="rounded-xl border border-slate-800 bg-[#111827] p-4">
                  <p className="text-xs text-slate-400">{kpi.label}</p>
                  <p className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">{kpi.value}</p>
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">{kpi.sub}</p>
                </div>
              ))}
            </section>

            {/* Engineering Team Roster */}
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-semibold text-white">Engineering Team Roster</h2>
                <span className="text-xs text-slate-400">Select any specialist to inspect, chat, or switch models</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {agents.map((agent) => {
                  const runtime = agentStates[agent.id];
                  const isWorking = runtime && runtime.status !== 'idle';
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => onInspectAgent(agent.id)}
                      className="text-left rounded-xl border border-slate-800 bg-[#111827] hover:border-slate-600 p-5 transition-colors flex flex-col justify-between gap-4"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: agent.accentHex }} />
                            <h3 className="font-display text-base font-semibold text-white truncate">{agent.name}</h3>
                          </div>
                          <span
                            className={`text-xs font-mono shrink-0 ${
                              isWorking ? 'text-amber-400' : agent.enabled ? 'text-slate-400' : 'text-rose-400'
                            }`}
                          >
                            {agent.enabled ? runtime?.status || 'idle' : 'disabled'}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-400">{agent.roleTitle}</p>
                        <p className="mt-3 text-xs text-slate-300 line-clamp-2">{runtime?.currentAction || 'Ready at workstation'}</p>
                      </div>

                      <div className="pt-3 border-t border-slate-800/80 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                        <span className="truncate">
                          {agent.provider}/{agent.model}
                        </span>
                        <span className="shrink-0 tabular-nums">{agent.allowedTools.length} tools</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Bottom 2-Column Split: Recent Missions + Security Audit & Live Scanner */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Recent Missions Table */}
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 flex flex-col">
                <h2 className="font-display text-base font-semibold text-white">Recent Missions & Stage</h2>
                {runs.length === 0 ? (
                  <p className="mt-6 text-sm text-slate-400">
                    No engineering missions dispatched yet. Use the Office bottom dock or Tasks tab to assign your first task to the AI Manager.
                  </p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 text-slate-400">
                          <th className="py-2 pr-3 font-medium">Mission</th>
                          <th className="py-2 px-2 font-medium">Stage</th>
                          <th className="py-2 px-2 font-medium">DoD</th>
                          <th className="py-2 px-2 font-medium text-right">Tokens</th>
                          <th className="py-2 pl-2 font-medium text-right">Time</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/70">
                        {runs.slice(0, 8).map((run) => {
                          const stageLabel = STAGE_LABEL_BY_ID.get(run.currentStage) ?? run.currentStage ?? 'Req';
                          const dodCount = countDodCompleted(run.dod);
                          return (
                            <tr
                              key={run.id}
                              onClick={() => onOpenTask(run.id)}
                              className="hover:bg-slate-800/40 cursor-pointer transition-colors"
                            >
                              <td className="py-2.5 pr-3 text-slate-200 max-w-[200px] truncate">{run.title}</td>
                              <td className="py-2.5 px-2 font-mono text-amber-300">{stageLabel}</td>
                              <td className="py-2.5 px-2 font-mono tabular-nums text-slate-300">{dodCount}/4</td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-300">
                                {run.tokenUsage.toLocaleString()}
                              </td>
                              <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-slate-400">
                                {run.durationMs > 0 ? `${(run.durationMs / 1000).toFixed(1)}s` : '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Security Scanner & Auditable Execution Log */}
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-5">
                <div>
                  <h2 className="font-display text-base font-semibold text-white">Static Security Quick-Scan</h2>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Inspect code, Dockerfiles, or config snippets for exposed secrets, injection sinks, and root containers.
                  </p>
                  <form onSubmit={handleRunScan} className="mt-3 space-y-2.5">
                    <textarea
                      rows={3}
                      value={scanCode}
                      onChange={(e) => setScanCode(e.target.value)}
                      placeholder="Paste code, SQL query, or Dockerfile lines to scan..."
                      className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs font-mono text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                    />
                    <button
                      type="submit"
                      disabled={scanning || !scanCode.trim()}
                      className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-slate-100 text-xs font-medium transition-colors"
                    >
                      {scanning ? 'Scanning...' : 'Run Security Scan'}
                    </button>
                  </form>
                  {scanResults && (
                    <div className="mt-3 text-xs space-y-2">
                      {scanResults.length === 0 ? (
                        <p className="text-emerald-400">No high-risk secret or injection patterns detected.</p>
                      ) : (
                        scanResults.map((f, idx) => (
                          <div key={idx} className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-2.5">
                            <div className="font-mono text-rose-300">
                              {f.severity.toUpperCase()} · {f.ruleId} · Line {f.line} — {f.title}
                            </div>
                            <p className="mt-1 text-slate-300">{f.recommendation}</p>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>

                <div className="pt-4 border-t border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-white">Recent Approvals & Execution Trail</h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('approvals')}
                      className="text-xs text-amber-400 hover:text-amber-300"
                    >
                      Full Audit Log
                    </button>
                  </div>
                  {auditLogs.length === 0 ? (
                    <p className="mt-2 text-xs text-slate-500">Audit records appear automatically as agents run tools and checkpoints.</p>
                  ) : (
                    <div className="mt-2.5 max-h-44 overflow-y-auto divide-y divide-slate-800/70 text-xs">
                      {auditLogs.slice(0, 12).map((ev) => (
                        <div key={ev.id} className="py-2 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <span className="font-mono text-slate-200">{ev.agentId}</span>
                            <span className="text-slate-500"> · </span>
                            <span className="text-slate-300">{ev.action}</span>
                            {ev.approvedBy && (
                              <span className="text-emerald-400"> · by {ev.approvedBy}</span>
                            )}
                            <p className="text-slate-400 truncate">{ev.detail}</p>
                          </div>
                          <span className="font-mono text-[11px] text-slate-400 shrink-0">{ev.decision}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
};
