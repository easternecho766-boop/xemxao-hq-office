# Xemxao Engineer HQ — Claude edition

The same HQ (3D office, missions, task board, memory, voice) built to run **inside Claude** as an artifact.
The ten agents think with Claude on the owner's own Claude plan, so there is no Gemini key, no Anthropic API
key, no Firebase project and no server to host.

## Build

```bash
npm install --legacy-peer-deps
npm run build:claude        # output in dist-claude/
```

`npm run dev` and `npm run build` still build the original Node + Gemini edition; nothing in it was removed.

## What is swapped (vite.claude.config.ts)

| Original (server edition) | Claude edition | Uses |
| --- | --- | --- |
| `src/server/modelProvider.ts` (Gemini) | `src/claude/modelProvider.ts` | Claude `sample` capability |
| `src/lib/firebase.ts` (Firestore + Google sign-in) | `src/claude/store.ts` | the artifact's `db` capability |
| `server.ts` routes and `/ws` socket | `src/claude/backend.ts` (in-page server, same `/api` paths) | the unchanged `MultiAgentOrchestrator` |
| Gemini TTS / transcription | `src/lib/claudeVoice.ts` | Claude `tts` and `dictation` capabilities |
| `firebase/auth`, `@google/genai`, `crypto`, `path`, `fs`, `mammoth` | small shims in `src/claude/shims/` | — |

The React UI (`src/App.tsx`, `src/components/*`, `src/three/*`) is the same code. The few wording changes check
`IS_CLAUDE_EDITION` from `src/lib/edition.ts`.

## Behaviour notes

- **Memory:** when a mission completes, each agent that worked on it saves a short note (Memory tab). Direct chats
  include the agent's own recent notes, so agents can recall their past work.
- **Missions are kept whole:** the plan, every agent's output and the final report are saved, so they reload intact.
- **Model per agent:** Agent → Model & Instructions offers Claude balanced (default), most capable, or fastest.
- **PDF attachments** are read as text in the page (pdf.js); Word, code and text files as before; images are sent
  to Claude.
- **GitHub:** a page inside Claude cannot reach api.github.com, so repo reading, PRs and Actions are switched off
  with a clear message. Hand those steps to Claude in a chat.
- **Web search** for the researcher is not available inside the page.

## Publishing

Publish everything in `dist-claude/` as one artifact (index.html plus `assets/`), then declare the capabilities:
`{"db": {}, "sample": {"images": true}, "tts": {}, "dictation": {}}`.
