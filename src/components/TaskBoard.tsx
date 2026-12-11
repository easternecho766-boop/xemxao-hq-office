import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  ExternalLink,
  GitPullRequest,
  Lock,
  Plus,
  Square,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AgentId,
  AgentProfile,
  BoardColumn,
  BoardTask,
  DefinitionOfDone,
  ProjectRecord,
  TaskPriority,
} from '../shared/types.ts';
import { countDodCompleted, DEFAULT_DOD, isDefinitionOfDoneComplete } from '../shared/types.ts';

interface TaskBoardProps {
  boardTasks: BoardTask[];
  agents: AgentProfile[];
  projects: ProjectRecord[];
  activeProjectId: string;
  onSaveTask: (task: Omit<BoardTask, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onDeleteTask: (taskId: string) => Promise<void>;
  onOpenMission: (missionId: string) => void;
  onBlockedMove?: (reason: string) => void;
}

const DOD_ITEMS: Array<{ key: keyof DefinitionOfDone; label: string }> = [
  { key: 'codeReviewed', label: 'Code reviewed' },
  { key: 'testsPass', label: 'Tests pass' },
  { key: 'docsUpdated', label: 'Docs updated' },
  { key: 'productOwnerApproved', label: 'Product owner approved' },
];

const COLUMNS: Array<{ id: BoardColumn; label: string; dotClass: string }> = [
  { id: 'todo', label: 'To Do', dotClass: 'bg-slate-400' },
  { id: 'in_progress', label: 'In Progress', dotClass: 'bg-sky-400' },
  { id: 'review', label: 'Review', dotClass: 'bg-amber-400' },
  { id: 'done', label: 'Done', dotClass: 'bg-emerald-400' },
];

const COLUMN_ORDER: BoardColumn[] = ['todo', 'in_progress', 'review', 'done'];

export const TaskBoard: React.FC<TaskBoardProps> = ({
  boardTasks,
  agents,
  projects,
  activeProjectId,
  onSaveTask,
  onDeleteTask,
  onOpenMission,
  onBlockedMove,
}) => {
  const [filterAgent, setFilterAgent] = useState<'all' | AgentId>('all');
  const [filterProject, setFilterProject] = useState<'all' | string>('all');
  const [showNewForm, setShowNewForm] = useState(false);
  const [expandedDodIds, setExpandedDodIds] = useState<Record<string, boolean>>({});

  const [newTitle, setNewTitle] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newAgent, setNewAgent] = useState<AgentId>('developer');
  const [newPriority, setNewPriority] = useState<TaskPriority>('high');
  const [saving, setSaving] = useState(false);

