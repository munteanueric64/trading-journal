import { defineConfig } from 'vitest/config';
import preact from '@preact/preset-vite';

// The journal server (server/main.ts) serves the built app from dist/ at the site root.
// `npm run dev` serves the UI with hot reload and sends /api to a running journal server.
const apiPort = process.env.TJ_PORT ?? '5174';

export default defineConfig(({ isSsrBuild }) => ({
  base: process.env.BASE_PATH ?? '/',
  plugins: [preact()],
  // The server build (`--ssr server/main.ts`) needs no copy of public/.
  build: { target: 'es2022', sourcemap: true, copyPublicDir: !isSsrBuild },
  server: {
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${apiPort}`,
        changeOrigin: true,
        // The server accepts changes only from its own origin.
        headers: { origin: `http://127.0.0.1:${apiPort}` },
      },
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'server/**/*.test.ts'],
    environment: 'node',
  },
}));
