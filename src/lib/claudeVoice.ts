// Voice through Claude when the HQ runs as a Claude artifact: replies are spoken with
// Claude's `tts` capability and the mic uses Claude's `dictation` capability (a page inside
// Claude cannot open the microphone itself). Outside Claude both stay null, and App.tsx
// keeps its original server-based voice path.

type Tts = {
  speak: (text: string | Array<{ text: string; voice?: string; language?: string }>, opts?: Record<string, unknown>) => Promise<void>;
  stop: () => void;
};
type Dictation = {
  start: () => Promise<void>;
  stop: () => Promise<void>;
  onPartial: (cb: (e: { text: string }) => void) => void;
  onFinal: (cb: (e: { text: string }) => void) => void;
  onState: (cb: (e: { state: string; reason?: string }) => void) => void;
};

let tts: Tts | null = null;
let dictation: Dictation | null = null;
let started = false;

// Gemini voice names in the HQ mapped onto Claude's four voices.
const VOICE_MAP: Record<string, string> = {
  Charon: 'rounded',
  Fenrir: 'rounded',
  Orus: 'rounded',
  Puck: 'glassy',
  Zephyr: 'airy',
  Aoede: 'airy',
  Kore: 'buttery',
  Leda: 'buttery',
};

function claudeUse(name: string): Promise<unknown> {
  const rt = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude;
  if (!rt?.use) return Promise.resolve(null);
  return rt.use(name).catch(() => null);
}

/** Call once at startup so the capabilities are ready by the time someone clicks. */
export function initClaudeVoice() {
  if (started) return;
  started = true;
  void claudeUse('tts').then((t) => {
    tts = (t as Tts) || null;
  });
  void claudeUse('dictation').then((d) => {
    dictation = (d as Dictation) || null;
    if (!dictation) return;
    dictation.onPartial(({ text }) => {
      session?.onPartial?.(`${session.text} ${text}`.trim());
    });
    dictation.onFinal(({ text }) => {
      if (session) session.text = `${session.text} ${text}`.trim();
    });
    dictation.onState(({ state, reason }) => {
      if (state === 'idle' && session && !session.settled) {
        const s = session;
        s.settled = true;
        session = null;
        if (reason !== 'stopped') s.onEnd(s.text, reason || 'idle');
      }
    });
  });
}

export const claudeVoice = {
  hasTts: () => Boolean(tts),
  hasDictation: () => Boolean(dictation),

  async speak(text: string, voiceName = 'Charon', language: 'en' | 'km' = 'en') {
    if (!tts) throw new Error('Claude voice is not available.');
    const voice = VOICE_MAP[voiceName] || 'rounded';
    const clean = text
      .replace(/```[\s\S]*?```/g, ' (code omitted) ')
      .replace(/[#*_`>|]/g, '')
      .trim()
      .slice(0, 6000);
    const lines: Array<{ text: string; voice: string; language: string }> = [];
    for (const para of clean.split(/\n{2,}/)) {
      let rest = para.replace(/\s+/g, ' ').trim();
      while (rest) {
        lines.push({ text: rest.slice(0, 1800), voice, language });
        rest = rest.slice(1800);
      }
    }
    if (lines.length) await tts.speak(lines);
  },

  stopSpeaking() {
    try {
      tts?.stop();
    } catch {
      // Nothing playing
    }
  },

  /** Must be called straight from a click: Claude starts listening right away. */
  startDictation(handlers: { onEnd: (text: string, reason: string) => void; onPartial?: (text: string) => void }) {
    if (!dictation) return Promise.reject(new Error('Dictation is not available.'));
    session = { text: '', settled: false, ...handlers };
    return dictation.start().catch((err: { code?: string }) => {
      session = null;
      throw err;
    });
  },

  /** Stops listening and resolves with everything heard in this session. */
  async stopDictation(): Promise<string> {
    if (!dictation) return '';
    const s = session;
    if (s) s.settled = true;
    try {
      await dictation.stop();
    } catch {
      // Already stopped
    }
    session = null;
    return s?.text.trim() || '';
  },
};

let session: { text: string; settled: boolean; onEnd: (text: string, reason: string) => void; onPartial?: (text: string) => void } | null = null;
