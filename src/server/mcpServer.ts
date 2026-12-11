import crypto from 'crypto';
import type { Request, Response } from 'express';
import express from 'express';
import type {
  AgentId,
  AgentProfile,
  MemoryRecord,
  OrchestrationRun,
  ProjectRecord,
  SupportedLanguage,
  TaskPriority,
  UploadedAttachment,
} from '../shared/types.ts';
import { countDodCompleted, DEFAULT_AGENTS } from '../shared/types.ts';
import type { MultiAgentOrchestrator } from './orchestrator.ts';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export interface DirectAgentChatInput {
  agentId: AgentId;
  message: string;
  language?: SupportedLanguage;
  history?: Array<{ sender: string; content: string }>;
  project?: ProjectRecord | null;
  memories?: MemoryRecord[];
  attachments?: UploadedAttachment[];
  override?: Partial<AgentProfile>;
}

export interface DirectAgentChatOutput {
  agentId: AgentId;
  language: SupportedLanguage;
  reply: string;
  tokenUsage: number;
  estimatedCostUsd: number;
  latencyMs: number;
  stopped?: boolean;
  sources?: Array<{ uri: string; title: string }>;
  toolCalls?: Array<{ name: string; ok: boolean; error?: string }>;
}

export const MCP_PROTOCOL_VERSIONS = ['2025-03-26', '2024-11-05'] as const;

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'list_agents',
    description:
      'List all 10 Xemxao Engineer HQ AI specialists (id, name, role, model, and current live status) so Claude knows which specialist to delegate to or chat with.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'start_mission',
    description:
      'Send a multi-agent engineering mission to Vireak Sok (AI CTO & Manager) via the HQ orchestration engine. Vireak plans the work, creates Kanban board tasks, and dispatches the required specialists. High-risk actions, GitHub PR writes, and merges remain gated for owner approval in HQ.',
    inputSchema: {
      type: 'object',
      properties: {
        prompt: {
          type: 'string',
          description: 'Clear engineering task, feature request, bug report, or architecture question (1-4000 chars).',
        },
        priority: {
          type: 'string',
          enum: ['low', 'medium', 'high', 'critical'],
          description: 'Task priority level (default: high).',
        },
        language: {
          type: 'string',
          enum: ['en', 'km'],
          description: 'Response language: "en" for English or "km" for Khmer (auto-detected if Khmer text is provided).',
        },
        projectName: {
          type: 'string',
          description: 'Optional project name for context.',
        },
        repoFullName: {
          type: 'string',
          description: 'Optional GitHub repository in owner/repo format for read inspection or PR proposal context.',
        },
        stack: {
          type: 'string',
          description: 'Optional technology stack brief (e.g. "React, TypeScript, Express, Firestore").',
        },
        projectRules: {
          type: 'string',
          description: 'Optional non-negotiable project rules every agent must obey.',
        },
      },
      required: ['prompt'],
    },
  },
  {
    name: 'get_mission',
    description:
      'Read the live status, current delivery stage, Definition of Done checklist, specialist outputs, final report, PR proposal status, and GitHub Actions CI summary for a mission by ID.',
    inputSchema: {
      type: 'object',
      properties: {
        missionId: {
          type: 'string',
          description: 'The mission ID returned by start_mission or list_missions.',
        },
      },
      required: ['missionId'],
    },
  },
  {
    name: 'list_missions',
    description:
      'List recent engineering missions in Xemxao Engineer HQ with their status, current stage, Definition of Done progress, token usage, and estimated cost.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Maximum number of recent missions to return (1-25, default 10).',
        },
      },
    },
  },
  {
    name: 'chat_agent',
    description:
      'Chat directly with one of the 10 Xemxao Engineer HQ specialists (manager, pm, designer, frontend, developer, qa, security, devops, researcher, writer) and get their immediate reply.',
    inputSchema: {
      type: 'object',
      properties: {
        agentId: {
          type: 'string',
          enum: ['manager', 'pm', 'designer', 'frontend', 'developer', 'qa', 'security', 'devops', 'researcher', 'writer'],
          description: 'Target specialist agent ID.',
        },
        message: {
          type: 'string',
          description: 'Message or question for the specialist (1-4000 chars).',
        },
        language: {
          type: 'string',
          enum: ['en', 'km'],
          description: 'Response language ("en" or "km").',
        },
        projectName: {
          type: 'string',
          description: 'Optional project name for brief context.',
        },
        stack: {
          type: 'string',
          description: 'Optional technology stack brief.',
        },
        projectRules: {
          type: 'string',
          description: 'Optional project rules.',
        },
      },
      required: ['agentId', 'message'],
    },
  },
  {
    name: 'list_board_tasks',
    description:
      'Read tasks from the Xemxao Engineer HQ Kanban board (todo, in_progress, review, done), including assigned agent, priority, PR URL, CI status, and Definition of Done checklist.',
    inputSchema: {
      type: 'object',
      properties: {
        column: {
          type: 'string',
          enum: ['all', 'todo', 'in_progress', 'review', 'done'],
          description: 'Optional column filter (default: all).',
        },
        missionId: {
          type: 'string',
          description: 'Optional mission ID to filter board cards.',
        },
      },
    },
  },
];

