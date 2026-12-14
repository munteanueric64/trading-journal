import { readFile } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { BackupError, backupFileName } from '../src/app/backupFormat';
import {
  addScreenshot,
  ApiError,
  createBackup,
  isCommand,
  isReadable,
  readRow,
  readTable,
  runCommand,
} from './api';
import type { Store } from './schema';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Largest request body accepted (backups with screenshots can be large). */
const MAX_BODY = 200 * 1024 * 1024;

export interface HandlerOptions {
  store: Store;
  /** Folder with the built app (`dist`). */
  staticDir: string;
  /** Port the server listens on; requests for other hosts are refused. */
  port: number;
}

function send(res: ServerResponse, status: number, body: string | Uint8Array, type: string) {
  res.writeHead(status, {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

function json(res: ServerResponse, status: number, value: unknown) {
  send(res, status, JSON.stringify(value), 'application/json; charset=utf-8');
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new ApiError(413, 'The request is too large.');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * Only this machine may talk to the server: the Host header must name the local address (this
 * blocks DNS-rebinding pages), and requests that change data must come from the app's own
 * origin (this blocks other web pages posting to the journal).
 */
/** Raster image types a screenshot may have. SVG is left out: it can carry scripts. */
const IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/bmp',
  'image/avif',
]);

function imageType(contentType: string): string | undefined {
  const type = contentType.split(';')[0]!.trim().toLowerCase();
  return IMAGE_TYPES.has(type) ? type : undefined;
}

export function isAllowed(req: Pick<IncomingMessage, 'headers' | 'method'>, port: number): boolean {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (!hosts.includes(req.headers.host ?? '')) return false;
  if (req.method === 'GET' || req.method === 'HEAD') return true;
  const origin = req.headers.origin;
  return origin !== undefined && hosts.some((h) => origin === `http://${h}`);
}

export function createHandler(options: HandlerOptions) {
  const { store, staticDir, port } = options;
  const root = normalize(staticDir + sep);

  async function serveStatic(path: string, res: ServerResponse) {
    const relative = path === '/' ? 'index.html' : decodeURIComponent(path.slice(1));
    const file = normalize(join(root, relative));
    if (!file.startsWith(root)) return send(res, 404, 'Not found', 'text/plain');
    try {
      const body = await readFile(file);
      send(res, 200, body, MIME[extname(file)] ?? 'application/octet-stream');
    } catch {
      // Unknown paths get the app (hash routing handles the rest).
      try {
        send(res, 200, await readFile(join(root, 'index.html')), MIME['.html']!);
      } catch {
        send(res, 500, 'The app is not built. Run: npm run build', 'text/plain');
      }
    }
  }

  async function api(req: IncomingMessage, res: ServerResponse, url: URL) {
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent); // ['api', ...]
    const [, kind, a, b] = parts;

    if (req.method === 'GET' && kind === 'tables' && a && isReadable(a)) {
      if (b !== undefined) return json(res, 200, readRow(store, a, b));
      const [filter] = [...url.searchParams.entries()];
      return json(res, 200, readTable(store, a, filter));
    }
    if (req.method === 'GET' && kind === 'screenshots' && a && b === 'image') {
      const row = store.screenshots.get(a);
      if (!row) return send(res, 404, 'Not found', 'text/plain');
      // A stored type outside the list (e.g. from a restored backup) is only offered as a file.
      return send(res, 200, row.data, imageType(row.mime) ?? 'application/octet-stream');
    }
    if (req.method === 'POST' && kind === 'screenshots' && !a) {
      const mime = imageType(req.headers['content-type'] ?? '');
      if (!mime)
        throw new ApiError(415, 'Only PNG, JPEG, GIF, WebP, BMP or AVIF images can be attached.');
      const tradeId = url.searchParams.get('tradeId');
      const day = url.searchParams.get('day');
      const target = tradeId ? { tradeId } : day ? { day } : undefined;
      if (!target) throw new ApiError(400, 'Missing tradeId or day.');
      const data = new Uint8Array(await readBody(req));
      return json(res, 200, addScreenshot(store, target, { mime, data }));
    }
    if (req.method === 'GET' && kind === 'backup') {
      const backup = createBackup(store);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${backupFileName(backup.exportedAt)}"`,
      );
      return json(res, 200, backup);
    }
    if (req.method === 'POST' && kind === 'rpc' && a && isCommand(a)) {
      if (!(req.headers['content-type'] ?? '').startsWith('application/json')) {
        throw new ApiError(415, 'Expected JSON.');
      }
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}') as {
        args?: unknown;
      };
      const args = Array.isArray(body.args) ? body.args : [];
      return json(res, 200, runCommand(store, a, args) ?? null);
    }
    throw new ApiError(404, 'Unknown API route.');
  }

  return async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (!isAllowed(req, port)) return send(res, 403, 'Forbidden', 'text/plain');
      const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
      if (url.pathname.startsWith('/api/')) return await api(req, res, url);
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, '', 'text/plain');
      return await serveStatic(url.pathname, res);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : e instanceof BackupError ? 400 : 500;
      if (status === 500) console.error(e);
      const message = e instanceof Error ? e.message : String(e);
      if (!res.headersSent) json(res, status, { error: message });
      else res.end();
    }
  };
}
