// Entry point of the Claude edition (npm run build:claude). Order matters:
// 1) Node globals the shared code expects, 2) Claude models in place of Gemini,
// 3) the in-page server that answers /api and /ws, 4) the unchanged React app.
import './shims/globals.ts';
import { DEFAULT_AGENTS, MODEL_CATALOG } from '../shared/types.ts';
import { installInPageServer } from './backend.ts';
import { initClaudeVoice } from '../lib/claudeVoice.ts';
import { createRoot } from 'react-dom/client';
import App from '../App.tsx';
import '../index.css';

MODEL_CATALOG.claude.splice(
  0,
  MODEL_CATALOG.claude.length,
  { id: 'claude-default', label: 'Claude · balanced (your plan)', costPer1MTokens: 0 },
  { id: 'claude-complex', label: 'Claude · most capable, slower', costPer1MTokens: 0 },
  { id: 'claude-quick', label: 'Claude · fastest, for quick replies', costPer1MTokens: 0 }
);
for (const agent of DEFAULT_AGENTS) {
  agent.provider = 'claude';
  agent.model = 'claude-default';
}

installInPageServer();
initClaudeVoice();

createRoot(document.getElementById('root')!).render(<App />);
