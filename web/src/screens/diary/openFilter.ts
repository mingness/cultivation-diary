/**
 * Class's entry filters, worked out from one month's list of shared (or To leaders) entries (no server round trip): the calendar's
 * counts per day, the authors with their counts, and the entries a day and/or author leaves.
 */
import { userDay } from '../../lib/dates.js';
import type { ClassEntryRow } from '../class/rules.js';

export interface OpenFilter {
  date: string | null;
  user: string | null;
}

/** The reader's day an entry was posted on (D45; the server's month lists use the same days). */
const postedDay = (row: ClassEntryRow, timeZone?: string) =>
  userDay(new Date(row.postedAt), timeZone);

export function dayCounts(
  rows: readonly ClassEntryRow[],
  timeZone?: string,
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const row of rows) {
    const day = postedDay(row, timeZone);
    counts[day] = (counts[day] ?? 0) + 1;
  }
  return counts;
}

export interface Author {
  id: string;
  name: string;
  entries: number;
}

/**
 * Everyone with an open entry in the list, most entries first, then by name. A deleted account (D47) is no
 * longer offered, though its entries stay in the feed.
 */
export function authorsOf(rows: readonly ClassEntryRow[]): Author[] {
  const byId = new Map<string, Author>();
  for (const row of rows) {
    if (row.author.former) continue;
    const found = byId.get(row.author.id);
    if (found) found.entries += 1;
    else {
      byId.set(row.author.id, {
        id: row.author.id,
        name: row.author.name || row.author.username,
        entries: 1,
      });
    }
  }
  return [...byId.values()].sort((a, b) => b.entries - a.entries || a.name.localeCompare(b.name));
}

export function applyFilter<R extends ClassEntryRow>(
  rows: readonly R[],
  filter: OpenFilter,
  timeZone?: string,
): R[] {
  return rows.filter(
    (row) =>
      (filter.date === null || postedDay(row, timeZone) === filter.date) &&
      (filter.user === null || row.author.id === filter.user),
  );
}
