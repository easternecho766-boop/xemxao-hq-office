// Claude edition stand-in for Node's 'path' (POSIX rules only).

function normalizeParts(p: string): string[] {
  const out: string[] = [];
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') out.pop();
    else out.push(seg);
  }
  return out;
}

export const sep = '/';

export function basename(p: string, ext?: string): string {
  const parts = String(p).replace(/\/+$/, '').split('/');
  let base = parts[parts.length - 1] || '';
  if (ext && base.endsWith(ext)) base = base.slice(0, -ext.length);
  return base;
}

export function extname(p: string): string {
  const base = basename(p);
  const i = base.lastIndexOf('.');
  return i > 0 ? base.slice(i) : '';
}

export function join(...parts: string[]): string {
  const joined = parts.filter(Boolean).join('/');
  const abs = joined.startsWith('/');
  return (abs ? '/' : '') + normalizeParts(joined).join('/') || '.';
}

export function resolve(...parts: string[]): string {
  let acc = '';
  for (const p of parts) {
    if (!p) continue;
    acc = p.startsWith('/') ? p : `${acc}/${p}`;
  }
  return '/' + normalizeParts(acc || '/').join('/');
}

export function relative(from: string, to: string): string {
  const a = normalizeParts(resolve(from));
  const b = normalizeParts(resolve(to));
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i += 1;
  return [...a.slice(i).map(() => '..'), ...b.slice(i)].join('/');
}

export function dirname(p: string): string {
  const parts = normalizeParts(p);
  parts.pop();
  return (p.startsWith('/') ? '/' : '') + parts.join('/') || '.';
}

const pathShim = { sep, basename, extname, join, resolve, relative, dirname };
export default pathShim;
