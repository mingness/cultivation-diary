/**
 * What services need to do their work, passed explicitly so tests can swap any part (a fixed clock, a known
 * CAPTCHA question) without touching globals (engineering standards §12.5).
 */
import type { Config } from './config.js';
import type { Db } from './db/client.js';
import { generateQuestion, type CaptchaQuestion } from './domain/auth/captcha.js';
import { newEmailCode } from './domain/auth/email-codes.js';
import { createSmtpMailer, type Mailer } from './services/mailer.js';
import { createOpenAiTranslator, type Translator } from './services/translator.js';

/** The question every CAPTCHA asks when CAPTCHA_FIXED is on (development and tests only). */
export const FIXED_CAPTCHA: CaptchaQuestion = { a: 1, op: '+', b: 2, answer: 3 };

/** The code in every email when EMAIL_CODE_FIXED is on (development and tests only). */
export const FIXED_EMAIL_CODE = '123456';

/** Whether this server can get a code to someone. */
export const canEmailCodes = (ctx: AppContext): boolean =>
  ctx.mailer !== null || ctx.config.emailCodeFixed;

export interface AppContext {
  readonly config: Config;
  readonly db: Db;
  readonly clock: () => Date;
  /** Produces CAPTCHA questions; tests replace it with a fixed question so they know the answer. */
  readonly captchaQuestion: () => CaptchaQuestion;
  /** Makes the 6 digits of an emailed code. */
  readonly emailCode: () => string;
  /** Sends alert emails and codes; null when SMTP isn't configured (alerts then stay in the app). */
  readonly mailer: Mailer | null;
  /** Translates diary text (spec §8); null when no provider is configured. */
  readonly translator: Translator | null;
}

export function createContext(
  config: Config,
  db: Db,
  overrides: Partial<Pick<AppContext, 'clock' | 'captchaQuestion' | 'mailer' | 'translator'>> = {},
): AppContext {
  return {
    config,
    db,
    clock: overrides.clock ?? (() => new Date()),
    captchaQuestion:
      overrides.captchaQuestion ??
      (config.captchaFixed ? () => FIXED_CAPTCHA : () => generateQuestion()),
    emailCode: config.emailCodeFixed ? () => FIXED_EMAIL_CODE : newEmailCode,
    mailer:
      overrides.mailer !== undefined
        ? overrides.mailer
        : config.smtp
          ? createSmtpMailer(config.smtp)
          : null,
    translator:
      overrides.translator !== undefined
        ? overrides.translator
        : config.translate
          ? createOpenAiTranslator(config.translate)
          : null,
  };
}
