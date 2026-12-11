# Xemxao Engineer HQ — Personal AI Software Engineering Headquarters

## Architecture Overview

Xemxao Engineer HQ runs on a unified full-stack TypeScript runtime (Express 4 + WebSocket + Vite 8 + React 19 + Three.js + Firebase Firestore/Auth) serving both HTTP API routes and real-time `/ws` orchestration events on port `3000`.

### Key Architectural Decisions
- **Unified Node/TypeScript Orchestrator (`src/server/orchestrator.ts`)**: Implements a LangGraph-style stateful DAG scheduler supporting sequential dependencies, parallel execution waves, bounded retries, mid-flight cancellation, agent-to-agent handoffs, and human-in-the-loop approval checkpoints (`POST /api/missions/:id/approve`).
- **Model Abstraction Layer (`src/server/modelProvider.ts`)**: Decouples agents from any single LLM vendor. Agents default to Google Gemini (`gemini-4-hydrogen` / `gemini-3.1-flash-lite`) via `@google/genai`, with built-in support for switching individual agents to Anthropic Claude when `ANTHROPIC_API_KEY` is configured in server secrets.
- **Real-Time 3D Office (`src/three/`, `src/components/OfficeViewport.tsx`)**: Procedural PBR Three.js office using `RoomEnvironment`, 6 articulated composite avatars, walking kinematics, role-specific animations, animated inter-agent message arcs, and a collapsible bottom command dock.
- **Persistent Cloud Memory & Auth (`src/lib/firebase.ts`, `firestore.rules`)**: Projects, customized agent configs, task history, conversations, immutable audit logs, and `gemini-embedding-2` semantic memory records persist in Firebase Firestore secured by owner-scoped, ESLint-verified security rules.
- **Voice & Khmer Support**: Uses `gemini-3.5-transcribe` for English and Khmer (`ភាសាខ្មែរ`) voice transcription and `gemini-3.8-flash-lite-tts` for WAV speech synthesis.

## Environment Variables (`.env.example`)
- `GEMINI_API_KEY` — Required for Gemini orchestration, Google Search grounding, semantic embeddings, transcription, and TTS.
- `ANTHROPIC_API_KEY` — Optional; enables Anthropic Claude models in Agent Management.
- `GITHUB_TOKEN` — Optional; enables inspecting private GitHub repositories and higher API rate limits.
- `MCP_SERVER_URL` — Optional; endpoint for external MCP server integrations.

## Verification
- Run unit tests: `npx tsx --test src/server/tools.test.ts`
- Run TypeScript check: `npm run lint`
- Build production bundle: `npm run build`
- Lint Firestore security rules: `npx eslint firestore.rules`
