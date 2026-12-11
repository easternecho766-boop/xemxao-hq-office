import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import mammoth from 'mammoth';
import type {
  AttachmentKind,
  GitHubActionJobSummary,
  GitHubActionsSummary,
  GitHubInspectionResult,
  MemoryRecord,
  PullRequestFileChange,
  SecurityFinding,
  UploadedAttachment,
} from '../shared/types.ts';

const GITHUB_REPO_PATTERN = /^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/;
const SAFE_BRANCH_PATTERN = /^[a-zA-Z0-9_./-]+$/;

function githubHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'Xemxao-Engineer-HQ-Agent',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim().length > 0) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }
  return headers;
}

function requireGitHubWriteToken(): Record<string, string> {
  if (!process.env.GITHUB_TOKEN || process.env.GITHUB_TOKEN.trim().length === 0) {
    throw new Error(
      'GITHUB_TOKEN is not configured in server secrets. Add GITHUB_TOKEN (Contents: Read & Write, Pull requests: Read & Write, Actions: Read) in Settings > Secrets.'
    );
  }
  return githubHeaders();
}

function normalizeGitHubRepo(repoFullName: string): string {
  const cleanRepo = repoFullName
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/$/, '');
  if (!GITHUB_REPO_PATTERN.test(cleanRepo)) {
    throw new Error('Invalid GitHub repository format. Expected "owner/repo".');
  }
  return cleanRepo;
}

function validateRepoFilePath(rawPath: string): string {
  const normalized = rawPath.trim().replace(/^\/+/, '').replace(/\\/g, '/');
  if (
    !normalized ||
    normalized.length > 240 ||
    normalized.includes('..') ||
    normalized.startsWith('.git/') ||
    normalized === '.git' ||
    /(^|\/)\.env($|\.)/i.test(normalized)
  ) {
    throw new Error(`Invalid or restricted repository file path: "${rawPath}"`);
  }
  return normalized;
}

export async function inspectGitHubRepository(repoFullName: string): Promise<GitHubInspectionResult> {
  const cleanRepo = normalizeGitHubRepo(repoFullName);

  const headers = githubHeaders();
  const repoResp = await fetch(`https://api.github.com/repos/${cleanRepo}`, { headers });
  if (!repoResp.ok) {
    throw new Error(`GitHub API could not load ${cleanRepo} (HTTP ${repoResp.status}). Verify repository visibility or GITHUB_TOKEN.`);
  }
  const repoJson = (await repoResp.json()) as {
    full_name: string;
    description: string | null;
    default_branch: string;
    language: string | null;
    stargazers_count: number;
    open_issues_count: number;
    updated_at: string;
    html_url: string;
  };

  const branch = SAFE_BRANCH_PATTERN.test(repoJson.default_branch) ? repoJson.default_branch : 'main';

  const [treeResp, commitsResp, pullsResp] = await Promise.all([
    fetch(`https://api.github.com/repos/${cleanRepo}/git/trees/${encodeURIComponent(branch)}?recursive=1`, { headers }),
    fetch(`https://api.github.com/repos/${cleanRepo}/commits?per_page=8`, { headers }),
    fetch(`https://api.github.com/repos/${cleanRepo}/pulls?state=all&per_page=8`, { headers }),
  ]);

  const treeJson = treeResp.ok
    ? ((await treeResp.json()) as { tree?: Array<{ path: string; type: 'blob' | 'tree'; size?: number }> })
    : { tree: [] };
  const commitsJson = commitsResp.ok
    ? ((await commitsResp.json()) as Array<{
        sha: string;
        commit?: { message?: string; author?: { name?: string; date?: string } };
      }>)
    : [];
  const pullsJson = pullsResp.ok
    ? ((await pullsResp.json()) as Array<{
        number: number;
        title: string;
        state: string;
        user?: { login?: string };
        updated_at: string;
      }>)
    : [];

  return {
    repo: {
      fullName: repoJson.full_name,
      description: repoJson.description || 'No description provided.',
      defaultBranch: branch,
      language: repoJson.language || 'Unknown',
      stars: repoJson.stargazers_count ?? 0,
      openIssues: repoJson.open_issues_count ?? 0,
      updatedAt: repoJson.updated_at,
      htmlUrl: repoJson.html_url,
    },
    tree: (treeJson.tree ?? []).slice(0, 200).map((item) => ({
      path: item.path,
      type: item.type,
      size: item.size,
    })),
    commits: commitsJson.map((c) => ({
      sha: (c.sha || '').slice(0, 7),
      message: (c.commit?.message || '').split('\n')[0],
      author: c.commit?.author?.name || 'unknown',
      date: c.commit?.author?.date || '',
    })),
    pulls: pullsJson.map((p) => ({
      number: p.number,
      title: p.title,
      state: p.state,
      author: p.user?.login || 'unknown',
      updatedAt: p.updated_at,
    })),
  };
}

