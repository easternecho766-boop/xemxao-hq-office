import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
  type Part,
} from '@google/genai';
import type { GroundingSource, ModelProvider, SupportedLanguage, UploadedAttachment } from '../shared/types.ts';
import { MODEL_CATALOG } from '../shared/types.ts';

const ALLOWED_GEMINI_MODELS = new Set(['gemini-4-hydrogen', 'gemini-3.1-flash-lite']);

let sharedAi: GoogleGenAI | null = null;
let sharedTtsAi: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedAi;
}

function getTtsGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured. Please check Settings > Secrets.');
  }
  if (!sharedTtsAi) {
    sharedTtsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return sharedTtsAi;
}

export function getServerCapabilities() {
  const mcpApiKeyConfigured = Boolean(
    process.env.MCP_API_KEY &&
      process.env.MCP_API_KEY.trim().length >= 12 &&
      process.env.MCP_API_KEY.trim() !== 'MY_MCP_API_KEY'
  );
  const explicitMcpUrl = process.env.MCP_SERVER_URL?.trim() || '';
  const appUrl = process.env.APP_URL?.trim() || '';
  const mcpServerUrl = /^https?:\/\//i.test(explicitMcpUrl)
    ? explicitMcpUrl
    : /^https?:\/\//i.test(appUrl) && appUrl !== 'MY_APP_URL'
      ? `${appUrl.replace(/\/+$/, '')}/mcp`
      : '';

  return {
    geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
    claudeConfigured: Boolean(process.env.ANTHROPIC_API_KEY && process.env.ANTHROPIC_API_KEY.trim().length > 0),
    githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_TOKEN.trim().length > 0),
    mcpConfigured: mcpApiKeyConfigured,
    mcpApiKeyConfigured,
    mcpServerUrl,
  };
}

export function estimateCostUsd(provider: ModelProvider, model: string, totalTokens: number): number {
  const catalog = MODEL_CATALOG[provider] ?? MODEL_CATALOG.gemini;
  const entry = catalog.find((item) => item.id === model) ?? catalog[0];
  return Number(((totalTokens / 1_000_000) * entry.costPer1MTokens).toFixed(6));
}

export interface ToolCallTrace {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  error?: string;
}

export interface CompletionRequest {
  provider: ModelProvider;
  model: string;
  systemInstruction: string;
  prompt: string;
  attachments?: UploadedAttachment[];
  responseSchema?: Record<string, unknown>;
  useSearch?: boolean;
  functionDeclarations?: FunctionDeclaration[];
  onExecuteTool?: (
    name: string,
    args: Record<string, unknown>
  ) => Promise<{ ok: boolean; data?: unknown; error?: string }>;
  maxToolRounds?: number;
  thinkingLevel?: 'low' | 'medium' | 'high';
  signal?: AbortSignal;
}

export interface CompletionResult {
  text: string;
  totalTokens: number;
  estimatedCostUsd: number;
  sources: GroundingSource[];
  providerUsed: ModelProvider;
  modelUsed: string;
  toolTraces: ToolCallTrace[];
}

