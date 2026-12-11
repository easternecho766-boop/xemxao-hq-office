import React, { useEffect, useState } from 'react';
import { Bot, Database, GitPullRequest, Mic } from 'lucide-react';

type StorageKind = 'claude-db' | 'browser' | 'checking';

/** Shown in the Command Center tab that holds the MCP setup in the server edition. */
export const ClaudeEditionPanel: React.FC = () => {
  const [storage, setStorage] = useState<StorageKind>('checking');

  useEffect(() => {
    let live = true;
    import('../claude/store.ts')
      .then((m) => m.getStorageKind())
      .then((k) => live && setStorage(k))
      .catch(() => live && setStorage('browser'));
    return () => {
      live = false;
    };
  }, []);

  const cards = [
    {
      icon: Bot,
      title: 'Agents think with Claude',
      body: 'All ten specialists run on your own Claude plan. There is no API key and no server to keep running. Each call counts toward your plan’s usage limits.',
    },
    {
      icon: Database,
      title: 'Everything is remembered',
      body:
        storage === 'browser'
          ? 'Saved in this browser only, because the page’s database was not available in this view. Open the HQ from claude.ai to save to its database.'
          : 'Projects, missions, chats, the task board and memory are saved in this page’s own database. After every finished mission each agent saves a note of what it did, so it can recall that work later.',
    },
    {
      icon: Mic,
      title: 'Voice through Claude',
      body: 'The mic uses Claude dictation (the first time, Claude asks you to allow it). Click the mic, speak in Khmer or English, then click it again to send. Replies can be read aloud in a Claude voice.',
    },
    {
      icon: GitPullRequest,
      title: 'GitHub goes through a Claude chat',
      body: 'A page inside Claude cannot reach GitHub, so the HQ cannot read repos, open pull requests or check Actions by itself. Copy the mission report or files into a Claude chat and ask Claude to push them for you.',
    },
  ];

  return (
    <section className="space-y-5">
      <div className="rounded-xl border border-slate-800 bg-[#111827] p-5">
        <h2 className="font-display text-lg font-semibold text-white">Running inside Claude</h2>
        <p className="mt-1 text-sm text-slate-400 max-w-2xl">
          This edition of Xemxao Engineer HQ is hosted by Claude. The 3D office, missions, board and memory work as before, with Claude in
          place of Gemini.
        </p>
        <p className="mt-3 text-xs font-mono text-slate-400">
          Storage:{' '}
          <span className={storage === 'browser' ? 'text-amber-300' : 'text-emerald-300'}>
            {storage === 'checking' ? 'checking…' : storage === 'claude-db' ? 'Claude page database' : 'this browser only'}
          </span>
        </p>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {cards.map(({ icon: Icon, title, body }) => (
          <article key={title} className="rounded-xl border border-slate-800 bg-[#111827] p-5">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 grid place-items-center">
                <Icon className="w-4 h-4" />
              </span>
              <h3 className="font-display text-sm font-semibold text-white">{title}</h3>
            </div>
            <p className="mt-3 text-sm text-slate-400 leading-relaxed">{body}</p>
          </article>
        ))}
      </div>
    </section>
  );
};