export async function fetchGitHubFileContent(repoFullName: string, filePath: string): Promise<string> {
  const cleanRepo = normalizeGitHubRepo(repoFullName);
  const normalizedPath = validateRepoFilePath(filePath);
  const resp = await fetch(
    `https://api.github.com/repos/${cleanRepo}/contents/${normalizedPath.split('/').map(encodeURIComponent).join('/')}`,
    { headers: githubHeaders() }
  );
  if (!resp.ok) {
    throw new Error(`Could not fetch file ${normalizedPath} (HTTP ${resp.status}).`);
  }
  const json = (await resp.json()) as { content?: string; encoding?: string; size?: number };
  if (json.encoding === 'base64' && json.content) {
    return Buffer.from(json.content, 'base64').toString('utf8').slice(0, 24000);
  }
  return '';
}

async function putGitHubFilesOnBranch(
  cleanRepo: string,
  branchName: string,
  files: PullRequestFileChange[],
  commitMessage: string,
  headers: Record<string, string>
): Promise<string> {
  if (!Array.isArray(files) || files.length === 0 || files.length > 12) {
    throw new Error('Provide between 1 and 12 files per Pull Request.');
  }

  // Mandatory pre-commit secret scan across all proposed files
  for (const file of files) {
    const safePath = validateRepoFilePath(file.path);
    const findings = runStaticSecurityScan(file.content);
    const criticalSecret = findings.find((f) => f.ruleId === 'SEC-001');
    if (criticalSecret) {
      throw new Error(
        `Commit blocked by Devon Kael security gate: hardcoded secret detected in "${safePath}" (line ${criticalSecret.line}). Remove secrets before pushing.`
      );
    }
  }

  let lastCommitSha = '';
  for (const file of files) {
    const safePath = validateRepoFilePath(file.path);
    const encodedPath = safePath.split('/').map(encodeURIComponent).join('/');
    const fileUrl = `https://api.github.com/repos/${cleanRepo}/contents/${encodedPath}`;

    // Check if the file already exists on this branch to supply its current blob SHA
    let existingSha: string | undefined;
    const getResp = await fetch(`${fileUrl}?ref=${encodeURIComponent(branchName)}`, { headers });
    if (getResp.ok) {
      const existingJson = (await getResp.json()) as { sha?: string };
      existingSha = existingJson.sha;
    }

    const putResp = await fetch(fileUrl, {
      method: 'PUT',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: `${commitMessage.slice(0, 120)} (${safePath})`,
        content: Buffer.from(file.content, 'utf8').toString('base64'),
        branch: branchName,
        ...(existingSha ? { sha: existingSha } : {}),
      }),
    });

    if (!putResp.ok) {
      const errBody = await putResp.text();
      throw new Error(`GitHub could not commit "${safePath}" (HTTP ${putResp.status}): ${errBody.slice(0, 220)}`);
    }
    const putJson = (await putResp.json()) as { commit?: { sha?: string } };
    if (putJson.commit?.sha) {
      lastCommitSha = putJson.commit.sha;
    }
  }

  return lastCommitSha;
}

