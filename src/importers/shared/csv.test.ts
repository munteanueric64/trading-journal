import { describe, expect, it } from 'vitest';
import { decodeText, headerIndex, parseCsv } from './csv';

describe('parseCsv', () => {
  it('parses quoted fields with commas, quotes and newlines', () => {
    expect(parseCsv('a,"b,1","say ""hi""","x\ny"\n1,2,3,4\n')).toEqual([
      ['a', 'b,1', 'say "hi"', 'x\ny'],
      ['1', '2', '3', '4'],
    ]);
  });

  it('keeps empty trailing fields', () => {
    expect(parseCsv('a,b,,\n')).toEqual([['a', 'b', '', '']]);
  });

  it('handles CRLF, BOM and a missing final newline', () => {
    expect(parseCsv('﻿a,b\r\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });

  it('auto-detects semicolon and tab delimiters', () => {
    expect(parseCsv('a;b;c\n1;2;3')[1]).toEqual(['1', '2', '3']);
    expect(parseCsv('a\tb\n1\t2')[1]).toEqual(['1', '2']);
  });

  it('skips blank lines', () => {
    expect(parseCsv('a\n\nb\n')).toEqual([['a'], ['b']]);
  });
});

describe('headerIndex', () => {
  it('finds columns case-insensitively and returns -1 when missing', () => {
    const idx = headerIndex(['Account', ' Order ID ', 'Fill Id']);
    expect(idx('order id')).toBe(1);
    expect(idx('missing')).toBe(-1);
  });
});

describe('decodeText', () => {
  it('decodes UTF-16 LE with BOM', () => {
    const bytes = new Uint8Array([0xff, 0xfe, 0x61, 0x00, 0x2c, 0x00, 0x62, 0x00]);
    expect(decodeText(bytes)).toBe('a,b');
  });
});
