import type { Grid } from './xlsx';

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) => {
    if (e[0] === '#')
      return String.fromCodePoint(
        e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1),
      );
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/**
 * Converts all `<tr>` rows of an HTML document into a grid, placing each cell at its column
 * (`colspan` advances the column). Cells with class `hidden` are skipped entirely, as
 * MetaTrader adds hidden filler cells to data rows. Cell text has tags stripped and
 * whitespace collapsed; numeric-looking cells stay strings (callers parse them).
 * Works without a DOM (browser and Node).
 */
export function readHtmlTableGrid(html: string): Grid {
  const grid: Grid = [];
  const withoutComments = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  for (const tr of withoutComments.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row: Grid[number] = [];
    let col = 0;
    for (const cell of tr[1]!.matchAll(/<t([dh])\b([^>]*)>([\s\S]*?)(?=<t[dh]\b|<\/tr>|$)/gi)) {
      const attrs = cell[2]!;
      if (/\bclass\s*=\s*"[^"]*\bhidden\b/i.test(attrs)) continue;
      const span = Math.max(1, Number(/\bcolspan\s*=\s*"?(\d+)/i.exec(attrs)?.[1] ?? 1));
      const text = decodeEntities(
        cell[3]!
          .replace(/<\/t[dh]>[\s\S]*$/i, '')
          .replace(/<br\s*\/?>/gi, ' ')
          .replace(/<[^>]+>/g, ''),
      )
        .replace(/\s+/g, ' ')
        .trim();
      if (text !== '') row[col] = text;
      col += span;
    }
    grid.push(row);
  }
  return grid;
}
