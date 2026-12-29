import { describe, expect, it } from 'vitest';
import { KEEP_MS, keptName, partToKeep, stillHolds } from '../src/api/kept.js';

describe('what this device keeps for opening without a connection (D61)', () => {
  it('keeps my own lists and entries, and nothing of the class, admins or versions', () => {
    expect(keptName(['documents', 'mine', '2026-12'])).toBe('documents/mine/2026-12');
    expect(keptName(['documents', 'entry', 'e1'])).toBe('documents/entry/e1');
    expect(keptName(['documents', 'today', 'any'])).toBe('documents/today/any');
    for (const key of [
      ['documents', 'open', 'c1', '2026-12'],
      ['documents', 'responses', 'h1'],
      ['documents', 'versions', 'e1'],
      ['leader', 'documents', 'x'],
      ['announcements', 'c1', '2026-12'],
    ]) {
      expect(keptName(key), key.join('/')).toBeNull();
    }
  });

  it('keeps an entry only if it is mine, and never the comments others wrote on it', () => {
    const mine = { view: 'owner', id: 'e1', comments: [{ body: 'theirs' }], ownComments: ['own'] };
    expect(partToKeep('documents/entry/e1', mine)).toEqual({ ...mine, comments: [] });
    expect(partToKeep('documents/entry/e2', { view: 'reader', id: 'e2' })).toBeUndefined();
    expect(partToKeep('documents/entry/e2', { view: 'leader', id: 'e2' })).toBeUndefined();
  });

  it('forgets after 30 days, and which entry is today’s once the day (from 04:00) is over', () => {
    const zone = 'Asia/Shanghai';
    const at = Date.parse('2026-12-29T14:00:00Z'); // 22:00
    const entry = { key: 'documents/entry/e1', at };
    expect(stillHolds(entry, new Date(at + KEEP_MS), zone)).toBe(true);
    expect(stillHolds(entry, new Date(at + KEEP_MS + 1), zone)).toBe(false);

    const today = { key: 'documents/today/any', at };
    expect(stillHolds(today, new Date('2026-12-29T19:59:00Z'), zone)).toBe(true); // 03:59
    expect(stillHolds(today, new Date('2026-12-29T20:00:00Z'), zone)).toBe(false); // 04:00
  });
});
