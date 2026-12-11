import { AI_NAME } from '../lib/edition.ts';
import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, BarChart3 } from 'lucide-react';
import type { AgentProfile, OrchestrationRun, UsageLogRecord } from '../shared/types.ts';

interface AnalyticsPanelProps {
  runs: OrchestrationRun[];
  agents: AgentProfile[];
  usageLogs?: UsageLogRecord[];
  onLaunchMission: () => void;
}

type GroupingMode = 'daily' | 'recent';

interface VelocityPoint {
  label: string;
  completed: number;
  failed: number;
  inProgress: number;
  total: number;
  successRate: number;
  avgDurationSec: number;
  tokens: number;
}

function formatDayLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

function formatDayKeyLabel(dayKey: string): string {
  const parts = dayKey.split('-').map(Number);
  if (parts.length === 3 && !parts.some(Number.isNaN)) {
    return new Date(parts[0], parts[1] - 1, parts[2]).toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return dayKey;
}

function formatTimeLabel(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function todayDayKey(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  runs,
  agents,
  usageLogs = [],
  onLaunchMission,
}) => {
  const [grouping, setGrouping] = useState<GroupingMode>('daily');

  const todayKey = useMemo(() => todayDayKey(), []);

  // Gemini API usage aggregation per day
  const dailyUsageSeries = useMemo(() => {
    const buckets = new Map<string, { dayKey: string; calls: number; tokens: number; costUsd: number }>();

    if (usageLogs.length > 0) {
      for (const entry of usageLogs) {
        const key = entry.dayKey || new Date(entry.timestamp).toISOString().slice(0, 10);
        const existing = buckets.get(key) ?? { dayKey: key, calls: 0, tokens: 0, costUsd: 0 };
        existing.calls += Math.max(1, entry.calls || 1);
        existing.tokens += Math.max(0, entry.tokens || 0);
        existing.costUsd += Math.max(0, entry.estimatedCostUsd || 0);
        buckets.set(key, existing);
      }
    } else if (runs.length > 0) {
      // Backfill daily view from historical runs if usageLogs haven't been recorded yet
      for (const run of runs) {
        const d = new Date(run.startedAt);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const existing = buckets.get(key) ?? { dayKey: key, calls: 0, tokens: 0, costUsd: 0 };
        existing.calls += Math.max(1, run.subtasks.length + 2);
        existing.tokens += Math.max(0, run.tokenUsage || 0);
        existing.costUsd += Math.max(0, run.estimatedCostUsd || 0);
        buckets.set(key, existing);
      }
    }

    return Array.from(buckets.values())
      .sort((a, b) => a.dayKey.localeCompare(b.dayKey))
      .map((item) => ({
        dayKey: item.dayKey,
        label: formatDayKeyLabel(item.dayKey),
        calls: item.calls,
        tokens: item.tokens,
        costUsd: Number(item.costUsd.toFixed(6)),
      }));
  }, [usageLogs, runs]);

  // Gemini API usage aggregation per agent (all 10 specialists)
  const perAgentUsage = useMemo(() => {
    const byAgent = new Map<string, { calls: number; tokens: number; costUsd: number }>();

    for (const entry of usageLogs) {
      const existing = byAgent.get(entry.agentId) ?? { calls: 0, tokens: 0, costUsd: 0 };
      existing.calls += Math.max(1, entry.calls || 1);
      existing.tokens += Math.max(0, entry.tokens || 0);
      existing.costUsd += Math.max(0, entry.estimatedCostUsd || 0);
      byAgent.set(entry.agentId, existing);
    }

    return agents.map((agent) => {
      const stats = byAgent.get(agent.id) ?? { calls: 0, tokens: 0, costUsd: 0 };
      return {
        agentId: agent.id,
        name: agent.name,
        shortRole: agent.shortRole,
        model: `${agent.provider}/${agent.model}`,
        accentHex: agent.accentHex,
        calls: stats.calls,
        tokens: stats.tokens,
        costUsd: Number(stats.costUsd.toFixed(6)),
      };
    });
  }, [agents, usageLogs]);

  const usageSummary = useMemo(() => {
    const totalCalls = dailyUsageSeries.reduce((sum, d) => sum + d.calls, 0);
    const totalTokens = dailyUsageSeries.reduce((sum, d) => sum + d.tokens, 0);
    const totalCostUsd = dailyUsageSeries.reduce((sum, d) => sum + d.costUsd, 0);
    const todayBucket = dailyUsageSeries.find((d) => d.dayKey === todayKey);
    const activeAgentsCount = perAgentUsage.filter((a) => a.calls > 0).length;
    return {
      totalCalls,
      totalTokens,
      totalCostUsd,
      todayCalls: todayBucket?.calls ?? 0,
      todayCostUsd: todayBucket?.costUsd ?? 0,
      activeAgentsCount,
    };
  }, [dailyUsageSeries, perAgentUsage, todayKey]);

  const chronologicalRuns = useMemo(
    () => [...runs].sort((a, b) => a.startedAt - b.startedAt),
    [runs]
  );

  const velocitySeries: VelocityPoint[] = useMemo(() => {
    if (chronologicalRuns.length === 0) return [];

    if (grouping === 'recent') {
      let cumulativeCompleted = 0;
      let cumulativeTerminal = 0;
      return chronologicalRuns.slice(-16).map((run, idx) => {
        const isCompleted = run.status === 'completed';
        const isFailed = run.status === 'failed' || run.status === 'cancelled';
        const isActive = !isCompleted && !isFailed;
        if (isCompleted) cumulativeCompleted += 1;
        if (isCompleted || isFailed) cumulativeTerminal += 1;

        return {
          label: `#${idx + 1} · ${formatTimeLabel(run.startedAt)}`,
          completed: isCompleted ? 1 : 0,
          failed: isFailed ? 1 : 0,
          inProgress: isActive ? 1 : 0,
          total: 1,
          successRate: cumulativeTerminal > 0 ? Math.round((cumulativeCompleted / cumulativeTerminal) * 100) : 100,
          avgDurationSec: Number(((run.durationMs || 0) / 1000).toFixed(1)),
          tokens: run.tokenUsage || 0,
        };
      });
    }

    const buckets = new Map<
      string,
      {
        ts: number;
        completed: number;
        failed: number;
        inProgress: number;
        durationSum: number;
        completedWithDur: number;
        tokens: number;
      }
    >();
    for (const run of chronologicalRuns) {
      const d = new Date(run.startedAt);
      const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const existing = buckets.get(dayKey) ?? {
        ts: run.startedAt,
        completed: 0,
        failed: 0,
        inProgress: 0,
        durationSum: 0,
        completedWithDur: 0,
        tokens: 0,
      };
      if (run.status === 'completed') {
        existing.completed += 1;
        if (run.durationMs > 0) {
          existing.durationSum += run.durationMs;
          existing.completedWithDur += 1;
        }
      } else if (run.status === 'failed' || run.status === 'cancelled') {
        existing.failed += 1;
      } else {
        existing.inProgress += 1;
      }
      existing.tokens += run.tokenUsage || 0;
      buckets.set(dayKey, existing);
    }

    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([, b]) => {
        const terminal = b.completed + b.failed;
        return {
          label: formatDayLabel(b.ts),
          completed: b.completed,
          failed: b.failed,
          inProgress: b.inProgress,
          total: b.completed + b.failed + b.inProgress,
          successRate: terminal > 0 ? Math.round((b.completed / terminal) * 100) : 100,
          avgDurationSec: b.completedWithDur > 0 ? Number((b.durationSum / b.completedWithDur / 1000).toFixed(1)) : 0,
          tokens: b.tokens,
        };
      });
  }, [chronologicalRuns, grouping]);

  const agentWorkload = useMemo(() => {
    return agents.map((agent) => {
      const assignedRuns = runs.filter((r) => r.assignedAgents.includes(agent.id));
      const succeeded = assignedRuns.filter((r) => r.status === 'completed').length;
      const terminal = assignedRuns.filter((r) => r.status === 'completed' || r.status === 'failed').length;
      return {
        name: agent.shortRole,
        fullName: agent.name,
        missions: assignedRuns.length,
        successRate: terminal > 0 ? Math.round((succeeded / terminal) * 100) : 0,
      };
    });
  }, [agents, runs]);

  const summary = useMemo(() => {
    const completed = runs.filter((r) => r.status === 'completed');
    const failed = runs.filter((r) => r.status === 'failed' || r.status === 'cancelled');
    const terminalCount = completed.length + failed.length;
    const overallSuccess = terminalCount > 0 ? Math.round((completed.length / terminalCount) * 100) : 0;
    const avgSec =
      completed.length > 0
        ? (completed.reduce((acc, r) => acc + (r.durationMs || 0), 0) / completed.length / 1000).toFixed(1)
        : '0.0';
    const avgTokens =
      runs.length > 0 ? Math.round(runs.reduce((acc, r) => acc + (r.tokenUsage || 0), 0) / runs.length) : 0;
    return {
      totalRuns: runs.length,
      completedCount: completed.length,
      failedCount: failed.length,
      overallSuccess,
      avgSec,
      avgTokens,
    };
  }, [runs]);

  if (runs.length === 0 && usageLogs.length === 0) {
    return (
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-10 text-center space-y-4">
        <div className="w-11 h-11 rounded-lg border border-slate-800 bg-[#0B101B] flex items-center justify-center mx-auto text-amber-400">
          <BarChart3 className="w-5 h-5" />
        </div>
        <div className="space-y-1.5 max-w-md mx-auto">
          <h2 className="font-display text-lg font-semibold text-white">No API Usage or Run History Yet</h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            {AI_NAME} calls, estimated cost per agent and per day, and engineering velocity charts update automatically as you dispatch missions or chat with any specialist.
          </p>
        </div>
        <button
          type="button"
          onClick={onLaunchMission}
          className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
        >
          <span>Launch First Mission</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Usage KPI Strip (Flat single-elevation cards, tabular-nums) */}
      <section className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {[
          {
            label: `Total ${AI_NAME} Calls`,
            value: usageSummary.totalCalls.toLocaleString(),
            sub: `${usageSummary.todayCalls} today`,
          },
          {
            label: 'Estimated Cost (Total)',
            value: `$${usageSummary.totalCostUsd.toFixed(4)}`,
            sub: `$${usageSummary.todayCostUsd.toFixed(4)} today`,
          },
          {
            label: 'Total Tokens',
            value: usageSummary.totalTokens.toLocaleString(),
            sub: `${dailyUsageSeries.length} active day${dailyUsageSeries.length === 1 ? '' : 's'}`,
          },
          {
            label: 'Specialists Used',
            value: `${usageSummary.activeAgentsCount} / ${agents.length}`,
            sub: 'Logged API calls',
          },
          {
            label: 'Mission Success Rate',
            value: runs.length > 0 ? `${summary.overallSuccess}%` : '—',
            sub: runs.length > 0 ? `${summary.avgSec}s avg · ${summary.totalRuns} runs` : 'Direct chats only',
          },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-slate-800 bg-[#111827] p-4">
            <p className="text-xs text-slate-400">{kpi.label}</p>
            <p className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">{kpi.value}</p>
            <p className="mt-1 text-xs text-slate-500 tabular-nums">{kpi.sub}</p>
          </div>
        ))}
      </section>

      {/* Section 1: Gemini API Calls & Estimated Cost Per Day */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              {AI_NAME} Calls & Estimated Cost per Day
            </h2>
            <p className="text-xs text-slate-400">
              Daily model invocations across missions and direct specialist chats paired with estimated spend (USD).
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {dailyUsageSeries.length} day{dailyUsageSeries.length === 1 ? '' : 's'} recorded
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={dailyUsageSeries} margin={{ top: 10, right: 16, left: -8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="calls"
                  allowDecimals={false}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="cost"
                  orientation="right"
                  stroke="#64748B"
                  tickFormatter={(v) => `$${Number(v).toFixed(3)}`}
                  tick={{ fill: '#F59E0B', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B101B',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                    color: '#F8FAFC',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                <Bar
                  yAxisId="calls"
                  dataKey="calls"
                  name="API Calls"
                  fill="#38BDF8"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={36}
                />
                <Line
                  yAxisId="cost"
                  type="monotone"
                  dataKey="costUsd"
                  name="Est. Cost ($)"
                  stroke="#F59E0B"
                  strokeWidth={2.5}
                  dot={{ r: 4, fill: '#F59E0B', strokeWidth: 0 }}
                  activeDot={{ r: 6 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Daily Tabular Ledger */}
          <div className="overflow-x-auto border-t lg:border-t-0 lg:border-l border-slate-800 pt-4 lg:pt-0 lg:pl-5">
            <h3 className="text-xs font-medium text-slate-400 mb-3">Daily Breakdown</h3>
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-2 font-medium">Day</th>
                  <th className="py-2 px-2 font-medium text-right">Calls</th>
                  <th className="py-2 px-2 font-medium text-right">Tokens</th>
                  <th className="py-2 pl-2 font-medium text-right">Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {[...dailyUsageSeries].reverse().slice(0, 10).map((row) => (
                  <tr key={row.dayKey}>
                    <td className="py-2 pr-2 font-mono text-slate-200">{row.dayKey}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-300">{row.calls}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-300">
                      {row.tokens.toLocaleString()}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-amber-300">
                      ${row.costUsd.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 2: Gemini API Calls & Estimated Cost Per Agent */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              {AI_NAME} Calls & Estimated Cost per Agent
            </h2>
            <p className="text-xs text-slate-400">
              Individual call volume, token footprint, and estimated spend across all ten AI specialists.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {usageLogs.length} logged call event{usageLogs.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={perAgentUsage} layout="vertical" margin={{ top: 4, right: 20, left: 16, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" horizontal={false} />
                <XAxis
                  type="number"
                  allowDecimals={false}
                  stroke="#64748B"
                  tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="shortRole"
                  width={120}
                  stroke="#64748B"
                  tick={{ fill: '#CBD5E1', fontSize: 11 }}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0B101B',
                    borderColor: '#334155',
                    borderRadius: '8px',
                    fontSize: '12px',
                    fontFamily: 'JetBrains Mono, monospace',
                    color: '#F8FAFC',
                  }}
                />
                <Bar dataKey="calls" name="API Calls" fill="#F59E0B" radius={[0, 4, 4, 0]} maxBarSize={20} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-3 font-medium">Agent</th>
                  <th className="py-2 px-2 font-medium">Model</th>
                  <th className="py-2 px-2 font-medium text-right">Calls</th>
                  <th className="py-2 px-2 font-medium text-right">Tokens</th>
                  <th className="py-2 pl-2 font-medium text-right">Est. Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {perAgentUsage.map((row) => (
                  <tr key={row.agentId}>
                    <td className="py-2 pr-3 text-slate-200 whitespace-nowrap">
                      <span className="inline-flex items-center gap-2">
                        <span className="w-2 h-2 rounded-sm shrink-0" style={{ backgroundColor: row.accentHex }} />
                        <span className="font-medium text-white">{row.name}</span>
                        <span className="text-slate-500">· {row.shortRole}</span>
                      </span>
                    </td>
                    <td className="py-2 px-2 font-mono text-[11px] text-slate-400 max-w-[140px] truncate">
                      {row.model}
                    </td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-sky-300">{row.calls}</td>
                    <td className="py-2 px-2 text-right font-mono tabular-nums text-slate-300">
                      {row.tokens.toLocaleString()}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono tabular-nums text-amber-300">
                      ${row.costUsd.toFixed(4)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Section 3: Mission Velocity & Throughput (shown whenever runs exist) */}
      {runs.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 pt-2">
            <div className="flex flex-wrap items-center gap-6 text-xs font-mono tabular-nums text-slate-400">
              <span>
                Total Runs: <strong className="text-slate-100">{summary.totalRuns}</strong>
              </span>
              <span>
                Success Rate: <strong className="text-emerald-400">{summary.overallSuccess}%</strong>
              </span>
              <span>
                Avg Completion: <strong className="text-slate-100">{summary.avgSec}s</strong>
              </span>
              <span>
                Avg Tokens / Run: <strong className="text-slate-100">{summary.avgTokens.toLocaleString()}</strong>
              </span>
            </div>

            <div className="flex items-center gap-1 p-1 rounded-lg border border-slate-800 bg-[#0B101B]">
              <button
                type="button"
                onClick={() => setGrouping('daily')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  grouping === 'daily' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                By Day
              </button>
              <button
                type="button"
                onClick={() => setGrouping('recent')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                  grouping === 'recent' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                By Run
              </button>
            </div>
          </div>

          <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Engineering Run Velocity & Success Rate
                </h2>
                <p className="text-xs text-slate-400">
                  {grouping === 'daily'
                    ? 'Daily mission throughput (completed vs failed/cancelled) paired with daily success percentage.'
                    : 'Sequential run outcomes paired with cumulative engineering success rate.'}
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {velocitySeries.length} interval{velocitySeries.length === 1 ? '' : 's'}
              </span>
            </div>

            <div className="h-[300px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={velocitySeries} margin={{ top: 10, right: 16, left: -8, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="left"
                    allowDecimals={false}
                    stroke="#64748B"
                    tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    domain={[0, 100]}
                    unit="%"
                    stroke="#64748B"
                    tick={{ fill: '#F59E0B', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B101B',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontFamily: 'JetBrains Mono, monospace',
                      color: '#F8FAFC',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                  <Bar
                    yAxisId="left"
                    dataKey="completed"
                    name="Completed"
                    stackId="runs"
                    fill="#10B981"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="inProgress"
                    name="In Progress"
                    stackId="runs"
                    fill="#38BDF8"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={36}
                  />
                  <Bar
                    yAxisId="left"
                    dataKey="failed"
                    name="Failed / Cancelled"
                    stackId="runs"
                    fill="#F43F5E"
                    radius={[3, 3, 0, 0]}
                    maxBarSize={36}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="successRate"
                    name="Success Rate (%)"
                    stroke="#F59E0B"
                    strokeWidth={2.5}
                    dot={{ r: 4, fill: '#F59E0B', strokeWidth: 0 }}
                    activeDot={{ r: 6 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">Token Throughput & Cycle Time</h3>
                <p className="text-xs text-slate-400">Token consumption alongside average completion duration (seconds).</p>
              </div>

              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={velocitySeries} margin={{ top: 8, right: 14, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="tokenFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#38BDF8" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="#38BDF8" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" vertical={false} />
                    <XAxis
                      dataKey="label"
                      stroke="#64748B"
                      tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="tokens"
                      stroke="#64748B"
                      tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                      tickLine={false}
                    />
                    <YAxis
                      yAxisId="duration"
                      orientation="right"
                      unit="s"
                      stroke="#64748B"
                      tick={{ fill: '#A78BFA', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B101B',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, monospace',
                        color: '#F8FAFC',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '8px' }} />
                    <Area
                      yAxisId="tokens"
                      type="monotone"
                      dataKey="tokens"
                      name="Tokens"
                      stroke="#38BDF8"
                      strokeWidth={2}
                      fill="url(#tokenFill)"
                      dot={{ r: 3, fill: '#38BDF8' }}
                    />
                    <Line
                      yAxisId="duration"
                      type="monotone"
                      dataKey="avgDurationSec"
                      name="Avg Duration (s)"
                      stroke="#A78BFA"
                      strokeWidth={2}
                      dot={{ r: 3, fill: '#A78BFA' }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </section>

            <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
              <div>
                <h3 className="font-display text-base font-semibold text-white">Specialist Agent Dispatch Volume</h3>
                <p className="text-xs text-slate-400">Number of orchestrated missions each AI specialist has participated in.</p>
              </div>

              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={agentWorkload} layout="vertical" margin={{ top: 4, right: 20, left: 16, bottom: 4 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" horizontal={false} />
                    <XAxis
                      type="number"
                      allowDecimals={false}
                      stroke="#64748B"
                      tick={{ fill: '#94A3B8', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
                      tickLine={false}
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={120}
                      stroke="#64748B"
                      tick={{ fill: '#CBD5E1', fontSize: 11 }}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#0B101B',
                        borderColor: '#334155',
                        borderRadius: '8px',
                        fontSize: '12px',
                        fontFamily: 'JetBrains Mono, monospace',
                        color: '#F8FAFC',
                      }}
                    />
                    <Bar dataKey="missions" name="Assigned Missions" fill="#2DD4BF" radius={[0, 4, 4, 0]} maxBarSize={20} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
};
