import { describe, expect, it } from 'vitest';
import { isFoldedIn, MAX_FOLDED, parseFolded, withFolded } from '../src/lib/foldedAnnouncements.js';

const notice = { id: 'a', publishedAt: '2026-12-01T02:00:00.000Z', editedAt: null };

describe('folded announcements', () => {
  it('stays folded until unfolded, and opens again once its author edits it', () => {
    const folded = withFolded([], notice, true);
    expect(isFoldedIn(folded, notice)).toBe(true);
    expect(isFoldedIn(folded, { ...notice, id: 'b' })).toBe(false);

    const edited = { ...notice, editedAt: '2026-12-02T02:00:00.000Z' };
    expect(isFoldedIn(folded, edited)).toBe(false);
    const refolded = withFolded(folded, edited, true);
    expect(refolded).toHaveLength(1);
    expect(isFoldedIn(refolded, edited)).toBe(true);

    expect(withFolded(refolded, edited, false)).toEqual([]);
  });

  it('forgets the oldest fold once full', () => {
    let list = withFolded([], notice, true);
    for (let i = 0; i < MAX_FOLDED; i++) list = withFolded(list, { ...notice, id: `n${i}` }, true);
    expect(list).toHaveLength(MAX_FOLDED);
    expect(isFoldedIn(list, notice)).toBe(false);
  });

  it('treats a missing or damaged saved list as nothing folded', () => {
    expect(parseFolded(null)).toEqual([]);
    expect(parseFolded('{oops')).toEqual([]);
    expect(parseFolded('{"a":1}')).toEqual([]);
    expect(parseFolded('[["a","v"],["b"],3]')).toEqual([['a', 'v']]);
  });
});
