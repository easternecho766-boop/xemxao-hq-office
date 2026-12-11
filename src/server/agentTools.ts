import { Type, type FunctionDeclaration } from '@google/genai';
import type { AgentId, MemoryRecord, ProjectRecord, PullRequestFileChange } from '../shared/types.ts';
import {
  fetchGitHubActionsForBranch,
  fetchGitHubFileContent,
  inspectApprovedWorkspace,
  inspectGitHubRepository,
  rankMemoriesByQuery,
  runStaticSecurityScan,
} from './tools.ts';

export interface ToolExecutionOutcome {
  ok: boolean;
  data?: unknown;
  error?: string;
}

export interface AgentToolContext {
  agentId: AgentId;
  project?: ProjectRecord | null;
  memories?: MemoryRecord[];
  onToolAudit?: (info: {
    toolName: string;
    ok: boolean;
    detail: string;
    riskLevel?: 'low' | 'medium' | 'high';
  }) => void;
}

function buildDeclarationCatalog(activeRepo?: string): Record<string, FunctionDeclaration> {
  const repoHint = activeRepo
    ? `Defaults to the active project repository "${activeRepo}" if omitted.`
    : 'Format: "owner/repo" (e.g. "octocat/hello-world").';

  return {
    github_read: {
      name: 'github_read',
      description:
        'Read a GitHub repository using the server GitHub API and GITHUB_TOKEN. Use action="list_files" (or omit filePath) to list all repository files, metadata, recent commits, and open/closed pull requests. Use action="read_file" with filePath to read the contents of a specific file.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          action: {
            type: Type.STRING,
            description: 'Either "list_files" to list the repo file tree and metadata, or "read_file" to fetch a single file.',
          },
          repoFullName: {
            type: Type.STRING,
            description: `GitHub repository in "owner/repo" format. ${repoHint}`,
          },
          filePath: {
            type: Type.STRING,
            description: 'Relative path of a file inside the repository when reading a specific file (e.g. "package.json" or "src/index.ts").',
          },
        },
      },
    },
    github_actions_read: {
      name: 'github_actions_read',
      description:
        'Read GitHub Actions workflow runs, job statuses, failed steps, and failure log excerpts for a repository branch.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          repoFullName: {
            type: Type.STRING,
            description: `GitHub repository in "owner/repo" format. ${repoHint}`,
          },
          branchName: {
            type: Type.STRING,
            description: 'Branch name to inspect GitHub Actions for (defaults to the active project defaultBranch or "main").',
          },
          prNumber: {
            type: Type.NUMBER,
            description: 'Optional pull request number associated with the branch.',
          },
        },
      },
    },
    github_pr_write: {
      name: 'github_pr_write',
      description:
        'Validate proposed repository file changes for a Pull Request (checks paths and runs secret scanning). Direct pushes and merges are owner-gated in Xemxao HQ; calling this validates your file set before presenting it for owner approval.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          repoFullName: {
            type: Type.STRING,
            description: `Target GitHub repository in "owner/repo" format. ${repoHint}`,
          },
          branchName: {
            type: Type.STRING,
            description: 'Proposed feature branch name (never main/master).',
          },
          title: {
            type: Type.STRING,
            description: 'Proposed Pull Request title.',
          },
          files: {
            type: Type.ARRAY,
            description: 'Proposed files to create or update.',
            items: {
              type: Type.OBJECT,
              properties: {
                path: { type: Type.STRING, description: 'Relative repository file path.' },
                content: { type: Type.STRING, description: 'Complete file contents.' },
                action: { type: Type.STRING, description: '"create" or "update".' },
              },
              required: ['path', 'content'],
            },
          },
        },
        required: ['title', 'files'],
      },
    },
    workspace_inspect: {
      name: 'workspace_inspect',
      description:
        'Inspect files or read a non-secret source file inside the local approved Xemxao HQ workspace directory.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          subpath: {
            type: Type.STRING,
            description: 'Optional relative folder or file path inside the workspace (e.g. "src/server" or "package.json"). Leave empty to list root files.',
          },
        },
      },
    },
    static_security_scan: {
      name: 'static_security_scan',
      description:
        'Run the deterministic static security & secret scanner (Semgrep/Trivy rules) against a code snippet or a file fetched from a GitHub repository.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          code: {
            type: Type.STRING,
            description: 'Source code snippet to scan directly.',
          },
          repoFullName: {
            type: Type.STRING,
            description: `Optional GitHub repo to fetch filePath from and scan. ${repoHint}`,
          },
          filePath: {
            type: Type.STRING,
            description: 'Optional repository file path to fetch and scan when code is not passed directly.',
          },
        },
      },
    },
    secret_detector: {
      name: 'secret_detector',
      description:
        'Scan a code snippet or repository file specifically for hardcoded API keys, tokens, and credentials.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          code: {
            type: Type.STRING,
            description: 'Source code or config snippet to scan for exposed secrets.',
          },
          repoFullName: {
            type: Type.STRING,
            description: `Optional GitHub repo to fetch filePath from. ${repoHint}`,
          },
          filePath: {
            type: Type.STRING,
            description: 'Optional repository file path to fetch and scan for secrets.',
          },
        },
      },
    },
    memory_retrieve: {
      name: 'memory_retrieve',
      description:
        'Search Xemxao Engineer HQ shared project and team memory records for architecture decisions, standards, schemas, and past solutions.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          query: {
            type: Type.STRING,
            description: 'Search query describing the knowledge or decision you want to retrieve.',
          },
          topK: {
            type: Type.NUMBER,
            description: 'Maximum number of memory records to return (1-8, default 5).',
          },
        },
        required: ['query'],
      },
    },
  };
}

