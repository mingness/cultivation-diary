/**
 * Which announcements this device's reader folded to their title (FRONTEND.md §4.9). Each is remembered with
 * the version that was folded, so one its author has edited since opens again. Only IDs and times are kept.
 */
import type { AnnouncementSummary } from '@diary/shared';
import { readPref, writePref } from './storage.js';

type Versioned = Pick<AnnouncementSummary, 'id' | 'publishedAt' | 'editedAt'>;
type Folded = readonly (readonly [id: string, version: string])[];

const PREF = 'foldedAnnouncements';
/** Enough for years of notices; the oldest folds are forgotten first. */
export const MAX_FOLDED = 300;

/** When it last changed for its readers. */
export const foldVersion = (a: Versioned) => a.editedAt ?? a.publishedAt ?? '';

/** The saved list; anything unreadable counts as nothing folded. */
export function parseFolded(saved: string | null): Folded {
  try {
    const list: unknown = JSON.parse(saved ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter(
      (item): item is [string, string] =>
        Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string',
    );
  } catch {
    return [];
  }
}

export function isFoldedIn(list: Folded, a: Versioned): boolean {
  return list.some(([id, version]) => id === a.id && version === foldVersion(a));
}

export function withFolded(list: Folded, a: Versioned, folded: boolean): Folded {
  const others = list.filter(([id]) => id !== a.id);
  return folded ? [...others, [a.id, foldVersion(a)] as const].slice(-MAX_FOLDED) : others;
}

export const isFolded = (a: Versioned): boolean => isFoldedIn(parseFolded(readPref(PREF)), a);

export function saveFolded(a: Versioned, folded: boolean): void {
  writePref(PREF, JSON.stringify(withFolded(parseFolded(readPref(PREF)), a, folded)));
}
