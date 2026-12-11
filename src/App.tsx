import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  appendAuditEvent,
  appendConversationMessage,
  appendUsageLog,
  auth,
  deleteBoardTask,
  deleteUserMemory,
  deleteUserProject,
  loadAgentConfigs,
  loadAuditLogs,
  loadBoardTasks,
  loadConversations,
  loadUsageLogs,
  loadUserMemories,
  loadUserProjects,
  loadUserTasks,
  persistRunToFirestore,
  saveAgentConfig,
  saveBoardTask,
  saveUserMemory,
  saveUserProject,
  signInWithGoogle,
  signOutUser,
  syncUserProfile,
} from './lib/firebase.ts';
import { claudeVoice } from './lib/claudeVoice.ts';
import type {
  AgentId,
  AgentMessage,
  AgentProfile,
  AgentRuntimeState,
  AuditEvent,
  BoardTask,
  ConversationMessage,
  DefinitionOfDone,
  MemoryRecord,
  MissionStage,
  OrchestrationRun,
  ProjectRecord,
  ServerCapabilities,
  SupportedLanguage,
  TaskPriority,
  UploadedAttachment,
  UsageLogRecord,
} from './shared/types.ts';
import { DEFAULT_AGENTS } from './shared/types.ts';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { OfficeViewport } from './components/OfficeViewport.tsx';
import { AgentInspectorDrawer } from './components/AgentInspectorDrawer.tsx';
import { CommandDashboard } from './components/CommandDashboard.tsx';
import { TasksWorkspace } from './components/TasksWorkspace.tsx';
import { ProjectsWorkspace } from './components/ProjectsWorkspace.tsx';
import { MemoryWorkspace } from './components/MemoryWorkspace.tsx';

type NavView = 'office' | 'command' | 'tasks' | 'projects' | 'memory';

