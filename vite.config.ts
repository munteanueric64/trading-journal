import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';
import preact from '@preact/preset-vite';
import { cacheVersion, precacheList, serviceWorkerSource } from './src/pwa/serviceWorker.ts';

// GitHub Pages serves the site from /<repo>/; override with BASE_PATH for other hosts.
const base = process.env.BASE_PATH ?? '/trading-journal/';

function listFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? listFiles(path) : [path];
  });
}

/** Writes dist/sw.js listing every built file, so the app works offline after one visit. */
function serviceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'trading-journal-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir;
    },
    closeBundle() {
      const files = precacheList(
        listFiles(outDir).map((p) => relative(outDir, p).split(sep).join('/')),
      );
      const version = cacheVersion(
        files.map((name) => ({ name, content: readFileSync(join(outDir, name)) })),
      );
      writeFileSync(join(outDir, 'sw.js'), serviceWorkerSource({ base, files, version }));
    },
  };
}

export default defineConfig({
  base,
  plugins: [preact(), serviceWorker()],
  build: { target: 'es2022', sourcemap: true },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
  },
});