export async function createBranchCommitAndOpenPR(params: {
  repoFullName: string;
  baseBranch?: string;
  branchName: string;
  title: string;
  body: string;
  commitMessage: string;
  files: PullRequestFileChange[];
}): Promise<{
  repoFullName: string;
  baseBranch: string;
  branchName: string;
  prNumber: number;
  prUrl: string;
  headSha: string;
}> {
  const headers = requireGitHubWriteToken();
  const cleanRepo = normalizeGitHubRepo(params.repoFullName);

  // Fetch default branch from GitHub
  const repoResp = await fetch(`https://api.github.com/repos/${cleanRepo}`, { headers });
  if (!repoResp.ok) {
    throw new Error(`Could not load repository ${cleanRepo} (HTTP ${repoResp.status}). Check repo name and GITHUB_TOKEN permissions.`);
  }
  const repoJson = (await repoResp.json()) as { default_branch?: string };
  const baseBranch = (params.baseBranch || repoJson.default_branch || 'main').trim();
  if (!SAFE_BRANCH_PATTERN.test(baseBranch)) {
    throw new Error('Invalid base branch name.');
  }

  let targetBranch = params.branchName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_./-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (!targetBranch || !SAFE_BRANCH_PATTERN.test(targetBranch)) {
    targetBranch = `hq/update-${Date.now().toString(36)}`;
  }
  if (targetBranch === baseBranch || targetBranch === 'main' || targetBranch === 'master') {
    throw new Error(`Direct writes to protected branch "${targetBranch}" are blocked. Use a feature branch instead.`);
  }

  // Get base branch HEAD SHA
  const refResp = await fetch(
    `https://api.github.com/repos/${cleanRepo}/git/ref/heads/${encodeURIComponent(baseBranch)}`,
    { headers }
  );
  if (!refResp.ok) {
    throw new Error(`Could not resolve base branch "${baseBranch}" (HTTP ${refResp.status}).`);
  }
  const refJson = (await refResp.json()) as { object?: { sha?: string } };
  const baseSha = refJson.object?.sha;
  if (!baseSha) {
    throw new Error(`Base branch "${baseBranch}" has no commit SHA.`);
  }

  // Create feature branch (retry once with unique suffix if branch already exists)
  let createRefResp = await fetch(`https://api.github.com/repos/${cleanRepo}/git/refs`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ref: `refs/heads/${targetBranch}`,
      sha: baseSha,
    }),
  });

  if (createRefResp.status === 422) {
    targetBranch = `${targetBranch.slice(0, 64)}-${crypto.randomBytes(2).toString('hex')}`;
    createRefResp = await fetch(`https://api.github.com/repos/${cleanRepo}/git/refs`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ref: `refs/heads/${targetBranch}`,
        sha: baseSha,
      }),
    });
  }

  if (!createRefResp.ok) {
    const errText = await createRefResp.text();
    throw new Error(`Could not create branch "${targetBranch}" (HTTP ${createRefResp.status}): ${errText.slice(0, 220)}`);
  }

  // Commit all files safely to the new feature branch
  const headSha = await putGitHubFilesOnBranch(
    cleanRepo,
    targetBranch,
    params.files,
    params.commitMessage || params.title || 'Update files from Xemxao Engineer HQ',
    headers
  );

  // Open Pull Request
  const prResp = await fetch(`https://api.github.com/repos/${cleanRepo}/pulls`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      title: (params.title || `HQ Update: ${targetBranch}`).slice(0, 200),
      body: `${params.body || 'Proposed changes generated by Xemxao Engineer HQ.'}\n\n---\n*Opened by Xemxao Engineer HQ after owner approval. Merge requires explicit human approval.*`,
      head: targetBranch,
      base: baseBranch,
    }),
  });

  if (!prResp.ok) {
    const errText = await prResp.text();
    throw new Error(`Branch "${targetBranch}" was pushed, but opening PR failed (HTTP ${prResp.status}): ${errText.slice(0, 220)}`);
  }
  const prJson = (await prResp.json()) as { number: number; html_url: string; head?: { sha?: string } };

  return {
    repoFullName: cleanRepo,
    baseBranch,
    branchName: targetBranch,
    prNumber: prJson.number,
    prUrl: prJson.html_url,
    headSha: prJson.head?.sha || headSha,
  };
}

export async function commitFilesToExistingBranch(params: {
  repoFullName: string;
  baseBranch: string;
  branchName: string;
  commitMessage: string;
  files: PullRequestFileChange[];
}): Promise<{ headSha: string }> {
  const headers = requireGitHubWriteToken();
  const cleanRepo = normalizeGitHubRepo(params.repoFullName);
  const targetBranch = params.branchName.trim();
  if (
    !SAFE_BRANCH_PATTERN.test(targetBranch) ||
    targetBranch === params.baseBranch ||
    targetBranch === 'main' ||
    targetBranch === 'master'
  ) {
    throw new Error(`Direct commits to "${targetBranch}" are blocked.`);
  }
  const headSha = await putGitHubFilesOnBranch(cleanRepo, targetBranch, params.files, params.commitMessage, headers);
  return { headSha };
}

