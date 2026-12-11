import React, { useEffect, useState } from 'react';
import { BookOpenCheck, Check, FolderGit2, Plus, RefreshCw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type { GitHubInspectionResult, ProjectRecord, SecurityFinding } from '../shared/types.ts';

interface ProjectsWorkspaceProps {
  projects: ProjectRecord[];
  activeProjectId: string;
  onSelectProject: (id: string) => void;
  onSaveProject: (project: Omit<ProjectRecord, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
}

export const ProjectsWorkspace: React.FC<ProjectsWorkspaceProps> = ({
  projects,
  activeProjectId,
  onSelectProject,
  onSaveProject,
  onDeleteProject,
}) => {
  const [name, setName] = useState('');
  const [sourceType, setSourceType] = useState<'github' | 'local'>('github');
  const [repoFullName, setRepoFullName] = useState('');
  const [defaultBranch, setDefaultBranch] = useState('main');
  const [stack, setStack] = useState('Laravel, Flutter, PostgreSQL');
  const [description, setDescription] = useState('');
  const [architectureNotes, setArchitectureNotes] = useState('');
  const [codingStandards, setCodingStandards] = useState('');
  const [projectRules, setProjectRules] = useState('');
  const [keyDecisions, setKeyDecisions] = useState('');
  const [saving, setSaving] = useState(false);

  const [inspection, setInspection] = useState<GitHubInspectionResult | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const [inspectError, setInspectError] = useState('');
  const [filePreview, setFilePreview] = useState<{ path: string; content: string; findings: SecurityFinding[] } | null>(null);

  const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;

  // Editable Project Brief state for the selected project
  const [briefStack, setBriefStack] = useState('');
  const [briefRules, setBriefRules] = useState('');
  const [briefDecisions, setBriefDecisions] = useState('');
  const [briefArch, setBriefArch] = useState('');
  const [briefStandards, setBriefStandards] = useState('');
  const [savingBrief, setSavingBrief] = useState(false);
  const [briefSaved, setBriefSaved] = useState(false);

  useEffect(() => {
    if (!activeProject) return;
    setBriefStack(activeProject.stack || '');
    setBriefRules(activeProject.projectRules || '');
    setBriefDecisions(activeProject.keyDecisions || '');
    setBriefArch(activeProject.architectureNotes || '');
    setBriefStandards(activeProject.codingStandards || '');
    setBriefSaved(false);
  }, [activeProject?.id, activeProject?.updatedAtMs]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || saving) return;
    setSaving(true);
    try {
      await onSaveProject({
        id: `proj_${Date.now().toString(36)}`,
        name: name.trim(),
        sourceType,
        repoFullName: repoFullName.trim(),
        defaultBranch: defaultBranch.trim() || 'main',
        stack: stack.trim(),
        description: description.trim(),
        architectureNotes: architectureNotes.trim(),
        codingStandards: codingStandards.trim(),
        projectRules: projectRules.trim(),
        keyDecisions: keyDecisions.trim(),
      });
      setName('');
      setRepoFullName('');
      setDescription('');
      setArchitectureNotes('');
      setCodingStandards('');
      setProjectRules('');
      setKeyDecisions('');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveBrief = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProject || savingBrief) return;
    setSavingBrief(true);
    setBriefSaved(false);
    try {
      await onSaveProject({
        id: activeProject.id,
        name: activeProject.name,
        sourceType: activeProject.sourceType,
        repoFullName: activeProject.repoFullName,
        defaultBranch: activeProject.defaultBranch,
        stack: briefStack.trim(),
        description: activeProject.description,
        architectureNotes: briefArch.trim(),
        codingStandards: briefStandards.trim(),
        projectRules: briefRules.trim(),
        keyDecisions: briefDecisions.trim(),
      });
      setBriefSaved(true);
    } finally {
      setSavingBrief(false);
    }
  };

  const handleInspectGitHub = async (repo: string) => {
    if (!repo.trim()) return;
    setInspecting(true);
    setInspectError('');
    setFilePreview(null);
    try {
      const resp = await fetch('/api/github/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoFullName: repo }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Repository inspection failed.');
      }
      setInspection(data as GitHubInspectionResult);
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'Could not inspect repository.');
      setInspection(null);
    } finally {
      setInspecting(false);
    }
  };

  const handleInspectFile = async (repo: string, filePath: string) => {
    try {
      const resp = await fetch('/api/github/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoFullName: repo, filePath }),
      });
      const data = (await resp.json()) as {
        filePath?: string;
        content?: string;
        securityFindings?: SecurityFinding[];
        error?: string;
      };
      if (!resp.ok) throw new Error(data.error || 'Could not load file');
      setFilePreview({
        path: data.filePath || filePath,
        content: data.content || '',
        findings: data.securityFindings || [],
      });
    } catch (err) {
      setInspectError(err instanceof Error ? err.message : 'File read failed');
    }
  };

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-[1320px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Register Project Form */}
        <div className="lg:col-span-5 space-y-6">
          <form onSubmit={handleCreate} className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
            <h1 className="font-display text-lg font-semibold text-white">Connect Repository or Project</h1>
            <p className="text-xs text-slate-400">
              Attach a public or token-authorized GitHub repository (owner/repo) or register an approved local workspace so agents inherit your exact stack and standards.
            </p>

            <div className="grid grid-cols-2 gap-2">
              {(['github', 'local'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setSourceType(t)}
                  className={`py-2 rounded-lg border text-xs font-medium transition-colors ${
                    sourceType === t
                      ? 'bg-slate-800 border-amber-500/60 text-white'
                      : 'bg-[#0B101B] border-slate-800 text-slate-400'
                  }`}
                >
                  {t === 'github' ? 'GitHub Repository' : 'Approved Local Project'}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">Project Name</label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Commerce Mobile & API Platform"
                  className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              {sourceType === 'github' && (
                <div className="grid grid-cols-3 gap-2">
                  <div className="col-span-2">
                    <label className="block text-xs text-slate-400 mb-1">GitHub Repo (owner/repo)</label>
                    <input
                      type="text"
                      value={repoFullName}
                      onChange={(e) => setRepoFullName(e.target.value)}
                      placeholder="owner/repository"
                      className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Branch</label>
                    <input
                      type="text"
                      value={defaultBranch}
                      onChange={(e) => setDefaultBranch(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-400 mb-1">Technology Stack</label>
                <input
                  type="text"
                  value={stack}
                  onChange={(e) => setStack(e.target.value)}
                  placeholder="Laravel 11, Flutter 3, PostgreSQL, Docker"
                  className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Project Rules & Constraints</label>
                <textarea
                  rows={2}
                  value={projectRules}
                  onChange={(e) => setProjectRules(e.target.value)}
                  placeholder="e.g. Never push directly to main; all API endpoints require Zod validation; WCAG 2.1 AA required..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Key Decisions (ADR)</label>
                <textarea
                  rows={2}
                  value={keyDecisions}
                  onChange={(e) => setKeyDecisions(e.target.value)}
                  placeholder="e.g. Chose PostgreSQL over MongoDB for ACID order transactions; JWT rotated every 15m..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Architecture Documentation</label>
                <textarea
                  rows={2}
                  value={architectureNotes}
                  onChange={(e) => setArchitectureNotes(e.target.value)}
                  placeholder="Key services, auth boundaries, queue workers, and API conventions..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">Coding Standards</label>
                <textarea
                  rows={2}
                  value={codingStandards}
                  onChange={(e) => setCodingStandards(e.target.value)}
                  placeholder="PSR-12, strict TypeScript, repository pattern, mandatory PHPUnit & Playwright coverage..."
                  className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="w-full h-9 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'Saving Project...' : 'Register Project'}</span>
            </button>
          </form>

          {/* Registered Projects List */}
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
            <h2 className="font-display text-sm font-semibold text-white">Managed Projects</h2>
            {projects.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No projects registered yet. Register a GitHub repo or local project above so agents retain context across missions.
              </p>
            ) : (
              projects.map((proj) => (
                <div
                  key={proj.id}
                  onClick={() => onSelectProject(proj.id)}
                  className={`rounded-lg border p-3 cursor-pointer transition-colors ${
                    activeProject?.id === proj.id
                      ? 'bg-slate-800/80 border-amber-500/50'
                      : 'bg-[#0B101B] border-slate-800 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-white truncate">{proj.name}</p>
                      <p className="text-xs font-mono text-slate-400 truncate">
                        {proj.sourceType === 'github' ? proj.repoFullName || 'GitHub' : 'Local Workspace'} · {proj.defaultBranch}
                      </p>
                      {proj.stack && <p className="mt-1 text-xs text-slate-500 truncate">{proj.stack}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void onDeleteProject(proj.id);
                      }}
                      className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors"
                      aria-label="Delete project"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Active Project Details & Live GitHub Inspector */}
        <div className="lg:col-span-7 space-y-6">
          {!activeProject ? (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-10 text-center">
              <FolderGit2 className="w-8 h-8 text-slate-500 mx-auto" />
              <h2 className="mt-3 font-display text-lg font-semibold text-white">Repository & Architecture Inspector</h2>
              <p className="mt-1.5 text-sm text-slate-400 max-w-md mx-auto">
                Select or register a project to browse live GitHub branches, commits, pull requests, and run automated security scans on repository files.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-white">{activeProject.name}</h2>
                    <p className="text-xs text-slate-400 font-mono">
                      {activeProject.sourceType.toUpperCase()} · {activeProject.repoFullName || 'Approved Workspace'} · Branch:{' '}
                      {activeProject.defaultBranch}
                    </p>
                  </div>
                  {activeProject.sourceType === 'github' && activeProject.repoFullName && (
                    <button
                      type="button"
                      onClick={() => handleInspectGitHub(activeProject.repoFullName)}
                      disabled={inspecting}
                      className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${inspecting ? 'animate-spin' : ''}`} />
                      <span>{inspecting ? 'Syncing GitHub...' : 'Inspect Live Repository'}</span>
                    </button>
                  )}
                </div>

                {inspectError && (
                  <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 p-3 text-xs text-rose-300">
                    {inspectError}
                  </div>
                )}

                {/* Editable Project Brief — Automatically read by every agent before working */}
                <form onSubmit={handleSaveBrief} className="pt-4 border-t border-slate-800 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <BookOpenCheck className="w-4 h-4 text-amber-400 shrink-0" />
                      <div>
                        <h3 className="text-sm font-semibold text-white">Project Brief</h3>
                        <p className="text-[11px] text-slate-400">
                          Injected automatically into every mission and agent chat before any specialist starts work.
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {briefSaved && (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                          <Check className="w-3.5 h-3.5" />
                          Saved
                        </span>
                      )}
                      <button
                        type="submit"
                        disabled={savingBrief}
                        className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                      >
                        <Save className="w-3.5 h-3.5" />
                        <span>{savingBrief ? 'Saving...' : 'Save Brief'}</span>
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-400 mb-1">Stack</label>
                    <input
                      type="text"
                      value={briefStack}
                      onChange={(e) => {
                        setBriefStack(e.target.value);
                        setBriefSaved(false);
                      }}
                      placeholder="React 19, TypeScript, Laravel 11, PostgreSQL, Docker"
                      className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-xs text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Rules & Non-Negotiables</label>
                      <textarea
                        rows={4}
                        value={briefRules}
                        onChange={(e) => {
                          setBriefRules(e.target.value);
                          setBriefSaved(false);
                        }}
                        placeholder="Security policies, branch rules, test coverage minimums, banned libraries..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Decisions (Architecture & Product)</label>
                      <textarea
                        rows={4}
                        value={briefDecisions}
                        onChange={(e) => {
                          setBriefDecisions(e.target.value);
                          setBriefSaved(false);
                        }}
                        placeholder="Approved design decisions, database choices, API conventions, trade-offs..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Architecture Notes</label>
                      <textarea
                        rows={3}
                        value={briefArch}
                        onChange={(e) => {
                          setBriefArch(e.target.value);
                          setBriefSaved(false);
                        }}
                        placeholder="Core services, auth boundaries, queues..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-400 mb-1">Coding Standards</label>
                      <textarea
                        rows={3}
                        value={briefStandards}
                        onChange={(e) => {
                          setBriefStandards(e.target.value);
                          setBriefSaved(false);
                        }}
                        placeholder="Lint rules, formatting, naming conventions..."
                        className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-2.5 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-amber-500"
                      />
                    </div>
                  </div>
                </form>
              </div>

              {inspection && (
                <div className="space-y-5">
                  {/* Commits & Pull Requests */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
                      <h3 className="font-display text-sm font-semibold text-white">Recent Commits</h3>
                      <div className="divide-y divide-slate-800/70 text-xs">
                        {inspection.commits.map((c) => (
                          <div key={c.sha} className="py-2">
                            <p className="text-slate-200 truncate">{c.message}</p>
                            <p className="text-slate-500 font-mono mt-0.5">
                              {c.sha} · {c.author}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2.5">
                      <h3 className="font-display text-sm font-semibold text-white">Pull Requests</h3>
                      {inspection.pulls.length === 0 ? (
                        <p className="text-xs text-slate-500">No pull requests found.</p>
                      ) : (
                        <div className="divide-y divide-slate-800/70 text-xs">
                          {inspection.pulls.map((pr) => (
                            <div key={pr.number} className="py-2">
                              <p className="text-slate-200 truncate">
                                #{pr.number} {pr.title}
                              </p>
                              <p className="text-slate-500 font-mono mt-0.5">
                                {pr.state} · {pr.author}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Repository File Tree */}
                  <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-semibold text-white">
                        Repository Files ({inspection.tree.filter((t) => t.type === 'blob').length})
                      </h3>
                      <span className="text-xs text-slate-500">Click any file to view & run security scan</span>
                    </div>
                    <div className="max-h-56 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs font-mono">
                      {inspection.tree
                        .filter((t) => t.type === 'blob')
                        .slice(0, 80)
                        .map((item) => (
                          <button
                            key={item.path}
                            type="button"
                            onClick={() => handleInspectFile(inspection.repo.fullName, item.path)}
                            className="text-left px-2 py-1 rounded hover:bg-slate-800 text-slate-300 truncate transition-colors"
                          >
                            {item.path}
                          </button>
                        ))}
                    </div>
                  </div>

                  {/* File Preview & Security Scan */}
                  {filePreview && (
                    <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs text-amber-400 truncate">{filePreview.path}</span>
                        <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-300 shrink-0">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                          {filePreview.findings.length} security finding(s)
                        </span>
                      </div>
                      {filePreview.findings.length > 0 && (
                        <div className="space-y-1.5">
                          {filePreview.findings.map((f, idx) => (
                            <div key={idx} className="rounded-lg border border-rose-500/30 bg-rose-950/20 p-2 text-xs text-rose-200">
                              [{f.severity.toUpperCase()} {f.ruleId}] Line {f.line}: {f.title} — {f.recommendation}
                            </div>
                          ))}
                        </div>
                      )}
                      <pre className="max-h-72 overflow-auto rounded-lg border border-slate-800 bg-[#0B101B] p-3 text-xs font-mono text-slate-200">
                        {filePreview.content}
                      </pre>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