export async function generateModelCompletion(req: CompletionRequest): Promise<CompletionResult> {
  if (req.signal?.aborted) {
    throw new Error('Task cancelled');
  }

  const attachments = (req.attachments ?? []).slice(0, 4);
  const textAttachmentBlocks = attachments
    .filter((a) => a.textContent && a.textContent.trim().length > 0)
    .map((a) => `\n\n--- ATTACHED FILE: ${a.name} (${a.kind.toUpperCase()}) ---\n${a.textContent}\n--- END FILE: ${a.name} ---`)
    .join('');

  const fullPromptText = `${req.prompt}${textAttachmentBlocks}`;

  if (req.provider === 'claude') {
    const anthropicKey = process.env.ANTHROPIC_API_KEY;
    if (!anthropicKey) {
      throw new Error(
        'ANTHROPIC_API_KEY is not set in server secrets. Configure ANTHROPIC_API_KEY or switch this agent to Gemini in Agent Management.'
      );
    }
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: req.model || 'claude-sonnet-4-20250514',
        max_tokens: 4096,
        system: req.systemInstruction,
        messages: [{ role: 'user', content: fullPromptText }],
      }),
      signal: req.signal,
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`Claude API error (${response.status}): ${errText.slice(0, 300)}`);
    }

    const data = (await response.json()) as {
      content?: Array<{ type: string; text?: string }>;
      usage?: { input_tokens?: number; output_tokens?: number };
    };
    const text = (data.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text)
      .join('\n');
    const totalTokens = (data.usage?.input_tokens ?? 0) + (data.usage?.output_tokens ?? 0);
    return {
      text,
      totalTokens,
      estimatedCostUsd: estimateCostUsd('claude', req.model, totalTokens),
      sources: [],
      providerUsed: 'claude',
      modelUsed: req.model,
      toolTraces: [],
    };
  }

  const ai = getGeminiClient();
  const safeModel = ALLOWED_GEMINI_MODELS.has(req.model) ? req.model : 'gemini-4-hydrogen';

  const config: Record<string, unknown> = {
    systemInstruction: req.systemInstruction,
  };

  if (safeModel === 'gemini-4-hydrogen') {
    const levelMap: Record<'low' | 'medium' | 'high', ThinkingLevel> = {
      low: ThinkingLevel.LOW,
      medium: ThinkingLevel.MEDIUM,
      high: ThinkingLevel.HIGH,
    };
    config.thinkingConfig = {
      thinkingLevel: levelMap[req.thinkingLevel ?? 'low'],
    };
  }

  const functionDeclarations =
    !req.responseSchema && Array.isArray(req.functionDeclarations) ? req.functionDeclarations : [];

  if (req.responseSchema) {
    config.responseMimeType = 'application/json';
    config.responseSchema = req.responseSchema;
  } else if (req.useSearch && functionDeclarations.length > 0) {
    config.tools = [{ googleSearch: {} }, { functionDeclarations }];
    config.toolConfig = { includeServerSideToolInvocations: true };
  } else if (functionDeclarations.length > 0) {
    config.tools = [{ functionDeclarations }];
  } else if (req.useSearch) {
    config.tools = [{ googleSearch: {} }];
  }

  const binaryParts: Part[] = attachments
    .filter((a) => (a.kind === 'image' || a.kind === 'pdf') && a.base64Data)
    .map((a) => ({
      inlineData: {
        mimeType: a.mimeType,
        data: a.base64Data!,
      },
    }));

  const userParts: Part[] =
    binaryParts.length > 0
      ? [
          ...binaryParts,
          {
            text: `${fullPromptText}\n\n[Attached binary files included directly above for visual/document reading: ${attachments
              .filter((a) => a.kind === 'image' || a.kind === 'pdf')
              .map((a) => a.name)
              .join(', ')}]`,
          },
        ]
      : [{ text: fullPromptText }];

  const conversationContents: Content[] = [{ role: 'user', parts: userParts }];
  const maxRounds = Math.max(1, Math.min(8, req.maxToolRounds ?? 5));
  const toolTraces: ToolCallTrace[] = [];
  const allSources: GroundingSource[] = [];
  const seenSourceUris = new Set<string>();
  let totalTokens = 0;
  let finalText = '';

  const invokeGemini = async (contents: Content[]) => {
    const generatePromise = ai.models.generateContent({
      model: safeModel,
      contents,
      config,
    });

    if (!req.signal) {
      return generatePromise;
    }

    return new Promise<Awaited<typeof generatePromise>>((resolve, reject) => {
      if (req.signal?.aborted) {
        reject(new Error('Task cancelled'));
        return;
      }
      const onAbort = () => reject(new Error('Task cancelled'));
      req.signal?.addEventListener('abort', onAbort, { once: true });
      generatePromise.then(
        (res) => {
          req.signal?.removeEventListener('abort', onAbort);
          resolve(res);
        },
        (err) => {
          req.signal?.removeEventListener('abort', onAbort);
          reject(err);
        }
      );
    });
  };

  for (let round = 0; round < maxRounds; round += 1) {
    if (req.signal?.aborted) {
      throw new Error('Task cancelled');
    }

    const response = await invokeGemini(conversationContents);
    if (req.signal?.aborted) {
      throw new Error('Task cancelled');
    }

    const roundTokens =
      response.usageMetadata?.totalTokenCount ??
      (response.usageMetadata?.promptTokenCount ?? 0) + (response.usageMetadata?.candidatesTokenCount ?? 0);
    totalTokens += roundTokens;

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    for (const chunk of chunks) {
      const web = (chunk as { web?: { uri?: string; title?: string } }).web;
      if (web?.uri && web.uri.startsWith('http') && !seenSourceUris.has(web.uri)) {
        seenSourceUris.add(web.uri);
        allSources.push({
          uri: web.uri,
          title: web.title || web.uri,
        });
      }
    }

    const functionCalls = response.functionCalls;
    const modelContent = response.candidates?.[0]?.content;

    if (!functionCalls || functionCalls.length === 0 || !req.onExecuteTool || !modelContent) {
      finalText = (response.text ?? '').trim();
      break;
    }

    // Preserve exact model turn (including functionCall parts & Gemini 4 thought signatures)
    conversationContents.push(modelContent);

    const responseParts: Part[] = [];
    for (const fc of functionCalls) {
      if (req.signal?.aborted) {
        throw new Error('Task cancelled');
      }
      const toolName = fc.name || 'unknown_tool';
      const toolArgs = (fc.args && typeof fc.args === 'object' ? fc.args : {}) as Record<string, unknown>;
      const outcome = await req.onExecuteTool(toolName, toolArgs);
      toolTraces.push({
        name: toolName,
        args: toolArgs,
        ok: outcome.ok,
        ...(outcome.error ? { error: outcome.error } : {}),
      });
      responseParts.push({
        functionResponse: {
          ...(fc.id ? { id: fc.id } : {}),
          name: toolName,
          response: outcome.ok
            ? { ok: true, result: outcome.data ?? {} }
            : { ok: false, error: outcome.error || 'Tool execution failed.' },
        },
      });
    }

    conversationContents.push({ role: 'user', parts: responseParts });

    // If this was the final allowed round, do one wrap-up call without tools so the model can summarize
    if (round === maxRounds - 1) {
      const finalResp = await invokeGemini(conversationContents);
      const wrapTokens =
        finalResp.usageMetadata?.totalTokenCount ??
        (finalResp.usageMetadata?.promptTokenCount ?? 0) + (finalResp.usageMetadata?.candidatesTokenCount ?? 0);
      totalTokens += wrapTokens;
      finalText = (finalResp.text ?? '').trim();
    }
  }

  const effectiveTokens = totalTokens || Math.ceil((req.prompt.length + finalText.length) / 4);
  return {
    text: finalText,
    totalTokens: effectiveTokens,
    estimatedCostUsd: estimateCostUsd('gemini', safeModel, effectiveTokens),
    sources: allSources,
    providerUsed: 'gemini',
    modelUsed: safeModel,
    toolTraces,
  };
}

