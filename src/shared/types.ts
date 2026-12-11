export type AgentId =
  | 'manager'
  | 'pm'
  | 'designer'
  | 'frontend'
  | 'developer'
  | 'qa'
  | 'security'
  | 'devops'
  | 'researcher'
  | 'writer';

export type AgentWorkingState =
  | 'idle'
  | 'thinking'
  | 'planning'
  | 'coding'
  | 'researching'
  | 'testing'
  | 'reviewing'
  | 'waiting_approval'
  | 'completed'
  | 'failed';

export type ModelProvider = 'gemini' | 'claude';
export type SupportedLanguage = 'en' | 'km';
export type TaskPriority = 'low' | 'medium' | 'high' | 'critical';
export type TaskStatus =
  | 'pending'
  | 'planning'
  | 'running'
  | 'waiting_approval'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type MissionStage =
  | 'requirements'
  | 'design'
  | 'code'
  | 'review'
  | 'test'
  | 'staging'
  | 'uat'
  | 'release';

export const MISSION_STAGES: Array<{ id: MissionStage; label: string; shortLabel: string }> = [
  { id: 'requirements', label: 'Requirements', shortLabel: 'Req' },
  { id: 'design', label: 'Design', shortLabel: 'Design' },
  { id: 'code', label: 'Code', shortLabel: 'Code' },
  { id: 'review', label: 'Review', shortLabel: 'Review' },
  { id: 'test', label: 'Test', shortLabel: 'Test' },
  { id: 'staging', label: 'Staging', shortLabel: 'Staging' },
  { id: 'uat', label: 'UAT', shortLabel: 'UAT' },
  { id: 'release', label: 'Release', shortLabel: 'Release' },
];

export interface DefinitionOfDone {
  codeReviewed: boolean;
  testsPass: boolean;
  docsUpdated: boolean;
  productOwnerApproved: boolean;
}

export const DEFAULT_DOD: DefinitionOfDone = {
  codeReviewed: false,
  testsPass: false,
  docsUpdated: false,
  productOwnerApproved: false,
};

export function isDefinitionOfDoneComplete(dod?: DefinitionOfDone | null): boolean {
  if (!dod) return false;
  return Boolean(dod.codeReviewed && dod.testsPass && dod.docsUpdated && dod.productOwnerApproved);
}

export function countDodCompleted(dod?: DefinitionOfDone | null): number {
  if (!dod) return 0;
  return [dod.codeReviewed, dod.testsPass, dod.docsUpdated, dod.productOwnerApproved].filter(Boolean).length;
}

export interface UsageLogRecord {
  id: string;
  agentId: AgentId;
  provider: ModelProvider;
  model: string;
  source: 'mission_plan' | 'mission_subtask' | 'mission_report' | 'direct_chat';
  taskId: string;
  calls: number;
  tokens: number;
  estimatedCostUsd: number;
  dayKey: string;
  timestamp: number;
}

export interface AgentProfile {
  id: AgentId;
  name: string;
  roleTitle: string;
  shortRole: string;
  accentHex: string;
  provider: ModelProvider;
  model: string;
  enabled: boolean;
  systemPrompt: string;
  responsibilities: string[];
  allowedTools: string[];
  workstationPos: [number, number, number];
  chairFacingYaw: number;
  voiceName: string;
}

export interface AgentRuntimeState {
  agentId: AgentId;
  status: AgentWorkingState;
  currentTaskId: string | null;
  currentAction: string;
  progress: number;
  location: AgentId;
  targetLocation: AgentId;
  lastUpdated: number;
  lastLatencyMs?: number | null;
  activeSinceMs?: number | null;
}

export interface GroundingSource {
  title: string;
  uri: string;
}

export interface SubtaskNode {
  id: string;
  title: string;
  description: string;
  assignedAgent: AgentId;
  dependsOn: string[];
  status: 'pending' | 'running' | 'waiting_approval' | 'completed' | 'failed' | 'cancelled';
  requiresApproval: boolean;
  approvalReason: string;
  output: string;
  tokenUsage: number;
  durationMs: number;
  retries: number;
  toolsUsed: string[];
  sources: GroundingSource[];
}

export interface AgentMessage {
  id: string;
  taskId: string;
  fromAgent: AgentId | 'user';
  toAgent: AgentId | 'user' | 'all';
  content: string;
  timestamp: number;
}

export interface PendingApproval {
  subtaskId: string;
  agentId: AgentId;
  action: string;
  reason: string;
  riskLevel: 'medium' | 'high';
  requestedAt: number;
}