export function buildGeminiToolsForAgent(
  allowedTools: string[],
  activeProject?: ProjectRecord | null
): FunctionDeclaration[] {
  const activeRepo = activeProject?.repoFullName?.trim() || '';
  const catalog = buildDeclarationCatalog(activeRepo);
  const declarations: FunctionDeclaration[] = [];
  const seen = new Set<string>();

  for (const toolName of allowedTools) {
    if (seen.has(toolName)) continue;
    const decl = catalog[toolName];
    if (decl) {
      seen.add(toolName);
      declarations.push(decl);
    }
  }
  return declarations;
}

export function formatToolUsageGuidance(
  declarations: FunctionDeclaration[],
  activeProject?: ProjectRecord | null
): string {
  if (declarations.length === 0) return '';
  const names = declarations.map((d) => d.name).join(', ');
  const activeRepo = activeProject?.repoFullName?.trim();
  return [
    `\nLIVE EXECUTABLE TOOLS ATTACHED: ${names}.`,
    'You CAN and MUST invoke these tools directly via function calling whenever the user asks you to inspect a GitHub repository, list or read files, check GitHub Actions, scan code, inspect the workspace, or search project memory.',
    'Do NOT claim you lack these tools when they are listed above.',
    activeRepo
      ? `The currently active project GitHub repository is "${activeRepo}" (default branch: "${activeProject?.defaultBranch || 'main'}"). If the user mentions a different "owner/repo", pass that explicit repoFullName to github_read.`
      : 'If the user specifies a GitHub repository in "owner/repo" format, pass it as repoFullName to github_read.',
    'If a tool returns an error, report the EXACT error message truthfully to the user—never fabricate file lists or file contents.',
  ].join('\n');
}

