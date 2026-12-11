import { IS_CLAUDE_EDITION } from '../lib/edition.ts';
import React, { useEffect, useState } from 'react';
import { Mic, MicOff, Save, Send, Square, Volume2, X } from 'lucide-react';
import type {
  AgentProfile,
  AgentRuntimeState,
  ConversationMessage,
  ModelProvider,
  ProjectRecord,
  ServerCapabilities,
  SupportedLanguage,
  UploadedAttachment,
} from '../shared/types.ts';
import { MODEL_CATALOG } from '../shared/types.ts';
import { AttachmentChipsBar, FileAttachmentPicker } from './FileAttachmentPicker.tsx';

interface AgentInspectorDrawerProps {
  agent: AgentProfile | null;
  runtime: AgentRuntimeState | null;
  activeProject?: ProjectRecord | null;
  messages: ConversationMessage[];
  language: SupportedLanguage;
  capabilities: ServerCapabilities;
  isRecording?: boolean;
  onToggleVoice?: (agentId: AgentProfile['id']) => void;
  onClose: () => void;
  onSaveConfig: (updated: AgentProfile) => Promise<void>;
  onSendMessage: (
    agentId: AgentProfile['id'],
    message: string,
    options?: { attachments?: UploadedAttachment[] }
  ) => Promise<void>;
  onBannerError?: (msg: string) => void;
  onStopAgent: (agentId: AgentProfile['id']) => void;
  onSpeakText: (text: string, voiceName: string, language?: SupportedLanguage) => void;
}

