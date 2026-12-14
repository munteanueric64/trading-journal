import { describe, expect, it } from 'vitest';
import { cacheVersion, precacheList, serviceWorkerSource } from './serviceWorker';

describe('service worker build', () => {
  it('precaches built files without maps or the worker', () => {
    expect(
      precacheList([
        'index.html',
        'assets/a.js',
        'assets/a.js.map',
        'sw.js',
        'icons/192.png',
        'assets/a.js',
      ]),
    ).toEqual(['assets/a.js', 'icons/192.png', 'index.html']);
  });

  it('changes the version when any file changes, not when the order does', () => {
    const a = [
      { name: 'index.html', content: '<html>' },
      { name: 'assets/a.js', content: new Uint8Array([1, 2, 3]) },
    ];
    const v = cacheVersion(a);
    expect(cacheVersion([...a].reverse())).toBe(v);
    expect(
      cacheVersion([a[0]!, { name: 'assets/a.js', content: new Uint8Array([1, 2, 4]) }]),
    ).not.toBe(v);
    expect(cacheVersion([{ name: 'index.html', content: '<html>' }])).not.toBe(v);
  });

  it('generates valid JavaScript with the base, files and version', () => {
    const src = serviceWorkerSource({
      base: '/trading-journal/',
      files: ['index.html', 'assets/a.js'],
      version: 'abc',
    });
    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain('const BASE = "/trading-journal/";');
    expect(src).toContain('const FILES = ["index.html","assets/a.js"];');
    expect(src).toContain("const CACHE = 'trading-journal-' + VERSION;");
  });
});
