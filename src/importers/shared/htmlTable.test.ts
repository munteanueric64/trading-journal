import { describe, expect, it } from 'vitest';
import { readHtmlTableGrid } from './htmlTable';

describe('readHtmlTableGrid', () => {
  it('places cells by column, honouring colspan and skipping hidden cells', () => {
    const html = `<table>
      <tr><th colspan="4" align="right">Account:</th><th colspan="10"><b>1 (USD)</b></th></tr>
      <tr bgcolor="#FFF"><td>a</td><td>b</td><td class="hidden" colspan="8"></td><td class="">c</td><td colspan="2">d</td><td>e</td></tr>
    </table>`;
    expect(readHtmlTableGrid(html)).toEqual([
      ['Account:', , , , '1 (USD)'],
      ['a', 'b', 'c', 'd', , 'e'],
    ]);
  });

  it('strips tags, decodes entities and collapses whitespace', () => {
    const grid = readHtmlTableGrid(
      '<tr><td><div><b>Fish &amp;\n  Chips</b><br></div></td><td>5&nbsp;053.29</td><td>&#x41;&#66;</td></tr>',
    );
    expect(grid[0]).toEqual(['Fish & Chips', '5 053.29', 'AB']);
  });

  it('handles unclosed cells and ignores comments, styles and scripts', () => {
    const grid = readHtmlTableGrid(
      '<style><!-- td{} --></style><!-- <tr><td>x</td></tr> --><TR><TD>1<TD>2</TR>',
    );
    expect(grid).toEqual([['1', '2']]);
  });

  it('keeps empty rows so row positions are preserved', () => {
    expect(readHtmlTableGrid('<tr><td></td></tr><tr><td>x</td></tr>')).toEqual([[], ['x']]);
  });
});
