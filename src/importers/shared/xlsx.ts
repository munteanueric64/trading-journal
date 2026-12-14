import { unzipSync } from 'fflate';

export type CellValue = string | number | boolean | null;
/** Sparse grid: `grid[row][col]`, both 0-based, as positioned in the sheet. */
export type Grid = (CellValue | undefined)[][];

function decodeXml(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  return new TextDecoder('utf-8').decode(bytes);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function unescapeXml(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#')
      return String.fromCodePoint(
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1),
      );
    return ENTITIES[e] ?? m;
  });
}

function textOf(xml: string): string {
  let out = '';
  for (const m of xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) out += m[1];
  return unescapeXml(out);
}

/** `B12` → [11, 1] */
function cellRef(ref: string): [number, number] {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) throw new Error(`Bad cell reference ${ref}`);
  let col = 0;
  for (const ch of m[1]!) col = col * 26 + (ch.charCodeAt(0) - 64);
  return [+m[2]! - 1, col - 1];
}

function attr(attrs: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(attrs)?.[1];
}

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/').slice(0, -1);
  for (const seg of target.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}

/**
 * Reads the first worksheet of an .xlsx file into a grid of values.
 * Supports shared strings, inline strings, numbers and booleans; UTF-8 and UTF-16 XML parts
 * (MetaTrader writes UTF-16). Formulas are read from their cached values.
 */
export function readXlsxGrid(bytes: Uint8Array): Grid {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('Not a valid .xlsx file');
  }
  const read = (path: string) => {
    const f = files[path];
    return f ? decodeXml(f) : undefined;
  };

  const shared: string[] = [];
  const sst = read('xl/sharedStrings.xml');
  if (sst) for (const m of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(textOf(m[1]!));

  let sheetPath = 'xl/worksheets/sheet1.xml';
  const workbook = read('xl/workbook.xml');
  const rels = read('xl/_rels/workbook.xml.rels');
  const firstSheetRid = workbook && /<sheet\b[^>]*\br:id="([^"]+)"/.exec(workbook)?.[1];
  if (firstSheetRid && rels) {
    const rel = [...rels.matchAll(/<Relationship\b([^>]*)\/?>/g)].find(
      (m) => attr(m[1]!, 'Id') === firstSheetRid,
    );
    const target = rel && attr(rel[1]!, 'Target');
    if (target) sheetPath = resolvePath('xl/workbook.xml', target);
  }
  const sheet = read(sheetPath);
  if (!sheet) throw new Error('The workbook has no worksheet');

  const grid: Grid = [];
  for (const cell of sheet.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const attrs = cell[1]!;
    const body = cell[2] ?? '';
    const ref = attr(attrs, 'r');
    if (!ref) continue;
    const [row, col] = cellRef(ref);
    const type = attr(attrs, 't');
    const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];

    let value: CellValue = null;
    if (type === 's' && v !== undefined) value = shared[+v] ?? null;
    else if (type === 'inlineStr') value = textOf(body);
    else if (type === 'str' && v !== undefined) value = unescapeXml(v);
    else if (type === 'b' && v !== undefined) value = v === '1';
    else if (v !== undefined) value = Number(v);
    if (value === null || value === '') continue;

    (grid[row] ??= [])[col] = value;
  }
  for (let i = 0; i < grid.length; i++) grid[i] ??= [];
  return grid;
}