export const AgentInspectorDrawer: React.FC<AgentInspectorDrawerProps> = ({
  agent,
  runtime,
  activeProject = null,
  messages,
  language,
  capabilities,
  isRecording = false,
  onToggleVoice,
  onClose,
  onSaveConfig,
  onSendMessage,
  onBannerError,
  onStopAgent,
  onSpeakText,
}) => {
  const [tab, setTab] = useState<'chat' | 'config'>('chat');
  const [input, setInput] = useState('');
  const [chatAttachments, setChatAttachments] = useState<UploadedAttachment[]>([]);
  const [sending, setSending] = useState(false);

  const [provider, setProvider] = useState<ModelProvider>('gemini');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [systemPrompt, setSystemPrompt] = useState('');
  const [enabled, setEnabled] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!agent) return;
    setProvider(agent.provider);
    setModel(agent.model);
    setSystemPrompt(agent.systemPrompt);
    setEnabled(agent.enabled);
    setSavedNotice(false);
    setChatAttachments([]);
  }, [agent]);

  if (!agent || !runtime) return null;

  const agentHistory = messages.filter((m) => m.agentId === agent.id);

  const handleChatSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    const filesToSend = chatAttachments;
    setSending(true);
    setInput('');
    setChatAttachments([]);
    try {
      await onSendMessage(agent.id, trimmed, { attachments: filesToSend });
    } finally {
      setSending(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSaveConfig({
        ...agent,
        provider,
        model,
        systemPrompt,
        enabled,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      aria-label={`${agent.name} Inspector`}
      className="fixed top-14 right-0 bottom-0 w-full max-w-[430px] z-30 border-l border-slate-800 bg-[#0E1525] flex flex-col shadow-2xl"
    >
      {/* Header */}
      <div className="px-5 py-4 border-b border-slate-800 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ backgroundColor: agent.accentHex }} />
            <h2 className="font-display text-lg font-semibold text-white truncate">{agent.name}</h2>
          </div>
          <p className="mt-0.5 text-xs text-slate-400">
            {agent.roleTitle} · <span className="font-mono text-slate-300">{runtime.status}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          aria-label="Close inspector"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Live Work State Strip */}
      <div className="px-5 py-3 border-b border-slate-800 bg-[#0B101B]">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="text-slate-400 truncate pr-2">{runtime.currentAction}</span>
          <div className="flex items-center gap-2 shrink-0">
            <span className="font-mono tabular-nums text-slate-300">{runtime.progress}%</span>
            {(sending ||
              ['thinking', 'planning', 'coding', 'researching', 'testing', 'reviewing', 'waiting_approval'].includes(
                runtime.status
              )) && (
              <button
                type="button"
                onClick={() => {
                  onStopAgent(agent.id);
                  setSending(false);
                }}
                className="px-2 py-0.5 rounded border border-rose-500/60 bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors"
                title={`Stop ${agent.name}`}
              >
                <Square className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
                <span>{language === 'km' ? 'បញ្ឈប់' : 'Stop'}</span>
              </button>
            )}
          </div>
        </div>
        <div className="mt-2 h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full transition-all duration-300"
            style={{ width: `${Math.max(4, runtime.progress)}%`, backgroundColor: agent.accentHex }}
          />
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="px-5 pt-3 pb-2 border-b border-slate-800 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setTab('chat')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
            tab === 'chat' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Conversation & Profile
        </button>
        <button
          type="button"
          onClick={() => setTab('config')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
            tab === 'config' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          Model & Instructions
        </button>
      </div>

      {tab === 'chat' ? (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* Responsibilities & Permissions summary */}
          <div className="px-5 py-3 border-b border-slate-800/70 space-y-2">
            <div className="text-xs text-slate-400">
              <span className="text-slate-300 font-medium">Model:</span>{' '}
              <span className="font-mono">{agent.provider}/{agent.model}</span>
            </div>
            <div className="text-xs text-slate-400">
              <span className="text-slate-300 font-medium">Active Project:</span>{' '}
              <span className="font-mono text-slate-200">
                {activeProject
                  ? activeProject.repoFullName || activeProject.name
                  : 'None selected'}
              </span>
            </div>
            <div className="text-xs text-slate-400">
              <span className="text-slate-300 font-medium">Allowed Tools:</span>{' '}
              <span className="font-mono text-slate-300">{agent.allowedTools
                  .filter((t) => !IS_CLAUDE_EDITION || !['github_read', 'github_actions_read', 'github_pr_write', 'workspace_inspect'].includes(t))
                  .join(' · ')}</span>
            </div>
          </div>

          {/* Conversation History */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {agentHistory.length === 0 ? (
              <div className="py-6 space-y-3">
                <p className="text-sm text-slate-300 font-medium">Core Responsibilities</p>
                <ul className="space-y-1.5 text-xs text-slate-400 leading-relaxed">
                  {agent.responsibilities.map((item, idx) => (
                    <li key={idx}>· {item}</li>
                  ))}
                </ul>
                <p className="pt-2 text-xs text-slate-500">
                  Send a direct question below to consult {agent.name} with full active project context and live executable tools.
                </p>
              </div>
            ) : (
              agentHistory.map((msg) => (
                <div key={msg.id} className={msg.sender === 'user' ? 'text-right' : 'text-left'}>
                  <div className="inline-flex items-center gap-2 text-[11px] text-slate-500 mb-1">
                    <span>
                      {msg.sender === 'user' ? 'You' : msg.sender === 'system' ? 'Tool / System Error' : agent.name}
                    </span>
                    <span>·</span>
                    <span className="font-mono tabular-nums">
                      {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {msg.sender !== 'user' && msg.sender !== 'system' && (
                      <button
                        type="button"
                        onClick={() => onSpeakText(msg.content, agent.voiceName, msg.language)}
                        className="text-slate-400 hover:text-amber-400 transition-colors"
                        title="Read response aloud"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <div
                    className={`rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                      msg.sender === 'user'
                        ? 'bg-amber-500/15 border border-amber-500/30 text-slate-100 text-left'
                        : msg.sender === 'system'
                          ? 'bg-rose-950/50 border border-rose-500/40 text-rose-200 font-mono text-xs'
                          : 'bg-[#131C2E] border border-slate-800 text-slate-200'
                    }`}
                  >
                    {msg.content}
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Direct Message Composer */}
          <form onSubmit={handleChatSubmit} className="p-4 border-t border-slate-800 bg-[#0B101B] space-y-2">
            {chatAttachments.length > 0 && (
              <AttachmentChipsBar
                attachments={chatAttachments}
                onRemove={(id) => setChatAttachments((prev) => prev.filter((a) => a.id !== id))}
              />
            )}
            <div className="flex items-center gap-2">
              {onToggleVoice && (
                <button
                  type="button"
                  onClick={() => onToggleVoice(agent.id)}
                  className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                    isRecording
                      ? 'bg-rose-600 border-rose-500 text-white'
                      : 'bg-[#111827] border-slate-700 text-slate-300 hover:text-white hover:border-slate-500'
                  }`}
                  title={isRecording ? 'Stop recording' : `Speak to ${agent.name} (replies in Khmer)`}
                  aria-label={isRecording ? 'Stop voice recording' : `Speak to ${agent.name}`}
                >
                  {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
              )}
              <FileAttachmentPicker
                compact
                attachments={chatAttachments}
                onChange={setChatAttachments}
                onError={onBannerError}
                disabled={sending}
              />
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  isRecording
                    ? 'កំពុងស្តាប់... ចុចម្តងទៀតដើម្បីផ្ញើ'
                    : language === 'km'
                      ? `សួរ ${agent.name} ផ្ទាល់ជាភាសាខ្មែរ...`
                      : `Message ${agent.name} directly...`
                }
                className="flex-1 min-w-0 h-9 rounded-lg border border-slate-700 bg-[#111827] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />
              {sending ? (
                <button
                  type="button"
                  onClick={() => {
                    onStopAgent(agent.id);
                    setSending(false);
                  }}
                  className="h-9 px-3.5 rounded-lg border border-rose-500/60 bg-rose-600/20 hover:bg-rose-600/35 text-rose-200 font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Square className="w-3 h-3 fill-rose-400 text-rose-400" />
                  <span>{language === 'km' ? 'បញ្ឈប់' : 'Stop'}</span>
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={!input.trim()}
                  className="h-9 px-3.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send</span>
                </button>
              )}
            </div>
          </form>
        </div>
      ) : (
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex items-center justify-between py-2 border-b border-slate-800">
            <div>
              <p className="text-sm font-medium text-slate-200">Agent Enabled</p>
              <p className="text-xs text-slate-400">Allow the CTO Manager to dispatch tasks to this specialist</p>
            </div>
            <button
              type="button"
              onClick={() => setEnabled((v) => !v)}
              disabled={agent.id === 'manager'}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                enabled
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              }`}
            >
              {enabled ? 'Enabled' : 'Disabled'}
            </button>
          </div>

          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-300">Model Provider</label>
            <div className={`grid gap-2 ${IS_CLAUDE_EDITION ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {((IS_CLAUDE_EDITION ? ['claude'] : ['gemini', 'claude']) as ModelProvider[]).map((prov) => (
                <button
                  key={prov}
                  type="button"
                  onClick={() => {
                    setProvider(prov);
                    setModel(MODEL_CATALOG[prov][0].id);
                  }}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                    provider === prov
                      ? 'bg-slate-800 border-amber-500/60 text-white'
                      : 'bg-[#0B101B] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <div>{prov === 'gemini' ? 'Google Gemini' : 'Anthropic Claude'}</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {prov === 'gemini'
                      ? capabilities.geminiConfigured
                        ? 'Ready'
                        : 'Server key needed'
                      : IS_CLAUDE_EDITION
                        ? 'Runs on your Claude plan · no API key'
                        : capabilities.claudeConfigured
                        ? 'Ready'
                        : 'Set ANTHROPIC_API_KEY'}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="agent-model-select" className="block text-xs font-medium text-slate-300">
              Selected Model
            </label>
            <select
              id="agent-model-select"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="w-full h-9 rounded-lg border border-slate-700 bg-[#0B101B] px-3 text-sm text-slate-100 focus:outline-none focus:border-amber-500"
            >
              {MODEL_CATALOG[provider].map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="agent-prompt-input" className="block text-xs font-medium text-slate-300">
              System Instructions
            </label>
            <textarea
              id="agent-prompt-input"
              rows={7}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              className="w-full rounded-lg border border-slate-700 bg-[#0B101B] p-3 text-xs leading-relaxed text-slate-200 focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="text-xs text-emerald-400">{savedNotice ? 'Configuration saved' : ''}</span>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 transition-colors"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : 'Save Configuration'}</span>
            </button>
          </div>
        </form>
      )}
    </aside>
  );
};
