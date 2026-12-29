/**
 * The editor's rules as pure functions, so they can be tested exactly (spec §5.2, §5.5; ARCHITECTURE §8.3).
 */
import { ENTRY_LIMITS } from '@diary/shared';

export interface ButtonInput {
  /** The editor differs from what was last saved. */
  dirty: boolean;
  /** The last save was an automatic one. */
  autosaved: boolean;
  /** A save or send is in flight. */
  busy: boolean;
  /** Leaders have the entry (it was submitted at least once), so changes wait for 發佈修改. */
  submittedOnce: boolean;
  /** Saved changes readers haven't seen yet (the server's `draft`, or pending voice notes). */
  pendingDraft: boolean;
  /** Visible characters, whitespace excluded. */
  chars: number;
}

export type SubmitBlock = 'unchanged' | 'tooLong' | null;

export interface Buttons {
  /** 儲存, or once sent 儲存，暫不發佈. */
  save: boolean;
  saveLabel: 'save' | 'saveForLater';
  /** 發佈修改: only once sent (null hides it); the first send is a 誰可以閱讀 choice instead (D37). */
  publish: boolean | null;
  /** Why 發佈修改 is off when there is something to publish. */
  publishBlockedBy: SubmitBlock;
  /** Whether choosing leaders or the class can send the writing now. */
  canSend: boolean;
}

/**
 * Saving is on while there are unsaved changes. Before an entry is sent, saving is all there is: whatever is
 * saved is only the author's. Once sent, saving keeps changes for later and 發佈修改 shows them to readers; it is
 * on while there is anything they haven't seen and the entry is within the length limit. A draft over the
 * limit still saves, so writing is never lost. After an automatic save, saving stays on: the writer hasn't pressed
 * it yet, and a button that greys out by itself on the way to it looks broken.
 */
export function editorButtons(input: ButtonInput): Buttons {
  const hasNews = input.dirty || input.pendingDraft;
  const tooLong = input.chars > ENTRY_LIMITS.chars;
  return {
    save: (input.dirty || input.autosaved) && !input.busy,
    saveLabel: input.submittedOnce ? 'saveForLater' : 'save',
    publish: input.submittedOnce ? hasNews && !tooLong && !input.busy : null,
    publishBlockedBy: input.submittedOnce && hasNews && tooLong ? 'tooLong' : null,
    canSend: !tooLong && !input.busy,
  };
}

/**
 * Whether 誰可以閱讀 offers "my leaders" (D53): not to someone with no leader now, since nobody would read it.
 * It stays where it is still needed: on an entry already sent to them, and on a shared one that can't go back to
 * only me because it has comments, where it is the only way to stop sharing. A homework response goes to its
 * class's leaders and TAs, so it always has it.
 */
export function offersLeaders(entry: {
  hasLeaders: boolean;
  homework: boolean;
  /** What the choice shows now. */
  shown: 'me' | 'leaders' | 'class';
  hasComments: boolean;
}): boolean {
  if (entry.hasLeaders || entry.homework || entry.shown === 'leaders') return true;
  return entry.shown === 'class' && entry.hasComments;
}

/** How long after a change this device's copy is written; photos make each write heavy. */
export const KEEP_AFTER_MS = { light: 1000, heavy: 5000 } as const;

/** A pause this long saves to the server; writing without one still saves this often. */
const AUTOSAVE_MS = {
  light: { pause: 5000, atMost: 30_000 },
  // Each save sends the photos again, which costs mobile data.
  heavy: { pause: 20_000, atMost: 120_000 },
} as const;

/** How long from this change to the automatic save, given how long ago the first unsaved change was (ms). */
export function autosaveIn(sinceFirst: number, heavy: boolean): number {
  const { pause, atMost } = AUTOSAVE_MS[heavy ? 'heavy' : 'light'];
  return Math.max(0, Math.min(pause, atMost - sinceFirst));
}

export type CounterTone = 'hidden' | 'quiet' | 'near' | 'over';

/** The length counter appears from 4,000 characters and turns amber near the limit; never red (FRONTEND §4.3). */
export function counterTone(chars: number): CounterTone {
  if (chars < ENTRY_LIMITS.charsCounterFrom) return 'hidden';
  if (chars > ENTRY_LIMITS.chars) return 'over';
  if (chars >= ENTRY_LIMITS.chars * 0.95) return 'near';
  return 'quiet';
}

/** Photos over this size or long edge are made smaller before they're inserted (ARCHITECTURE §8.3). */
export const IMAGE_MAX_EDGE = 1600;
export const IMAGE_TARGET_BYTES = 500_000;
/** JPEG qualities tried in turn until the photo is under the target size. */
export const IMAGE_QUALITIES = [0.8, 0.7, 0.6] as const;

/**
 * The size a photo is drawn at. Every photo is re-encoded, even a small one, because that is what removes its
 * metadata (location included); only large ones are scaled down.
 */
export function plannedSize(width: number, height: number): { width: number; height: number } {
  const longEdge = Math.max(width, height);
  if (longEdge <= IMAGE_MAX_EDGE) return { width, height };
  const scale = IMAGE_MAX_EDGE / longEdge;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}
