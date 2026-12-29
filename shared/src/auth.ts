/**
 * Request and response shapes for login and the current user (spec §4).
 */
import { z } from 'zod';
import { HighestRole, Role } from './roles.js';
import { MyClass } from './classes.js';

/** 3–32 characters: letters, digits, dot, underscore, hyphen; starting with a letter or digit. */
export const Username = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{2,31}$/);

export const Password = z.string().min(8).max(256);

export const Email = z.email().max(200);

/**
 * Whether a phone number looks usable (spec §4.2): an optional leading `+`, then digits with spaces,
 * hyphens or brackets between them (e.g. "(07) 5555 1234"), 6–20 digits in all. Free text otherwise: it is never verified or dialled by the app,
 * only read by an admin who needs to reach the person.
 */
export function isPhone(value: string): boolean {
  const digits = value.replace(/\D/g, '').length;
  return /^\+?[\d(][\d ()-]*\d$/.test(value) && digits >= 6 && digits <= 20;
}

/** A phone number, or '' for none. */
export const PhoneOrNone = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === '' || isPhone(v), 'Not a phone number');

/** A photo is a small JPEG the browser has already resized to 300×300 (spec §4.4). */
export const ProfilePhoto = z
  .string()
  .max(200_000)
  .regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/);

export const Profile = z.object({
  /** One field, written as the person wants it shown (see `shownName`). */
  name: z.string().trim().max(100).default(''),
  /** Helps class admins tell people apart (D56); anyone may see it, like the name. '' when not given. */
  city: z.string().trim().max(100).default(''),
  /** Encrypted with the rest of the profile; unlike email it isn't unique and nothing is sent to it. */
  phone: PhoneOrNone.default(''),
  /**
   * How the person prefers to be reached (D49): the account email or the phone. Only that one is asked for on the
   * account page; the other, if given before, is kept.
   */
  contact: z.enum(['email', 'phone']).default('email'),
  photo: ProfilePhoto.nullable().default(null),
});
export type Profile = z.infer<typeof Profile>;

/** A profile sent to replace the saved one. Apps installed before City (D56) leave it out: it then stays as it was. */
export const ProfileChange = Profile.extend({ city: Profile.shape.city.unwrap().optional() });
export type ProfileChange = z.infer<typeof ProfileChange>;

export const Theme = z.enum(['light', 'dark', 'system']);
export type Theme = z.infer<typeof Theme>;
/** The app's colours (D54), each with a light and a dark version; `paper` is the default. */
export const Palette = z.enum(['paper', 'lotus', 'bamboo', 'lake']);
export type Palette = z.infer<typeof Palette>;
export const FontSize = z.union([z.literal(16), z.literal(18), z.literal(20), z.literal(22)]);

export const CaptchaAnswer = z.object({
  captchaId: z.uuid(),
  captchaAnswer: z.string().max(10),
});

export const CaptchaResponse = z.object({
  id: z.uuid(),
  /** A standalone SVG document; show it with an <img src="data:image/svg+xml,…">. */
  svg: z.string(),
});

export const LoginRequest = CaptchaAnswer.extend({
  /** A username or, from slice 50, the account's email; the password may be an issued code. */
  username: z.string().max(200),
  password: z.string().max(256),
  /** "Remember this device": a long-lived session instead of a 12-hour one (spec §4.1). */
  remember: z.boolean().default(false),
});

/** What the app needs about the signed-in user on every screen. */
export const SessionUser = z.object({
  id: z.uuid(),
  username: z.string(),
  /** SYS_ADMIN for anyone with the switch: all that apps installed before slice 49 know. Use the next two. */
  role: Role,
  highestRole: HighestRole,
  isSysAdmin: z.boolean(),
  fontSize: FontSize,
  theme: Theme,
  palette: Palette,
});
export type SessionUser = z.infer<typeof SessionUser>;

export const LoginResponse = z.discriminatedUnion('status', [
  /** Signed in. */
  z.object({ status: z.literal('ok'), user: SessionUser, csrfToken: z.string() }),
  /** Password accepted; send the authenticator code to POST /api/auth/totp next. */
  z.object({ status: z.literal('totp_required'), csrfToken: z.string() }),
  /** A SYS_ADMIN without an authenticator yet: set one up via /api/me/totp before anything else. */
  z.object({
    status: z.literal('totp_enrolment_required'),
    user: SessionUser,
    csrfToken: z.string(),
  }),
]);
export type LoginResponse = z.infer<typeof LoginResponse>;

export const TotpCode = z.object({ code: z.string().regex(/^\d{6}$/) });

