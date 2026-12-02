import {
  MIN_TILE,
  clampColumns,
  clampRows,
  describeGrid,
  gridLayout,
  presetFor,
} from '../src/lib/gridLayout';
import { labelSizeFor } from '../src/components/SymbolTile';

describe('gridLayout', () => {
  it('makes square tiles that fill the width when the board scrolls', () => {
    const g = gridLayout({ width: 390, height: 600, columns: 4, rows: null, spacing: 'medium' });
    // 390 - 5 gaps of 8 = 350, / 4 = 87
    expect(g).toMatchObject({ columns: 4, rows: null, gap: 8, tileWidth: 87, tileHeight: 87 });
    expect(g.reduced).toBe(false);
  });

  it('fits the chosen rows on one screen with taller tiles', () => {
    const g = gridLayout({ width: 390, height: 600, columns: 2, rows: 2, spacing: 'large' });
    // width: 390 - 3*16 = 342 / 2 = 171; height: 600 - 3*16 = 552 / 2 = 276
    expect(g).toMatchObject({ columns: 2, rows: 2, gap: 16, tileWidth: 171, tileHeight: 276 });
  });

  it('drops columns on a small phone rather than drawing tiles too small to press', () => {
    const g = gridLayout({ width: 320, height: 480, columns: 12, rows: null, spacing: 'medium' });
    expect(g.columns).toBeLessThan(12);
    expect(g.tileWidth).toBeGreaterThanOrEqual(MIN_TILE);
    expect(g.reduced).toBe(true);
  });

  it('drops rows on a short screen', () => {
    const g = gridLayout({ width: 640, height: 300, columns: 6, rows: 12, spacing: 'small' });
    expect(g.rows).toBeLessThan(12);
    expect(g.tileHeight).toBeGreaterThanOrEqual(MIN_TILE);
  });

  it('keeps one column however narrow, and never goes negative', () => {
    const g = gridLayout({ width: 0, height: 0, columns: 3, rows: 3, spacing: 'large' });
    expect(g.columns).toBe(1);
    expect(g.rows).toBe(1);
    expect(g.tileWidth).toBe(0);
  });
});

describe('grid helpers', () => {
  it('clamps columns and rows', () => {
    expect(clampColumns(40)).toBe(12);
    expect(clampColumns(0)).toBe(1);
    expect(clampRows(0)).toBeNull();
    expect(clampRows(null)).toBeNull();
    expect(clampRows(30)).toBe(12);
    expect(clampRows(2.4)).toBe(2);
  });

  it('names presets and describes layouts', () => {
    expect(presetFor({ columns: 2, rows: 2, spacing: 'large' })?.name).toBe('Extra large');
    expect(presetFor({ columns: 5, rows: null, spacing: 'medium' })).toBeNull();
    expect(describeGrid({ columns: 4, rows: null })).toBe('4 across, scrolls');
    expect(describeGrid({ columns: 3, rows: 3 })).toBe('3 × 3 on one screen');
  });
});

describe('labelSizeFor', () => {
  it('grows with the tile but keeps the longest word on one line', () => {
    expect(labelSizeFor('Yes', 87, 87)).toBe(13);
    expect(labelSizeFor('Yes', 300, 300)).toBe(28);
    const narrow = labelSizeFor('Toilet', MIN_TILE, 80);
    expect(narrow * 0.65 * 'Toilet'.length).toBeLessThanOrEqual(MIN_TILE - 10);
    expect(labelSizeFor('Supercalifragilistic', 48, 48)).toBe(10);
  });
});
