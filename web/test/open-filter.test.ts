import { describe, expect, it } from 'vitest';
import type { OpenDocumentRow } from '../src/api/diary.js';
import { applyFilter, authorsOf, dayCounts } from '../src/screens/diary/openFilter.js';

const row = (id: string, diaryDate: string, author: string, name = ''): OpenDocumentRow => ({
  id,
  title: id,
  diaryDate,
  postedAt: `${diaryDate}T12:00:00Z`,
  author: {
    id: author,
    username: `u-${author}`,
    name,
    leaderColour: null,
    ta: false,
    former: false,
    hasPhoto: false,
  },
  commentCount: 0,
});

const rows = [
  row('a', '2026-10-01', 'p1', '陳明德'),
  row('b', '2026-10-01', 'p2'),
  row('c', '2026-10-03', 'p1', '陳明德'),
];

describe('open diary filters', () => {
  it('count entries per day for the calendar', () => {
    expect(dayCounts(rows, 'UTC')).toEqual({ '2026-10-01': 2, '2026-10-03': 1 });
  });

  it('count and narrow by the reader’s day of posting, not the writer’s date', () => {
    // 16:00 UTC on the 1st: midnight, so the 2nd, in Shanghai; the 1st in New York.
    const posted = { ...row('z', '2026-10-05', 'p1'), postedAt: '2026-10-01T16:00:00Z' };
    expect(dayCounts([posted], 'Asia/Shanghai')).toEqual({ '2026-10-02': 1 });
    expect(dayCounts([posted], 'America/New_York')).toEqual({ '2026-10-01': 1 });
    const on = (date: string) => applyFilter([posted], { date, user: null }, 'Asia/Shanghai');
    expect(on('2026-10-02')).toEqual([posted]);
    expect(on('2026-10-01')).toEqual([]);
  });

  it('list authors with their counts, most first, the username standing in for a missing name', () => {
    expect(authorsOf(rows)).toEqual([
      { id: 'p1', name: '陳明德', entries: 2 },
      { id: 'p2', name: 'u-p2', entries: 1 },
    ]);
  });

  it('no longer offer a deleted account as an author, though its entries stay (D47)', () => {
    const gone = {
      ...row('d', '2026-10-02', 'p3', '林'),
      author: { ...row('d', '', 'p3').author, former: true },
    };
    expect(authorsOf([...rows, gone]).map((a) => a.id)).toEqual(['p1', 'p2']);
    expect(
      applyFilter([...rows, gone], { date: '2026-10-02', user: null }, 'UTC').map((r) => r.id),
    ).toEqual(['d']);
  });

  it('narrow by day, by author, or both', () => {
    const ids = (filter: Parameters<typeof applyFilter>[1]) =>
      applyFilter(rows, filter, 'UTC').map((r) => r.id);
    expect(ids({ date: null, user: null })).toEqual(['a', 'b', 'c']);
    expect(ids({ date: '2026-10-01', user: null })).toEqual(['a', 'b']);
    expect(ids({ date: null, user: 'p1' })).toEqual(['a', 'c']);
    expect(ids({ date: '2026-10-01', user: 'p1' })).toEqual(['a']);
  });
});
