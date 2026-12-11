import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ChevronDown, ChevronUp, ExternalLink, Loader2, Mic, MicOff, Send, Square, Volume2, VolumeX, X } from 'lucide-react';
import type {
  AgentId,
  AgentMessage,
  AgentProfile,
  AgentRuntimeState,
  AgentWorkingState,
  OrchestrationRun,
  SupportedLanguage,
  UploadedAttachment,
} from '../shared/types.ts';
import { animateAgentRig, createAgentAvatar, type AvatarRig } from '../three/avatarBuilder.ts';
import { buildOfficeEnvironment } from '../three/officeBuilder.ts';
import { createContactShadowTexture } from '../three/textures.ts';
import { AttachmentChipsBar, FileAttachmentPicker } from './FileAttachmentPicker.tsx';

interface OfficeViewportProps {
  agents: AgentProfile[];
  agentStates: Record<AgentId, AgentRuntimeState>;
  runs: OrchestrationRun[];
  activeRun: OrchestrationRun | null;
  onDismissActiveRun: () => void;
  onOpenRunDetails: (runId: string) => void;
  onCancelMission: (runId: string) => void;
  onStopAgent: (agentId: AgentId) => void;
  onSpeakText: (text: string, voiceName: string, language?: SupportedLanguage) => void;
  speechStatus: 'idle' | 'loading' | 'playing';
  wsConnected: boolean;
  wsLatencyMs: number | null;
  selectedAgentId: AgentId | null;
  onSelectAgent: (agentId: AgentId | null) => void;
  recentMessages: AgentMessage[];
  language: SupportedLanguage;
  onChangeLanguage: (lang: SupportedLanguage) => void;
  onQuickCommand: (prompt: string, attachments?: UploadedAttachment[]) => void;
  onBannerError?: (msg: string) => void;
  isSendingCommand: boolean;
  isRecording: boolean;
  isTranscribing: boolean;
  onToggleVoice: () => void;
  ttsEnabled: boolean;
  onToggleTts: () => void;
}

type CameraPresetKey = 'overview' | 'exterior' | AgentId;

const CAMERA_PRESETS: Record<CameraPresetKey, { pos: [number, number, number]; target: [number, number, number] }> = {
  overview: { pos: [0, 13.4, 24.8], target: [0, 2.2, -2.2] },
  exterior: { pos: [28.5, 13.5, 31.0], target: [0, 4.8, -2.2] },
  manager: { pos: [0, 3.8, 5.5], target: [0, 1.2, 0.2] },
  pm: { pos: [-5.1, 3.5, -4.4], target: [-6.8, 1.15, -8.6] },
  designer: { pos: [-8.2, 3.5, 0.9], target: [-12.8, 1.15, 0.3] },
  frontend: { pos: [8.2, 3.5, 0.9], target: [12.8, 1.15, 0.3] },
  developer: { pos: [-11.3, 3.5, -0.9], target: [-8.4, 1.1, -3.6] },
  qa: { pos: [-11.2, 3.5, 6.9], target: [-8.4, 1.1, 4.2] },
  security: { pos: [11.3, 3.5, -0.9], target: [8.4, 1.1, -3.6] },
  devops: { pos: [11.2, 3.5, 6.9], target: [8.4, 1.1, 4.2] },
  researcher: { pos: [0, 3.6, -4.1], target: [0, 1.2, -8.2] },
  writer: { pos: [5.1, 3.5, -4.4], target: [6.8, 1.15, -8.6] },
};

const STATUS_LABELS: Record<AgentWorkingState, string> = {
  idle: 'Ready',
  thinking: 'Thinking',
  planning: 'Planning',
  coding: 'Coding',
  researching: 'Researching',
  testing: 'Testing',
  reviewing: 'Reviewing',
  waiting_approval: 'Approval',
  completed: 'Completed',
  failed: 'Failed',
};

const ACTIVE_WORKING_STATES = new Set<AgentWorkingState>([
  'thinking',
  'planning',
  'coding',
  'researching',
  'testing',
  'reviewing',
  'waiting_approval',
]);