export function createAgentToolExecutor(ctx: AgentToolContext) {
  const defaultRepo = ctx.project?.repoFullName?.trim() || '';
  const defaultBranch = ctx.project?.defaultBranch?.trim() || 'main';

  return async (name: string, args: Record<string, unknown>): Promise<ToolExecutionOutcome> => {
    try {
      if (name === 'github_read') {
        const repoFullName =
          (typeof args.repoFullName === 'string' && args.repoFullName.trim()) || defaultRepo;
        if (!repoFullName) {
          throw new Error(
            'No GitHub repository specified and no active GitHub project is selected. Provide repoFullName in "owner/repo" format or select a GitHub project in Projects.'
          );
        }

        const filePath = typeof args.filePath === 'string' ? args.filePath.trim() : '';
        const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';

        if (filePath || action === 'read_file') {
          if (!filePath) {
            throw new Error('filePath is required when action is "read_file".');
          }
          const content = await fetchGitHubFileContent(repoFullName, filePath);
          ctx.onToolAudit?.({
            toolName: 'github_read',
            ok: true,
            detail: `Read ${repoFullName}/${filePath} (${content.length} chars).`,
            riskLevel: 'low',
          });
          return {
            ok: true,
            data: {
              action: 'read_file',
              repoFullName,
              filePath,
              charCount: content.length,
              content,
            },
          };
        }

        const inspection = await inspectGitHubRepository(repoFullName);
        const filesOnly = inspection.tree.filter((item) => item.type === 'blob');
        const dirsOnly = inspection.tree.filter((item) => item.type === 'tree');
        ctx.onToolAudit?.({
          toolName: 'github_read',
          ok: true,
          detail: `Listed ${inspection.tree.length} entries (${filesOnly.length} files, ${dirsOnly.length} folders) in ${inspection.repo.fullName}.`,
          riskLevel: 'low',
        });
        return {
          ok: true,
          data: {
            action: 'list_files',
            repo: inspection.repo,
            totalEntries: inspection.tree.length,
            fileCount: filesOnly.length,
            folderCount: dirsOnly.length,
            files: filesOnly.map((f) => ({ path: f.path, size: f.size ?? 0 })),
            folders: dirsOnly.map((d) => d.path),
            recentCommits: inspection.commits.slice(0, 6),
            recentPulls: inspection.pulls.slice(0, 6),
          },
        };
      }

      if (name === 'github_actions_read') {
        const repoFullName =
          (typeof args.repoFullName === 'string' && args.repoFullName.trim()) || defaultRepo;
        if (!repoFullName) {
          throw new Error(
            'No GitHub repository specified and no active GitHub project is selected.'
          );
        }
        const branchName =
          (typeof args.branchName === 'string' && args.branchName.trim()) || defaultBranch;
        const prNumber = typeof args.prNumber === 'number' && Number.isFinite(args.prNumber)
          ? args.prNumber
          : undefined;

        const summary = await fetchGitHubActionsForBranch(repoFullName, branchName, prNumber);
        ctx.onToolAudit?.({
          toolName: 'github_actions_read',
          ok: true,
          detail: `Checked GitHub Actions on ${repoFullName}@${branchName}: ${summary.overallStatus}.`,
          riskLevel: 'low',
        });
        return { ok: true, data: summary };
      }

      if (name === 'github_pr_write') {
        const repoFullName =
          (typeof args.repoFullName === 'string' && args.repoFullName.trim()) || defaultRepo;
        const title = typeof args.title === 'string' ? args.title.trim() : 'Proposed PR';
        const branchName = typeof args.branchName === 'string' ? args.branchName.trim() : '';
        const rawFiles = Array.isArray(args.files) ? (args.files as Array<Record<string, unknown>>) : [];
        if (rawFiles.length === 0) {
          throw new Error('At least one file change is required to validate a PR proposal.');
        }

        const parsedFiles: PullRequestFileChange[] = rawFiles.slice(0, 12).map((f) => ({
          path: String(f.path || '').trim(),
          content: String(f.content || ''),
          action: f.action === 'create' ? 'create' : 'update',
        }));

        const secretFindings: Array<{ path: string; line: number; title: string }> = [];
        for (const f of parsedFiles) {
          if (!f.path || f.path.includes('..') || /(^|\/)\.env($|\.)/i.test(f.path)) {
            throw new Error(`Invalid or restricted repository file path: "${f.path}"`);
          }
          const findings = runStaticSecurityScan(f.content);
          for (const hit of findings.filter((x) => x.ruleId === 'SEC-001')) {
            secretFindings.push({ path: f.path, line: hit.line, title: hit.title });
          }
        }

        if (secretFindings.length > 0) {
          throw new Error(
            `PR proposal blocked by security scan: hardcoded secret detected in ${secretFindings
              .map((s) => `${s.path} (line ${s.line})`)
              .join(', ')}.`
          );
        }

        ctx.onToolAudit?.({
          toolName: 'github_pr_write',
          ok: true,
          detail: `Validated ${parsedFiles.length} file(s) for "${title}" on ${repoFullName || 'active repo'} (owner approval required before pushing to GitHub).`,
          riskLevel: 'medium',
        });

        return {
          ok: true,
          data: {
            status: 'owner_approval_required',
            repoFullName: repoFullName || 'unspecified',
            branchName: branchName || 'hq/proposed-update',
            title,
            validatedFiles: parsedFiles.map((f) => f.path),
            message:
              'Files passed path and secret checks. Per HQ governance, agents cannot push or merge directly to GitHub without owner approval. Present the complete file blocks using "### FILE: path" format and advise the owner to run/approve via Vireak\'s PR Approval Gate in Tasks.',
          },
        };
      }

      if (name === 'workspace_inspect') {
        const subpath = typeof args.subpath === 'string' ? args.subpath.trim() : '';
        const inspected = inspectApprovedWorkspace(subpath);
        ctx.onToolAudit?.({
          toolName: 'workspace_inspect',
          ok: true,
          detail: `Inspected local workspace path "${subpath || '.'}" (${inspected.files.length} item(s)).`,
          riskLevel: 'low',
        });
        return { ok: true, data: inspected };
      }

      if (name === 'static_security_scan' || name === 'secret_detector') {
        let codeToScan = typeof args.code === 'string' ? args.code : '';
        let sourceLabel = 'inline snippet';
        if (!codeToScan.trim() && typeof args.filePath === 'string' && args.filePath.trim()) {
          const targetRepo =
            (typeof args.repoFullName === 'string' && args.repoFullName.trim()) || defaultRepo;
          if (!targetRepo) {
            throw new Error('Provide either code directly or both repoFullName and filePath to scan.');
          }
          codeToScan = await fetchGitHubFileContent(targetRepo, args.filePath.trim());
          sourceLabel = `${targetRepo}/${args.filePath.trim()}`;
        }
        if (!codeToScan.trim()) {
          throw new Error('No code or repository file provided to scan.');
        }

        const allFindings = runStaticSecurityScan(codeToScan);
        const findings =
          name === 'secret_detector'
            ? allFindings.filter((f) => f.ruleId === 'SEC-001')
            : allFindings;
        ctx.onToolAudit?.({
          toolName: name,
          ok: true,
          detail: `Scanned ${sourceLabel} (${codeToScan.split('\n').length} lines): ${findings.length} finding(s).`,
          riskLevel: 'low',
        });
        return {
          ok: true,
          data: {
            source: sourceLabel,
            scannedLines: codeToScan.split('\n').length,
            findingsCount: findings.length,
            findings,
          },
        };
      }

      if (name === 'memory_retrieve') {
        const query = typeof args.query === 'string' ? args.query.trim() : '';
        const topK =
          typeof args.topK === 'number' && Number.isFinite(args.topK)
            ? Math.max(1, Math.min(8, Math.floor(args.topK)))
            : 5;
        const memories = Array.isArray(ctx.memories) ? ctx.memories : [];
        if (memories.length === 0) {
          return {
            ok: true,
            data: { count: 0, records: [], message: 'No shared memory records are stored yet.' },
          };
        }
        const ranked = query ? rankMemoriesByQuery(memories, query, null, topK) : memories.slice(0, topK);
        ctx.onToolAudit?.({
          toolName: 'memory_retrieve',
          ok: true,
          detail: `Retrieved ${ranked.length} shared memory record(s) for query "${query.slice(0, 60)}".`,
          riskLevel: 'low',
        });
        return {
          ok: true,
          data: {
            count: ranked.length,
            records: ranked.map((m) => ({
              title: m.title,
              category: m.category,
              scope: m.scope,
              content: m.content,
            })),
          },
        };
      }

      throw new Error(`Tool "${name}" is not implemented on the server.`);
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      ctx.onToolAudit?.({
        toolName: name,
        ok: false,
        detail: `Tool "${name}" failed: ${errorMsg}`,
        riskLevel: 'medium',
      });
      return {
        ok: false,
        error: errorMsg,
      };
    }
  };
}
