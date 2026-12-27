/**
 * Sharing an entry, docs/ARCHITECTURE.md §7.2 and spec §5.3. The author decides; leaders don't approve
 * anything, but any leader can take an entry back to private:
 *
 *   owner:   private ──share(scope)──► scope         (refused while a leader's unshare stands)
 *   owner:   scope ──share(other scope or class)──► that one instead (one class at a time, D53)
 *   either:  scope ──unshare──► private              (a leader's unshare stands until the next 更新)
 *
 * An entry written in Class (D43) is for the class: its author can't share it elsewhere or unshare it (taking it
 * back is withdrawing, not a sharing change); a leader may still unshare it, and its author's next 更新 with a
 * change shares it again (submitDocument).
 *
 * Only submitted entries can be shared. Who counts as owner or leader for a given entry is decided by the
 * authorisation policy (canOnDocument); this module only decides which changes each party may make from
 * which state.
 */
import type { Access, ShareScope } from '@diary/shared';

export type AccessEvent =
  | { readonly kind: 'share'; readonly scope: ShareScope; readonly classId?: string | undefined }
  | { readonly kind: 'unshare' };
export type Party = 'owner' | 'leader';

/** The facts about an entry that sharing depends on. */
export interface SharingFacts {
  readonly access: Access;
  readonly submitted: boolean;
  /** A leader unshared the entry and it hasn't been updated since. */
  readonly unsharedByLeader: boolean;
  /** Written in Class (D43): its audience is the class, not the author's choice. */
  readonly classEntry: boolean;
  /** For a share: it is with the class the entry is already in (D53), so only a new class or scope changes anything. */
  readonly sameClass: boolean;
}

export type TransitionResult =
  | { readonly ok: true; readonly next: Access; readonly unsharedByLeader: boolean }
  | {
      readonly ok: false;
      readonly reason: 'not_submitted' | 'invalid_transition' | 'unshared_by_leader';
    };

export function transitionAccess(
  facts: SharingFacts,
  event: AccessEvent,
  party: Party,
): TransitionResult {
  if (!facts.submitted) return { ok: false, reason: 'not_submitted' };
  if (facts.classEntry && party === 'owner') return { ok: false, reason: 'invalid_transition' };
  if (event.kind === 'share') {
    // Leaders don't publish other people's writing; that is the author's choice alone.
    if (party !== 'owner' || (facts.access === event.scope && facts.sameClass)) {
      return { ok: false, reason: 'invalid_transition' };
    }
    if (facts.unsharedByLeader) return { ok: false, reason: 'unshared_by_leader' };
    return { ok: true, next: event.scope, unsharedByLeader: false };
  }
  if (facts.access === 'private') return { ok: false, reason: 'invalid_transition' };
  // The author taking back their own entry leaves them free to share it again; a leader's decision holds
  // until the author changes the entry.
  return { ok: true, next: 'private', unsharedByLeader: party === 'leader' };
}