function formatLatency(ms: number): string {
  if (ms < 1000) return `${Math.max(1, Math.round(ms))}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function getStatusVisual(
  status: AgentWorkingState,
  accentHex: string,
  enabled: boolean,
  wsConnected: boolean
): {
  dotColor: string;
  glowColor: string;
  borderGlow: string;
  textClass: string;
  label: string;
  pulse: boolean;
} {
  if (!enabled) {
    return {
      dotColor: '#64748B',
      glowColor: 'rgba(100, 116, 139, 0.25)',
      borderGlow: 'transparent',
      textClass: 'text-slate-500',
      label: 'Disabled',
      pulse: false,
    };
  }

  switch (status) {
    case 'thinking':
    case 'planning':
      return {
        dotColor: '#F59E0B',
        glowColor: 'rgba(245, 158, 11, 0.72)',
        borderGlow: 'rgba(245, 158, 11, 0.28)',
        textClass: 'text-amber-400 font-medium',
        label: STATUS_LABELS[status],
        pulse: true,
      };
    case 'coding':
      return {
        dotColor: '#38BDF8',
        glowColor: 'rgba(56, 189, 248, 0.75)',
        borderGlow: 'rgba(56, 189, 248, 0.3)',
        textClass: 'text-sky-400 font-medium',
        label: STATUS_LABELS[status],
        pulse: true,
      };
    case 'testing':
      return {
        dotColor: '#10B981',
        glowColor: 'rgba(16, 185, 129, 0.75)',
        borderGlow: 'rgba(16, 185, 129, 0.3)',
        textClass: 'text-emerald-400 font-medium',
        label: STATUS_LABELS[status],
        pulse: true,
      };
    case 'researching':
      return {
        dotColor: '#2DD4BF',
        glowColor: 'rgba(45, 212, 191, 0.75)',
        borderGlow: 'rgba(45, 212, 191, 0.3)',
        textClass: 'text-teal-300 font-medium',
        label: STATUS_LABELS[status],
        pulse: true,
      };
    case 'reviewing':
      return {
        dotColor: accentHex,
        glowColor: `${accentHex}bf`,
        borderGlow: `${accentHex}4d`,
        textClass: 'text-violet-300 font-medium',
        label: STATUS_LABELS[status],
        pulse: true,
      };
    case 'waiting_approval':
      return {
        dotColor: '#FB923C',
        glowColor: 'rgba(251, 146, 60, 0.85)',
        borderGlow: 'rgba(251, 146, 60, 0.42)',
        textClass: 'text-orange-300 font-semibold',
        label: STATUS_LABELS[status],
        pulse: true,
      };
    case 'completed':
      return {
        dotColor: '#10B981',
        glowColor: 'rgba(16, 185, 129, 0.7)',
        borderGlow: 'rgba(16, 185, 129, 0.25)',
        textClass: 'text-emerald-400 font-medium',
        label: STATUS_LABELS[status],
        pulse: false,
      };
    case 'failed':
      return {
        dotColor: '#F43F5E',
        glowColor: 'rgba(244, 63, 94, 0.78)',
        borderGlow: 'rgba(244, 63, 94, 0.32)',
        textClass: 'text-rose-400 font-medium',
        label: STATUS_LABELS[status],
        pulse: false,
      };
    case 'idle':
    default:
      return wsConnected
        ? {
            dotColor: '#10B981',
            glowColor: 'rgba(16, 185, 129, 0.55)',
            borderGlow: 'rgba(16, 185, 129, 0.1)',
            textClass: 'text-slate-300',
            label: STATUS_LABELS.idle,
            pulse: false,
          }
        : {
            dotColor: '#64748B',
            glowColor: 'rgba(100, 116, 139, 0.25)',
            borderGlow: 'transparent',
            textClass: 'text-slate-500',
            label: 'Offline',
            pulse: false,
          };
  }
}

interface ScreenTag {
  agentId: AgentId;
  x: number;
  y: number;
  visible: boolean;
}

interface DataPulse {
  mesh: THREE.Mesh;
  curve: THREE.QuadraticBezierCurve3;
  progress: number;
}

const _projVec = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlPos = new THREE.Vector3();

export const OfficeViewport: React.FC<OfficeViewportProps> = ({
  agents,
  agentStates,
  runs,
  activeRun,
  onDismissActiveRun,
  onOpenRunDetails,
  onCancelMission,
  onStopAgent,
  onSpeakText,
  speechStatus,
  wsConnected,
  wsLatencyMs,
  selectedAgentId,
  onSelectAgent,
  recentMessages,
  language,
  onChangeLanguage,
  onQuickCommand,
  onBannerError,
  isSendingCommand,
  isRecording,
  isTranscribing,
  onToggleVoice,
  ttsEnabled,
  onToggleTts,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const agentStatesRef = useRef(agentStates);
  const selectedAgentRef = useRef(selectedAgentId);
  const onSelectAgentRef = useRef(onSelectAgent);
  const cameraTransitionRef = useRef<{ active: boolean; pos: THREE.Vector3; target: THREE.Vector3 }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.pos),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
  });
  const pendingPulsesRef = useRef<Array<{ from: AgentId; to: AgentId; color: string }>>([]);
  const lastProcessedMsgIdRef = useRef<string | null>(null);

  const [activePreset, setActivePreset] = useState<CameraPresetKey>('overview');
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [quickPrompt, setQuickPrompt] = useState('');
  const [quickAttachments, setQuickAttachments] = useState<UploadedAttachment[]>([]);
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [hoveredAgentId, setHoveredAgentId] = useState<AgentId | null>(null);
  const [screenTags, setScreenTags] = useState<ScreenTag[]>([]);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  const hasActiveTimers = useMemo(
    () =>
      Object.values(agentStates).some(
        (st) => ACTIVE_WORKING_STATES.has(st.status) && typeof st.activeSinceMs === 'number'
      ),
    [agentStates]
  );

  // Tick elapsed execution latency smoothly only while at least one agent is actively running
  useEffect(() => {
    if (!hasActiveTimers) return;
    setNowTick(Date.now());
    const id = window.setInterval(() => {
      setNowTick(Date.now());
    }, 150);
    return () => clearInterval(id);
  }, [hasActiveTimers]);

  // Fallback historical latency from latest persisted run/subtask per agent
  const historicalLatencyByAgent = useMemo(() => {
    const map: Partial<Record<AgentId, number>> = {};
    for (const run of runs) {
      if (map.manager == null && run.durationMs > 0) {
        map.manager = run.durationMs;
      }
      for (const step of run.subtasks) {
        if (map[step.assignedAgent] == null && step.durationMs > 0) {
          map[step.assignedAgent] = step.durationMs;
        }
      }
    }
    return map;
  }, [runs]);

  agentStatesRef.current = agentStates;
  selectedAgentRef.current = selectedAgentId;
  onSelectAgentRef.current = onSelectAgent;

  // Enqueue 3D data arcs when new agent-to-agent messages arrive
  useEffect(() => {
    if (recentMessages.length === 0) return;
    const latest = recentMessages[recentMessages.length - 1];
    if (latest.id === lastProcessedMsgIdRef.current) return;
    lastProcessedMsgIdRef.current = latest.id;

    if (latest.fromAgent !== 'user') {
      const fromProfile = agents.find((a) => a.id === latest.fromAgent);
      const color = fromProfile?.accentHex || '#F59E0B';
      if (latest.toAgent === 'all') {
        for (const a of agents) {
          if (a.id !== latest.fromAgent) {
            pendingPulsesRef.current.push({ from: latest.fromAgent, to: a.id, color });
          }
        }
      } else if (latest.toAgent !== 'user') {
        pendingPulsesRef.current.push({ from: latest.fromAgent, to: latest.toAgent, color });
      }
    }
  }, [recentMessages, agents]);

  // Keyboard shortcut H to toggle Cinema/Zen dock mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key.toLowerCase() === 'h' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const jumpToPreset = (key: CameraPresetKey) => {
    setActivePreset(key);
    const preset = CAMERA_PRESETS[key];
    cameraTransitionRef.current.pos.set(...preset.pos);
    cameraTransitionRef.current.target.set(...preset.target);
    cameraTransitionRef.current.active = true;
    if (key !== 'overview' && key !== 'exterior') {
      onSelectAgent(key);
    }
  };

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // Software WebGL probe (renderer string only; never default to software unless confirmed)
    const isSoftwareGl = (() => {
      try {
        const probeCanvas = document.createElement('canvas');
        const gl = probeCanvas.getContext('webgl2');
        if (!gl) return false;
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
        const gpu = String(gl.getParameter(param) || '');
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
      } catch {
        return false;
      }
    })();

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    // Set pixelRatio BEFORE setSize so Retina/HiDPI backing buffer is always crisp
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, true);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglUnavailable(true);
    };
    const onContextRestored = () => {
      setWebglUnavailable(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x243854);
    // Linear far-horizon fog matching twilight sky horizon (0% haze anywhere on the HQ building & campus)
    scene.fog = new THREE.Fog(0x3a5272, 72, 178);

    // Procedural Studio Environment reflections (RoomEnvironment)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 280);
    camera.position.set(...CAMERA_PRESETS.overview.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 3.5;
    controls.maxDistance = 64;
    controls.maxPolarAngle = Math.PI * 0.485;
    controls.update();

    controls.addEventListener('start', () => {
      cameraTransitionRef.current.active = false;
    });

    // Golden-Hour Architectural Lighting Rig (balanced natural daylight + warm interior fill)
    const hemiLight = new THREE.HemisphereLight(0xdcebff, 0x645b52, 1.05);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff0d4, 1.85);
    keyLight.position.set(22, 30, 24);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 92;
    keyLight.shadow.camera.left = -28;
    keyLight.shadow.camera.right = 28;
    keyLight.shadow.camera.top = 28;
    keyLight.shadow.camera.bottom = -28;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x9ec8ff, 0.72);
    rimLight.position.set(-22, 16, -24);
    scene.add(rimLight);

    const atriumWarmLight = new THREE.PointLight(0xffe5bd, 2.4, 38, 1.4);
    atriumWarmLight.position.set(0, 6.2, 0.2);
    scene.add(atriumWarmLight);

    // Build architectural office + 6 composite avatars
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const envRefs = buildOfficeEnvironment(scene, agents, maxAniso);
    const contactShadowTex = createContactShadowTexture();

    const rigs = new Map<AgentId, AvatarRig>();
    const clickableProxies: THREE.Object3D[] = [];

    for (const profile of agents) {
      const rig = createAgentAvatar(profile, contactShadowTex);
      rigs.set(profile.id, rig);
      clickableProxies.push(rig.hitProxy);
      scene.add(rig.root);
    }

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycasting on dedicated layer 1 with throttled pointermove
    const raycaster = new THREE.Raycaster();
    raycaster.layers.set(1);
    const pointer = new THREE.Vector2();
    let pointerDownX = 0;
    let pointerDownY = 0;
    let lastHoverCheck = 0;

    const updatePointer = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const moveDist = Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY);
      if (moveDist > 6) return; // Ignore orbit drags
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableProxies, false);
      if (hits.length > 0) {
        const id = hits[0].object.userData.agentId as AgentId | undefined;
        if (id) {
          onSelectAgentRef.current(id);
          return;
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 65) return;
      lastHoverCheck = now;
      updatePointer(e);
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(clickableProxies, false);
      const id = (hits[0]?.object.userData.agentId as AgentId | undefined) ?? null;
      renderer.domElement.style.cursor = id ? 'pointer' : 'grab';
      setHoveredAgentId(id);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    // Active inter-agent message pulse spheres
    const pulses: DataPulse[] = [];
    const pulseGeo = new THREE.SphereGeometry(0.09, 10, 10);

    // ResizeObserver for crisp HiDPI container fitting
    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth || 1;
      const h = container.clientHeight || 1;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, true);
    });
    resizeObserver.observe(container);

    // Animation loop with software WebGL fenceSync pacing
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let tagUpdateAccum = 0;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const tick = () => {
      if (disposed) return;

      const delta = Math.min(clock.getDelta(), 0.1);
      const elapsed = clock.getElapsedTime();

      // Rotate central CTO holographic core & orbital rings gently
      envRefs.holoCore.rotation.y = elapsed * 0.45;
      envRefs.holoCore.rotation.x = Math.sin(elapsed * 0.6) * 0.2;
      envRefs.holoRing.rotation.z = -elapsed * 0.35;
      envRefs.holoOuterRing.rotation.z = elapsed * 0.24;
      envRefs.holoOuterRing.rotation.y = Math.sin(elapsed * 0.3) * 0.25;

      // Smooth exponential camera preset transitions
      if (cameraTransitionRef.current.active) {
        _targetCamPos.copy(cameraTransitionRef.current.pos);
        _targetCtrlPos.copy(cameraTransitionRef.current.target);
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 5, delta);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 5, delta);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 5, delta);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetCtrlPos.x, 5, delta);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetCtrlPos.y, 5, delta);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetCtrlPos.z, 5, delta);
        if (
          camera.position.distanceTo(_targetCamPos) < 0.05 &&
          controls.target.distanceTo(_targetCtrlPos) < 0.05
        ) {
          cameraTransitionRef.current.active = false;
        }
      }

      controls.update();

      // Update agent movement targets & role animations
      const liveStates = agentStatesRef.current;
      const selectedId = selectedAgentRef.current;

      rigs.forEach((rig, id) => {
        const st = liveStates[id];
        const status = st?.status ?? 'idle';
        const targetLoc = st?.targetLocation ?? id;

        if (targetLoc === id) {
          rig.targetPos.copy(rig.homePos);
        } else {
          const destRig = rigs.get(targetLoc);
          if (destRig) {
            // Stand respectfully 1.75m away from the destination workstation along vector from home
            const angle = Math.atan2(rig.homePos.z - destRig.homePos.z, rig.homePos.x - destRig.homePos.x);
            rig.targetPos.set(
              destRig.homePos.x + Math.cos(angle) * 1.85,
              0,
              destRig.homePos.z + Math.sin(angle) * 1.85
            );
          }
        }

        animateAgentRig(rig, status, elapsed, delta, selectedId === id);
      });

      // Spawn queued message data arcs
      while (pendingPulsesRef.current.length > 0) {
        const req = pendingPulsesRef.current.shift()!;
        const fromRig = rigs.get(req.from);
        const toRig = rigs.get(req.to);
        if (fromRig && toRig) {
          const start = fromRig.currentPos.clone().add(new THREE.Vector3(0, 1.5, 0));
          const end = toRig.currentPos.clone().add(new THREE.Vector3(0, 1.5, 0));
          const mid = start.clone().lerp(end, 0.5);
          mid.y += 1.6;
          const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
          const mat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(req.color),
            emissive: new THREE.Color(req.color),
            emissiveIntensity: 1.5,
          });
          const mesh = new THREE.Mesh(pulseGeo, mat);
          scene.add(mesh);
          pulses.push({ mesh, curve, progress: 0 });
        }
      }

      // Advance active data arcs
      for (let i = pulses.length - 1; i >= 0; i -= 1) {
        const p = pulses[i];
        p.progress += delta * 0.9;
        if (p.progress >= 1) {
          scene.remove(p.mesh);
          (p.mesh.material as THREE.Material).dispose();
          pulses.splice(i, 1);
        } else {
          p.curve.getPoint(p.progress, p.mesh.position);
        }
      }

      renderer.render(scene, camera);

      // Periodically project world labels to 2D DOM coordinates (~12Hz to keep React ultra-light)
      tagUpdateAccum += delta;
      if (tagUpdateAccum >= 0.085) {
        tagUpdateAccum = 0;
        const rectW = container.clientWidth;
        const rectH = container.clientHeight;
        const nextTags: ScreenTag[] = [];
        rigs.forEach((rig, id) => {
          _projVec.copy(rig.currentPos);
          _projVec.y += 2.02;
          _projVec.project(camera);
          const visible = _projVec.z < 1 && _projVec.x >= -1.05 && _projVec.x <= 1.05 && _projVec.y >= -1.05 && _projVec.y <= 1.05;
          nextTags.push({
            agentId: id,
            x: ((_projVec.x + 1) / 2) * rectW,
            y: (-(_projVec.y - 1) / 2) * rectH,
            visible,
          });
        });
        setScreenTags(nextTags);
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      pulseGeo.dispose();
      contactShadowTex.dispose();
      envRT.dispose();
      envRefs.disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [agents]);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = quickPrompt.trim();
    if (!trimmed || isSendingCommand) return;
    onQuickCommand(trimmed, quickAttachments);
    setQuickPrompt('');
    setQuickAttachments([]);
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0B101B] select-none">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Graceful fallback if WebGL is unavailable */}
      {webglUnavailable && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#0B101B] p-8 z-20">
          <div className="max-w-md border border-slate-800 bg-[#111827] rounded-xl p-6 text-center">
            <h2 className="font-display text-lg font-semibold text-slate-100">3D Viewport Unavailable</h2>
            <p className="mt-2 text-sm text-slate-400">
              WebGL rendering is unavailable in this browser context. You can manage all ten AI specialists directly from the Command, Tasks, Projects, and Memory tabs above.
            </p>
          </div>
        </div>
      )}

      {/* Projected Semantic DOM Nameplates with Glowing Activity Beacons & Live Latency */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden z-10">
        {screenTags.map((tag) => {
          if (!tag.visible) return null;
          const profile = agents.find((a) => a.id === tag.agentId);
          const runtime = agentStates[tag.agentId];
          if (!profile || !runtime) return null;
          const isSelected = selectedAgentId === tag.agentId;
          const isHovered = hoveredAgentId === tag.agentId;
          const isWorking = ACTIVE_WORKING_STATES.has(runtime.status);
          const visual = getStatusVisual(runtime.status, profile.accentHex, profile.enabled, wsConnected);

          const liveElapsedMs =
            isWorking && typeof runtime.activeSinceMs === 'number'
              ? Math.max(0, nowTick - runtime.activeSinceMs)
              : null;
          const recordedModelMs = runtime.lastLatencyMs ?? historicalLatencyByAgent[tag.agentId] ?? null;

          let latencyText = '—';
          let latencyClass = 'text-slate-500';
          let latencyTooltip = 'No live latency sample yet';

          if (liveElapsedMs !== null) {
            latencyText = formatLatency(liveElapsedMs);
            latencyClass = 'text-amber-300';
            latencyTooltip = `Active execution elapsed: ${latencyText}`;
          } else if (recordedModelMs !== null) {
            latencyText = formatLatency(recordedModelMs);
            latencyClass =
              recordedModelMs < 1500
                ? 'text-emerald-400'
                : recordedModelMs < 4500
                ? 'text-amber-400'
                : 'text-rose-400';
            latencyTooltip = `Last AI response: ${latencyText}${wsLatencyMs != null ? ` · HQ link RTT: ${wsLatencyMs}ms` : ''}`;
          } else if (wsConnected && wsLatencyMs !== null) {
            latencyText = `${wsLatencyMs}ms`;
            latencyClass =
              wsLatencyMs < 120 ? 'text-emerald-400' : wsLatencyMs < 350 ? 'text-amber-400' : 'text-rose-400';
            latencyTooltip = `Live HQ WebSocket RTT: ${wsLatencyMs}ms`;
          }

          const cardBoxShadow =
            isSelected || isHovered
              ? `0 10px 26px rgba(2, 6, 23, 0.72), 0 0 18px ${visual.borderGlow}`
              : isWorking
              ? `0 8px 20px rgba(2, 6, 23, 0.65), 0 0 16px ${visual.borderGlow}`
              : '0 6px 16px rgba(2, 6, 23, 0.55)';

          return (
            <div
              key={tag.agentId}
              role="button"
              tabIndex={0}
              onClick={() => onSelectAgent(tag.agentId)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectAgent(tag.agentId);
                }
              }}
              title={`${profile.name} (${profile.roleTitle}) — ${runtime.currentAction || visual.label} · ${latencyTooltip}`}
              style={{
                left: `${Math.round(tag.x)}px`,
                top: `${Math.round(tag.y)}px`,
                transform: 'translate(-50%, -100%)',
                boxShadow: cardBoxShadow,
                borderColor:
                  isSelected || isHovered
                    ? 'rgba(245, 158, 11, 0.78)'
                    : isWorking
                    ? visual.glowColor
                    : undefined,
              }}
              className={`pointer-events-auto cursor-pointer absolute overflow-hidden px-3 py-2 rounded-lg border text-left transition-[background-color,border-color,box-shadow] duration-150 ${
                isSelected || isHovered
                  ? 'bg-[#0F172A] text-slate-100'
                  : 'bg-[#0B101B]/95 border-slate-700/80 text-slate-200 hover:border-slate-500'
              }`}
            >
              {/* Header row: Glowing status beacon + Name + Role + Per-Agent Stop */}
              <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                <div className="flex items-center gap-2">
                  <span className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center" aria-hidden="true">
                    {visual.pulse && (
                      <span
                        className="absolute inline-flex h-full w-full rounded-full opacity-75 motion-safe:animate-ping"
                        style={{ backgroundColor: visual.dotColor }}
                      />
                    )}
                    <span
                      className="relative inline-flex h-2 w-2 rounded-full"
                      style={{
                        backgroundColor: visual.dotColor,
                        boxShadow: `0 0 8px ${visual.glowColor}, 0 0 14px ${visual.glowColor}`,
                      }}
                    />
                  </span>
                  <span className="text-xs font-semibold text-slate-100">{profile.name}</span>
                  <span className="text-[11px] text-slate-500" aria-hidden="true">·</span>
                  <span className="text-[11px] text-slate-400">{profile.shortRole}</span>
                </div>

                {isWorking && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onStopAgent(tag.agentId);
                    }}
                    className="ml-1 px-1.5 py-0.5 rounded border border-rose-500/60 bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 text-[10px] font-semibold inline-flex items-center gap-1 transition-colors"
                    title={`Stop ${profile.name}`}
                    aria-label={`Stop ${profile.name}`}
                  >
                    <Square className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
                    <span>{language === 'km' ? 'បញ្ឈប់' : 'Stop'}</span>
                  </button>
                )}
              </div>

              {/* Telemetry row: Explicit status label + progress + live latency */}
              <div className="mt-1 flex items-center justify-between gap-3 text-[11px] font-mono tabular-nums whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  <span className={visual.textClass}>{visual.label}</span>
                  {isWorking && runtime.progress > 0 && (
                    <>
                      <span className="text-slate-600" aria-hidden="true">/</span>
                      <span className="text-slate-300">{runtime.progress}%</span>
                    </>
                  )}
                </span>

                <span className={`inline-flex items-center gap-1 ${latencyClass}`}>
                  <span>{latencyText}</span>
                  {liveElapsedMs !== null && <span className="text-[10px] text-slate-400">live</span>}
                </span>
              </div>

              {/* Luminous bottom progress track when actively executing */}
              {isWorking && (
                <div className="absolute inset-x-0 bottom-0 h-[2px] bg-slate-800/80">
                  <div
                    className="h-full transition-all duration-300"
                    style={{
                      width: `${Math.max(12, Math.min(100, runtime.progress || 20))}%`,
                      backgroundColor: visual.dotColor,
                      boxShadow: `0 0 8px ${visual.glowColor}`,
                    }}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Mid-Viewport Occlusion) */}
      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 w-[min(920px,94vw)] flex flex-col items-center pointer-events-none">
        <button
          type="button"
          onClick={() => setDockCollapsed((c) => !c)}
          className="pointer-events-auto mb-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-md border border-slate-700/80 bg-[#0F172A] text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 transition-colors whitespace-nowrap"
          aria-label={dockCollapsed ? 'Show Controls' : 'Hide Controls'}
        >
          {dockCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{dockCollapsed ? 'Show Controls' : 'Hide Controls'}</span>
        </button>

        {!dockCollapsed && (
          <div className="pointer-events-auto w-full rounded-xl border border-slate-700/80 bg-[#0F172A]/95 p-3 shadow-2xl space-y-2.5">
            {/* Live HQ Response & Voice Status Strip (Shows answers directly in the 3D Office) */}
            {(isRecording || isTranscribing || activeRun) && (
              <div className="rounded-lg border border-slate-700/80 bg-[#0B101B] px-3.5 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0 text-xs">
                    <span className="font-semibold text-amber-400 whitespace-nowrap shrink-0">
                      {isRecording
                        ? language === 'km'
                          ? 'កំពុងស្តាប់សំឡេង...'
                          : 'Listening...'
                        : isTranscribing
                          ? language === 'km'
                            ? 'កំពុងបម្លែងសំឡេង...'
                            : 'Transcribing voice...'
                            : activeRun?.status === 'completed'
                              ? 'Vireak Sok · CTO Manager'
                              : activeRun?.status === 'cancelled'
                                ? language === 'km'
                                  ? 'បានបញ្ឈប់ភារកិច្ច'
                                  : 'Stopped'
                                : activeRun?.status === 'failed'
                                  ? 'HQ Error'
                                  : language === 'km'
                                    ? 'ក្រុមការងារកំពុងគិត និងដំណើរការ...'
                                    : 'Team thinking & working...'}
                    </span>
                    {activeRun && !isRecording && !isTranscribing && (
                      <span className="text-slate-400 truncate">· {activeRun.prompt}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {activeRun &&
                      ['pending', 'planning', 'running', 'waiting_approval'].includes(activeRun.status) &&
                      !isRecording &&
                      !isTranscribing && (
                        <button
                          type="button"
                          onClick={() => onCancelMission(activeRun.id)}
                          className="px-2.5 py-1 rounded-md border border-rose-500/60 bg-rose-500/15 hover:bg-rose-500/25 text-[11px] font-semibold text-rose-300 inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                          title="Stop active mission and all working engineers"
                        >
                          <Square className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
                          <span>{language === 'km' ? 'បញ្ឈប់ទាំងអស់' : 'Stop All'}</span>
                        </button>
                      )}
                    {activeRun?.finalReport && (
                      <button
                        type="button"
                        onClick={() => onSpeakText(activeRun.finalReport, 'Charon', activeRun.language)}
                        className={`px-2 py-1 rounded-md border text-[11px] inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                          speechStatus === 'playing'
                            ? 'border-amber-500/70 bg-amber-500/15 text-amber-300'
                            : speechStatus === 'loading'
                              ? 'border-amber-500/40 bg-[#111827] text-amber-200'
                              : 'border-slate-700 bg-[#111827] hover:border-amber-500/60 text-slate-200'
                        }`}
                        title={
                          speechStatus === 'playing'
                            ? 'Stop voice playback'
                            : speechStatus === 'loading'
                              ? 'Cancel loading audio'
                              : 'Play spoken response'
                        }
                      >
                        {speechStatus === 'loading' ? (
                          <Loader2 className="w-3 h-3 text-amber-400 animate-spin" />
                        ) : speechStatus === 'playing' ? (
                          <Square className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                        ) : (
                          <Volume2 className="w-3 h-3 text-amber-400" />
                        )}
                        <span>
                          {speechStatus === 'loading'
                            ? activeRun.language === 'km'
                              ? 'កំពុងរៀបចំ...'
                              : 'Loading...'
                            : speechStatus === 'playing'
                              ? activeRun.language === 'km'
                                ? 'បញ្ឈប់'
                                : 'Stop'
                              : activeRun.language === 'km'
                                ? 'ស្តាប់ម្តងទៀត'
                                : 'Listen'}
                        </span>
                      </button>
                    )}
                    {activeRun && activeRun.subtasks.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onOpenRunDetails(activeRun.id)}
                        className="px-2 py-1 rounded-md border border-slate-700 bg-[#111827] hover:border-slate-500 text-[11px] text-slate-300 hover:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Details</span>
                      </button>
                    )}
                    {activeRun && !isRecording && !isTranscribing && (
                      <button
                        type="button"
                        onClick={onDismissActiveRun}
                        className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
                        aria-label="Close response"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {isRecording ? (
                  <p className="text-xs text-slate-300">
                    {language === 'km'
                      ? 'សូមនិយាយសំណួររបស់អ្នក រួចចុចប៊ូតុងមីក្រូហ្វូនម្តងទៀតដើម្បីផ្ញើ។'
                      : 'Speak your question, then click the microphone button again to send (team will reply in Khmer).'}
                  </p>
                ) : isTranscribing ? (
                  <p className="text-xs text-slate-400">
                    {language === 'km'
                      ? 'កំពុងបញ្ជូនសំឡេងទៅក្រុមវិស្វករ Xemxao Engineer HQ...'
                      : 'Sending your voice message to Xemxao Engineer HQ...'}
                  </p>
                ) : activeRun?.error ? (
                  <p className="text-xs text-rose-300">{activeRun.error}</p>
                ) : activeRun?.status === 'cancelled' && !activeRun.finalReport ? (
                  <p className="text-xs text-slate-400">
                    {language === 'km'
                      ? 'ភារកិច្ចត្រូវបានបញ្ឈប់ដោយអ្នកប្រើប្រាស់។'
                      : 'Stopped by user. You can send a new question anytime.'}
                  </p>
                ) : activeRun?.finalReport ? (
                  <div className="text-xs sm:text-sm text-slate-100 leading-relaxed whitespace-pre-wrap max-h-36 overflow-y-auto pr-1">
                    {activeRun.finalReport}
                  </div>
                ) : activeRun ? (
                  <div className="space-y-1.5">
                    <p className="text-xs text-slate-400">
                      {activeRun.planSummary ||
                        (activeRun.language === 'km'
                          ? 'Vireak Sok កំពុងពិនិត្យស្ថានភាពការងារថ្ងៃនេះ និងរៀបចំចម្លើយ...'
                          : 'Vireak Sok is checking today’s HQ status and preparing a response...')}
                    </p>
                    {/* Per-agent quick stop controls for any currently active engineers */}
                    {agents.some((a) => ACTIVE_WORKING_STATES.has(agentStates[a.id]?.status)) && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {agents
                          .filter((a) => ACTIVE_WORKING_STATES.has(agentStates[a.id]?.status))
                          .map((a) => (
                            <button
                              key={a.id}
                              type="button"
                              onClick={() => onStopAgent(a.id)}
                              className="px-2 py-0.5 rounded border border-slate-700 bg-[#111827] hover:border-rose-500/60 hover:text-rose-300 text-[11px] text-slate-300 inline-flex items-center gap-1.5 transition-colors"
                              title={`Stop ${a.name} (${agentStates[a.id]?.status})`}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: a.accentHex }}
                              />
                              <span>{a.name.split(' ')[0]}</span>
                              <span className="text-slate-500">·</span>
                              <Square className="w-2.5 h-2.5 fill-rose-400 text-rose-400" />
                              <span className="text-rose-300">{language === 'km' ? 'បញ្ឈប់' : 'Stop'}</span>
                            </button>
                          ))}
                      </div>
                    )}
                  </div>
                ) : null}
              </div>
            )}

            {/* Uploaded File Chips for Quick Command */}
            {quickAttachments.length > 0 && (
              <AttachmentChipsBar
                attachments={quickAttachments}
                onRemove={(id) => setQuickAttachments((prev) => prev.filter((a) => a.id !== id))}
              />
            )}

            {/* Quick Manager Command & Voice Input Row */}
            <form onSubmit={handleQuickSubmit} className="flex items-center gap-2">
              <div className="flex items-center rounded-lg border border-slate-700/80 bg-[#0B101B] p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => onChangeLanguage('en')}
                  className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    language === 'en' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLanguage('km')}
                  className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    language === 'km' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ខ្មែរ
                </button>
              </div>

              <button
                type="button"
                onClick={onToggleVoice}
                disabled={isTranscribing}
                className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors disabled:opacity-50 ${
                  isRecording
                    ? 'bg-rose-600 border-rose-500 text-white'
                    : 'bg-[#0B101B] border-slate-700/80 text-slate-300 hover:text-white hover:border-slate-500'
                }`}
                title={isRecording ? 'Stop Voice Recording' : 'Speak to HQ Team (everyone answers in Khmer)'}
                aria-label={isRecording ? 'Stop Voice Recording' : 'Start Voice Recording'}
              >
                {isRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>

              <FileAttachmentPicker
                compact
                attachments={quickAttachments}
                onChange={setQuickAttachments}
                onError={onBannerError}
                disabled={isSendingCommand || isTranscribing}
              />

              <input
                type="text"
                value={quickPrompt}
                onChange={(e) => setQuickPrompt(e.target.value)}
                placeholder={
                  isRecording
                    ? 'កំពុងស្តាប់... ចុចមីក្រូហ្វូនម្តងទៀតដើម្បីផ្ញើ'
                    : language === 'km'
                      ? 'សួរ ឬបញ្ជាក្រុមការងារនៅទីនេះ... (ឧ. ថ្ងៃនេះមានការងារអ្វីត្រូវធ្វើទេ?)'
                      : 'Ask or instruct the HQ team... (e.g. Is there anything to do today?)'
                }
                className="flex-1 min-w-0 h-9 rounded-lg border border-slate-700/80 bg-[#0B101B] px-3 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-500"
              />

              <button
                type="button"
                onClick={onToggleTts}
                className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                  ttsEnabled
                    ? 'bg-amber-500/15 border-amber-500/50 text-amber-400'
                    : 'bg-[#0B101B] border-slate-700/80 text-slate-400 hover:text-slate-200'
                }`}
                title={ttsEnabled ? 'Voice Readback Enabled' : 'Voice Readback Muted'}
                aria-label="Toggle Voice Readback"
              >
                {ttsEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
              </button>

              <button
                type="submit"
                disabled={isSendingCommand || isTranscribing || !quickPrompt.trim()}
                className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 disabled:cursor-not-allowed text-slate-950 font-semibold text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingCommand ? 'Sending...' : 'Dispatch'}</span>
              </button>
            </form>

            {/* Camera View & Workstation Selector Row */}
            <div className="mt-2.5 pt-2.5 border-t border-slate-800 flex items-center justify-between gap-2 overflow-x-auto">
              <div className="flex items-center gap-1">
                {(
                  [
                    ['overview', 'HQ'],
                    ['exterior', 'Building'],
                    ['manager', 'CTO'],
                    ['pm', 'PM'],
                    ['designer', 'UI/UX'],
                    ['frontend', 'Frontend'],
                    ['developer', 'Backend'],
                    ['qa', 'QA'],
                    ['security', 'Security'],
                    ['devops', 'DevOps'],
                    ['researcher', 'Research'],
                    ['writer', 'Docs'],
                  ] as Array<[CameraPresetKey, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => jumpToPreset(key)}
                    className={`px-2 py-1 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      activePreset === key
                        ? 'bg-slate-800 text-amber-400'
                        : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/50'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0 hidden sm:inline">
                Drag to orbit · Scroll to zoom · Click any engineer to inspect
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
