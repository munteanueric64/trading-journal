import { strToU8, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { readXlsxGrid } from './xlsx';

function utf16(text: string): Uint8Array {
  const out = new Uint8Array(2 + text.length * 2);
  out[0] = 0xff;
  out[1] = 0xfe;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    out[2 + i * 2] = code & 0xff;
    out[3 + i * 2] = code >> 8;
  }
  return out;
}

const workbook = `<?xml version="1.0"?><workbook xmlns:r="r"><sheets><sheet name="Report" sheetId="1" r:id="rId7"/></sheets></workbook>`;
const rels = `<?xml version="1.0"?><Relationships><Relationship Id="rId7" Type="worksheet" Target="worksheets/data.xml"/></Relationships>`;
const strings = `<?xml version="1.0"?><sst><si><t>Trade History Report</t></si><si><r><t>Fish </t></r><r><t xml:space="preserve">&amp; Chips</t></r></si></sst>`;
const sheet = `<?xml version="1.0"?><worksheet><sheetData>
  <row r="1"><c r="A1" t="s"><v>0</v></c></row>
  <row r="3"><c r="B3" t="s"><v>1</v></c><c r="D3"><v>-13.81</v></c><c r="E3" s="2"/><c r="AA3" t="inlineStr"><is><t>inline &lt;x&gt;</t></is></c></row>
  <row r="4"><c r="A4" t="b"><v>1</v></c><c r="B4" t="str"><v>formula text</v></c></row>
</sheetData></worksheet>`;

function xlsx(encode: (s: string) => Uint8Array): Uint8Array {
  return zipSync({
    'xl/workbook.xml': encode(workbook),
    'xl/_rels/workbook.xml.rels': encode(rels),
    'xl/sharedStrings.xml': encode(strings),
    'xl/worksheets/data.xml': encode(sheet),
  });
}

describe('readXlsxGrid', () => {
  for (const [name, encode] of [
    ['UTF-8', strToU8],
    ['UTF-16 LE (MetaTrader)', utf16],
  ] as const) {
    it(`reads cells by position from ${name} XML`, () => {
      const grid = readXlsxGrid(xlsx(encode));
      expect(grid[0]![0]).toBe('Trade History Report');
      expect(grid[1]).toEqual([]);
      expect(grid[2]![1]).toBe('Fish & Chips');
      expect(grid[2]![3]).toBe(-13.81);
      expect(grid[2]![4]).toBeUndefined();
      expect(grid[2]![26]).toBe('inline <x>');
      expect(grid[3]![0]).toBe(true);
      expect(grid[3]![1]).toBe('formula text');
    });
  }

  it('rejects files that are not zip archives', () => {
    expect(() => readXlsxGrid(strToU8('not a zip'))).toThrow(/xlsx/);
  });
});