  const filteredTasks = useMemo(
    () =>
      boardTasks.filter((t) => {
        if (filterAgent !== 'all' && t.assignedAgent !== filterAgent) return false;
        if (filterProject !== 'all' && t.projectId !== filterProject) return false;
        return true;
      }),
    [boardTasks, filterAgent, filterProject]
  );

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || saving) return;
    setSaving(true);
    try {
      await onSaveTask({
        id: `board_manual_${Date.now().toString(36)}`,
        title: newTitle.trim(),
        description: newDesc.trim(),
        column: 'todo',
        assignedAgent: newAgent,
        priority: newPriority,
        projectId: filterProject !== 'all' ? filterProject : activeProjectId,
        missionId: '',
        subtaskId: '',
        prUrl: '',
        ciStatus: 'none',
        dod: { ...DEFAULT_DOD },
      });
      setNewTitle('');
      setNewDesc('');
      setShowNewForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleMove = async (task: BoardTask, targetColumn: BoardColumn) => {
    if (task.column === targetColumn) return;
    const dod = task.dod ?? DEFAULT_DOD;
    if (targetColumn === 'done' && !isDefinitionOfDoneComplete(dod)) {
      setExpandedDodIds((prev) => ({ ...prev, [task.id]: true }));
      onBlockedMove?.(
        `Cannot close "${task.title}" to Done until all 4 Definition of Done items (Code reviewed, Tests pass, Docs updated, Product owner approved) are checked.`
      );
      return;
    }
    const { createdAtMs: _c, updatedAtMs: _u, ...rest } = task;
    await onSaveTask({ ...rest, dod, column: targetColumn });
  };

  const handleToggleDodItem = async (task: BoardTask, key: keyof DefinitionOfDone) => {
    const currentDod = task.dod ?? { ...DEFAULT_DOD };
    const nextDod: DefinitionOfDone = { ...currentDod, [key]: !currentDod[key] };
    const { createdAtMs: _c, updatedAtMs: _u, ...rest } = task;
    // If an item is unchecked while card is in Done, move it back to Review automatically
    const nextColumn: BoardColumn =
      task.column === 'done' && !isDefinitionOfDoneComplete(nextDod) ? 'review' : task.column;
    await onSaveTask({ ...rest, dod: nextDod, column: nextColumn });
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#111827] px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="h-8 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
          >
            <option value="all">All Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <select
            value={filterAgent}
            onChange={(e) => setFilterAgent(e.target.value as 'all' | AgentId)}
            className="h-8 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
          >
            <option value="all">All Engineers</option>
            {agents.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.shortRole})
              </option>
            ))}
          </select>

          <span className="text-xs text-slate-400">
            {filteredTasks.length} task{filteredTasks.length === 1 ? '' : 's'} · Auto-synced with Vireak & Firestore
          </span>
        </div>

        <button
          type="button"
          onClick={() => setShowNewForm((v) => !v)}
          className="h-8 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Board Task</span>
        </button>
      </div>

      {/* Inline New Card Creator */}
      {showNewForm && (
        <form
          onSubmit={handleCreateTask}
          className="rounded-xl border border-amber-500/40 bg-[#111827] p-4 space-y-3"
        >
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="Task title (e.g. Add webhook signature validation)"
              className="md:col-span-2 h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
            />
            <div className="flex items-center gap-2">
              <select
                value={newAgent}
                onChange={(e) => setNewAgent(e.target.value as AgentId)}
                className="flex-1 h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200"
              >
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <select
                value={newPriority}
                onChange={(e) => setNewPriority(e.target.value as TaskPriority)}
                className="h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </div>
          </div>
          <textarea
            rows={2}
            value={newDesc}
            onChange={(e) => setNewDesc(e.target.value)}
            placeholder="Acceptance criteria or notes..."
            className="w-full rounded-lg border border-slate-700 bg-[#0B101B] px-3 py-2 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-amber-500 resize-none"
          />
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !newTitle.trim()}
              className="px-4 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs"
            >
              {saving ? 'Adding...' : 'Add to To Do'}
            </button>
          </div>
        </form>
      )}

      {/* 4-Column Kanban Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
        {COLUMNS.map((col) => {
          const cards = filteredTasks.filter((t) => t.column === col.id);
          const colIndex = COLUMN_ORDER.indexOf(col.id);
          return (
            <section
              key={col.id}
              className="rounded-xl border border-slate-800 bg-[#0F172A]/80 p-3 space-y-3 min-h-[320px]"
            >
              <div className="flex items-center justify-between px-1 pb-2 border-b border-slate-800">
                <div className="flex items-center gap-2">
                  <span className={`w-2 h-2 rounded-full ${col.dotClass}`} />
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-200">{col.label}</h3>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-400">{cards.length}</span>
              </div>

              {cards.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  {col.id === 'todo'
                    ? 'Vireak creates cards here when planning missions.'
                    : 'No tasks in this column.'}
                </div>
              ) : (
                <div className="space-y-2.5">
                  {cards.map((card) => {
                    const agent = agents.find((a) => a.id === card.assignedAgent);
                    const priorityColor =
                      card.priority === 'critical'
                        ? 'text-rose-400'
                        : card.priority === 'high'
                          ? 'text-amber-400'
                          : card.priority === 'medium'
                            ? 'text-sky-400'
                            : 'text-slate-400';

                    return (
                      <div
                        key={card.id}
                        className="rounded-lg border border-slate-800 bg-[#111827] p-3 space-y-2 hover:border-slate-700 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <h4 className="text-xs font-semibold text-white leading-snug">{card.title}</h4>
                          <span className={`text-[10px] font-mono uppercase shrink-0 ${priorityColor}`}>
                            {card.priority}
                          </span>
                        </div>

                        {card.description && (
                          <p className="text-[11px] text-slate-400 leading-relaxed line-clamp-3">
                            {card.description}
                          </p>
                        )}

                        {/* Assignee & PR / CI Status */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <div className="inline-flex items-center gap-1.5 text-[11px] text-slate-300">
                            <span
                              className="w-2 h-2 rounded-sm shrink-0"
                              style={{ backgroundColor: agent?.accentHex ?? '#94A3B8' }}
                            />
                            <span>{agent?.name ?? card.assignedAgent}</span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {card.prUrl && (
                              <a
                                href={card.prUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[10px] font-mono text-sky-400 hover:underline"
                                title="Open Pull Request on GitHub"
                              >
                                <GitPullRequest className="w-3 h-3" />
                                <span>PR</span>
                              </a>
                            )}
                            {card.ciStatus === 'passed' && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" />
                                <span>CI</span>
                              </span>
                            )}
                            {card.ciStatus === 'failed' && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-mono text-rose-400">
                                <XCircle className="w-3 h-3" />
                                <span>CI</span>
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Definition of Done (DoD) Checklist Gate */}
                        {(() => {
                          const dod = card.dod ?? DEFAULT_DOD;
                          const dodCount = countDodCompleted(dod);
                          const dodReady = isDefinitionOfDoneComplete(dod);
                          const isExpanded = expandedDodIds[card.id] ?? card.column === 'review';
                          return (
                            <div className="pt-2 border-t border-slate-800/70 space-y-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDodIds((prev) => ({ ...prev, [card.id]: !isExpanded }))
                                }
                                className="w-full flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-400 hover:text-slate-200 transition-colors"
                              >
                                <span className="inline-flex items-center gap-1">
                                  {dodReady ? (
                                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                                  ) : (
                                    <Lock className="w-3 h-3 text-amber-400" />
                                  )}
                                  <span>Definition of Done</span>
                                </span>
                                <span className={dodReady ? 'text-emerald-400' : 'text-amber-400'}>
                                  {dodCount}/4
                                </span>
                              </button>

                              {isExpanded && (
                                <div className="space-y-1 pt-0.5">
                                  {DOD_ITEMS.map((item) => {
                                    const checked = Boolean(dod[item.key]);
                                    return (
                                      <button
                                        key={item.key}
                                        type="button"
                                        onClick={() => void handleToggleDodItem(card, item.key)}
                                        className="w-full flex items-center gap-1.5 text-left text-[11px] text-slate-300 hover:text-white transition-colors"
                                      >
                                        {checked ? (
                                          <CheckSquare className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                        ) : (
                                          <Square className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                                        )}
                                        <span className={checked ? 'text-slate-200' : 'text-slate-400'}>
                                          {item.label}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        })()}

                        {/* Card Actions */}
                        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            {colIndex > 0 && (
                              <button
                                type="button"
                                onClick={() => void handleMove(card, COLUMN_ORDER[colIndex - 1])}
                                className="p-1 rounded border border-slate-700/80 bg-[#0B101B] text-slate-400 hover:text-white hover:border-slate-500 transition-colors"
                                title={`Move to ${COLUMNS[colIndex - 1].label}`}
                              >
                                <ArrowLeft className="w-3 h-3" />
                              </button>
                            )}
                            {colIndex < COLUMN_ORDER.length - 1 && (() => {
                              const nextCol = COLUMN_ORDER[colIndex + 1];
                              const blockedByDod = nextCol === 'done' && !isDefinitionOfDoneComplete(card.dod);
                              return (
                                <button
                                  type="button"
                                  onClick={() => void handleMove(card, nextCol)}
                                  className={`p-1 rounded border bg-[#0B101B] transition-colors ${
                                    blockedByDod
                                      ? 'border-amber-500/40 text-amber-400/70 hover:text-amber-300'
                                      : 'border-slate-700/80 text-slate-400 hover:text-white hover:border-slate-500'
                                  }`}
                                  title={
                                    blockedByDod
                                      ? 'Complete all 4 Definition of Done items before moving to Done'
                                      : `Move to ${COLUMNS[colIndex + 1].label}`
                                  }
                                >
                                  {blockedByDod ? <Lock className="w-3 h-3" /> : <ArrowRight className="w-3 h-3" />}
                                </button>
                              );
                            })()}
                            {card.missionId && (
                              <button
                                type="button"
                                onClick={() => onOpenMission(card.missionId)}
                                className="px-1.5 py-0.5 rounded border border-slate-700/80 bg-[#0B101B] text-[10px] text-slate-300 hover:text-amber-400 inline-flex items-center gap-1 transition-colors"
                                title="View linked mission"
                              >
                                <ExternalLink className="w-2.5 h-2.5" />
                                <span>Mission</span>
                              </button>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => void onDeleteTask(card.id)}
                            className="p-1 rounded text-slate-500 hover:text-rose-400 transition-colors"
                            title="Delete board card"
                            aria-label={`Delete ${card.title}`}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
};
