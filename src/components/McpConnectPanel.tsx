import React, { useEffect, useState } from 'react';
import { Check, Copy, Lock, Plug, ShieldCheck, Terminal } from 'lucide-react';
import type { ServerCapabilities } from '../shared/types.ts';

interface McpToolInfo {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, { type?: string; description?: string; enum?: string[] }>;
    required?: string[];
  };
}

interface McpInfoPayload {
  endpointUrl: string;
  apiKeyConfigured: boolean;
  protocolVersions: string[];
  authHeaders: string[];
  tools: McpToolInfo[];
}

interface McpConnectPanelProps {
  capabilities: ServerCapabilities;
}

export const McpConnectPanel: React.FC<McpConnectPanelProps> = ({ capabilities }) => {
  const [info, setInfo] = useState<McpInfoPayload | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadInfo = async () => {
      try {
        const resp = await fetch('/api/mcp/info');
        if (!resp.ok) return;
        const data = (await resp.json()) as McpInfoPayload;
        if (active) setInfo(data);
      } catch {
        // Fallback to capabilities props
      }
    };
    void loadInfo();
    return () => {
      active = false;
    };
  }, []);

  const endpointUrl =
    info?.endpointUrl ||
    capabilities.mcpServerUrl ||
    (typeof window !== 'undefined' ? `${window.location.origin}/mcp` : '/mcp');

  const isArmed = info?.apiKeyConfigured ?? capabilities.mcpApiKeyConfigured;
  const tools = info?.tools ?? [];

  const claudeCodeCmd = `claude mcp add --transport http xemxao-hq "${endpointUrl}" --header "Authorization: Bearer <YOUR_MCP_API_KEY>"`;

  const claudeDesktopJson = JSON.stringify(
    {
      mcpServers: {
        'xemxao-engineer-hq': {
          command: 'npx',
          args: [
            '-y',
            'mcp-remote',
            endpointUrl,
            '--header',
            'Authorization: Bearer <YOUR_MCP_API_KEY>',
          ],
        },
      },
    },
    null,
    2
  );

  const curlSmokeCmd = `curl -X POST "${endpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer <YOUR_MCP_API_KEY>" \\
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'`;

  const handleCopy = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Status & Endpoint Summary */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Plug className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="font-display text-base font-semibold text-white">
                Claude MCP Server Endpoint
              </h2>
            </div>
            <p className="text-xs text-slate-400 max-w-2xl">
              Connect Claude Code or Claude Desktop directly to Xemxao Engineer HQ over Streamable HTTP (JSON-RPC 2.0) to send missions, chat with any of the 10 specialists, and read results without copy-paste.
            </p>
          </div>
          <div className="text-xs font-mono shrink-0">
            {isArmed ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-400">
                <ShieldCheck className="w-4 h-4" />
                <span>MCP_API_KEY Active · Protected</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-400">
                <Lock className="w-4 h-4" />
                <span>Locked — Set MCP_API_KEY in Secrets</span>
              </span>
            )}
          </div>
        </div>

        {/* Auto-filled MCP_SERVER_URL */}
        <div className="rounded-lg border border-slate-800 bg-[#0B101B] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-slate-500 font-medium">
              MCP_SERVER_URL (Streamable HTTP)
            </p>
            <p className="mt-1 font-mono text-xs text-slate-100 break-all">{endpointUrl}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopy('url', endpointUrl)}
            className="px-3 py-1.5 rounded-md border border-slate-700 hover:border-slate-500 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 shrink-0 transition-colors"
          >
            {copiedId === 'url' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === 'url' ? 'Copied' : 'Copy URL'}</span>
          </button>
        </div>

        {/* Security & Approval Guardrails */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="rounded-lg border border-slate-800/80 bg-[#0B101B] p-3">
            <p className="font-medium text-slate-200">API Key Protection</p>
            <p className="mt-1 text-slate-400">
              Requests require <code className="font-mono text-slate-300">Authorization: Bearer &lt;MCP_API_KEY&gt;</code> or <code className="font-mono text-slate-300">X-API-Key</code>. Fail-closed until configured.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-[#0B101B] p-3">
            <p className="font-medium text-slate-200">Human Approval Gates Intact</p>
            <p className="mt-1 text-slate-400">
              Claude can dispatch missions and read results, but cannot open/merge GitHub PRs, delete data, or bypass Vireak&apos;s owner approval gates.
            </p>
          </div>
          <div className="rounded-lg border border-slate-800/80 bg-[#0B101B] p-3">
            <p className="font-medium text-slate-200">Audited & Metered</p>
            <p className="mt-1 text-slate-400">
              Every MCP mission and specialist chat is logged in Approvals Audit and tracked per agent and per day in Usage &amp; Analytics.
            </p>
          </div>
        </div>
      </section>

      {/* Connection Snippets */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="w-4 h-4 text-sky-400" />
              <h3 className="font-display text-sm font-semibold text-white">Claude Code (CLI)</h3>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy('cli', claudeCodeCmd)}
              className="px-2.5 py-1 rounded-md border border-slate-700 hover:border-slate-500 text-xs text-slate-200 inline-flex items-center gap-1.5"
            >
              {copiedId === 'cli' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'cli' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Run once in your terminal (replace <code className="font-mono text-slate-300">&lt;YOUR_MCP_API_KEY&gt;</code> with the secret you set in Settings &gt; Secrets):
          </p>
          <pre className="rounded-lg border border-slate-800 bg-[#0B101B] p-3 text-[11px] font-mono text-slate-200 overflow-x-auto whitespace-pre-wrap break-all">
            {claudeCodeCmd}
          </pre>

          <div className="pt-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-300">Quick curl test</span>
            <button
              type="button"
              onClick={() => void handleCopy('curl', curlSmokeCmd)}
              className="px-2.5 py-1 rounded-md border border-slate-700 hover:border-slate-500 text-xs text-slate-200 inline-flex items-center gap-1.5"
            >
              {copiedId === 'curl' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'curl' ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="rounded-lg border border-slate-800 bg-[#0B101B] p-3 text-[11px] font-mono text-slate-300 overflow-x-auto whitespace-pre-wrap break-all">
            {curlSmokeCmd}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-white">
              Claude Desktop (claude_desktop_config.json)
            </h3>
            <button
              type="button"
              onClick={() => void handleCopy('desktop', claudeDesktopJson)}
              className="px-2.5 py-1 rounded-md border border-slate-700 hover:border-slate-500 text-xs text-slate-200 inline-flex items-center gap-1.5"
            >
              {copiedId === 'desktop' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedId === 'desktop' ? 'Copied' : 'Copy JSON'}</span>
            </button>
          </div>
          <p className="text-xs text-slate-400">
            Add to your Claude Desktop configuration and restart Claude Desktop to enable all 6 HQ tools:
          </p>
          <pre className="rounded-lg border border-slate-800 bg-[#0B101B] p-3 text-[11px] font-mono text-slate-200 overflow-x-auto">
            {claudeDesktopJson}
          </pre>
        </div>
      </section>

      {/* Exposed MCP Tools Catalog */}
      <section className="rounded-xl border border-slate-800 bg-[#111827] p-5 space-y-4">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Exposed MCP Tools ({tools.length})</h3>
            <p className="text-xs text-slate-400">
              Tools advertised via <code className="font-mono text-slate-300">tools/list</code> and callable via <code className="font-mono text-slate-300">tools/call</code>.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500">
            Protocol: {(info?.protocolVersions ?? ['2025-03-26']).join(' · ')}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-800 text-slate-400">
                <th className="py-2.5 pr-4 font-medium">Tool Name</th>
                <th className="py-2.5 px-3 font-medium">Description</th>
                <th className="py-2.5 pl-3 font-medium">Parameters</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {tools.map((tool) => {
                const requiredSet = new Set(tool.inputSchema.required ?? []);
                const propNames = Object.keys(tool.inputSchema.properties ?? {});
                return (
                  <tr key={tool.name}>
                    <td className="py-3 pr-4 font-mono text-amber-300 whitespace-nowrap align-top">{tool.name}</td>
                    <td className="py-3 px-3 text-slate-300 align-top max-w-[460px]">{tool.description}</td>
                    <td className="py-3 pl-3 font-mono text-[11px] text-slate-400 align-top">
                      {propNames.length === 0
                        ? 'none'
                        : propNames.map((p) => (requiredSet.has(p) ? `${p}*` : p)).join(', ')}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