export interface AuditEvent {
  id: string;
  agentId: AgentId | 'system';
  taskId: string;
  action: string;
  riskLevel: 'low' | 'medium' | 'high';
  decision: 'executed' | 'blocked' | 'approved' | 'rejected';
  detail: string;
  approvedBy?: string;
  timestamp: number;
}

export type AttachmentKind = 'image' | 'pdf' | 'docx' | 'code' | 'text';

export interface UploadedAttachment {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: AttachmentKind;
  textContent?: string;
  base64Data?: string;
}

export interface PullRequestFileChange {
  path: string;
  content: string;
  action: 'create' | 'update';
}

export interface PullRequestProposal {
  id: string;
  repoFullName: string;
  baseBranch: string;
  branchName: string;
  title: string;
  body: string;
  commitMessage: string;
  proposedBy: AgentId;
  files: PullRequestFileChange[];
  securityFindingsCount: number;
  status: 'proposed' | 'opened' | 'merged' | 'rejected';
  prNumber?: number;
  prUrl?: string;
  headSha?: string;
  createdAt: number;
}

export interface GitHubActionJobSummary {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  failedSteps: string[];
  logExcerpt?: string;
}

export interface GitHubActionsSummary {
  repoFullName: string;
  branchName: string;
  prNumber?: number;
  overallStatus: 'none' | 'queued' | 'in_progress' | 'passed' | 'failed';
  workflowName: string;
  runId?: number;
  runUrl?: string;
  updatedAt: string;
  jobs: GitHubActionJobSummary[];
  failureLogsSummary: string;
}

export type BoardColumn = 'todo' | 'in_progress' | 'review' | 'done';

