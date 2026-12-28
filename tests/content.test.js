import { describe, expect, it } from 'vitest';
import { EDITS, OUTRO } from '../src/portfolio.js';

describe('timeline content', () => {
  it('has 13 scenes', () => {
    expect(EDITS).toHaveLength(13);
  });

  it('keeps the three regular videos at 04, 08 and 12', () => {
    const wide = EDITS.map((edit, i) => (edit.wide ? i + 1 : null)).filter((n) => n !== null);
    expect(wide).toEqual([4, 8, 12]);
  });

  it('gives every scene a three digit code and a kind', () => {
    const kinds = ['MOTION', 'REEL', 'BLENDER', 'STORY MOTION'];
    for (const edit of EDITS) {
      expect(edit.code).toMatch(/^\d{3}$/);
      expect(kinds).toContain(edit.kind);
    }
  });

  it('links every scene to YouTube', () => {
    for (const edit of EDITS) {
      expect(edit.url).toMatch(/^https:\/\/(www\.youtube\.com\/shorts\/|youtu\.be\/|www\.youtube\.com\/watch\?v=)/);
    }
  });

  it('keeps the contact email in the outro', () => {
    expect(JSON.stringify(OUTRO)).toContain('Zahraghorbanian204@gmail.com');
  });
});