export function isMcpApiKeyConfigured(): boolean {
  const key = process.env.MCP_API_KEY?.trim() || '';
  return key.length >= 12 && key !== 'MY_MCP_API_KEY';
}

export function resolveMcpServerUrl(): string {
  const explicit = process.env.MCP_SERVER_URL?.trim();
  if (explicit && /^https?:\/\//i.test(explicit)) {
    return explicit;
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && /^https?:\/\//i.test(appUrl) && appUrl !== 'MY_APP_URL') {
    return `${appUrl.replace(/\/+$/, '')}/mcp`;
  }
  return '';
}

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const digestA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function extractCallerApiKey(req: Request): string {
  const authHeader = req.header('authorization') || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  const apiKeyHeader = req.header('x-api-key') || '';
  return apiKeyHeader.trim();
}

export function verifyMcpApiKey(req: Request): { ok: true } | { ok: false; status: number; error: string } {
  const expectedKey = process.env.MCP_API_KEY?.trim() || '';
  if (!expectedKey || expectedKey === 'MY_MCP_API_KEY' || expectedKey.length < 12) {
    return {
      ok: false,
      status: 503,
      error:
        'MCP server is locked until MCP_API_KEY (at least 12 characters) is configured in Settings > Secrets.',
    };
  }
  const provided = extractCallerApiKey(req);
  if (!provided) {
    return {
      ok: false,
      status: 401,
      error: 'Missing MCP API key. Provide Authorization: Bearer <MCP_API_KEY> or X-API-Key header.',
    };
  }
  if (!timingSafeSecretEqual(provided, expectedKey)) {
    return {
      ok: false,
      status: 401,
      error: 'Invalid MCP API key.',
    };
  }
  return { ok: true };
}

function summarizeRunForMcp(run: OrchestrationRun) {
  return {
    id: run.id,
    title: run.title,
    status: run.status,
    currentStage: run.currentStage,
    priority: run.priority,
    language: run.language,
    dod: run.dod,
    dodCompletedCount: countDodCompleted(run.dod),
    assignedAgents: run.assignedAgents,
    planSummary: run.planSummary,
    pendingApproval: run.pendingApproval,
    prProposal: run.prProposal
      ? {
          repoFullName: run.prProposal.repoFullName,
          branchName: run.prProposal.branchName,
          title: run.prProposal.title,
          status: run.prProposal.status,
          prNumber: run.prProposal.prNumber ?? null,
          prUrl: run.prProposal.prUrl ?? null,
          filesCount: run.prProposal.files.length,
        }
      : null,
    ciSummary: run.ciSummary
      ? {
          overallStatus: run.ciSummary.overallStatus,
          workflowName: run.ciSummary.workflowName,
          runUrl: run.ciSummary.runUrl ?? null,
        }
      : null,
    subtasks: run.subtasks.map((s) => ({
      id: s.id,
      title: s.title,
      assignedAgent: s.assignedAgent,
      status: s.status,
      output: s.output,
    })),
    finalReport: run.finalReport,
    tokenUsage: run.tokenUsage,
    estimatedCostUsd: run.estimatedCostUsd,
    durationMs: run.durationMs,
    startedAt: run.startedAt,
    completedAt: run.completedAt,
    error: run.error ?? null,
  };
}