export async function generateTextEmbedding(text: string): Promise<number[]> {
  const ai = getGeminiClient();
  const clipped = text.slice(0, 6000);
  const result = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents: clipped,
  });
  const values = result.embeddings?.[0]?.values ?? [];
  // Keep compact 256-dim normalized prefix (Matryoshka compatible) so Firestore docs stay compact and fast
  return values.slice(0, 256).map((v) => Number(v.toFixed(5)));
}

function cleanTextForSpeech(raw: string, language: SupportedLanguage): string {
  const codeNote = language === 'km' ? ' សូមមើលកូដលម្អិតនៅលើអេក្រង់។ ' : ' See the code snippet on screen. ';
  return raw
    .replace(/```[\s\S]*?```/g, codeNote)
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^[-*•]\s+/gm, '')
    .replace(/[*_~>|#]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1100);
}

export async function transcribeAudioBase64(
  base64Audio: string,
  mimeType: string,
  language: SupportedLanguage
): Promise<string> {
  const ai = getGeminiClient();
  const langPrompt =
    language === 'km'
      ? 'Transcribe this spoken audio accurately. The speaker may speak Khmer (ភាសាខ្មែរ), English, or mix Khmer and English software engineering terms (such as API, React, Laravel, Flutter, Docker, PostgreSQL). Preserve Khmer script accurately for Khmer speech and preserve technical terms. Output ONLY the clean transcript text without commentary.'
      : 'Transcribe this spoken audio accurately. The speaker may speak English or Khmer (ភាសាខ្មែរ) and mix software engineering terms. Output ONLY the clean transcript text without commentary.';

  const response = await ai.models.generateContent({
    model: 'gemini-3.5-transcribe',
    contents: {
      parts: [
        {
          inlineData: {
            mimeType: mimeType || 'audio/webm',
            data: base64Audio,
          },
        },
        { text: langPrompt },
      ],
    },
  });

  return (response.text ?? '').trim();
}

export async function synthesizeSpeechWavBase64(
  text: string,
  voiceName = 'Charon',
  language: SupportedLanguage = 'en'
): Promise<string> {
  const ttsAi = getTtsGeminiClient();
  const containsKhmer = /[\u1780-\u17FF]/.test(text);
  const effectiveLang: SupportedLanguage = language === 'km' || containsKhmer ? 'km' : 'en';
  const cleaned = cleanTextForSpeech(text, effectiveLang);
  if (!cleaned) {
    throw new Error('No speakable text available for speech synthesis.');
  }

  const style =
    effectiveLang === 'km'
      ? 'Speak naturally, warmly, politely, and clearly in Khmer (ភាសាខ្មែរ), pronouncing software engineering terms cleanly'
      : 'Clear, calm, articulate software engineer briefing a teammate';

  const allowedVoices = new Set(['Puck', 'Charon', 'Kore', 'Fenrir', 'Zephyr']);
  const safeVoice = allowedVoices.has(voiceName) ? voiceName : 'Charon';

  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleaned,
            speechMetadata: { style },
          } as unknown as { text: string },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: safeVoice },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('Speech synthesis returned empty audio payload.');
  }
  return base64Audio;
}

