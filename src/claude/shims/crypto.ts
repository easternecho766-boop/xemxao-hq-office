// Claude edition stand-ins for the small parts of Node's 'crypto', 'path' and 'fs'
// that the shared orchestrator and tools use. Everything runs inside the browser page.

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, '0')).join('');
}

const cryptoShim = {
  randomBytes(n: number) {
    const hex = randomHex(n);
    return { toString: (_enc?: string) => hex };
  },
  randomUUID(): string {
    return globalThis.crypto.randomUUID();
  },
  createHash() {
    throw new Error('Hashing is not available in the Claude edition.');
  },
};
export default cryptoShim;
export const randomBytes = cryptoShim.randomBytes;
export const randomUUID = cryptoShim.randomUUID;
