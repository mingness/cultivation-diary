/**
 * Joining a class by invite link (D55, spec §4.5): what class admins manage, and what the join page sends.
 */
import { z } from 'zod';
import { CaptchaAnswer, Email, EmailCodeEntry, EmailLang, LoginResponse, Profile } from './auth.js';

/** How long a link works unless it is closed first. */
export const INVITE_DAYS = 7;
export const MAX_INVITE_PLACES = 500;

/** How many people can join with one link. */
export const InvitePlaces = z.number().int().min(1).max(MAX_INVITE_PLACES);
export const SaveInviteRequest = z.object({ places: InvitePlaces });

/** Where the app is open, e.g. https://diary.example.org: the link and its QR code lead there. */
export const InviteQuery = z.object({ origin: z.url({ protocol: /^https?$/ }).max(200) });

export const ClassInvite = z.object({
  url: z.string(),
  /** A PNG data URL, large enough to print. */
  qr: z.string(),
  places: z.number().int(),
  /** People who joined with it; scans and unused codes don't count. */
  joined: z.number().int(),
  expiresAt: z.iso.datetime(),
});
export type ClassInvite = z.infer<typeof ClassInvite>;
/** Null while the class has no open link. */
export const ClassInviteResponse = z.object({ invite: ClassInvite.nullable() });
export type ClassInviteResponse = z.infer<typeof ClassInviteResponse>;

/** The part of the link after `#`. */
const InviteCode = z.string().min(1).max(100);

export const JoinRequest = z.object({ invite: InviteCode });
export const JoinPreview = z.object({
  classId: z.uuid(),
  className: z.string(),
  full: z.boolean(),
  /** Whoever is signed in is in the class already. */
  member: z.boolean(),
});
export type JoinPreview = z.infer<typeof JoinPreview>;

export const JoinCodeRequest = CaptchaAnswer.extend({
  invite: InviteCode,
  email: Email,
  lang: EmailLang,
});
export const JoinCodeResend = z.object({
  invite: InviteCode,
  id: z.uuid(),
  email: Email,
  lang: EmailLang,
});
export const JoinCodeEntry = EmailCodeEntry.extend({
  invite: InviteCode,
  email: Email,
  remember: z.boolean().default(false),
});

/** Someone with an account is signed in and in the class; someone new gets a proof to send with their details. */
export const JoinCodeResult = z.object({
  login: LoginResponse.nullable(),
  proof: z.string().nullable(),
});
export type JoinCodeResult = z.infer<typeof JoinCodeResult>;

/** Makes the account. The email is the one the code went to; the proof says so. */
export const JoinAsNewRequest = z.object({
  invite: InviteCode,
  id: z.uuid(),
  proof: z.string().min(1).max(100),
  email: Email,
  name: Profile.shape.name.unwrap().min(1),
  city: Profile.shape.city.unwrap().min(1),
  remember: z.boolean().default(false),
});