export async function mergeGitHubPullRequest(params: {
  repoFullName: string;
  prNumber: number;
  commitTitle?: string;
}): Promise<{ merged: boolean; sha: string; message: string }> {
  const headers = requireGitHubWriteToken();
  const cleanRepo = normalizeGitHubRepo(params.repoFullName);
  const prNum = Number(params.prNumber);
  if (!Number.isInteger(prNum) || prNum <= 0) {
    throw new Error('Valid Pull Request number is required.');
  }

  const resp = await fetch(`https://api.github.com/repos/${cleanRepo}/pulls/${prNum}/merge`, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      merge_method: 'squash',
      ...(params.commitTitle ? { commit_title: params.commitTitle.slice(0, 200) } : {}),
    }),
  });

  const json = (await resp.json().catch(() => ({}))) as { merged?: boolean; sha?: string; message?: string };
  if (!resp.ok || !json.merged) {
    throw new Error(json.message || `GitHub could not merge PR #${prNum} (HTTP ${resp.status}).`);
  }

  return {
    merged: true,
    sha: json.sha || '',
    message: json.message || `Pull Request #${prNum} merged successfully.`,
  };
}

export async function fetchGitHubActionsForBranch(
  repoFullName: string,
  branchName: string,
  prNumber?: number
): Promise<GitHubActionsSummary> {
  const cleanRepo = normalizeGitHubRepo(repoFullName);
  const cleanBranch = branchName.trim();
  if (!SAFE_BRANCH_PATTERN.test(cleanBranch)) {
    throw new Error('Invalid branch name.');
  }

  const headers = githubHeaders();
  const runsResp = await fetch(
    `https://api.github.com/repos/${cleanRepo}/actions/runs?branch=${encodeURIComponent(cleanBranch)}&per_page=5`,
    { headers }
  );
  if (!runsResp.ok) {
    throw new Error(`Could not read GitHub Actions runs (HTTP ${runsResp.status}). Verify Actions: Read scope on GITHUB_TOKEN.`);
  }
  const runsJson = (await runsResp.json()) as {
    workflow_runs?: Array<{
      id: number;
      name?: string;
      status?: string;
      conclusion?: string | null;
      html_url?: string;
      updated_at?: string;
    }>;
  };

  const latestRun = runsJson.workflow_runs?.[0];
  if (!latestRun) {
    return {
      repoFullName: cleanRepo,
      branchName: cleanBranch,
      prNumber,
      overallStatus: 'none',
      workflowName: 'No workflow runs found yet',
      updatedAt: new Date().toISOString(),
      jobs: [],
      failureLogsSummary: '',
    };
  }

  const jobsResp = await fetch(
    `https://api.github.com/repos/${cleanRepo}/actions/runs/${latestRun.id}/jobs?per_page=20`,
    { headers }
  );
  const jobsJson = jobsResp.ok
    ? ((await jobsResp.json()) as {
        jobs?: Array<{
          id: number;
          name?: string;
          status?: string;
          conclusion?: string | null;
          html_url?: string;
          steps?: Array<{ name?: string; conclusion?: string | null }>;
        }>;
      })
    : { jobs: [] };

  const jobs: GitHubActionJobSummary[] = [];
  const logSnippets: string[] = [];

  for (const j of (jobsJson.jobs ?? []).slice(0, 12)) {
    const failedSteps = (j.steps ?? [])
      .filter((s) => s.conclusion === 'failure' || s.conclusion === 'timed_out')
      .map((s) => s.name || 'Unnamed step');

    let logExcerpt = '';
    if ((j.conclusion === 'failure' || j.conclusion === 'timed_out') && logSnippets.length < 3 && process.env.GITHUB_TOKEN) {
      try {
        const logResp = await fetch(`https://api.github.com/repos/${cleanRepo}/actions/jobs/${j.id}/logs`, {
          headers,
          redirect: 'follow',
        });
        if (logResp.ok) {
          const fullLog = await logResp.text();
          // Keep tail and high-signal error lines
          const lines = fullLog.split('\n');
          const errorLines = lines.filter((l) => /error|fail|exception|assert|traceback|fatal|exit code/i.test(l)).slice(-40);
          const tailLines = lines.slice(-35);
          const combined = (errorLines.length > 0 ? errorLines : tailLines).join('\n').slice(-2600);
          logExcerpt = combined.trim();
          if (logExcerpt) {
            logSnippets.push(`### Job: ${j.name || j.id} (Failed steps: ${failedSteps.join(', ') || 'see log'})\n${logExcerpt}`);
          }
        }
      } catch {
        // Log download optional if workflow permissions restrict log blobs
      }
    }

    jobs.push({
      id: j.id,
      name: j.name || `Job ${j.id}`,
      status: j.status || 'unknown',
      conclusion: j.conclusion ?? null,
      htmlUrl: j.html_url || latestRun.html_url || '',
      failedSteps,
      ...(logExcerpt ? { logExcerpt } : {}),
    });
  }

  let overallStatus: GitHubActionsSummary['overallStatus'] = 'in_progress';
  if (latestRun.status === 'queued' || latestRun.status === 'waiting') {
    overallStatus = 'queued';
  } else if (latestRun.status === 'completed') {
    overallStatus = latestRun.conclusion === 'success' ? 'passed' : 'failed';
  }

  return {
    repoFullName: cleanRepo,
    branchName: cleanBranch,
    prNumber,
    overallStatus,
    workflowName: latestRun.name || 'GitHub Actions Workflow',
    runId: latestRun.id,
    runUrl: latestRun.html_url,
    updatedAt: latestRun.updated_at || new Date().toISOString(),
    jobs,
    failureLogsSummary: logSnippets.join('\n\n').slice(0, 7000),
  };
}