function createInitialAgentStates(): Record<AgentId, AgentRuntimeState> {
  return {
    manager: { agentId: 'manager', status: 'idle', currentTaskId: null, currentAction: 'Ready at CTO command hub', progress: 0, location: 'manager', targetLocation: 'manager', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    pm: { agentId: 'pm', status: 'idle', currentTaskId: null, currentAction: 'Ready at product strategy desk', progress: 0, location: 'pm', targetLocation: 'pm', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    designer: { agentId: 'designer', status: 'idle', currentTaskId: null, currentAction: 'Ready at UI/UX design studio', progress: 0, location: 'designer', targetLocation: 'designer', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    frontend: { agentId: 'frontend', status: 'idle', currentTaskId: null, currentAction: 'Ready at frontend studio', progress: 0, location: 'frontend', targetLocation: 'frontend', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    developer: { agentId: 'developer', status: 'idle', currentTaskId: null, currentAction: 'Ready at backend workstation', progress: 0, location: 'developer', targetLocation: 'developer', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    qa: { agentId: 'qa', status: 'idle', currentTaskId: null, currentAction: 'Ready at QA lab', progress: 0, location: 'qa', targetLocation: 'qa', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    security: { agentId: 'security', status: 'idle', currentTaskId: null, currentAction: 'Ready at security console', progress: 0, location: 'security', targetLocation: 'security', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    devops: { agentId: 'devops', status: 'idle', currentTaskId: null, currentAction: 'Ready at infra station', progress: 0, location: 'devops', targetLocation: 'devops', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    researcher: { agentId: 'researcher', status: 'idle', currentTaskId: null, currentAction: 'Ready at research desk', progress: 0, location: 'researcher', targetLocation: 'researcher', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
    writer: { agentId: 'writer', status: 'idle', currentTaskId: null, currentAction: 'Ready at documentation desk', progress: 0, location: 'writer', targetLocation: 'writer', lastUpdated: Date.now(), lastLatencyMs: null, activeSinceMs: null },
  };
}

function HQAppContent() {
  const [view, setView] = useState<NavView>('office');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [agentOverrides, setAgentOverrides] = useState<Partial<Record<AgentId, Partial<AgentProfile>>>>({});
  const [agentStates, setAgentStates] = useState<Record<AgentId, AgentRuntimeState>>(createInitialAgentStates);
  const [selectedAgentId, setSelectedAgentId] = useState<AgentId | null>(null);

  const [runs, setRuns] = useState<OrchestrationRun[]>([]);
  const [boardTasks, setBoardTasks] = useState<BoardTask[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [recentMessages, setRecentMessages] = useState<AgentMessage[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [activeProjectId, setActiveProjectId] = useState('');
  const [memories, setMemories] = useState<MemoryRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationMessage[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEvent[]>([]);
  const [usageLogs, setUsageLogs] = useState<UsageLogRecord[]>([]);
  const [capabilities, setCapabilities] = useState<ServerCapabilities>({
    geminiConfigured: true,
    claudeConfigured: false,
    githubTokenConfigured: false,
    mcpConfigured: false,
    mcpApiKeyConfigured: false,
    mcpServerUrl: '',
  });

  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [isSendingCommand, setIsSendingCommand] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [officeActiveRunId, setOfficeActiveRunId] = useState<string | null>(null);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const [speechStatus, setSpeechStatus] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTarget, setRecordingTarget] = useState<'mission' | AgentId | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsLatencyMs, setWsLatencyMs] = useState<number | null>(null);
  const [bannerError, setBannerError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const activeAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeBufferSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const ttsAbortRef = useRef<AbortController | null>(null);
  const speechSeqRef = useRef(0);
  const speakingKeyRef = useRef<string | null>(null);
  const ttsCacheRef = useRef<Map<string, string>>(new Map());
  const directChatAbortsRef = useRef<Partial<Record<AgentId, AbortController>>>({});
  const userRef = useRef<User | null>(null);
  const ttsEnabledRef = useRef(ttsEnabled);
  const languageRef = useRef(language);
  const spokenRunIdsRef = useRef<Set<string>>(new Set());

  userRef.current = user;
  ttsEnabledRef.current = ttsEnabled;
  languageRef.current = language;

  // Unlock AudioContext synchronously during a user click so async Khmer TTS always plays cleanly
  const unlockAudio = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended') {
        void audioCtxRef.current.resume();
      }
    } catch {
      // Ignore if AudioContext unavailable
    }
  }, []);

  const agents: AgentProfile[] = useMemo(
    () =>
      DEFAULT_AGENTS.map((base) => ({
        ...base,
        ...(agentOverrides[base.id] ?? {}),
        id: base.id,
        workstationPos: base.workstationPos,
        chairFacingYaw: base.chairFacingYaw,
      })),
    [agentOverrides]
  );

  const stopSpeaking = useCallback(() => {
    speechSeqRef.current += 1;
    claudeVoice.stopSpeaking();
    if (ttsAbortRef.current) {
      ttsAbortRef.current.abort();
      ttsAbortRef.current = null;
    }
    if (activeBufferSourceRef.current) {
      activeBufferSourceRef.current.onended = null;
      try {
        activeBufferSourceRef.current.stop();
      } catch {
        // Already stopped
      }
      try {
        activeBufferSourceRef.current.disconnect();
      } catch {
        // Ignore disconnect error
      }
      activeBufferSourceRef.current = null;
    }
    if (activeAudioRef.current) {
      activeAudioRef.current.onended = null;
      activeAudioRef.current.pause();
      activeAudioRef.current.currentTime = 0;
      activeAudioRef.current = null;
    }
    speakingKeyRef.current = null;
    setSpeechStatus('idle');
  }, []);

  useEffect(() => stopSpeaking, [stopSpeaking]);

  // Text-to-Speech via server Gemini 3.8 Flash Lite TTS (strict single-stream playback with abort & cache)
  const speakText = useCallback(
    async (
      text: string,
      voiceName = 'Charon',
      langOverride?: SupportedLanguage,
      options?: { toggleIfSame?: boolean }
    ) => {
      const clipped = text.trim().slice(0, 1200);
      if (!clipped) return;

      const effectiveLang: SupportedLanguage =
        langOverride ?? (/[\u1780-\u17FF]/.test(clipped) ? 'km' : languageRef.current);
      const cacheKey = `${effectiveLang}|${voiceName}|${clipped}`;

      // If user clicks Listen again while this exact message is loading or playing, stop it cleanly
      if (options?.toggleIfSame && speakingKeyRef.current === cacheKey) {
        stopSpeaking();
        return;
      }

      // Cancel any in-flight TTS request and stop any active audio before starting a new stream
      stopSpeaking();
      const mySeq = speechSeqRef.current;
      speakingKeyRef.current = cacheKey;
      unlockAudio();

      // Claude edition: speak with Claude's own voice (no audio server needed)
      if (claudeVoice.hasTts()) {
        setSpeechStatus('playing');
        try {
          await claudeVoice.speak(text, voiceName, effectiveLang);
        } catch {
          // Stopped, busy or not allowed: the text stays on screen
        }
        if (speechSeqRef.current === mySeq) {
          speakingKeyRef.current = null;
          setSpeechStatus('idle');
        }
        return;
      }

      try {
        let audioBase64 = ttsCacheRef.current.get(cacheKey);

        if (!audioBase64) {
          setSpeechStatus('loading');
          const controller = new AbortController();
          ttsAbortRef.current = controller;

          const resp = await fetch('/api/voice/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              text: clipped,
              voiceName,
              language: effectiveLang,
            }),
          });
          if (ttsAbortRef.current === controller) {
            ttsAbortRef.current = null;
          }
          if (speechSeqRef.current !== mySeq) return;
          if (!resp.ok) {
            speakingKeyRef.current = null;
            setSpeechStatus('idle');
            return;
          }
          const data = (await resp.json()) as { audioBase64?: string };
          if (speechSeqRef.current !== mySeq) return;
          if (!data.audioBase64) {
            speakingKeyRef.current = null;
            setSpeechStatus('idle');
            return;
          }
          audioBase64 = data.audioBase64;
          if (ttsCacheRef.current.size >= 12) {
            const oldestKey = ttsCacheRef.current.keys().next().value;
            if (oldestKey) ttsCacheRef.current.delete(oldestKey);
          }
          ttsCacheRef.current.set(cacheKey, audioBase64);
        }

        if (speechSeqRef.current !== mySeq) return;

        // Decode WAV via unlocked AudioContext first (reliable after async voice/LLM wait)
        const ctx = audioCtxRef.current;
        if (ctx) {
          try {
            if (ctx.state === 'suspended') {
              await ctx.resume();
            }
            if (speechSeqRef.current !== mySeq) return;
            const binStr = atob(audioBase64);
            const bytes = new Uint8Array(binStr.length);
            for (let i = 0; i < binStr.length; i += 1) {
              bytes[i] = binStr.charCodeAt(i);
            }
            const audioBuffer = await ctx.decodeAudioData(bytes.buffer.slice(0));
            if (speechSeqRef.current !== mySeq) return;

            const source = ctx.createBufferSource();
            source.buffer = audioBuffer;
            source.connect(ctx.destination);
            source.onended = () => {
              if (speechSeqRef.current === mySeq) {
                activeBufferSourceRef.current = null;
                speakingKeyRef.current = null;
                setSpeechStatus('idle');
              }
            };
            activeBufferSourceRef.current = source;
            setSpeechStatus('playing');
            source.start(0);
            return;
          } catch {
            if (speechSeqRef.current !== mySeq) return;
            // Fall through to HTMLAudioElement playback
          }
        }

        if (speechSeqRef.current !== mySeq) return;
        const audio = new Audio(`data:audio/wav;base64,${audioBase64}`);
        audio.onended = () => {
          if (speechSeqRef.current === mySeq) {
            activeAudioRef.current = null;
            speakingKeyRef.current = null;
            setSpeechStatus('idle');
          }
        };
        activeAudioRef.current = audio;
        setSpeechStatus('playing');
        await audio.play();
      } catch {
        if (speechSeqRef.current === mySeq) {
          speakingKeyRef.current = null;
          setSpeechStatus('idle');
        }
      }
    },
    [stopSpeaking, unlockAudio]
  );

  // Auth listener & Firestore hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) return;

      try {
        await syncUserProfile(nextUser.uid, nextUser.displayName || nextUser.email || 'HQ Owner', languageRef.current);
        const [
          loadedProjects,
          loadedConfigs,
          loadedMemories,
          loadedTasks,
          loadedConvs,
          loadedAudits,
          loadedBoardTasks,
          loadedUsageLogs,
        ] = await Promise.all([
          loadUserProjects(nextUser.uid),
          loadAgentConfigs(nextUser.uid),
          loadUserMemories(nextUser.uid),
          loadUserTasks(nextUser.uid),
          loadConversations(nextUser.uid),
          loadAuditLogs(nextUser.uid),
          loadBoardTasks(nextUser.uid),
          loadUsageLogs(nextUser.uid),
        ]);

        setProjects(loadedProjects);
        if (loadedProjects.length > 0 && !activeProjectId) {
          setActiveProjectId(loadedProjects[0].id);
        }
        setAgentOverrides(loadedConfigs);
        setMemories(loadedMemories);
        setConversations(loadedConvs);
        setAuditLogs((prev) => {
          const seen = new Set(prev.map((a) => a.id));
          return [...prev, ...loadedAudits.filter((a) => !seen.has(a.id))].sort((a, b) => b.timestamp - a.timestamp);
        });
        setUsageLogs((prev) => {
          const seen = new Set(prev.map((u) => u.id));
          return [...prev, ...loadedUsageLogs.filter((u) => !seen.has(u.id))].sort((a, b) => b.timestamp - a.timestamp);
        });
        setRuns((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...loadedTasks.filter((t) => !seen.has(t.id))].sort((a, b) => b.startedAt - a.startedAt);
        });
        setBoardTasks((prev) => {
          const byId = new Map(loadedBoardTasks.map((t) => [t.id, t]));
          for (const existing of prev) byId.set(existing.id, existing);
          return Array.from(byId.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        });
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Could not sync workspace data from Firestore.');
      }
    });
    return unsub;
  }, []);

  // Fetch initial server capabilities + connect WebSocket with automatic reconnection
  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer = 0;
    let pingInterval = 0;
    let closed = false;

    const loadInitial = async () => {
      try {
        const resp = await fetch('/api/state');
        if (!resp.ok) return;
        const data = (await resp.json()) as {
          capabilities?: ServerCapabilities;
          agents?: AgentRuntimeState[];
          runs?: OrchestrationRun[];
          boardTasks?: BoardTask[];
          usageLogs?: UsageLogRecord[];
        };
        if (data.capabilities) setCapabilities(data.capabilities);
        if (data.agents) {
          setAgentStates((prev) => {
            const next = { ...prev };
            for (const a of data.agents!) next[a.agentId] = a;
            return next;
          });
        }
        if (data.runs) {
          setRuns((prev) => {
            const byId = new Map(prev.map((r) => [r.id, r]));
            for (const r of data.runs!) byId.set(r.id, r);
            return Array.from(byId.values()).sort((a, b) => b.startedAt - a.startedAt);
          });
        }
        if (data.boardTasks) {
          setBoardTasks((prev) => {
            const byId = new Map(prev.map((t) => [t.id, t]));
            for (const t of data.boardTasks!) byId.set(t.id, t);
            return Array.from(byId.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
          });
        }
        if (data.usageLogs) {
          setUsageLogs((prev) => {
            const seen = new Set(prev.map((u) => u.id));
            return [...prev, ...data.usageLogs!.filter((u) => !seen.has(u.id))].sort((a, b) => b.timestamp - a.timestamp);
          });
        }
      } catch {
        // Server will sync over WebSocket
      }
    };
    void loadInitial();

    const sendPing = () => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ event: 'ping', clientTs: performance.now() }));
      }
    };

    const connectWs = () => {
      if (closed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      ws = new WebSocket(`${protocol}//${window.location.host}/ws`);

      ws.onopen = () => {
        setWsConnected(true);
        sendPing();
        clearInterval(pingInterval);
        pingInterval = window.setInterval(sendPing, 4000);
      };

      ws.onmessage = (event) => {
        try {
          const packet = JSON.parse(event.data) as { event: string; payload: unknown };
          if (packet.event === 'pong') {
            const pong = packet.payload as { clientTs?: number };
            if (typeof pong.clientTs === 'number') {
              const rtt = Math.max(1, Math.round(performance.now() - pong.clientTs));
              setWsLatencyMs(rtt);
            }
          } else if (packet.event === 'state:snapshot') {
            const snap = packet.payload as {
              agents: AgentRuntimeState[];
              runs: OrchestrationRun[];
              boardTasks?: BoardTask[];
              usageLogs?: UsageLogRecord[];
            };
            setAgentStates((prev) => {
              const next = { ...prev };
              for (const a of snap.agents) next[a.agentId] = a;
              return next;
            });
            setRuns((prev) => {
              const byId = new Map(prev.map((r) => [r.id, r]));
              for (const r of snap.runs) byId.set(r.id, r);
              return Array.from(byId.values()).sort((a, b) => b.startedAt - a.startedAt);
            });
            if (Array.isArray(snap.boardTasks)) {
              setBoardTasks((prev) => {
                const byId = new Map(prev.map((t) => [t.id, t]));
                for (const t of snap.boardTasks!) byId.set(t.id, t);
                return Array.from(byId.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
              });
            }
            if (Array.isArray(snap.usageLogs)) {
              setUsageLogs((prev) => {
                const seen = new Set(prev.map((u) => u.id));
                return [...prev, ...snap.usageLogs!.filter((u) => !seen.has(u.id))].sort((a, b) => b.timestamp - a.timestamp);
              });
            }
          } else if (packet.event === 'usage:recorded') {
            const entry = packet.payload as UsageLogRecord;
            setUsageLogs((prev) => {
              if (prev.some((u) => u.id === entry.id)) return prev;
              return [entry, ...prev.slice(0, 399)];
            });
            if (userRef.current) {
              void appendUsageLog(userRef.current.uid, entry);
            }
          } else if (packet.event === 'board:task') {
            const boardTask = packet.payload as BoardTask;
            setBoardTasks((prev) => {
              const rest = prev.filter((t) => t.id !== boardTask.id);
              return [boardTask, ...rest].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
            });
            if (userRef.current) {
              const { createdAtMs: _c, updatedAtMs: _u, ...taskToPersist } = boardTask;
              void saveBoardTask(userRef.current.uid, taskToPersist);
            }
          } else if (packet.event === 'memory:saved') {
            const mem = packet.payload as MemoryRecord;
            setMemories((prev) => [mem, ...prev.filter((m) => m.id !== mem.id)]);
          } else if (packet.event === 'agent:update') {
            const update = packet.payload as AgentRuntimeState;
            setAgentStates((prev) => ({ ...prev, [update.agentId]: update }));
          } else if (packet.event === 'agent:message') {
            const msg = packet.payload as AgentMessage;
            setRecentMessages((prev) => {
              if (prev.some((m) => m.id === msg.id)) return prev;
              return [...prev.slice(-40), msg];
            });
          } else if (packet.event === 'audit:event') {
            const ev = packet.payload as AuditEvent;
            setAuditLogs((prev) => {
              if (prev.some((a) => a.id === ev.id)) return prev;
              return [ev, ...prev.slice(0, 80)];
            });
            if (userRef.current) {
              void appendAuditEvent(userRef.current.uid, ev);
            }
          } else if (packet.event === 'run:update') {
            const run = packet.payload as OrchestrationRun;
            setRuns((prev) => {
              const rest = prev.filter((r) => r.id !== run.id);
              return [run, ...rest].sort((a, b) => b.startedAt - a.startedAt);
            });

            if (userRef.current && ['completed', 'failed', 'cancelled', 'waiting_approval'].includes(run.status)) {
              void persistRunToFirestore(userRef.current.uid, run);
            }

            if (run.status === 'completed' && run.finalReport && ttsEnabledRef.current && !spokenRunIdsRef.current.has(run.id)) {
              spokenRunIdsRef.current.add(run.id);
              void speakText(run.finalReport, 'Charon', run.language);
            }
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        clearInterval(pingInterval);
        if (!closed) {
          reconnectTimer = window.setTimeout(connectWs, 2500);
        }
      };
    };

    connectWs();

    return () => {
      closed = true;
      clearTimeout(reconnectTimer);
      clearInterval(pingInterval);
      ws?.close();
    };
  }, [speakText]);

  const handleStartMission = useCallback(
    async (
      promptText: string,
      priority: TaskPriority = 'high',
      languageOverride?: SupportedLanguage,
      attachments?: UploadedAttachment[]
    ) => {
      unlockAudio();
      const targetLang: SupportedLanguage = languageOverride ?? languageRef.current;
      setIsSendingCommand(true);
      setBannerError(null);
      try {
        const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
        const resp = await fetch('/api/missions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: promptText,
            language: targetLang,
            priority,
            project: activeProject,
            memories,
            agentOverrides,
            attachments: attachments ?? [],
          }),
        });
        const data = await resp.json();
        if (!resp.ok) {
          throw new Error(data.error || 'Could not start engineering mission.');
        }
        const createdRun = data as OrchestrationRun;
        setRuns((prev) => [createdRun, ...prev.filter((r) => r.id !== createdRun.id)]);
        setSelectedRunId(createdRun.id);
        setOfficeActiveRunId(createdRun.id);

        if (userRef.current) {
          void persistRunToFirestore(userRef.current.uid, createdRun);
          void appendConversationMessage(userRef.current.uid, {
            id: `conv_${Date.now().toString(36)}`,
            taskId: createdRun.id,
            agentId: 'manager',
            sender: 'user',
            language: targetLang,
            content:
              attachments && attachments.length > 0
                ? `${promptText}\n[Attached: ${attachments.map((a) => a.name).join(', ')}]`
                : promptText,
          });
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Mission dispatch failed.');
      } finally {
        setIsSendingCommand(false);
      }
    },
    [projects, activeProjectId, memories, agentOverrides, unlockAudio]
  );

  const getApproverLabel = () => userRef.current?.email || userRef.current?.displayName || 'HQ Owner';

  const handleResolveApproval = async (runId: string, approved: boolean) => {
    const resp = await fetch(`/api/missions/${encodeURIComponent(runId)}/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approved, approver: getApproverLabel() }),
    });
    if (!resp.ok) {
      setBannerError('Could not submit approval decision.');
    }
  };

  const handleCancelMission = useCallback(async (runId: string) => {
    await fetch(`/api/missions/${encodeURIComponent(runId)}/cancel`, { method: 'POST' });
  }, []);

  const handleStopAgent = useCallback(async (agentId: AgentId) => {
    // 1. Abort any in-flight direct chat fetch for this specific agent immediately
    const localAbort = directChatAbortsRef.current[agentId];
    if (localAbort) {
      localAbort.abort();
      delete directChatAbortsRef.current[agentId];
    }

    // 2. Tell server orchestrator to abort this agent's subtask or direct chat right away
    try {
      await fetch(`/api/agents/${encodeURIComponent(agentId)}/stop`, { method: 'POST' });
    } catch {
      // Non-fatal if server already finished
    }
  }, []);

  const handleDirectAgentMessage = useCallback(
    async (
      agentId: AgentId,
      text: string,
      options?: {
        languageOverride?: SupportedLanguage;
        autoSpeak?: boolean;
        attachments?: UploadedAttachment[];
      }
    ) => {
      const targetLang: SupportedLanguage = options?.languageOverride ?? languageRef.current;
      const attachedFiles = options?.attachments ?? [];
      const userMsg: ConversationMessage = {
        id: `conv_${Date.now().toString(36)}_u`,
        taskId: '',
        agentId,
        sender: 'user',
        language: targetLang,
        content:
          attachedFiles.length > 0
            ? `${text}\n[Attached: ${attachedFiles.map((a) => a.name).join(', ')}]`
            : text,
        timestamp: Date.now(),
      };
      setConversations((prev) => [...prev, userMsg]);
      if (userRef.current) void appendConversationMessage(userRef.current.uid, userMsg);

      const activeProject = projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null;
      const history = conversations
        .filter((c) => c.agentId === agentId)
        .slice(-6)
        .map((c) => ({ sender: c.sender, content: c.content }));

      const prevAbort = directChatAbortsRef.current[agentId];
      if (prevAbort) prevAbort.abort();
      const controller = new AbortController();
      directChatAbortsRef.current[agentId] = controller;

      try {
        const resp = await fetch(`/api/agents/${encodeURIComponent(agentId)}/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            message: text,
            language: targetLang,
            history,
            project: activeProject,
            memories,
            override: agentOverrides[agentId],
            attachments: attachedFiles,
          }),
        });
        const data = (await resp.json()) as {
          reply?: string;
          language?: SupportedLanguage;
          stopped?: boolean;
          error?: string;
        };
        if (data.stopped) {
          return;
        }
        if (!resp.ok) {
          const exactErr = data.error || `Agent chat failed (HTTP ${resp.status}).`;
          setBannerError(exactErr);
          const errMsg: ConversationMessage = {
            id: `conv_${Date.now().toString(36)}_err`,
            taskId: '',
            agentId,
            sender: 'system',
            language: targetLang,
            content: `[Error]: ${exactErr}`,
            timestamp: Date.now(),
          };
          setConversations((prev) => [...prev, errMsg]);
          return;
        }

        const replyLang: SupportedLanguage = data.language ?? targetLang;
        const replyMsg: ConversationMessage = {
          id: `conv_${Date.now().toString(36)}_a`,
          taskId: '',
          agentId,
          sender: agentId === 'manager' ? 'manager' : 'agent',
          language: replyLang,
          content: data.reply || '',
          timestamp: Date.now(),
        };
        setConversations((prev) => [...prev, replyMsg]);
        if (userRef.current) void appendConversationMessage(userRef.current.uid, replyMsg);
        if ((options?.autoSpeak || ttsEnabledRef.current) && replyMsg.content) {
          const voice = agents.find((a) => a.id === agentId)?.voiceName ?? 'Charon';
          void speakText(replyMsg.content, voice, replyLang);
        }
      } catch (err) {
        if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) {
          return;
        }
        const exactErr = err instanceof Error ? err.message : 'Agent could not reply.';
        setBannerError(exactErr);
        const errMsg: ConversationMessage = {
          id: `conv_${Date.now().toString(36)}_err`,
          taskId: '',
          agentId,
          sender: 'system',
          language: targetLang,
          content: `[Error]: ${exactErr}`,
          timestamp: Date.now(),
        };
        setConversations((prev) => [...prev, errMsg]);
      } finally {
        if (directChatAbortsRef.current[agentId] === controller) {
          delete directChatAbortsRef.current[agentId];
        }
      }
    },
    [projects, activeProjectId, conversations, memories, agentOverrides, agents, speakText]
  );

  // Voice Input Recording -> Gemini 3.5 Transcribe -> Everyone responds & speaks back in Khmer
  const handleToggleVoice = useCallback(
    async (target: 'mission' | AgentId = 'mission') => {
      unlockAudio();

      // Claude edition: the mic goes through Claude dictation (pages inside Claude cannot open it directly)
      if (claudeVoice.hasDictation()) {
        const dispatch = async (heard: string) => {
          const transcript = heard.trim();
          if (!transcript) {
            setBannerError('No speech was heard. Click the mic, speak, then click it again to send.');
            return;
          }
          const lang: SupportedLanguage = /[\u1780-\u17FF]/.test(transcript) ? 'km' : languageRef.current;
          if (lang === 'km') {
            setLanguage('km');
            languageRef.current = 'km';
          }
          setTtsEnabled(true);
          ttsEnabledRef.current = true;
          if (target === 'mission') {
            await handleStartMission(transcript, 'high', lang);
          } else {
            await handleDirectAgentMessage(target, transcript, { languageOverride: lang, autoSpeak: true });
          }
        };
        if (isRecording) {
          setIsRecording(false);
          setRecordingTarget(null);
          const heard = await claudeVoice.stopDictation();
          await dispatch(heard);
          return;
        }
        setBannerError(null);
        claudeVoice
          .startDictation({
            onEnd: (heard) => {
              setIsRecording(false);
              setRecordingTarget(null);
              void dispatch(heard);
            },
          })
          .catch((err: { code?: string }) => {
            setIsRecording(false);
            setRecordingTarget(null);
            setBannerError(
              err?.code === 'not_granted'
                ? 'Dictation was not allowed for this page. You can still type your request.'
                : 'Dictation could not start. Try again, or type your request.'
            );
          });
        setIsRecording(true);
        setRecordingTarget(target);
        return;
      }
      if (isRecording && mediaRecorderRef.current) {
        mediaRecorderRef.current.stop();
        setIsRecording(false);
        setRecordingTarget(null);
        return;
      }
      setBannerError(null);
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const recorder = new MediaRecorder(stream);
        audioChunksRef.current = [];

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };

        recorder.onstop = async () => {
          stream.getTracks().forEach((t) => t.stop());
          const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
          if (blob.size < 400) {
            setBannerError('Recording was too short. Click the mic, speak clearly, then click Stop.');
            return;
          }

          setIsTranscribing(true);
          try {
            const arrayBuf = await blob.arrayBuffer();
            const bytes = new Uint8Array(arrayBuf);
            let binary = '';
            for (let i = 0; i < bytes.byteLength; i += 1) {
              binary += String.fromCharCode(bytes[i]);
            }
            const audioBase64 = btoa(binary);

            // Always transcribe in Khmer-aware mode and force Khmer responses + Khmer spoken readback
            setLanguage('km');
            languageRef.current = 'km';
            setTtsEnabled(true);
            ttsEnabledRef.current = true;

            const resp = await fetch('/api/voice/transcribe', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                audioBase64,
                mimeType: blob.type || 'audio/webm',
                language: 'km',
              }),
            });
            const data = (await resp.json()) as { transcript?: string; error?: string };
            if (!resp.ok) throw new Error(data.error || 'Voice transcription failed.');
            const transcript = data.transcript?.trim();
            if (!transcript) {
              setBannerError('No speech detected. Please speak clearly into your microphone and try again.');
              return;
            }
            if (target === 'mission') {
              await handleStartMission(transcript, 'high', 'km');
            } else {
              await handleDirectAgentMessage(target, transcript, {
                languageOverride: 'km',
                autoSpeak: true,
              });
            }
          } catch (err) {
            setBannerError(err instanceof Error ? err.message : 'Could not transcribe voice recording.');
          } finally {
            setIsTranscribing(false);
          }
        };

        mediaRecorderRef.current = recorder;
        recorder.start();
        setIsRecording(true);
        setRecordingTarget(target);
      } catch {
        setBannerError('Microphone access was declined or unavailable in this browser.');
        setIsRecording(false);
        setRecordingTarget(null);
      }
    },
    [isRecording, handleStartMission, handleDirectAgentMessage, unlockAudio]
  );

  const handleSaveAgentConfig = async (updated: AgentProfile) => {
    setAgentOverrides((prev) => ({ ...prev, [updated.id]: updated }));
    if (user) {
      await saveAgentConfig(user.uid, updated);
    }
  };

  const handleSaveProject = async (proj: Omit<ProjectRecord, 'createdAtMs' | 'updatedAtMs'>) => {
    const now = Date.now();
    let finalId = proj.id;
    if (user) {
      finalId = await saveUserProject(user.uid, proj);
    }
    const fullRecord: ProjectRecord = { ...proj, id: finalId, createdAtMs: now, updatedAtMs: now };
    setProjects((prev) => [fullRecord, ...prev.filter((p) => p.id !== finalId)]);
    setActiveProjectId(finalId);
  };

  const handleDeleteProject = async (id: string) => {
    setProjects((prev) => prev.filter((p) => p.id !== id));
    if (activeProjectId === id) setActiveProjectId('');
    if (user) await deleteUserProject(id);
  };

  const handleSaveMemory = async (mem: Omit<MemoryRecord, 'createdAtMs' | 'updatedAtMs'>) => {
    const now = Date.now();
    let finalId = mem.id;
    if (user) {
      finalId = await saveUserMemory(user.uid, mem);
    }
    const fullRecord: MemoryRecord = { ...mem, id: finalId, createdAtMs: now, updatedAtMs: now };
    setMemories((prev) => [fullRecord, ...prev.filter((m) => m.id !== finalId)]);
  };

  const handleDeleteMemory = async (id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
    if (user) await deleteUserMemory(id);
  };

  const handleSaveBoardTask = async (task: Omit<BoardTask, 'createdAtMs' | 'updatedAtMs'>) => {
    const now = Date.now();
    let finalId = task.id;
    if (user) {
      finalId = await saveBoardTask(user.uid, task);
    }
    setBoardTasks((prev) => {
      const existing = prev.find((t) => t.id === finalId);
      const nextCard: BoardTask = {
        ...task,
        id: finalId,
        createdAtMs: existing?.createdAtMs ?? now,
        updatedAtMs: now,
      };
      return [nextCard, ...prev.filter((t) => t.id !== finalId)].sort((a, b) => b.updatedAtMs - a.updatedAtMs);
    });
  };

  const handleDeleteBoardTask = async (taskId: string) => {
    setBoardTasks((prev) => prev.filter((t) => t.id !== taskId));
    if (user) await deleteBoardTask(taskId);
  };

  const handleApproveOpenPR = async (runId: string) => {
    setBannerError(null);
    const resp = await fetch('/api/github/pr', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, approved: true, approver: getApproverLabel() }),
    });
    const data = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Could not open GitHub Pull Request.');
    }
  };

  const handleRejectPR = async (runId: string) => {
    setBannerError(null);
    const resp = await fetch('/api/github/pr/reject', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, approver: getApproverLabel() }),
    });
    if (!resp.ok) {
      setBannerError('Could not reject Pull Request proposal.');
    }
  };

  const handleApproveMergePR = async (runId: string) => {
    setBannerError(null);
    const resp = await fetch('/api/github/pr/merge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ runId, approved: true, approver: getApproverLabel() }),
    });
    const data = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Could not merge Pull Request.');
    }
  };

  const handleUpdateMissionStage = async (runId: string, stage: MissionStage) => {
    setBannerError(null);
    const resp = await fetch(`/api/missions/${encodeURIComponent(runId)}/stage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage, approver: getApproverLabel() }),
    });
    const data = (await resp.json()) as { run?: OrchestrationRun; error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Could not update mission stage.');
      return;
    }
    if (data.run) {
      setRuns((prev) => [data.run!, ...prev.filter((r) => r.id !== data.run!.id)].sort((a, b) => b.startedAt - a.startedAt));
      if (userRef.current) {
        void persistRunToFirestore(userRef.current.uid, data.run);
      }
    }
  };

  const handleUpdateMissionDod = async (runId: string, patch: Partial<DefinitionOfDone>) => {
    setBannerError(null);
    const resp = await fetch(`/api/missions/${encodeURIComponent(runId)}/dod`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dod: patch, approver: getApproverLabel() }),
    });
    const data = (await resp.json()) as { run?: OrchestrationRun; error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Could not update Definition of Done.');
      return;
    }
    if (data.run) {
      setRuns((prev) => [data.run!, ...prev.filter((r) => r.id !== data.run!.id)].sort((a, b) => b.startedAt - a.startedAt));
      if (userRef.current) {
        void persistRunToFirestore(userRef.current.uid, data.run);
      }
    }
  };

  const handleCloseMissionTasks = async (runId: string) => {
    setBannerError(null);
    const resp = await fetch(`/api/missions/${encodeURIComponent(runId)}/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ approver: getApproverLabel() }),
    });
    const data = (await resp.json()) as { run?: OrchestrationRun; error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Vireak cannot close tasks until all 4 Definition of Done items are checked.');
      return;
    }
    if (data.run) {
      setRuns((prev) => [data.run!, ...prev.filter((r) => r.id !== data.run!.id)].sort((a, b) => b.startedAt - a.startedAt));
      if (userRef.current) {
        void persistRunToFirestore(userRef.current.uid, data.run);
      }
    }
  };

  const handleRefreshCi = async (runId: string, repo: string, branch: string, prNumber?: number) => {
    setBannerError(null);
    const params = new URLSearchParams({ repo, branch, runId });
    if (prNumber) params.set('prNumber', String(prNumber));
    const resp = await fetch(`/api/github/actions?${params.toString()}`);
    const data = (await resp.json()) as { error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Could not load GitHub Actions status.');
    }
  };

  const handleFixCiFailures = async (runId: string) => {
    setBannerError(null);
    const activeProject = projects.find((p) => p.id === activeProjectId) ?? null;
    const resp = await fetch(`/api/missions/${encodeURIComponent(runId)}/fix-ci`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        project: activeProject,
        memories,
        agentOverrides,
      }),
    });
    const data = (await resp.json()) as OrchestrationRun & { error?: string };
    if (!resp.ok) {
      setBannerError(data.error || 'Could not launch CI failure fix mission.');
      return;
    }
    setRuns((prev) => [data, ...prev.filter((r) => r.id !== data.id)]);
    setSelectedRunId(data.id);
  };

  const selectedAgent = agents.find((a) => a.id === selectedAgentId) ?? null;
  const selectedAgentRuntime = selectedAgentId ? agentStates[selectedAgentId] : null;

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#0B101B] text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="h-14 shrink-0 border-b border-slate-800 bg-[#0B101B] px-6 flex items-center justify-between gap-8 z-40">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setView('office')}
          className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Xemxao Engineer HQ
        </button>

        {/* Zone 2: 5 crisp single-line navigation links */}
        <nav aria-label="Primary Navigation" className="flex items-center gap-6 overflow-x-auto">
          {(
            [
              ['office', 'Office'],
              ['command', 'Command'],
              ['tasks', 'Tasks'],
              ['projects', 'Projects'],
              ['memory', 'Memory'],
            ] as Array<[NavView, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setView(key)}
              className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                view === key ? 'text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {label}
              {view === key && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-amber-500" />}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {authReady && !user ? (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors"
            >
              Sign In
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (view === 'tasks') {
                  setSelectedAgentId('manager');
                } else {
                  setView('tasks');
                }
              }}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs whitespace-nowrap shrink-0 transition-colors"
              title={user ? `Signed in as ${user.email}` : 'Create a new engineering mission'}
            >
              New Mission
            </button>
          )}
        </div>
      </header>

      {/* Non-intrusive Error Banner */}
      {bannerError && (
        <div className="shrink-0 bg-rose-950/90 border-b border-rose-500/40 px-6 py-2 flex items-center justify-between gap-4 text-xs text-rose-200 z-30">
          <span className="truncate">{bannerError}</span>
          <button
            type="button"
            onClick={() => setBannerError(null)}
            className="text-rose-300 hover:text-white font-medium shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Viewport */}
      <main className="flex-1 min-h-0 relative">
        {view === 'office' && (
          <OfficeViewport
            agents={agents}
            agentStates={agentStates}
            runs={runs}
            activeRun={runs.find((r) => r.id === officeActiveRunId) ?? null}
            onDismissActiveRun={() => {
              stopSpeaking();
              setOfficeActiveRunId(null);
            }}
            onOpenRunDetails={(runId) => {
              setSelectedRunId(runId);
              setView('tasks');
            }}
            onCancelMission={(runId) => void handleCancelMission(runId)}
            onStopAgent={(agentId) => void handleStopAgent(agentId)}
            onSpeakText={(txt, voice, lang) => {
              unlockAudio();
              void speakText(txt, voice, lang, { toggleIfSame: true });
            }}
            speechStatus={speechStatus}
            wsConnected={wsConnected}
            wsLatencyMs={wsLatencyMs}
            selectedAgentId={selectedAgentId}
            onSelectAgent={setSelectedAgentId}
            recentMessages={recentMessages}
            language={language}
            onChangeLanguage={setLanguage}
            onQuickCommand={(promptText, attachments) => void handleStartMission(promptText, 'high', undefined, attachments)}
            onBannerError={setBannerError}
            isSendingCommand={isSendingCommand}
            isRecording={isRecording && recordingTarget === 'mission'}
            isTranscribing={isTranscribing && !selectedAgentId}
            onToggleVoice={() => void handleToggleVoice('mission')}
            ttsEnabled={ttsEnabled}
            onToggleTts={() => {
              unlockAudio();
              setTtsEnabled((v) => {
                if (v) stopSpeaking();
                return !v;
              });
            }}
          />
        )}

        {view === 'command' && (
          <CommandDashboard
            agents={agents}
            agentStates={agentStates}
            runs={runs}
            projects={projects}
            auditLogs={auditLogs}
            usageLogs={usageLogs}
            capabilities={capabilities}
            userEmail={user?.email ?? null}
            onSignOut={() => void signOutUser()}
            onInspectAgent={(id) => setSelectedAgentId(id)}
            onOpenTask={(runId) => {
              setSelectedRunId(runId);
              setView('tasks');
            }}
            onLaunchMission={() => setView('tasks')}
            onResolveApproval={handleResolveApproval}
          />
        )}

        {view === 'tasks' && (
          <TasksWorkspace
            runs={runs}
            boardTasks={boardTasks}
            capabilities={capabilities}
            selectedRunId={selectedRunId}
            onSelectRun={setSelectedRunId}
            projects={projects}
            activeProjectId={activeProjectId}
            onChangeActiveProject={setActiveProjectId}
            agents={agents}
            language={language}
            onChangeLanguage={setLanguage}
            onStartMission={(promptText, priority, attachments) =>
              handleStartMission(promptText, priority, undefined, attachments)
            }
            onResolveApproval={handleResolveApproval}
            onCancelMission={handleCancelMission}
            onStopAgent={handleStopAgent}
            onSaveBoardTask={handleSaveBoardTask}
            onDeleteBoardTask={handleDeleteBoardTask}
            onApproveOpenPR={handleApproveOpenPR}
            onRejectPR={handleRejectPR}
            onApproveMergePR={handleApproveMergePR}
            onRefreshCi={handleRefreshCi}
            onFixCiFailures={handleFixCiFailures}
            onUpdateMissionStage={handleUpdateMissionStage}
            onUpdateMissionDod={handleUpdateMissionDod}
            onCloseMissionTasks={handleCloseMissionTasks}
            onBannerError={setBannerError}
            onSpeakText={(txt, voice, lang) => {
              unlockAudio();
              void speakText(txt, voice, lang, { toggleIfSame: true });
            }}
            isRecording={isRecording && recordingTarget === 'mission'}
            onToggleVoice={() => void handleToggleVoice('mission')}
          />
        )}

        {view === 'projects' && (
          <ProjectsWorkspace
            projects={projects}
            activeProjectId={activeProjectId}
            onSelectProject={setActiveProjectId}
            onSaveProject={handleSaveProject}
            onDeleteProject={handleDeleteProject}
          />
        )}

        {view === 'memory' && (
          <MemoryWorkspace
            memories={memories}
            projects={projects}
            onSaveMemory={handleSaveMemory}
            onDeleteMemory={handleDeleteMemory}
          />
        )}

        {/* On-Demand Agent Inspector Drawer */}
        <AgentInspectorDrawer
          agent={selectedAgent}
          runtime={selectedAgentRuntime}
          activeProject={projects.find((p) => p.id === activeProjectId) ?? projects[0] ?? null}
          messages={conversations}
          language={language}
          capabilities={capabilities}
          isRecording={Boolean(selectedAgent && isRecording && recordingTarget === selectedAgent.id)}
          onToggleVoice={(agentId) => void handleToggleVoice(agentId)}
          onClose={() => setSelectedAgentId(null)}
          onSaveConfig={handleSaveAgentConfig}
          onSendMessage={handleDirectAgentMessage}
          onBannerError={setBannerError}
          onStopAgent={(agentId) => void handleStopAgent(agentId)}
          onSpeakText={(txt, voice, lang) => {
            unlockAudio();
            void speakText(txt, voice, lang, { toggleIfSame: true });
          }}
        />
      </main>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <HQAppContent />
    </ErrorBoundary>
  );
}
