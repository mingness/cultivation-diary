/** The comment editor's buttons (spec §5.2, §5.4), as a pure function so it can be tested exactly. */
import { COMMENT_LIMITS } from '@diary/shared';

export type CommentState = 'none' | 'draft' | 'submitted';

export interface CommentButtonInput {
  dirty: boolean;
  busy: boolean;
  /** What the server holds for this comment. */
  state: CommentState;
  /** Some visible text: a submitted comment needs it (comments hold no photos, D44). */
  hasContent: boolean;
  chars: number;
  /** A class admin unpublished it and it hasn't been edited since (D44): it goes up again only changed. */
  needsChange?: boolean;
}

export interface CommentButtons {
  draft: boolean;
  submit: boolean;
  submitLabel: 'submit' | 'update';
  submitBlockedBy: 'empty' | 'tooLong' | 'unchanged' | null;
}

/**
 * 暫存 while there are unsaved changes. Submit while there is something the author hasn't seen (changes, or a
 * saved draft), with text, within the 1,000-character limit, and, after a class admin unpublished it, changed;
 * it reads Update once an earlier version is up.
 */
export function commentButtons(input: CommentButtonInput): CommentButtons {
  const hasNews = input.dirty || input.state === 'draft';
  const tooLong = input.chars > COMMENT_LIMITS.chars;
  const blockedBy = !hasNews
    ? null
    : !input.hasContent
      ? 'empty'
      : tooLong
        ? 'tooLong'
        : input.needsChange && !input.dirty
          ? 'unchanged'
          : null;
  return {
    draft: input.dirty && !input.busy,
    submit: hasNews && blockedBy === null && !input.busy,
    submitLabel: input.state === 'submitted' ? 'update' : 'submit',
    submitBlockedBy: blockedBy,
  };
}

/**
 * Autosave may only keep a draft a draft: saving a submitted comment as a draft would take it away from the
 * student, so it only runs while the comment isn't submitted.
 */
export function mayAutosave(state: CommentState, dirty: boolean): boolean {
  return dirty && state !== 'submitted';
}
