/**
 * Types and schemas shared by the server and the web app.
 * The server validates with these schemas; the web app uses the inferred types.
 */
import { z } from 'zod';

/** Machine-readable error codes. The web app translates these; the server never sends display text. */
export const ErrorCode = {
  NotFound: 'not_found',
  ValidationFailed: 'validation_failed',
  PayloadTooLarge: 'payload_too_large',
  NotReady: 'not_ready',
  Internal: 'internal_error',
  Unauthorized: 'unauthorized',
  Forbidden: 'forbidden',
  /** A sharing change that isn't allowed from the entry's current state (docs/ARCHITECTURE.md §7.2). */
  InvalidTransition: 'invalid_transition',
  /** A leader stopped sharing this entry; its author can share it again after an update (更新). */
  UnsharedByLeader: 'unshared_by_leader',
  /** The entry has never been submitted, so it can't be shared or reviewed yet. */
  NotSubmitted: 'not_submitted',
  /** Login failed. Deliberately the same for unknown user, wrong password and locked account. */
  InvalidCredentials: 'invalid_credentials',
  CaptchaFailed: 'captcha_failed',
  /** A code from an email is wrong, used, expired or never existed: deliberately not said which. */
  CodeInvalid: 'code_invalid',
  /** This server can't send email, so it can't send a code (503). */
  EmailUnavailable: 'email_unavailable',
  UsernameTaken: 'username_taken',
  EmailTaken: 'email_taken',
  /** The session is waiting for an authenticator code, or must set one up first. */
  TotpRequired: 'totp_required',
  TotpInvalid: 'totp_invalid',
  /** Missing or wrong X-CSRF-Token header on a request that changes something. */
  CsrfFailed: 'csrf_failed',
  RateLimited: 'rate_limited',
  /** The change would leave fewer than two SYS_ADMINs, or none who can sign in (D50). */
  LastAdmin: 'last_admin',
  /** The current password given to change it was wrong. Not 401: the session itself is fine. */
  WrongPassword: 'wrong_password',
  /** Not strong enough for a SYS_ADMIN (`sysAdminPasswordProblem` says why). */
  WeakPassword: 'weak_password',
  /** An admin action that can't be applied to one's own account (e.g. deleting it). */
  SelfAction: 'self_action',
  /** A usage limit (spec §5.5); `details` says which and, for daily limits, when it resets. */
  LimitReached: 'limit_reached',
  /** An embedded image is too large, or the entry body is (ARCHITECTURE §8.3). */
  TooLarge: 'too_large',
  /** Translation isn't configured on this server (503). */
  TranslationUnavailable: 'translation_unavailable',
  /** The translation provider answered with an error (502). */
  TranslationFailed: 'translation_failed',
  /** The translation provider didn't answer within 10 seconds (504, spec §8). */
  TranslationTimeout: 'translation_timeout',
  /**
   * The entry can't go back to "only me" (D37): someone else has already sent a comment on it, so it is a
   * conversation now.
   */
  HasComments: 'has_comments',
  /**
   * The caller already has a response to this homework prompt (D41: one per person); `details.documentId`
   * names it, so the app can open it instead.
   */
  HomeworkAnswered: 'homework_answered',
  /**
   * The writer already has today's Diary entry, or today's entry in this class (D43); `details.documentId`
   * names it, so the app can open it instead.
   */
  DayHasEntry: 'day_has_entry',
  /**
   * The class already has the writer's entry for that day, written there or a Diary entry shared with it
   * (D43); `details.documentId` names it.
   */
  DayHasSharedEntry: 'day_has_shared_entry',
  /** The entry was saved from another device since the version this was written on (D60): the writer chooses. */
  EntryChanged: 'entry_changed',
  /**
   * A class admin unpublished this comment (D44); it can be sent again only once it has changed, so the
   * same words don't simply go back up.
   */
  CommentUnpublished: 'comment_unpublished',
  /** Another class already has this name (D53). */
  ClassNameTaken: 'class_name_taken',
  /** Already in the class with another role, which only a SYS_ADMIN may change (D53). */
  AlreadyMember: 'already_member',
  ClassArchived: 'class_archived',
  ClassNotEmpty: 'class_not_empty',
  /** An invite link that was closed, replaced, has expired or never existed (D55). */
  InviteClosed: 'invite_closed',
  /** As many people as its maker allowed have joined with it. */
  InviteFull: 'invite_full',
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Every error response has this shape (engineering standards §12.7). */
export const ErrorBody = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
  /** Extra facts for some codes, e.g. limit_reached: {limit, resetsAt}. */
  details: z.record(z.string(), z.union([z.string(), z.number()])).optional(),
});
export type ErrorBody = z.infer<typeof ErrorBody>;

/** `GET /healthz`: the process is up. */
export const HealthBody = z.object({ status: z.literal('ok') });
export type HealthBody = z.infer<typeof HealthBody>;

/** `GET /readyz`: the process can serve traffic. */
export const ReadyBody = z.object({
  status: z.enum(['ready', 'not_ready']),
  checks: z.object({
    database: z.boolean(),
    migrations: z.boolean(),
  }),
});
export type ReadyBody = z.infer<typeof ReadyBody>;

/** Header carrying the request ID back to the client, for "error ref" in toasts. */
export const REQUEST_ID_HEADER = 'x-request-id';

export * from './roles.js';
export * from './count.js';
export * from './auth.js';
export * from './sys-admin-password.js';
export * from './account.js';
export * from './admin.js';
export * from './activity.js';
export * from './limits.js';
export * from './warning-levels.js';
export * from './practices.js';
export * from './diary.js';
export * from './downloads.js';
export * from './classes.js';
export * from './invites.js';
export * from './announcements.js';
export * from './leader.js';
export * from './translate.js';
export * from './names.js';
export * from './day.js';

/** Header that must carry the session's CSRF token on every request that changes something. */
export const CSRF_HEADER = 'x-csrf-token';
