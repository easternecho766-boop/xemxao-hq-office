// Claude edition: mammoth's browser build reads .docx from an ArrayBuffer, while the
// shared parser passes a Node-style { buffer }. This adapter converts between the two.
// @ts-expect-error the browser build ships without type declarations
import mammothBrowser from 'mammoth/mammoth.browser.js';

type Input = { buffer?: Uint8Array; arrayBuffer?: ArrayBuffer };

function toArrayBuffer(input: Input): ArrayBuffer {
  if (input.arrayBuffer) return input.arrayBuffer;
  const bytes = input.buffer ?? new Uint8Array();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

export function extractRawText(input: Input): Promise<{ value: string; messages: unknown[] }> {
  return mammothBrowser.extractRawText({ arrayBuffer: toArrayBuffer(input) });
}

export function convertToHtml(input: Input): Promise<{ value: string; messages: unknown[] }> {
  return mammothBrowser.convertToHtml({ arrayBuffer: toArrayBuffer(input) });
}

export default { extractRawText, convertToHtml };