function buildOptionalProjectBrief(args: Record<string, unknown>): ProjectRecord | null {
  const projectName = typeof args.projectName === 'string' ? args.projectName.trim().slice(0, 120) : '';
  const rawRepo = typeof args.repoFullName === 'string' ? args.repoFullName.trim().slice(0, 200) : '';
  const repoFullName = /^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(rawRepo) ? rawRepo : '';
  const stack = typeof args.stack === 'string' ? args.stack.trim().slice(0, 200) : '';
  const projectRules = typeof args.projectRules === 'string' ? args.projectRules.trim().slice(0, 4000) : '';
  if (!projectName && !repoFullName && !stack && !projectRules) {
    return null;
  }
  const now = Date.now();
  return {
    id: `mcp_proj_${now.toString(36)}`,
    name: projectName || repoFullName || 'Claude MCP Project',
    sourceType: repoFullName ? 'github' : 'local',
    repoFullName,
    defaultBranch: 'main',
    stack,
    description: 'Context provided via Claude MCP connection.',
    architectureNotes: '',
    codingStandards: '',
    projectRules,
    keyDecisions: '',
    createdAtMs: now,
    updatedAtMs: now,
  };
}

interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

function sendRpcError(res: Response, id: string | number | null, code: number, message: string, httpStatus = 200) {
  return res.status(httpStatus).json({
    jsonrpc: '2.0',
    id: id ?? null,
    error: { code, message },
  });
}

function sendRpcResult(res: Response, id: string | number | null, result: unknown) {
  return res.status(200).json({
    jsonrpc: '2.0',
    id: id ?? null,
    result,
  });
}

