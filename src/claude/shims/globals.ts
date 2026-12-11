// Claude edition: the few Node globals the shared server code touches (process.env and
// Buffer for base64 / UTF-8 work). Imported first, before any shared module runs.

const g = globalThis as unknown as Record<string, unknown>;

if (!g.process) {
  g.process = { env: {}, cwd: () => '/', platform: 'browser', versions: {} };
}

// @ts-expect-error Node's Buffer.from(string, encoding) differs from Uint8Array.from
class MiniBuffer extends Uint8Array {
  static from(value: string | ArrayLike<number> | ArrayBuffer, encoding?: string): MiniBuffer {
    if (typeof value === 'string') {
      if (encoding === 'base64') {
        const bin = atob(value.replace(/\s+/g, ''));
        const out = new MiniBuffer(bin.length);
        for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
        return out;
      }
      const bytes = new TextEncoder().encode(value);
      const out = new MiniBuffer(bytes.length);
      out.set(bytes);
      return out;
    }
    const src = value instanceof ArrayBuffer ? new Uint8Array(value) : Uint8Array.from(value as ArrayLike<number>);
    const out = new MiniBuffer(src.length);
    out.set(src);
    return out;
  }

  static isBuffer(v: unknown): boolean {
    return v instanceof MiniBuffer;
  }

  toString(encoding?: string): string {
    if (encoding === 'base64') {
      let bin = '';
      for (let i = 0; i < this.length; i += 0x8000) {
        bin += String.fromCharCode(...this.subarray(i, i + 0x8000));
      }
      return btoa(bin);
    }
    if (encoding === 'hex') {
      return Array.from(this, (b) => b.toString(16).padStart(2, '0')).join('');
    }
    return new TextDecoder('utf-8').decode(this);
  }
}

if (!g.Buffer) {
  g.Buffer = MiniBuffer;
}

export {};