export function extractProposedFilesFromText(markdownText: string): PullRequestFileChange[] {
  const results = new Map<string, PullRequestFileChange>();

  // Pattern 1: ### FILE: path/to/file.ext \n ```lang \n ... \n ```
  const headerBlockRegex = /(?:^|\n)(?:#{1,4}\s*)?(?:FILE|File|Path)\s*:\s*`?([a-zA-Z0-9_./-]+\.[a-zA-Z0-9_-]+)`?\s*\n```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
  let match: RegExpExecArray | null;
  while ((match = headerBlockRegex.exec(markdownText)) !== null) {
    const rawPath = match[1].trim();
    const content = match[2];
    try {
      const safePath = validateRepoFilePath(rawPath);
      if (content.trim().length > 0) {
        results.set(safePath, { path: safePath, content, action: 'update' });
      }
    } catch {
      // Skip invalid paths
    }
  }

  // Pattern 2: ```lang path=src/foo.ts (or file=src/foo.ts)
  const fenceAttrRegex = /```[a-zA-Z0-9_-]*\s+(?:path|file)=["']?([a-zA-Z0-9_./-]+\.[a-zA-Z0-9_-]+)["']?\s*\n([\s\S]*?)```/g;
  while ((match = fenceAttrRegex.exec(markdownText)) !== null) {
    const rawPath = match[1].trim();
    const content = match[2];
    try {
      const safePath = validateRepoFilePath(rawPath);
      if (content.trim().length > 0 && !results.has(safePath)) {
        results.set(safePath, { path: safePath, content, action: 'update' });
      }
    } catch {
      // Skip invalid paths
    }
  }

  return Array.from(results.values()).slice(0, 12);
}

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif']);
const CODE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.php', '.dart', '.go', '.rs', '.java',
  '.kt', '.swift', '.c', '.cpp', '.h', '.cs', '.rb', '.sql', '.json', '.yaml', '.yml', '.toml',
  '.xml', '.html', '.css', '.scss', '.sh', '.graphql', '.prisma', '.vue', '.svelte', '.dockerfile',
]);
const TEXT_EXTENSIONS = new Set(['.md', '.txt', '.csv', '.log', '.env.example']);

