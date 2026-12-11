// Build of the Claude edition: the same React UI, bundled to run as a Claude artifact.
// Server-only modules are swapped for in-page versions that use Claude's page capabilities
// (sample for the agents, db for storage, tts/dictation for voice). Output: dist-claude/.
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { defineConfig } from 'vite';

const here = (p: string) => path.resolve(import.meta.dirname, p);

export default defineConfig({
  base: './',
  plugins: [
    {
      // Swap two server-only modules wherever they are imported from (relative paths).
      name: 'claude-edition-swaps',
      enforce: 'pre',
      resolveId(source, importer) {
        if (!importer || !source.startsWith('.')) return null;
        const abs = path.resolve(path.dirname(importer), source).replace(/\.ts$/, '');
        if (abs === here('src/lib/firebase')) return here('src/claude/store.ts');
        if (abs === here('src/server/modelProvider')) return here('src/claude/modelProvider.ts');
        return null;
      },
    },
    react(),
    tailwindcss(),
    {
      name: 'claude-edition-entry',
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) =>
          html
          .replace('/src/main.tsx', '/src/claude/main.tsx')
          .replace(/<title>[^<]*<\/title>/, (t) =>
            `${t}\n    <meta name="claude:search" content="A 3D office where ten AI engineering agents (CTO, product manager, designer, frontend, backend, QA, security, DevOps, research and docs) plan and run software missions. You type or speak a request, watch the team work at their desks, review a task board and approve steps. It looks like a dark command center with a glass office building. Also called an AI engineering HQ or multi-agent dev team." />`
          ),
      },
    },
  ],
  define: {
    'import.meta.env.VITE_HQ_EDITION': JSON.stringify('claude'),
  },
  resolve: {
    alias: [
      { find: /^firebase\/auth$/, replacement: here('src/claude/shims/auth.ts') },
      { find: /^@google\/genai$/, replacement: here('src/claude/shims/genai.ts') },
      { find: /^crypto$/, replacement: here('src/claude/shims/crypto.ts') },
      { find: /^path$/, replacement: here('src/claude/shims/path.ts') },
      { find: /^fs$/, replacement: here('src/claude/shims/fs.ts') },
      { find: /^mammoth$/, replacement: here('src/claude/shims/mammoth.ts') },
      { find: '@', replacement: here('.') },
    ],
  },
  build: {
    outDir: 'dist-claude',
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    assetsInlineLimit: 0,
  },
});