/** How long an emailed code works (spec §4.1), and how soon another can be sent to the same address. */
export const EMAIL_CODE_MINUTES = 10;
export const EMAIL_CODE_RESEND_SECONDS = 60;

/** The language the app is in, for the email. */
export const EmailLang = z.enum(['zh-Hant', 'zh-Hans', 'en', 'vi']).default('en');
export type EmailLang = z.infer<typeof EmailLang>;

/** Asks for a sign-in code (D51). The answer is the same whether or not the email has an account. */
export const EmailCodeRequest = CaptchaAnswer.extend({ email: Email, lang: EmailLang });
/** Another one for the same address: the last request stands in for the CAPTCHA. */
export const EmailCodeResend = z.object({ id: z.uuid(), email: Email, lang: EmailLang });
/** The code works only together with this ID, so only where it was asked for. */
export const EmailCodeSent = z.object({ id: z.uuid() });
export type EmailCodeSent = z.infer<typeof EmailCodeSent>;

export const EmailCodeEntry = z.object({ id: z.uuid(), code: z.string().regex(/^\d{6}$/) });
export const EmailCodeLogin = EmailCodeEntry.extend({ remember: z.boolean().default(false) });

/** Sends a code to my own unconfirmed (or changed) email. */
export const ConfirmEmailRequest = z.object({ lang: EmailLang });

/** A code an admin makes for someone and passes on outside the app (spec §4.3); typed in place of the password. */
export const ISSUED_CODE_DAYS = 3;
export const IssuedCode = z.object({
  username: z.string(),
  /** Shown to the admin this once. */
  code: z.string(),
  expiresAt: z.iso.datetime(),
});
export type IssuedCode = z.infer<typeof IssuedCode>;

/** One made for me: shown on my account so that misuse is noticed. */
export const MyIssuedCode = z.object({
  id: z.uuid(),
  /** The admin's name. */
  by: z.string(),
  createdAt: z.iso.datetime(),
  usedAt: z.iso.datetime().nullable(),
  /** The device that used it. */
  device: z.string().nullable(),
});
export type MyIssuedCode = z.infer<typeof MyIssuedCode>;

export const ForgotPasswordRequest = CaptchaAnswer.extend({
  username: z.string().max(200),
});

export const MeResponse = z.object({
  user: SessionUser.extend({
    email: z.string().nullable(),
    /** False for someone who joined by invite link: they only ever use codes. */
    hasPassword: z.boolean(),
    /** Its owner has entered a code sent there, so it can sign them in (D51). */
    emailConfirmed: z.boolean(),
    /** A changed email that isn't confirmed yet; `email` works until it is. */
    pendingEmail: z.string().nullable(),
    profile: Profile,
    totpEnabled: z.boolean(),
    /** Total size of the user's stored data (spec §4.4: shown for information; no quota). */
    storageBytes: z.number().int(),
    /** A leader's colour number (D36, as `EntryAuthor.leaderColour`), for their own comments; null otherwise. */
    leaderColour: z.number().int().nullable(),
    /** Sign-in codes admins made for me in the last 90 days, newest first. */
    issuedCodes: z.array(MyIssuedCode),
  }),
  /**
   * What this server has switched on, so the app can grey out what isn't (the translate buttons) or leave it
   * out (the recitation tab).
   */
  features: z.object({
    translation: z.boolean(),
    recitation: z.boolean(),
    /** The server can email codes, so an email can be confirmed. */
    emailCodes: z.boolean(),
  }),
  /** My Community tabs (D53): my classes by name, then Everyone. */
  classes: z.array(MyClass),
  /** What a SYS_ADMIN is asked to do (spec §2, §4.3); both false for anyone else. */
  reminders: z.object({
    /** The password last typed breaks the rules for a SYS_ADMIN's. */
    strongerPassword: z.boolean(),
    /** There is only one SYS_ADMIN, whom nobody could recover. */
    secondSysAdmin: z.boolean(),
  }),
  /** Someone else leads a class of mine that isn't archived, so "my leaders" reaches somebody (D53). */
  hasLeaders: z.boolean(),
  /** Signed in with "Remember this device", so the app may keep my diary on it (D61). */
  remembered: z.boolean(),
  csrfToken: z.string(),
});
export type MeResponse = z.infer<typeof MeResponse>;

export const TotpSetupResponse = z.object({
  /** The `otpauth://` link; also encoded in the QR code. */
  otpauthUri: z.string(),
  /** QR code as a standalone SVG document. */
  qrSvg: z.string(),
});

export const OkResponse = z.object({ ok: z.literal(true) });