export function createMcpRouter(
  orchestrator: MultiAgentOrchestrator,
  executeDirectChat: (input: DirectAgentChatInput) => Promise<DirectAgentChatOutput>
) {
  const router = express.Router();

  // Streamable HTTP spec: GET /mcp returns 405 if standalone SSE stream is not offered (after auth check)
  router.get('/', (req, res) => {
    const authCheck = verifyMcpApiKey(req);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({ error: authCheck.error });
    }
    res.setHeader('Allow', 'POST');
    return res.status(405).json({
      error: 'Use HTTP POST with JSON-RPC 2.0 payloads to call the Xemxao Engineer HQ MCP server.',
    });
  });

  // Main Streamable HTTP MCP JSON-RPC 2.0 endpoint
  router.post('/', async (req, res) => {
    const authCheck = verifyMcpApiKey(req);
    if (!authCheck.ok) {
      return res.status(authCheck.status).json({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32001, message: authCheck.error },
      });
    }

    const body = req.body as JsonRpcRequest | null;
    if (!body || typeof body !== 'object' || body.jsonrpc !== '2.0' || typeof body.method !== 'string') {
      return sendRpcError(res, null, -32600, 'Invalid JSON-RPC 2.0 request.', 400);
    }

    const id = body.id !== undefined ? body.id : null;
    const method = body.method;
    const params = (body.params && typeof body.params === 'object' ? body.params : {}) as Record<string, unknown>;

    // Notifications (no id) require HTTP 202 with empty body per MCP Streamable HTTP spec
    if (body.id === undefined && method.startsWith('notifications/')) {
      return res.status(202).end();
    }

    try {
      if (method === 'initialize') {
        const requestedVersion = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        const negotiated = (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requestedVersion)
          ? requestedVersion
          : MCP_PROTOCOL_VERSIONS[0];

        return sendRpcResult(res, id, {
          protocolVersion: negotiated,
          capabilities: {
            tools: { listChanged: false },
          },
          serverInfo: {
            name: 'xemxao-engineer-hq',
            version: '1.0.0',
          },
          instructions:
            'Xemxao Engineer HQ MCP Server. Use start_mission to delegate multi-agent engineering work to Vireak Sok and his 9 specialists, get_mission to poll results, or chat_agent to consult any specialist directly. All GitHub PR writes, merges, and high-risk approvals remain owner-gated inside HQ.',
        });
      }

      if (method === 'ping') {
        return sendRpcResult(res, id, {});
      }

      if (method === 'tools/list') {
        return sendRpcResult(res, id, {
          tools: MCP_TOOL_DEFINITIONS,
        });
      }

      if (method === 'tools/call') {
        const toolName = typeof params.name === 'string' ? params.name : '';
        const args = (params.arguments && typeof params.arguments === 'object'
          ? params.arguments
          : {}) as Record<string, unknown>;

        if (toolName === 'list_agents') {
          const snap = orchestrator.getSnapshot();
          const runtimeById = new Map(snap.agents.map((a) => [a.agentId, a]));
          const list = DEFAULT_AGENTS.map((a) => ({
            id: a.id,
            name: a.name,
            roleTitle: a.roleTitle,
            provider: a.provider,
            model: a.model,
            status: runtimeById.get(a.id)?.status ?? 'idle',
            currentAction: runtimeById.get(a.id)?.currentAction ?? 'Ready',
          }));
          return sendRpcResult(res, id, {
            content: [{ type: 'text', text: JSON.stringify({ agents: list }, null, 2) }],
          });
        }

        if (toolName === 'start_mission') {
          const prompt = typeof args.prompt === 'string' ? args.prompt.trim() : '';
          if (!prompt || prompt.length > 4000) {
            return sendRpcResult(res, id, {
              isError: true,
              content: [{ type: 'text', text: 'prompt is required and must be between 1 and 4000 characters.' }],
            });
          }

          const language: SupportedLanguage =
            args.language === 'km' || /[\u1780-\u17FF]/.test(prompt) ? 'km' : 'en';
          const allowedPriorities = new Set<TaskPriority>(['low', 'medium', 'high', 'critical']);
          const priority: TaskPriority = allowedPriorities.has(args.priority as TaskPriority)
            ? (args.priority as TaskPriority)
            : 'high';
          const project = buildOptionalProjectBrief(args);

          const run = orchestrator.startMission({
            prompt,
            language,
            priority,
            project,
            memories: [],
            attachments: [],
          });

          orchestrator.recordExternalAudit({
            agentId: 'manager',
            taskId: run.id,
            action: 'mcp_start_mission',
            riskLevel: 'low',
            decision: 'executed',
            detail: `External MCP client started mission "${run.title}" (priority=${priority}, lang=${language}).`,
            approvedBy: 'Claude MCP Client',
          });

          return sendRpcResult(res, id, {
            content: [
              {
                type: 'text',
                text: JSON.stringify(
                  {
                    missionId: run.id,
                    title: run.title,
                    status: run.status,
                    currentStage: run.currentStage,
                    note: 'Mission dispatched to Vireak Sok. Poll get_mission with this missionId to read progress, specialist outputs, and the final report. Any GitHub PR writes or merges require owner approval inside Xemxao Engineer HQ.',
                  },
                  null,
                  2
                ),
              },
            ],
          });
        }

        if (toolName === 'get_mission') {
          const missionId = typeof args.missionId === 'string' ? args.missionId.trim().slice(0, 128) : '';
          if (!missionId) {
            return sendRpcResult(res, id, {
              isError: true,
              content: [{ type: 'text', text: 'missionId is required.' }],
            });
          }
          const run = orchestrator.getRun(missionId);
          if (!run) {
            return sendRpcResult(res, id, {
              isError: true,
              content: [{ type: 'text', text: `Mission "${missionId}" not found in active server memory.` }],
            });
          }
          return sendRpcResult(res, id, {
            content: [{ type: 'text', text: JSON.stringify(summarizeRunForMcp(run), null, 2) }],
          });
        }

        if (toolName === 'list_missions') {
          const rawLimit = typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.floor(args.limit) : 10;
          const limit = Math.max(1, Math.min(25, rawLimit));
          const snap = orchestrator.getSnapshot();
          const items = snap.runs.slice(0, limit).map((r) => ({
            id: r.id,
            title: r.title,
            status: r.status,
            currentStage: r.currentStage,
            priority: r.priority,
            dodCompletedCount: countDodCompleted(r.dod),
            assignedAgents: r.assignedAgents,
            hasPendingApproval: Boolean(r.pendingApproval),
            tokenUsage: r.tokenUsage,
            estimatedCostUsd: r.estimatedCostUsd,
            startedAt: r.startedAt,
            completedAt: r.completedAt,
          }));
          return sendRpcResult(res, id, {
            content: [{ type: 'text', text: JSON.stringify({ count: items.length, missions: items }, null, 2) }],
          });
        }

        if (toolName === 'chat_agent') {
          const agentId = typeof args.agentId === 'string' ? (args.agentId.trim() as AgentId) : ('' as AgentId);
          if (!DEFAULT_AGENTS.some((a) => a.id === agentId)) {
            return sendRpcResult(res, id, {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: `Invalid agentId "${agentId}". Must be one of: ${DEFAULT_AGENTS.map((a) => a.id).join(', ')}.`,
                },
              ],
            });
          }
          const message = typeof args.message === 'string' ? args.message.trim() : '';
          if (!message || message.length > 4000) {
            return sendRpcResult(res, id, {
              isError: true,
              content: [{ type: 'text', text: 'message is required and must be between 1 and 4000 characters.' }],
            });
          }

          const language: SupportedLanguage =
            args.language === 'km' || /[\u1780-\u17FF]/.test(message) ? 'km' : 'en';
          const project = buildOptionalProjectBrief(args);

          orchestrator.recordExternalAudit({
            agentId,
            taskId: '',
            action: 'mcp_chat_agent',
            riskLevel: 'low',
            decision: 'executed',
            detail: `External MCP client messaged ${agentId} (${message.length} chars).`,
            approvedBy: 'Claude MCP Client',
          });

          const chatResult = await executeDirectChat({
            agentId,
            message,
            language,
            project,
          });

          return sendRpcResult(res, id, {
            content: [{ type: 'text', text: JSON.stringify(chatResult, null, 2) }],
          });
        }

        if (toolName === 'list_board_tasks') {
          const columnFilter = typeof args.column === 'string' ? args.column : 'all';
          const missionFilter = typeof args.missionId === 'string' ? args.missionId.trim() : '';
          const snap = orchestrator.getSnapshot();
          const filtered = snap.boardTasks.filter((t) => {
            if (columnFilter !== 'all' && t.column !== columnFilter) return false;
            if (missionFilter && t.missionId !== missionFilter) return false;
            return true;
          });
          return sendRpcResult(res, id, {
            content: [{ type: 'text', text: JSON.stringify({ count: filtered.length, tasks: filtered }, null, 2) }],
          });
        }

        return sendRpcError(res, id, -32602, `Unknown MCP tool: ${toolName}`);
      }

      return sendRpcError(res, id, -32601, `Unsupported MCP method: ${method}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Internal MCP execution error.';
      return sendRpcError(res, id, -32603, msg);
    }
  });

  return router;
}
