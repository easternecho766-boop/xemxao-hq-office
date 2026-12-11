import { IS_CLAUDE_EDITION } from '../lib/edition.ts';
import React, { useState } from 'react';
import { Check, Plus, Search, Trash2 } from 'lucide-react';
import { DEFAULT_AGENTS, type AgentId, type MemoryRecord, type ProjectRecord } from '../shared/types.ts';

interface MemoryWorkspaceProps {
  memories: MemoryRecord[];
  projects: ProjectRecord[];
  onSaveMemory: (memory: Omit<MemoryRecord, 'createdAtMs' | 'updatedAtMs'>) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

const CATEGORIES: MemoryRecord['category'][] = [
  'architecture',
  'standards',
  'api_docs',
  'schema',
  'decision',
  'solution',
  'instruction',
];

export const MemoryWorkspace: React.FC<MemoryWorkspaceProps> = ({
  memories,
  projects,
  onSaveMemory,
  onDeleteMemory,
}) => {
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<MemoryRecord['scope']>('project');
  const [projectId, setProjectId] = useState('');
  const [agentId, setAgentId] = useState<AgentId>('developer');
  const [category, setCategory] = useState<MemoryRecord['category']>('architecture');
  const [content, setContent] = useState('');
  const [saving, setSaving] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<MemoryRecord[] | null>(null);
  const [scopeFilter, setScopeFilter] = useState<'all' | MemoryRecord['scope']>('all');

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !content.trim() || saving) return;
    setSaving(true);
    try {
      let embedding: number[] | undefined;
      try {
        const embResp = await fetch('/api/memory/embed', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: `${title.trim()}\n${content.trim()}` }),
        });
        if (embResp.ok) {
          const data = (await embResp.json()) as { embedding?: number[] };
          embedding = data.embedding;
        }
      } catch {
        embedding = undefined;
      }

      await onSaveMemory({
        id: `mem_${Date.now().toString(36)}`,
        scope,
        projectId: scope === 'project' ? projectId : '',
        agentId: scope === 'agent' ? agentId : '',
        category,
        title: title.trim(),
        content: content.trim(),
        validated: true,
        embedding,
      });

      setTitle('');
      setContent('');
      setSearchResults(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSemanticSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    setSearching(true);
    try {
      const resp = await fetch('/api/memory/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchQuery.trim(), memories }),
      });
      const data = (await resp.json()) as { results?: MemoryRecord[] };
      setSearchResults(data.results ?? []);
    } finally {
      setSearching(false);
    }
  };

  const displayedMemories = (searchResults ?? memories).filter((m) =>
    scopeFilter === 'all' ? true : m.scope === scopeFilter
  );

  return (
    <div className="h-full overflow-y-auto px-6 py-6">
      <div className="max-w-[1320px] mx-auto grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Add Verified Knowledge Record */}
        <form onSubmit={handleAddMemory} className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4 self-start">
          <div>
            <h1 className="font-display text-lg font-semibold text-white">Store Shared Memory</h1>
            <p className="mt-1 text-xs text-slate-400">
              {IS_CLAUDE_EDITION ? 'Records are indexed in this page so all ten agents retrieve architecture, schemas, and decisions automatically. Each agent also saves a note here after every finished mission.' : 'Records are indexed with Gemini vector embeddings so all ten agents retrieve architecture, schemas, and decisions automatically.'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-400 mb-1">Scope</label>
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value as MemoryRecord['scope'])}
                className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="project">Project Memory</option>
                <option value="global">Global HQ Standard</option>
                <option value="agent">Agent-Specific</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as MemoryRecord['category'])}
                className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {scope === 'project' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Linked Project</label>
              <select
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="">All Projects</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {scope === 'agent' && (
            <div>
              <label className="block text-xs text-slate-400 mb-1">Target Agent</label>
              <select
                value={agentId}
                onChange={(e) => setAgentId(e.target.value as AgentId)}
                className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-2.5 text-xs text-slate-200 focus:outline-none focus:border-amber-500"
              >
                {DEFAULT_AGENTS.map((ag) => (
                  <option key={ag.id} value={ag.id}>
                    {ag.name} ({ag.shortRole})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-400 mb-1">Title</label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. PostgreSQL Notifications Table Schema"
              className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-1">Knowledge Content</label>
            <textarea
              rows={6}
              required
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Document API endpoints, database schema conventions, approved architectural solutions, or agent rules..."
              className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-3 text-xs leading-relaxed text-slate-100 focus:outline-none focus:border-amber-500"
            />
          </div>

          <button
            type="submit"
            disabled={saving || !title.trim() || !content.trim()}
            className="w-full h-9 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{saving ? 'Indexing Embedding...' : 'Save & Index Knowledge'}</span>
          </button>
        </form>

        {/* Right: Semantic Search & Knowledge Feed */}
        <div className="lg:col-span-8 space-y-5">
          <div className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-3">
            <form onSubmit={handleSemanticSearch} className="flex items-center gap-2">
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchResults(null);
                  }}
                  placeholder="Semantic search across project architecture, schemas, and past decisions..."
                  className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] pl-9 pr-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
                />
              </div>
              <button
                type="submit"
                disabled={searching}
                className="h-9 px-4 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white whitespace-nowrap shrink-0 transition-colors"
              >
                {searching ? 'Searching...' : 'Semantic Search'}
              </button>
            </form>

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {(['all', 'project', 'global', 'agent'] as const).map((sc) => (
                  <button
                    key={sc}
                    type="button"
                    onClick={() => setScopeFilter(sc)}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      scopeFilter === sc ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {sc === 'all' ? 'All Scopes' : sc.charAt(0).toUpperCase() + sc.slice(1)}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                {displayedMemories.length} record{displayedMemories.length === 1 ? '' : 's'}
              </span>
            </div>
          </div>

          {displayedMemories.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-[#111827] p-8 text-center">
              <p className="text-sm text-slate-300 font-medium">Knowledge base is ready</p>
              <p className="mt-1 text-xs text-slate-500">
                Add your first project architecture note, schema, or coding standard on the left so agents recall it automatically.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {displayedMemories.map((mem) => (
                <article key={mem.id} className="rounded-xl border border-slate-800 bg-[#111827] p-4 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-base font-semibold text-white">{mem.title}</h2>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-400 font-mono">
                        <span>{mem.scope}</span>
                        <span>·</span>
                        <span>{mem.category}</span>
                        {mem.embedding && mem.embedding.length > 0 && (
                          <>
                            <span>·</span>
                            <span className="text-teal-400">vector indexed</span>
                          </>
                        )}
                        {typeof mem.score === 'number' && (
                          <>
                            <span>·</span>
                            <span className="text-amber-400 tabular-nums">
                              match {(mem.score * 100).toFixed(0)}%
                            </span>
                          </>
                        )}
                        {mem.validated && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 text-emerald-400">
                              <Check className="w-3 h-3" /> verified
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteMemory(mem.id)}
                      className="p-1.5 text-slate-500 hover:text-rose-400 transition-colors"
                      aria-label="Delete memory record"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">{mem.content}</p>
                </article>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
