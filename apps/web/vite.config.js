import { createRequire } from 'node:module';
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const svelteVersion = (from) => createRequire(from)('svelte/package.json').version;
const runtimeSvelte = svelteVersion(import.meta.url);
const compilerSvelte = svelteVersion(import.meta.resolve('@sveltejs/vite-plugin-svelte'));
if (runtimeSvelte !== compilerSvelte) {
  throw new Error(
    `Two copies of svelte are installed: the site uses ${runtimeSvelte}, but vite-plugin-svelte compiles with ${compilerSvelte}. Run \`bun pm why svelte\` to find what pulls in the second copy.`,
  );
}

export default defineConfig({
  plugins: [svelte()],
  define: {
    'import.meta.env.VITE_BUILD_DATE': JSON.stringify(new Date().toISOString().slice(0, 10)),
    'import.meta.env.VITE_BUILD_COMMIT': JSON.stringify(process.env.VERCEL_GIT_COMMIT_SHA || ''),
  },
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3000',
        changeOrigin: true,
      },
    },
  },
  test: {
    include: ['test/**/*.test.js'],
  },
});