export const PLANNER_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    directReply: {
      type: Type.STRING,
      description:
        'If the user is asking a conversational question, greeting, daily status check (e.g. "is there anything to do today?"), or quick clarification that does NOT need multi-agent engineering subtasks, write the complete helpful answer directly here in the user language and leave subtasks empty. Otherwise leave this empty string "".',
    },
    planSummary: {
      type: Type.STRING,
      description: 'Concise 1-2 sentence summary of the execution plan (or brief greeting summary if directReply is used) in the user language.',
    },
    subtasks: {
      type: Type.ARRAY,
      description: 'Ordered list of minimal necessary subtasks (0 items if directReply answers completely, or 1 to 6 items for real engineering work). Do not add unnecessary agents for simple questions.',
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING, description: 'Short alphanumeric id like step_1' },
          title: { type: Type.STRING, description: 'Short action title' },
          description: { type: Type.STRING, description: 'Concrete instructions for the specialist agent' },
          assignedAgent: {
            type: Type.STRING,
            description: 'One of: manager, pm, designer, frontend, developer, qa, security, devops, researcher, writer',
          },
          dependsOn: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'IDs of prerequisite subtasks that must finish before this starts',
          },
          requiresApproval: {
            type: Type.BOOLEAN,
            description:
              'True ONLY if this step involves sensitive operations like git push, PR merge, production deployment, destructive DB change, or credential rotation.',
          },
          approvalReason: {
            type: Type.STRING,
            description: 'Why human approval is required (empty string if requiresApproval is false)',
          },
        },
        required: ['id', 'title', 'description', 'assignedAgent', 'dependsOn', 'requiresApproval', 'approvalReason'],
      },
    },
  },
  required: ['directReply', 'planSummary', 'subtasks'],
};
