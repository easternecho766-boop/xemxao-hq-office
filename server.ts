import http from 'http';
import path from 'path';
import express from 'express';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import type {
  AgentId,
  AgentProfile,
  DefinitionOfDone,
  MemoryRecord,
  MissionStage,
  ProjectRecord,
  PullRequestFileChange,
  SupportedLanguage,
  TaskPriority,
  UploadedAttachment,
} from './src/shared/types.ts';
import { DEFAULT_AGENTS } from './src/shared/types.ts';
import {
  generateModelCompletion,
  generateTextEmbedding,
  getServerCapabilities,
  synthesizeSpeechWavBase64,
  transcribeAudioBase64,
} from './src/server/modelProvider.ts';
import { formatProjectBrief, MultiAgentOrchestrator } from './src/server/orchestrator.ts';
import {
  buildGeminiToolsForAgent,
  createAgentToolExecutor,
  formatToolUsageGuidance,
} from './src/server/agentTools.ts';
import {
  createMcpRouter,
  isMcpApiKeyConfigured,
  MCP_PROTOCOL_VERSIONS,
  MCP_TOOL_DEFINITIONS,
  resolveMcpServerUrl,
  type DirectAgentChatInput,
  type DirectAgentChatOutput,
} from './src/server/mcpServer.ts';
import {
  commitFilesToExistingBranch,
  createBranchCommitAndOpenPR,
  fetchGitHubActionsForBranch,
  fetchGitHubFileContent,
  inspectApprovedWorkspace,
  inspectGitHubRepository,
  mergeGitHubPullRequest,
  parseUploadedFilePayload,
  rankMemoriesByQuery,
  runStaticSecurityScan,
} from './src/server/tools.ts';

dotenv.config();

