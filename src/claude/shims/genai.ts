// Claude edition stand-in for '@google/genai'. The agent tool declarations only need the
// schema type names; here they are plain JSON Schema words so they can go straight to Claude.

export const Type = {
  TYPE_UNSPECIFIED: 'string',
  STRING: 'string',
  NUMBER: 'number',
  INTEGER: 'integer',
  BOOLEAN: 'boolean',
  ARRAY: 'array',
  OBJECT: 'object',
  NULL: 'null',
} as const;

export const ThinkingLevel = {
  LOW: 'low',
  MEDIUM: 'medium',
  HIGH: 'high',
} as const;

export interface FunctionDeclaration {
  name?: string;
  description?: string;
  parameters?: unknown;
}

export type Content = { role?: string; parts?: Part[] };
export type Part = { text?: string; inlineData?: { mimeType: string; data: string } };

export class GoogleGenAI {
  constructor() {
    throw new Error('Gemini is not used in the Claude edition.');
  }
}