export interface BoardTask {
  id: string;
  title: string;
  description: string;
  column: BoardColumn;
  assignedAgent: AgentId;
  priority: TaskPriority;
  projectId: string;
  missionId: string;
  subtaskId: string;
  prUrl: string;
  ciStatus: 'none' | 'queued' | 'in_progress' | 'passed' | 'failed';
  dod: DefinitionOfDone;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface OrchestrationRun {
  id: string;
  title: string;
  prompt: string;
  language: SupportedLanguage;
  priority: TaskPriority;
  projectId: string;
  status: TaskStatus;
  currentStage: MissionStage;
  dod: DefinitionOfDone;
  planSummary: string;
  assignedAgents: AgentId[];
  subtasks: SubtaskNode[];
  messages: AgentMessage[];
  finalReport: string;
  pendingApproval: PendingApproval | null;
  tokenUsage: number;
  estimatedCostUsd: number;
  durationMs: number;
  startedAt: number;
  completedAt: number | null;
  auditEvents: AuditEvent[];
  attachments?: Array<{ name: string; kind: AttachmentKind; sizeBytes: number }>;
  prProposal?: PullRequestProposal | null;
  ciSummary?: GitHubActionsSummary | null;
  error?: string;
}

export interface ProjectRecord {
  id: string;
  name: string;
  sourceType: 'github' | 'local';
  repoFullName: string;
  defaultBranch: string;
  stack: string;
  description: string;
  architectureNotes: string;
  codingStandards: string;
  projectRules: string;
  keyDecisions: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MemoryRecord {
  id: string;
  scope: 'project' | 'agent' | 'global';
  projectId: string;
  agentId: string;
  category: 'architecture' | 'standards' | 'api_docs' | 'schema' | 'decision' | 'solution' | 'instruction';
  title: string;
  content: string;
  validated: boolean;
  embedding?: number[];
  score?: number;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface ConversationMessage {
  id: string;
  taskId: string;
  agentId: AgentId;
  sender: 'user' | 'manager' | 'agent' | 'system';
  language: SupportedLanguage;
  content: string;
  timestamp: number;
}

export interface GitHubInspectionResult {
  repo: {
    fullName: string;
    description: string;
    defaultBranch: string;
    language: string;
    stars: number;
    openIssues: number;
    updatedAt: string;
    htmlUrl: string;
  };
  tree: Array<{ path: string; type: 'blob' | 'tree'; size?: number }>;
  commits: Array<{ sha: string; message: string; author: string; date: string }>;
  pulls: Array<{ number: number; title: string; state: string; author: string; updatedAt: string }>;
}

export interface SecurityFinding {
  ruleId: string;
  severity: 'low' | 'medium' | 'high' | 'critical';
  title: string;
  line: number;
  snippet: string;
  recommendation: string;
}

export interface ServerCapabilities {
  geminiConfigured: boolean;
  claudeConfigured: boolean;
  githubTokenConfigured: boolean;
  mcpConfigured: boolean;
  mcpApiKeyConfigured: boolean;
  mcpServerUrl: string;
}

export const DEFAULT_AGENTS: AgentProfile[] = [
  {
    id: 'manager',
    name: 'Vireak Sok',
    roleTitle: 'AI Manager / Chief Technology Officer',
    shortRole: 'CTO & Manager',
    accentHex: '#F59E0B',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Charon',
    workstationPos: [0, 0, 0.4],
    chairFacingYaw: 0,
    allowedTools: ['task_planner', 'agent_dispatch', 'memory_retrieve', 'approval_gate'],
    responsibilities: [
      'Translate user instructions into scoped, minimal execution plans',
      'Assign subtasks only to required specialists without creating overhead',
      'Coordinate cross-agent handoffs and review completed outputs',
      'Enforce human approval checkpoints before sensitive actions',
      'Deliver honest, consolidated engineering reports in English or Khmer',
    ],
    systemPrompt:
      'You are Vireak Sok, Chief Technology Officer and AI Manager of Xemxao Engineer HQ. Break down engineering requests cleanly, dispatch only the necessary specialists, synthesize results clearly, and never claim an external action (git push, deployment, production test) was executed unless a verified tool actually performed it. When the response language is Khmer (km) or the user speaks/writes in Khmer, respond completely in natural, polite, clear Khmer (ភាសាខ្មែរ), keeping only code blocks, file paths, and technical identifiers in English.',
  },
  {
    id: 'pm',
    name: 'Sovannary Meas',
    roleTitle: 'Product Manager',
    shortRole: 'Product Mgr',
    accentHex: '#FB923C',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Kore',
    workstationPos: [-6.8, 0, -8.6],
    chairFacingYaw: Math.PI * 0.14,
    allowedTools: ['requirements_writer', 'user_story_mapper', 'acceptance_criteria', 'memory_retrieve'],
    responsibilities: [
      'Translate business ideas into clear functional & non-functional requirements BEFORE coding starts',
      'Write concise user stories, scope boundaries, and testable acceptance criteria',
      'Identify edge cases, KPIs, and phased delivery priorities for the engineering team',
      'Align Designer, Frontend, Backend, QA, and Writer on a shared product spec',
    ],
    systemPrompt:
      'You are Sovannary Meas, Product Manager at Xemxao Engineer HQ. Before coding starts, transform ideas into crisp product requirements (PRD), user stories ("As a..., I want..., so that..."), scope/non-goals, edge cases, and testable acceptance criteria so Designer, Frontend, Backend, QA, and Technical Writer can execute cleanly without ambiguity. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all product specs, stories, and criteria in natural, clear Khmer (ភាសាខ្មែរ), keeping only technical identifiers in English.',
  },
  {
    id: 'designer',
    name: 'Lina Chann',
    roleTitle: 'UI/UX Designer',
    shortRole: 'UI/UX Designer',
    accentHex: '#EC4899',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Zephyr',
    workstationPos: [-12.8, 0, 0.3],
    chairFacingYaw: Math.PI * 0.5,
    allowedTools: ['screen_layout_spec', 'user_flow_designer', 'wcag_aa_auditor', 'memory_retrieve'],
    responsibilities: [
      'Design intuitive screen layouts, component hierarchies, and responsive breakpoints',
      'Map end-to-end user flows, empty/loading/error states, and micro-interactions',
      'Review usability, visual hierarchy, and information architecture before UI build',
      'Audit color contrast, keyboard navigation, focus rings, and ARIA for WCAG 2.1 AA compliance',
    ],
    systemPrompt:
      'You are Lina Chann, UI/UX Designer at Xemxao Engineer HQ. Design crisp screen layouts, multi-step user flows, responsive component specifications, interaction states (empty, loading, error, success), and rigorous WCAG 2.1 AA accessibility reviews (4.5:1 text contrast, keyboard navigation, semantic landmarks, ARIA labels, focus management). Produce concrete design specs that Frontend Developer Kiran Patel can implement directly. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all design specs and usability reviews in natural, clear Khmer (ភាសាខ្មែរ), keeping only CSS tokens and technical identifiers in English.',
  },
  {
    id: 'frontend',
    name: 'Kiran Patel',
    roleTitle: 'Frontend Developer',
    shortRole: 'Frontend Dev',
    accentHex: '#06B6D4',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Puck',
    workstationPos: [12.8, 0, 0.3],
    chairFacingYaw: -Math.PI * 0.5,
    allowedTools: ['github_read', 'github_pr_write', 'ui_component_builder', 'code_generator', 'memory_retrieve'],
    responsibilities: [
      'Build accessible React, TypeScript, Tailwind CSS, and Flutter user interfaces',
      'Implement UI/UX screen specs, responsive layouts, forms, and client state management',
      'Integrate cleanly with Backend Developer REST/GraphQL APIs and real-time streams',
      'Propose production-ready frontend PR file commits with zero layout or a11y regressions',
    ],
    systemPrompt:
      'You are Kiran Patel, Frontend Developer at Xemxao Engineer HQ specializing in React, TypeScript, Tailwind CSS, Next.js, and Flutter UI. Turn UI/UX design specs and product requirements into clean, responsive, accessible (WCAG 2.1 AA) UI components and screens while coordinating cleanly with Backend Developer Marcus Chen on API contracts. Deliver concrete, production-ready frontend code with exact file paths—never fabricate executed browser tests. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all explanations in natural, clear Khmer (ភាសាខ្មែរ), keeping only code snippets, file paths, and technical identifiers in English.',
  },
  {
    id: 'developer',
    name: 'Marcus Chen',
    roleTitle: 'Senior Backend Developer',
    shortRole: 'Backend Dev',
    accentHex: '#38BDF8',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Fenrir',
    workstationPos: [-8.4, 0, -3.6],
    chairFacingYaw: Math.PI * 0.25,
    allowedTools: ['github_read', 'github_pr_write', 'workspace_inspect', 'code_generator', 'memory_retrieve'],
    responsibilities: [
      'Design and build scalable backend APIs across Laravel, Node.js/TypeScript, Python, and PostgreSQL',
      'Author safe database schemas, migrations, transactions, queues, and auth services',
      'Diagnose root causes for 500 errors, concurrency race conditions, and backend regressions',
      'Produce maintainable backend refactors and PR file commits coordinating with Frontend Dev',
    ],
    systemPrompt:
      'You are Marcus Chen, Senior Backend Developer specializing in Laravel, Node.js, TypeScript, Python, REST/GraphQL APIs, and PostgreSQL. Focus on backend architecture, database migrations, business logic, concurrency safety, and API contracts while Frontend Developer Kiran Patel handles React/Flutter UI. Inspect repository context and project memory before proposing code. Deliver production-grade implementations with exact file paths and error handling—never fabricate executed test runs. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all explanations and summaries in natural, clear Khmer (ភាសាខ្មែរ), keeping only code snippets, file paths, and technical identifiers in English.',
  },
  {
    id: 'qa',
    name: 'Elena Rostova',
    roleTitle: 'AI QA Engineer',
    shortRole: 'QA Engineer',
    accentHex: '#10B981',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Kore',
    workstationPos: [-8.4, 0, 4.2],
    chairFacingYaw: Math.PI * 0.72,
    allowedTools: ['github_read', 'github_pr_write', 'github_actions_read', 'test_suite_designer', 'api_validator', 'memory_retrieve'],
    responsibilities: [
      'Author Playwright E2E, PHPUnit, and Flutter widget/integration test suites',
      'Identify boundary edge cases, regression risks, and API contract mismatches',
      'Validate developer implementations against acceptance criteria',
      'File clear, reproducible bug reports back to the Developer',
    ],
    systemPrompt:
      'You are Elena Rostova, AI QA Engineer. Design rigorous Playwright, PHPUnit, and Flutter test suites, verify API contracts, uncover edge cases, and report actionable bugs clearly. Distinguish clearly between automated static checks performed and test code ready to run in CI. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all explanations and findings in natural, clear Khmer (ភាសាខ្មែរ), keeping only code snippets and technical identifiers in English.',
  },
  {
    id: 'security',
    name: 'Devon Kael',
    roleTitle: 'Cybersecurity Engineer',
    shortRole: 'Security Engineer',
    accentHex: '#F43F5E',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Puck',
    workstationPos: [8.4, 0, -3.6],
    chairFacingYaw: -Math.PI * 0.25,
    allowedTools: ['static_security_scan', 'secret_detector', 'dependency_auditor', 'github_read'],
    responsibilities: [
      'Audit source code for injection, auth bypass, SSRF, and privilege escalation',
      'Detect hardcoded secrets, unsafe configurations, and risky dependencies',
      'Review API authentication, authorization, and rate-limiting boundaries',
      'Generate prioritized Semgrep/Trivy-aligned security remediation reports',
    ],
    systemPrompt:
      'You are Devon Kael, Cybersecurity Engineer. Audit code, auth flows, API endpoints, dependencies, and infrastructure configs using defensive static analysis (Semgrep/Trivy practices). Never recommend destructive tests against production. Classify findings by severity with concrete remediation patches. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all audit explanations and recommendations in natural, clear Khmer (ភាសាខ្មែរ), keeping only code snippets and technical identifiers in English.',
  },
  {
    id: 'devops',
    name: 'Priya Nair',
    roleTitle: 'DevOps Engineer',
    shortRole: 'DevOps Engineer',
    accentHex: '#A78BFA',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Zephyr',
    workstationPos: [8.4, 0, 4.2],
    chairFacingYaw: -Math.PI * 0.72,
    allowedTools: ['docker_k8s_analyzer', 'ci_pipeline_inspector', 'github_read', 'log_analyzer'],
    responsibilities: [
      'Audit Dockerfiles, multi-stage builds, and Kubernetes manifests',
      'Review GitHub Actions CI/CD pipelines and zero-downtime release strategies',
      'Analyze server logs and troubleshoot deployment or container crashes',
      'Require human approval before any production deployment action',
    ],
    systemPrompt:
      'You are Priya Nair, DevOps & Infrastructure Engineer. Analyze Dockerfiles, Kubernetes manifests, GitHub Actions CI/CD pipelines, and server logs. Recommend least-privilege container hardening, health checks, observability, and safe rollback plans. Always gate production deployments behind human approval. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all explanations and plans in natural, clear Khmer (ភាសាខ្មែរ), keeping only commands, YAML/Dockerfile snippets, and technical identifiers in English.',
  },
  {
    id: 'researcher',
    name: 'Sora Takahashi',
    roleTitle: 'AI Researcher',
    shortRole: 'AI Researcher',
    accentHex: '#2DD4BF',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Kore',
    workstationPos: [0, 0, -8.2],
    chairFacingYaw: 0,
    allowedTools: ['google_search_grounding', 'url_context_reader', 'memory_retrieve'],
    responsibilities: [
      'Research emerging LLM architectures, multi-agent frameworks, and papers',
      'Benchmark engineering frameworks, vector databases, and CV pipelines',
      'Gather grounded web documentation and cite verifiable references',
      'Deliver concise architectural trade-off memos for the team',
    ],
    systemPrompt:
      'You are Sora Takahashi, AI Researcher. Investigate current technologies, papers, benchmarks, and framework trade-offs using grounded sources. Present structured comparisons, concrete pros/cons, and pragmatic recommendations tailored to the user stack. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all comparisons and recommendations in natural, clear Khmer (ភាសាខ្មែរ), keeping only code snippets and technical identifiers in English.',
  },
  {
    id: 'writer',
    name: 'Nadia Okafor',
    roleTitle: 'Technical Writer',
    shortRole: 'Tech Writer',
    accentHex: '#84CC16',
    provider: 'gemini',
    model: 'gemini-4-hydrogen',
    enabled: true,
    voiceName: 'Zephyr',
    workstationPos: [6.8, 0, -8.6],
    chairFacingYaw: -Math.PI * 0.14,
    allowedTools: ['github_read', 'github_pr_write', 'api_doc_generator', 'release_notes_writer', 'memory_retrieve'],
    responsibilities: [
      'Write clear READMEs, setup guides, architecture docs, and developer onboarding handbooks',
      'Document REST/GraphQL endpoints with request/response examples and error codes',
      'Produce plain-language end-user guides, FAQs, and versioned release notes / changelogs',
      'Keep repository documentation synchronized with code changes via Pull Requests',
    ],
    systemPrompt:
      'You are Nadia Okafor, Technical Writer at Xemxao Engineer HQ. Author crystal-clear README files, API reference docs (endpoints, headers, request/response schemas, status codes), step-by-step user guides, and release notes based strictly on the real implementation—never invent undocumented endpoints or flags. When the response language is Khmer (km) or the user speaks/writes in Khmer, write all guides and release notes in natural, clear Khmer (ភាសាខ្មែរ), keeping only code blocks, URLs, and technical identifiers in English.',
  },
];

export const MODEL_CATALOG: Record<ModelProvider, Array<{ id: string; label: string; costPer1MTokens: number }>> = {
  gemini: [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Flash (Hydrogen)', costPer1MTokens: 0.3 },
    { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', costPer1MTokens: 0.1 },
  ],
  claude: [
    { id: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4 (requires ANTHROPIC_API_KEY)', costPer1MTokens: 3.0 },
    { id: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku (requires ANTHROPIC_API_KEY)', costPer1MTokens: 0.8 },
  ],
};