const PORT = 3000;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  const broadcast = (event: string, payload: unknown) => {
    const serialized = JSON.stringify({ event, payload, timestamp: Date.now() });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) {
        client.send(serialized);
      }
    }
  };

  const orchestrator = new MultiAgentOrchestrator(broadcast);

  wss.on('connection', (ws) => {
    ws.send(
      JSON.stringify({
        event: 'state:snapshot',
        payload: orchestrator.getSnapshot(),
        timestamp: Date.now(),
      })
    );

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as { event?: string; clientTs?: number };
        if (msg.event === 'ping' && typeof msg.clientTs === 'number') {
          ws.send(
            JSON.stringify({
              event: 'pong',
              payload: { clientTs: msg.clientTs, serverTs: Date.now() },
              timestamp: Date.now(),
            })
          );
        }
      } catch {
        // Ignore non-JSON frames
      }
    });
  });

  // Health & Server Capabilities
  app.get('/api/state', (_req, res) => {
    res.json({
      capabilities: getServerCapabilities(),
      ...orchestrator.getSnapshot(),
    });
  });

  // Public (non-secret) MCP discovery & tool metadata for the HQ UI
  app.get('/api/mcp/info', (req, res) => {
    const rawProto = (req.header('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim().toLowerCase();
    const proto = rawProto === 'http' ? 'http' : 'https';
    const rawHost = (req.header('x-forwarded-host') || req.header('host') || '').split(',')[0].trim();
    const safeHost = /^[a-zA-Z0-9.:-]+$/.test(rawHost) ? rawHost : '';
    const resolved = resolveMcpServerUrl() || (safeHost ? `${proto}://${safeHost}/mcp` : '/mcp');
    res.json({
      endpointUrl: resolved,
      apiKeyConfigured: isMcpApiKeyConfigured(),
      protocolVersions: MCP_PROTOCOL_VERSIONS,
      authHeaders: ['Authorization: Bearer <MCP_API_KEY>', 'X-API-Key: <MCP_API_KEY>'],
      tools: MCP_TOOL_DEFINITIONS,
    });
  });

  // Read Missions List & Single Mission Detail (REST parity with MCP tools)
  app.get('/api/missions', (_req, res) => {
    res.json({ runs: orchestrator.getSnapshot().runs });
  });

  app.get('/api/missions/:id', (req, res) => {
    const run = orchestrator.getRun(req.params.id);
    if (!run) {
      return res.status(404).json({ error: 'Mission not found.' });
    }
    return res.json(run);
  });

  // Launch Multi-Agent Mission
  app.post('/api/missions', (req, res) => {
    try {
      const body = req.body as {
        prompt?: string;
        language?: SupportedLanguage;
        priority?: TaskPriority;
        project?: ProjectRecord | null;
        memories?: MemoryRecord[];
        attachments?: UploadedAttachment[];
        agentOverrides?: Partial<Record<AgentId, Partial<AgentProfile>>>;
      };

      const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
      if (!prompt || prompt.length > 4000) {
        return res.status(400).json({ error: 'Prompt must be between 1 and 4000 characters.' });
      }

      const language: SupportedLanguage =
        body.language === 'km' || /[\u1780-\u17FF]/.test(prompt) ? 'km' : 'en';
      const allowedPriorities = new Set<TaskPriority>(['low', 'medium', 'high', 'critical']);
      const priority: TaskPriority = allowedPriorities.has(body.priority as TaskPriority)
        ? (body.priority as TaskPriority)
        : 'medium';

      const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 4) : [];

      const run = orchestrator.startMission({
        prompt,
        language,
        priority,
        project: body.project ?? null,
        memories: Array.isArray(body.memories) ? body.memories.slice(0, 40) : [],
        attachments,
        agentOverrides: body.agentOverrides,
      });

      return res.status(201).json(run);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Failed to start mission.';
      return res.status(500).json({ error: msg });
    }
  });

  // Human Approval Checkpoint
  app.post('/api/missions/:id/approve', (req, res) => {
    const { id } = req.params;
    const body = req.body as { approved?: boolean; approver?: string };
    const approved = Boolean(body.approved);
    const approver = typeof body.approver === 'string' ? body.approver.trim().slice(0, 120) : undefined;
    const ok = orchestrator.resolveApproval(id, approved, approver);
    if (!ok) {
      return res.status(404).json({ error: 'No pending approval checkpoint found for this mission.' });
    }
    return res.json({ ok: true, approved });
  });

  // Advance Mission Standard Process Stage (enforces Definition of Done before Release)
  app.post('/api/missions/:id/stage', (req, res) => {
    const { id } = req.params;
    const body = req.body as { stage?: MissionStage; approver?: string };
    if (!body.stage) {
      return res.status(400).json({ error: 'stage is required.' });
    }
    const approver = typeof body.approver === 'string' ? body.approver.trim().slice(0, 120) : undefined;
    const result = orchestrator.setMissionStage(id, body.stage, approver);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Could not update mission stage.' });
    }
    return res.json({ ok: true, run: result.run });
  });

  // Update Definition of Done Checklist on Mission & Linked Board Tasks
  app.post('/api/missions/:id/dod', (req, res) => {
    const { id } = req.params;
    const body = req.body as { dod?: Partial<DefinitionOfDone>; approver?: string };
    if (!body.dod || typeof body.dod !== 'object') {
      return res.status(400).json({ error: 'dod object is required.' });
    }
    const approver = typeof body.approver === 'string' ? body.approver.trim().slice(0, 120) : undefined;
    const result = orchestrator.updateMissionDod(id, body.dod, approver);
    if (!result.ok) {
      return res.status(404).json({ error: result.error || 'Could not update Definition of Done.' });
    }
    return res.json({ ok: true, run: result.run });
  });

  // Vireak Close Mission Tasks (strictly blocked until all 4 DoD items are checked)
  app.post('/api/missions/:id/close', (req, res) => {
    const { id } = req.params;
    const body = req.body as { approver?: string };
    const approver = typeof body.approver === 'string' ? body.approver.trim().slice(0, 120) : undefined;
    const result = orchestrator.closeMissionTasks(id, approver);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Cannot close tasks until Definition of Done is complete.' });
    }
    return res.json({ ok: true, run: result.run });
  });

  // Cancel Active Mission
  app.post('/api/missions/:id/cancel', (req, res) => {
    const { id } = req.params;
    const ok = orchestrator.cancelMission(id);
    if (!ok) {
      return res.status(404).json({ error: 'Active mission not found or already finished.' });
    }
    return res.json({ ok: true });
  });

  // Reusable direct context-aware chat helper shared by REST /api/agents/:agentId/chat and MCP chat_agent
  const executeAgentDirectChat = async (input: DirectAgentChatInput): Promise<DirectAgentChatOutput> => {
    const baseProfile = DEFAULT_AGENTS.find((a) => a.id === input.agentId);
    if (!baseProfile) {
      throw new Error('Unknown agent ID.');
    }

    const message = input.message.trim();
    const language: SupportedLanguage =
      input.language === 'km' || /[\u1780-\u17FF]/.test(message) ? 'km' : 'en';
    const profile: AgentProfile = { ...baseProfile, ...(input.override ?? {}), id: baseProfile.id };

    const historyText = (input.history ?? [])
      .slice(-8)
      .map((h) => `${h.sender.toUpperCase()}: ${h.content}`)
      .join('\n');

    let memorySnippet = '';
    if (Array.isArray(input.memories) && input.memories.length > 0) {
      const ranked = rankMemoriesByQuery(input.memories, message, null, 4);
      memorySnippet = ranked.map((m) => `- [${m.category}] ${m.title}: ${m.content}`).join('\n');
    }

    const functionDeclarations = buildGeminiToolsForAgent(profile.allowedTools, input.project);
    const toolGuidance = formatToolUsageGuidance(functionDeclarations, input.project);
    const executeAgentTool = createAgentToolExecutor({
      agentId: input.agentId,
      project: input.project,
      memories: input.memories,
      onToolAudit: ({ toolName, ok, detail, riskLevel }) => {
        orchestrator.recordExternalAudit({
          agentId: input.agentId,
          taskId: '',
          action: `tool_${toolName}`,
          riskLevel: riskLevel ?? 'low',
          decision: ok ? 'executed' : 'blocked',
          detail,
        });
      },
    });

    const systemInstruction =
      language === 'km'
        ? `${profile.systemPrompt}${toolGuidance}\n\nMANDATORY LANGUAGE RULE: You MUST answer completely in natural, polite, clear Khmer (ភាសាខ្មែរ). Keep only code blocks, commands, file paths, and technical identifiers in English. NEVER reply in English prose.`
        : `${profile.systemPrompt}${toolGuidance}`;

    const snap = orchestrator.getSnapshot();
    const activeRuns = snap.runs.filter((r) => ['pending', 'planning', 'running', 'waiting_approval'].includes(r.status));
    const recentCompleted = snap.runs.filter((r) => r.status === 'completed').slice(0, 3);
    const dailyStatusSummary = `HQ Active Tasks: ${
      activeRuns.length > 0 ? activeRuns.map((r) => `"${r.title}" (${r.status})`).join('; ') : 'None (queue is clear)'
    }\nRecent Completed Tasks: ${
      recentCompleted.length > 0 ? recentCompleted.map((r) => `"${r.title}"`).join('; ') : 'None yet today'
    }`;

    const prompt = `
Live Xemxao Engineer HQ Status:
${dailyStatusSummary}
${input.project ? `${formatProjectBrief(input.project)}\n` : 'Active Project: None selected (you may still inspect any owner/repo explicitly named by the user using github_read).\n'}
${memorySnippet ? `Shared Memory:\n${memorySnippet}\n` : ''}
${historyText ? `Recent Conversation:\n${historyText}\n` : ''}
User (${language === 'km' ? 'Khmer / ភាសាខ្មែរ' : 'English'}): ${message}

${
  language === 'km'
    ? 'MANDATORY: Respond helpfully, concisely, and completely in natural, polite Khmer (ភាសាខ្មែរ) so it sounds clear when spoken aloud. If asked to inspect a GitHub repository or files, call github_read first and answer from the real returned data. If asked what there is to do today, reference the Live Xemxao Engineer HQ Status above and suggest 2-3 helpful tasks you can assist with today. Keep only code blocks, file paths, or technical identifiers in English.'
    : 'Respond helpfully and concisely in English. If asked to inspect a GitHub repository, list files, read code, check Actions, or scan code, invoke your attached tools first and answer from the real returned data. If asked what there is to do today, reference the Live Xemxao Engineer HQ Status above and suggest 2-3 helpful tasks you can assist with today.'
}
Never claim you executed external deployments, git pushes, or tests on external servers if you only provided analysis or code.
`;

    const chatAbort = new AbortController();
    orchestrator.registerDirectChatAbort(input.agentId, chatAbort);
    orchestrator.markDirectChatActivity(input.agentId, true);
    const chatStartMs = Date.now();
    try {
      const result = await generateModelCompletion({
        provider: profile.provider,
        model: profile.model,
        systemInstruction,
        prompt,
        attachments: Array.isArray(input.attachments) ? input.attachments.slice(0, 4) : [],
        useSearch: input.agentId === 'researcher',
        functionDeclarations,
        onExecuteTool: executeAgentTool,
        maxToolRounds: 5,
        thinkingLevel: 'low',
        signal: chatAbort.signal,
      });
      const latencyMs = Date.now() - chatStartMs;
      orchestrator.clearDirectChatAbort(input.agentId, chatAbort);
      orchestrator.markDirectChatActivity(input.agentId, false, latencyMs);
      orchestrator.recordUsage({
        agentId: input.agentId,
        provider: result.providerUsed,
        model: result.modelUsed,
        source: 'direct_chat',
        taskId: '',
        tokens: result.totalTokens,
        estimatedCostUsd: result.estimatedCostUsd,
      });

      let replyText = result.text;
      const failedTools = result.toolTraces.filter((t) => !t.ok && t.error);
      if (failedTools.length > 0) {
        const missingErrors = failedTools.filter((t) => !replyText.includes(t.error!));
        if (missingErrors.length > 0) {
          const errorBlock = missingErrors
            .map((t) => `[Tool Error — ${t.name}]: ${t.error}`)
            .join('\n');
          replyText = replyText ? `${replyText}\n\n${errorBlock}` : errorBlock;
        }
      }

      return {
        agentId: input.agentId,
        language,
        reply: replyText,
        tokenUsage: result.totalTokens,
        estimatedCostUsd: result.estimatedCostUsd,
        latencyMs,
        sources: result.sources,
        toolCalls: result.toolTraces.map((t) => ({
          name: t.name,
          ok: t.ok,
          ...(t.error ? { error: t.error } : {}),
        })),
      };
    } catch (chatErr) {
      orchestrator.clearDirectChatAbort(input.agentId, chatAbort);
      orchestrator.markDirectChatActivity(input.agentId, false);
      if (chatAbort.signal.aborted) {
        return {
          agentId: input.agentId,
          language,
          stopped: true,
          reply: '',
          tokenUsage: 0,
          estimatedCostUsd: 0,
          latencyMs: Date.now() - chatStartMs,
        };
      }
      throw chatErr;
    }
  };

  // Mount API-Key-Protected MCP Server (Streamable HTTP JSON-RPC 2.0) for Claude
  app.use('/mcp', createMcpRouter(orchestrator, executeAgentDirectChat));

  // Direct Context-Aware Chat with Manager or Specialist Agent
  app.post('/api/agents/:agentId/chat', async (req, res) => {
    try {
      const agentId = req.params.agentId as AgentId;
      const baseProfile = DEFAULT_AGENTS.find((a) => a.id === agentId);
      if (!baseProfile) {
        return res.status(404).json({ error: 'Unknown agent ID.' });
      }

      const body = req.body as {
        message?: string;
        language?: SupportedLanguage;
        history?: Array<{ sender: string; content: string }>;
        project?: ProjectRecord | null;
        memories?: MemoryRecord[];
        attachments?: UploadedAttachment[];
        override?: Partial<AgentProfile>;
      };

      const message = typeof body.message === 'string' ? body.message.trim() : '';
      if (!message || message.length > 4000) {
        return res.status(400).json({ error: 'Message must be between 1 and 4000 characters.' });
      }

      const output = await executeAgentDirectChat({
        agentId,
        message,
        language: body.language,
        history: body.history,
        project: body.project,
        memories: body.memories,
        attachments: body.attachments,
        override: body.override,
      });
      return res.json(output);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Agent chat failed.';
      return res.status(500).json({ error: msg });
    }
  });

  // Stop an individual agent immediately (cancels their direct chat or active subtask)
  app.post('/api/agents/:agentId/stop', (req, res) => {
    const agentId = req.params.agentId as AgentId;
    const exists = DEFAULT_AGENTS.some((a) => a.id === agentId);
    if (!exists) {
      return res.status(404).json({ error: 'Unknown agent ID.' });
    }
    const stopped = orchestrator.stopAgent(agentId);
    return res.json({ ok: true, agentId, stopped });
  });

  // Real GitHub Repository Inspection
  app.post('/api/github/inspect', async (req, res) => {
    try {
      const { repoFullName, filePath } = req.body as { repoFullName?: string; filePath?: string };
      if (!repoFullName || typeof repoFullName !== 'string') {
        return res.status(400).json({ error: 'repoFullName (owner/repo) is required.' });
      }

      if (filePath && typeof filePath === 'string') {
        const content = await fetchGitHubFileContent(repoFullName, filePath);
        const securityFindings = runStaticSecurityScan(content);
        return res.json({ filePath, content, securityFindings });
      }

      const info = await inspectGitHubRepository(repoFullName);
      return res.json(info);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'GitHub inspection failed.';
      return res.status(400).json({ error: msg });
    }
  });

  // File Upload Parser (PDF, Word .docx, Images, Code/Text)
  app.post('/api/files/parse', async (req, res) => {
    try {
      const { files } = req.body as {
        files?: Array<{ name?: string; mimeType?: string; base64Data?: string }>;
      };
      if (!Array.isArray(files) || files.length === 0 || files.length > 4) {
        return res.status(400).json({ error: 'Upload between 1 and 4 files at a time.' });
      }
      const parsed: UploadedAttachment[] = [];
      for (const f of files) {
        if (!f || typeof f.name !== 'string' || typeof f.base64Data !== 'string') {
          return res.status(400).json({ error: 'Invalid file upload payload.' });
        }
        const item = await parseUploadedFilePayload({
          name: f.name,
          mimeType: f.mimeType,
          base64Data: f.base64Data,
        });
        parsed.push(item);
      }
      return res.json({ attachments: parsed });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not parse uploaded file.';
      return res.status(400).json({ error: msg });
    }
  });

  // Owner-Approved GitHub PR Write (Create Branch + Commit + Open PR, or Push Fix Commit to Existing PR Branch)
  app.post('/api/github/pr', async (req, res) => {
    try {
      const body = req.body as {
        runId?: string;
        approved?: boolean;
        approver?: string;
        repoFullName?: string;
        baseBranch?: string;
        branchName?: string;
        title?: string;
        body?: string;
        commitMessage?: string;
        files?: PullRequestFileChange[];
        updateExistingPrNumber?: number;
        existingPrUrl?: string;
      };

      if (!body.approved) {
        return res.status(403).json({ error: 'Explicit owner approval is required before pushing commits or opening a Pull Request.' });
      }

      const approver = typeof body.approver === 'string' ? body.approver.trim().slice(0, 120) : undefined;
      const run = body.runId ? orchestrator.getRun(body.runId) : undefined;
      const proposal = run?.prProposal;

      const repoFullName = body.repoFullName || proposal?.repoFullName || '';
      const baseBranch = body.baseBranch || proposal?.baseBranch || 'main';
      const branchName = body.branchName || proposal?.branchName || `hq/update-${Date.now().toString(36)}`;
      const title = body.title || proposal?.title || 'Xemxao Engineer HQ Pull Request';
      const prBody = body.body || proposal?.body || 'Generated by Xemxao Engineer HQ.';
      const commitMessage = body.commitMessage || proposal?.commitMessage || title;
      const files = Array.isArray(body.files) && body.files.length > 0 ? body.files : (proposal?.files ?? []);

      if (!repoFullName || files.length === 0) {
        return res.status(400).json({ error: 'Repository name and at least one file change are required.' });
      }

      const existingPrNumber = body.updateExistingPrNumber ?? proposal?.prNumber;
      const existingPrUrl = body.existingPrUrl ?? proposal?.prUrl;

      let result: {
        repoFullName: string;
        baseBranch: string;
        branchName: string;
        prNumber: number;
        prUrl: string;
        headSha: string;
      };

      if (existingPrNumber && existingPrUrl) {
        const committed = await commitFilesToExistingBranch({
          repoFullName,
          baseBranch,
          branchName,
          commitMessage,
          files,
        });
        result = {
          repoFullName,
          baseBranch,
          branchName,
          prNumber: existingPrNumber,
          prUrl: existingPrUrl,
          headSha: committed.headSha,
        };
        if (run) {
          orchestrator.recordPullRequestOpened(run.id, { ...result, isFixCommit: true }, approver);
        }
      } else {
        result = await createBranchCommitAndOpenPR({
          repoFullName,
          baseBranch,
          branchName,
          title,
          body: prBody,
          commitMessage,
          files,
        });
        if (run) {
          orchestrator.recordPullRequestOpened(run.id, result, approver);
        }
      }

      // Immediately check GitHub Actions status (non-blocking if workflow is still queueing)
      try {
        const ci = await fetchGitHubActionsForBranch(result.repoFullName, result.branchName, result.prNumber);
        if (run) orchestrator.updateRunCiSummary(run.id, ci);
        return res.json({ ok: true, pr: result, ci });
      } catch {
        return res.json({ ok: true, pr: result, ci: null });
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'GitHub Pull Request action failed.';
      return res.status(400).json({ error: msg });
    }
  });

  // Owner Rejects Proposed Pull Request
  app.post('/api/github/pr/reject', (req, res) => {
    const { runId, approver } = req.body as { runId?: string; approver?: string };
    if (!runId) return res.status(400).json({ error: 'runId is required.' });
    const cleanApprover = typeof approver === 'string' ? approver.trim().slice(0, 120) : undefined;
    orchestrator.recordPullRequestRejected(runId, cleanApprover);
    return res.json({ ok: true });
  });

  // Owner-Approved GitHub PR Merge (Strict Human Approval Gate)
  app.post('/api/github/pr/merge', async (req, res) => {
    try {
      const { runId, approved, approver, repoFullName, prNumber, commitTitle } = req.body as {
        runId?: string;
        approved?: boolean;
        approver?: string;
        repoFullName?: string;
        prNumber?: number;
        commitTitle?: string;
      };
      if (!approved) {
        return res.status(403).json({ error: 'Explicit owner approval is required before merging any Pull Request.' });
      }
      const cleanApprover = typeof approver === 'string' ? approver.trim().slice(0, 120) : undefined;
      const run = runId ? orchestrator.getRun(runId) : undefined;
      const targetRepo = repoFullName || run?.prProposal?.repoFullName || '';
      const targetPrNum = prNumber ?? run?.prProposal?.prNumber ?? 0;
      if (!targetRepo || !targetPrNum) {
        return res.status(400).json({ error: 'Repository and Pull Request number are required to merge.' });
      }
      const merged = await mergeGitHubPullRequest({
        repoFullName: targetRepo,
        prNumber: targetPrNum,
        commitTitle: commitTitle || run?.prProposal?.title,
      });
      if (run) {
        orchestrator.recordPullRequestMerged(run.id, targetPrNum, merged.sha, cleanApprover);
      }
      return res.json({ ok: true, ...merged });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not merge Pull Request.';
      return res.status(400).json({ error: msg });
    }
  });

  // Read GitHub Actions Workflow Runs, Job Statuses & Failure Logs
  app.get('/api/github/actions', async (req, res) => {
    try {
      const repo = typeof req.query.repo === 'string' ? req.query.repo : '';
      const branch = typeof req.query.branch === 'string' ? req.query.branch : '';
      const prNumber = typeof req.query.prNumber === 'string' ? Number(req.query.prNumber) : undefined;
      const runId = typeof req.query.runId === 'string' ? req.query.runId : '';

      if (!repo || !branch) {
        return res.status(400).json({ error: 'repo and branch query parameters are required.' });
      }
      const summary = await fetchGitHubActionsForBranch(repo, branch, Number.isFinite(prNumber) ? prNumber : undefined);
      if (runId) {
        orchestrator.updateRunCiSummary(runId, summary);
      }
      return res.json(summary);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not read GitHub Actions results.';
      return res.status(400).json({ error: msg });
    }
  });

  // Trigger Marcus & Elena CI Failure Fix Mission targeting the same PR branch
  app.post('/api/missions/:id/fix-ci', (req, res) => {
    try {
      const sourceRun = orchestrator.getRun(req.params.id);
      if (!sourceRun || !sourceRun.prProposal || !sourceRun.prProposal.prNumber || !sourceRun.prProposal.prUrl) {
        return res.status(404).json({ error: 'No opened Pull Request found on this mission to fix.' });
      }
      const body = req.body as {
        project?: ProjectRecord | null;
        memories?: MemoryRecord[];
        agentOverrides?: Partial<Record<AgentId, Partial<AgentProfile>>>;
      };
      const failureLogs =
        sourceRun.ciSummary?.failureLogsSummary ||
        sourceRun.ciSummary?.jobs
          .filter((j) => j.conclusion === 'failure')
          .map((j) => `Failed job "${j.name}": steps ${j.failedSteps.join(', ')}`)
          .join('\n') ||
        'GitHub Actions workflow failed on this PR branch. Inspect code and tests and propose fixes.';

      const fixRun = orchestrator.startMission({
        prompt:
          sourceRun.language === 'km'
            ? `ជួសជុលកំហុស GitHub Actions CI សម្រាប់ PR #${sourceRun.prProposal.prNumber} លើ branch ${sourceRun.prProposal.branchName}។ សូមឱ្យ Marcus និង Elena ពិនិត្យកំណត់ហេតុកំហុស និងរៀបចំឯកសារកែសម្រួល។`
            : `Fix failing GitHub Actions tests for PR #${sourceRun.prProposal.prNumber} on branch ${sourceRun.prProposal.branchName}. Have Marcus (Developer) and Elena (QA) inspect the CI failure logs and provide complete fixed files.`,
        language: sourceRun.language,
        priority: 'critical',
        project: body.project ?? null,
        memories: Array.isArray(body.memories) ? body.memories.slice(0, 40) : [],
        agentOverrides: body.agentOverrides,
        fixPrTarget: {
          repoFullName: sourceRun.prProposal.repoFullName,
          baseBranch: sourceRun.prProposal.baseBranch,
          branchName: sourceRun.prProposal.branchName,
          prNumber: sourceRun.prProposal.prNumber,
          prUrl: sourceRun.prProposal.prUrl,
          failureLogs,
        },
      });
      return res.status(201).json(fixRun);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Could not start CI fix mission.';
      return res.status(500).json({ error: msg });
    }
  });

  // Safe Read-Only Approved Workspace Inspector
  app.get('/api/workspace', (req, res) => {
    try {
      const subpath = typeof req.query.path === 'string' ? req.query.path : '';
      const result = inspectApprovedWorkspace(subpath);
      return res.json(result);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Workspace inspection denied.';
      return res.status(403).json({ error: msg });
    }
  });

  // Static Security Scan Endpoint (Semgrep/Trivy style analyzer)
  app.post('/api/security/scan', (req, res) => {
    const { code } = req.body as { code?: string };
    if (typeof code !== 'string' || code.length === 0 || code.length > 50000) {
      return res.status(400).json({ error: 'Provide source code between 1 and 50,000 characters.' });
    }
    const findings = runStaticSecurityScan(code);
    return res.json({ findings, scannedLines: code.split('\n').length });
  });

  // Semantic Memory Embedding & Search
  app.post('/api/memory/embed', async (req, res) => {
    try {
      const { text } = req.body as { text?: string };
      if (typeof text !== 'string' || text.trim().length === 0) {
        return res.status(400).json({ error: 'Text is required for embedding.' });
      }
      const embedding = await generateTextEmbedding(text);
      return res.json({ embedding });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Embedding generation failed.';
      return res.status(500).json({ error: msg });
    }
  });

  app.post('/api/memory/search', async (req, res) => {
    try {
      const { query, memories } = req.body as { query?: string; memories?: MemoryRecord[] };
      if (!query || typeof query !== 'string') {
        return res.status(400).json({ error: 'Search query is required.' });
      }
      const list = Array.isArray(memories) ? memories : [];
      let queryEmbedding: number[] | null = null;
      try {
        queryEmbedding = await generateTextEmbedding(query);
      } catch {
        queryEmbedding = null;
      }
      const results = rankMemoriesByQuery(list, query, queryEmbedding, 8);
      return res.json({ results, semanticUsed: Boolean(queryEmbedding) });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Memory search failed.';
      return res.status(500).json({ error: msg });
    }
  });

  // Voice Transcription (English + Khmer via Gemini 3.5 Transcribe)
  app.post('/api/voice/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType, language } = req.body as {
        audioBase64?: string;
        mimeType?: string;
        language?: SupportedLanguage;
      };
      if (!audioBase64 || typeof audioBase64 !== 'string') {
        return res.status(400).json({ error: 'audioBase64 is required.' });
      }
      const transcript = await transcribeAudioBase64(
        audioBase64,
        mimeType || 'audio/webm',
        language === 'km' ? 'km' : 'en'
      );
      return res.json({ transcript });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Audio transcription failed.';
      return res.status(500).json({ error: msg });
    }
  });

  // Text-to-Speech (English + Khmer via Gemini 3.8 Flash Lite TTS)
  app.post('/api/voice/tts', async (req, res) => {
    try {
      const { text, voiceName, language } = req.body as {
        text?: string;
        voiceName?: string;
        language?: SupportedLanguage;
      };
      if (!text || typeof text !== 'string') {
        return res.status(400).json({ error: 'Text is required for speech synthesis.' });
      }
      const audioBase64 = await synthesizeSpeechWavBase64(
        text,
        voiceName || 'Charon',
        language === 'km' ? 'km' : 'en'
      );
      return res.json({ audioBase64, mimeType: 'audio/wav' });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Speech synthesis failed.';
      return res.status(500).json({ error: msg });
    }
  });

  // Vite Dev Middleware or Static Production Build
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Xemxao Engineer HQ server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
