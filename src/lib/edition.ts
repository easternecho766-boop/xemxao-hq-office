// Which build is running: the original Node/Gemini HQ, or the Claude edition that runs
// as a Claude artifact (set at build time by vite.claude.config.ts).
export const IS_CLAUDE_EDITION: boolean = import.meta.env.VITE_HQ_EDITION === 'claude';
export const AI_NAME = IS_CLAUDE_EDITION ? 'Claude' : 'Gemini';