export async function parseUploadedFilePayload(input: {
  name: string;
  mimeType?: string;
  base64Data: string;
}): Promise<UploadedAttachment> {
  const safeName = path.basename((input.name || 'file').trim()).slice(0, 140) || 'attachment';
  const ext = path.extname(safeName).toLowerCase();
  const cleanBase64 = (input.base64Data || '').replace(/^data:[^;]+;base64,/, '').trim();
  if (!cleanBase64) {
    throw new Error(`Attachment "${safeName}" is empty.`);
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  const MAX_FILE_BYTES = 6 * 1024 * 1024;
  if (buffer.byteLength === 0 || buffer.byteLength > MAX_FILE_BYTES) {
    throw new Error(`Attachment "${safeName}" must be between 1 byte and 6 MB.`);
  }

  const id = `att_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
  const rawMime = (input.mimeType || '').toLowerCase();

  // 1. Images -> native Gemini multimodal inlineData
  if (IMAGE_EXTENSIONS.has(ext) || rawMime.startsWith('image/')) {
    const allowedImageMimes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
    const inferredMime =
      ext === '.png'
        ? 'image/png'
        : ext === '.webp'
          ? 'image/webp'
          : ext === '.gif'
            ? 'image/gif'
            : 'image/jpeg';
    const mimeType = allowedImageMimes.has(rawMime) ? rawMime : inferredMime;
    return {
      id,
      name: safeName,
      mimeType,
      sizeBytes: buffer.byteLength,
      kind: 'image',
      base64Data: cleanBase64,
    };
  }

  // 2. PDF -> native Gemini multimodal inlineData
  if (ext === '.pdf' || rawMime === 'application/pdf') {
    return {
      id,
      name: safeName,
      mimeType: 'application/pdf',
      sizeBytes: buffer.byteLength,
      kind: 'pdf',
      base64Data: cleanBase64,
    };
  }

  // 3. Word (.docx) -> mammoth server-side text extraction
  if (
    ext === '.docx' ||
    rawMime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    const extracted = await mammoth.extractRawText({ buffer });
    const textContent = (extracted.value || '').trim().slice(0, 24000);
    if (!textContent) {
      throw new Error(`Could not extract readable text from Word document "${safeName}".`);
    }
    return {
      id,
      name: safeName,
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: buffer.byteLength,
      kind: 'docx',
      textContent,
    };
  }

  // 4. Code & plain text files -> UTF-8 text extraction
  const isDockerfile = safeName.toLowerCase() === 'dockerfile' || safeName.toLowerCase() === 'makefile';
  if (CODE_EXTENSIONS.has(ext) || TEXT_EXTENSIONS.has(ext) || isDockerfile || rawMime.startsWith('text/')) {
    const kind: AttachmentKind = CODE_EXTENSIONS.has(ext) || isDockerfile ? 'code' : 'text';
    const textContent = buffer.toString('utf8').slice(0, 24000);
    return {
      id,
      name: safeName,
      mimeType: rawMime || 'text/plain',
      sizeBytes: buffer.byteLength,
      kind,
      textContent,
    };
  }

  throw new Error(
    `Unsupported file type "${safeName}". Supported types: PDF, Word (.docx), images (PNG/JPG/WEBP/GIF), and code/text files.`
  );
}

const BLOCKED_WORKSPACE_SEGMENTS = new Set(['node_modules', '.git', 'dist', '.env', '.env.local', 'firebase-applet-config.json']);

export function inspectApprovedWorkspace(relativeSubpath = ''): { files: string[]; preview: string } {
  const baseDir = path.resolve(process.cwd());
  const targetDir = relativeSubpath ? path.resolve(baseDir, relativeSubpath) : baseDir;

  if (targetDir !== baseDir && !targetDir.startsWith(baseDir + path.sep)) {
    throw new Error('Access denied: Path escapes approved workspace directory.');
  }

  const stat = fs.statSync(targetDir);
  if (stat.isFile()) {
    const baseName = path.basename(targetDir);
    if (baseName.startsWith('.env') || BLOCKED_WORKSPACE_SEGMENTS.has(baseName)) {
      throw new Error('Access denied: Sensitive configuration files cannot be inspected by agents.');
    }
    const content = fs.readFileSync(targetDir, 'utf8').slice(0, 12000);
    return { files: [path.relative(baseDir, targetDir)], preview: content };
  }

  const collected: string[] = [];
  const walk = (dir: string, depth: number) => {
    if (depth > 2 || collected.length >= 60) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.env') || BLOCKED_WORKSPACE_SEGMENTS.has(entry.name)) continue;
      const full = path.join(dir, entry.name);
      const rel = path.relative(baseDir, full);
      if (entry.isDirectory()) {
        collected.push(`${rel}/`);
        walk(full, depth + 1);
      } else {
        collected.push(rel);
      }
    }
  };
  walk(targetDir, 0);
  return { files: collected, preview: '' };
}

interface SecurityRule {
  id: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  regex: RegExp;
  recommendation: string;
}

const SECURITY_RULES: SecurityRule[] = [
  {
    id: 'SEC-001',
    severity: 'critical',
    title: 'Hardcoded API key or secret token detected',
    regex: /(AIza[0-9A-Za-z\-_]{20,}|sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|AKIA[0-9A-Z]{16})/,
    recommendation: 'Remove hardcoded secret immediately, rotate the key, and read it via server-side environment variables.',
  },
  {
    id: 'SEC-002',
    severity: 'high',
    title: 'Potential SQL injection via interpolated query string',
    regex: /(SELECT|INSERT|UPDATE|DELETE)\s+.+\$\{[^}]+\}|DB::raw\s*\([^)]*\$/i,
    recommendation: 'Use parameterized queries, prepared statements, or ORM query bindings instead of string interpolation.',
  },
  {
    id: 'SEC-003',
    severity: 'high',
    title: 'Unsafe HTML injection sink (XSS risk)',
    regex: /(dangerouslySetInnerHTML|\.innerHTML\s*=|document\.write\s*\()/,
    recommendation: 'Render untrusted data using framework text bindings or sanitize strictly with DOMPurify.',
  },
  {
    id: 'SEC-004',
    severity: 'high',
    title: 'Unsafe shell execution pattern',
    regex: /(child_process.*exec\(|shell:\s*true|os\.system\(|eval\()/,
    recommendation: 'Avoid shell execution with untrusted arguments; use safe array-based spawn APIs without shell interpolation.',
  },
  {
    id: 'SEC-005',
    severity: 'medium',
    title: 'Overly permissive wildcard CORS policy',
    regex: /Access-Control-Allow-Origin['":\s]+\*|origin:\s*['"]\*['"]/,
    recommendation: 'Restrict CORS origins to an explicit allowlist, especially on authenticated endpoints.',
  },
  {
    id: 'SEC-006',
    severity: 'medium',
    title: 'Container running with privileged or root directive',
    regex: /(USER\s+root|privileged:\s*true)/i,
    recommendation: 'Run containers as a dedicated non-root user and drop unnecessary Linux capabilities.',
  },
];

export function runStaticSecurityScan(sourceCode: string): SecurityFinding[] {
  const findings: SecurityFinding[] = [];
  const lines = sourceCode.split('\n');
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (const rule of SECURITY_RULES) {
      if (rule.regex.test(line)) {
        findings.push({
          ruleId: rule.id,
          severity: rule.severity,
          title: rule.title,
          line: i + 1,
          snippet: line.trim().slice(0, 140),
          recommendation: rule.recommendation,
        });
      }
    }
  }
  return findings;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

export function rankMemoriesByQuery(
  memories: MemoryRecord[],
  queryText: string,
  queryEmbedding: number[] | null,
  topK = 5
): MemoryRecord[] {
  const queryTerms = queryText
    .toLowerCase()
    .split(/\s+/)
    .filter((w) => w.length > 2);

  const scored = memories.map((mem) => {
    let vectorScore = 0;
    if (queryEmbedding && mem.embedding && mem.embedding.length > 0) {
      vectorScore = Math.max(0, cosineSimilarity(queryEmbedding, mem.embedding));
    }
    const haystack = `${mem.title} ${mem.content} ${mem.category}`.toLowerCase();
    const keywordMatches = queryTerms.reduce((acc, term) => (haystack.includes(term) ? acc + 1 : acc), 0);
    const lexicalScore = queryTerms.length > 0 ? keywordMatches / queryTerms.length : 0;
    const score = queryEmbedding && mem.embedding?.length ? vectorScore * 0.72 + lexicalScore * 0.28 : lexicalScore;
    return { ...mem, score: Number(score.toFixed(4)) };
  });

  return scored
    .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    .slice(0, topK);
}

const SENSITIVE_ACTION_PATTERN =
  /(git\s+push|merge\s+pull\s+request|merge\s+pr|deploy\s+to\s+production|production\s+deploy|drop\s+table|truncate\s+table|delete\s+database|rotate\s+secret)/i;

export function requiresHumanApprovalCheck(text: string): { required: boolean; reason: string } {
  const match = text.match(SENSITIVE_ACTION_PATTERN);
  if (!match) return { required: false, reason: '' };
  return {
    required: true,
    reason: `Sensitive operation detected ("${match[0]}"). Human approval is mandatory before proceeding.`,
  };
}
