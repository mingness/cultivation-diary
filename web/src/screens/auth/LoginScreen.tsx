/**
 * Sign-in in steps (FRONTEND.md §4.1, spec §4.1): an email or username, then the code emailed to it. A username, or
 * "Use a password instead", leads to the password; an authenticator code follows for those who have one (SYS_ADMINs
 * always). The code step says the same for every email, so the page never tells who has an account.
 * Signing in lands on the site's home (`landingPath`).
 */
import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Email, ErrorCode, type EmailCodeSent, type LoginResponse } from '@diary/shared';
import { ApiError, api, setCsrfToken } from '../../api/client.js';
import { afterLogin, ANONYMOUS, SESSION_KEY, useSession } from '../../api/session.js';
import { AuthLayout } from '../../components/AuthLayout.js';
import { Button } from '../../components/Button.js';
import { CodeEntry } from '../../components/CodeEntry.js';
import { CheckboxRow, PasswordField, TextField } from '../../components/Field.js';
import { ApiNotice, Notice } from '../../components/Notice.js';
import { useI18n } from '../../i18n/index.js';
import { setConfirmLater } from '../../lib/details.js';
import {
  readPendingCode,
  savePendingCode,
  setUsesPassword,
  usesPassword,
  type PendingCode,
} from '../../lib/signIn.js';
import { CaptchaField, useCaptcha } from './Captcha.js';
import styles from './auth.module.css';

export function LoginScreen() {
  const { data: session } = useSession();
  return <AuthLayout>{session?.status === 'totp' ? <TotpStep /> : <SignInSteps />}</AuthLayout>;
}

/** Where a right password or code leads: the authenticator, or into the app. */
function useSignedIn() {
  const queryClient = useQueryClient();
  return async (response: LoginResponse) => {
    // They are asked again to confirm their email, if they once put it off.
    setConfirmLater(null);
    if (afterLogin(response) === 'totp') {
      queryClient.setQueryData(SESSION_KEY, { status: 'totp' });
    } else {
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    }
  };
}

type Captcha = ReturnType<typeof useCaptcha> & {
  answer: string;
  setAnswer: (value: string) => void;
};

function SignInSteps() {
  const captchaQuery = useCaptcha();
  const [answer, setAnswer] = useState('');
  const captcha: Captcha = { ...captchaQuery, answer, setAnswer };
  const [login, setLogin] = useState('');
  const [remember, setRemember] = useState(true);
  // A code asked for before the app was closed can still be entered.
  const [pending, setPending] = useState<PendingCode | null>(() => readPendingCode('signInCode'));
  const [step, setStep] = useState<'start' | 'code' | 'password'>(pending ? 'code' : 'start');
  /** Said above the password when a code can't be sent at all. */
  const [noEmail, setNoEmail] = useState(false);

  function sent(next: PendingCode) {
    savePendingCode('signInCode', next);
    setPending(next);
    setStep('code');
  }
  const rememberRow = <RememberRow checked={remember} onChange={setRemember} />;

  if (step === 'code' && pending) {
    return (
      <CodeStep
        pending={pending}
        remember={remember}
        rememberRow={rememberRow}
        onSent={sent}
        onPassword={() => {
          setLogin(pending.email);
          setStep('password');
        }}
        onOther={() => {
          setLogin('');
          setStep('start');
        }}
      />
    );
  }
  if (step === 'password') {
    return (
      <PasswordStep
        login={login}
        captcha={captcha}
        remember={remember}
        rememberRow={rememberRow}
        noEmail={noEmail}
        onOther={() => {
          setUsesPassword(false);
          setStep('start');
        }}
      />
    );
  }
  return (
    <StartStep
      login={login}
      onLogin={setLogin}
      captcha={captcha}
      onPassword={(unsendable) => {
        setNoEmail(unsendable);
        setStep('password');
      }}
      // Asked for a moment ago and still good: going back and forth needs no other email.
      waiting={pending}
      onSent={sent}
    />
  );
}

function RememberRow({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <CheckboxRow
      label={t('auth.remember')}
      hint={t('auth.rememberHint')}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}

function StartStep({
  login,
  onLogin,
  captcha,
  waiting,
  onPassword,
  onSent,
}: {
  login: string;
  onLogin: (value: string) => void;
  captcha: Captcha;
  waiting: PendingCode | null;
  onPassword: (unsendable: boolean) => void;
  onSent: (pending: PendingCode) => void;
}) {
  const { t, lang } = useI18n();
  const [checked, setChecked] = useState(false);
  const answerRef = useRef<HTMLInputElement>(null);
  const typed = login.trim();
  const isEmail = typed.includes('@');
  const badEmail = isEmail && !Email.safeParse(typed).success;

  const ask = useMutation({
    mutationFn: (body: { email: string }) =>
      api<EmailCodeSent>('POST', '/api/auth/email-code', {
        ...body,
        lang,
        captchaId: captcha.captcha?.id,
        captchaAnswer: captcha.answer,
      }),
    onSuccess: ({ id }, { email }) => onSent({ id, email, sentAt: Date.now() }),
    onError: (error) => {
      if (!(error instanceof ApiError)) return;
      if (error.code === ErrorCode.EmailUnavailable) onPassword(true);
      if (error.code === ErrorCode.CaptchaFailed) answerRef.current?.focus();
    },
    onSettled: () => {
      // The CAPTCHA was used up by this attempt, whatever came of it.
      captcha.setAnswer('');
      captcha.refresh();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!typed || badEmail || !captcha.answer || !captcha.captcha) return;
    if (!isEmail || usesPassword()) onPassword(false);
    else if (waiting && waiting.email.toLowerCase() === typed.toLowerCase()) onSent(waiting);
    else ask.mutate({ email: typed });
  }

  const required = (value: string, label: string) =>
    checked && !value ? t('auth.required', { field: label }) : null;
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1>{t('auth.login')}</h1>
      <TextField
        label={t('auth.emailOrUsername')}
        // Not type="email", which refuses a username.
        inputMode="email"
        autoComplete="username"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={200}
        value={login}
        onChange={(e) => onLogin(e.target.value)}
        error={
          required(typed, t('auth.emailOrUsername')) ??
          (checked && badEmail ? t('register.badEmail') : null)
        }
      />
      <CaptchaField
        captcha={captcha.captcha}
        failed={captcha.failed}
        onRefresh={captcha.refresh}
        answer={captcha.answer}
        onAnswer={captcha.setAnswer}
        error={required(captcha.answer, t('auth.captchaAnswer'))}
        inputRef={answerRef}
      />
      <ApiNotice error={ask.error} />
      <Button type="submit" variant="primary" wide disabled={ask.isPending || !captcha.captcha}>
        {t('auth.continue')}
      </Button>
    </form>
  );
}

function CodeStep({
  pending,
  remember,
  rememberRow,
  onSent,
  onPassword,
  onOther,
}: {
  pending: PendingCode;
  remember: boolean;
  rememberRow: ReactNode;
  onSent: (pending: PendingCode) => void;
  onPassword: () => void;
  onOther: () => void;
}) {
  const { t, lang } = useI18n();
  const signedIn = useSignedIn();
  const { id, email } = pending;

  const enter = useMutation({
    mutationFn: (code: string) =>
      api<LoginResponse>('POST', '/api/auth/email-code/login', { id, code, remember }),
    onSuccess: async (response) => {
      savePendingCode('signInCode', null);
      setUsesPassword(false);
      await signedIn(response);
    },
  });
  const resend = useMutation({
    mutationFn: () =>
      api<EmailCodeSent>('POST', '/api/auth/email-code/resend', { id, email, lang }),
    onMutate: () => enter.reset(),
    onSuccess: (next) => onSent({ id: next.id, email, sentAt: Date.now() }),
  });

  return (
    <>
      <h1>{t('totp.title')}</h1>
      <CodeEntry
        pending={pending}
        submitLabel={enter.isPending ? t('auth.loggingIn') : t('auth.login')}
        busy={enter.isPending || resend.isPending}
        error={enter.error ?? resend.error}
        onSubmit={(code, clear) => {
          resend.reset();
          enter.mutate(code, { onError: clear });
        }}
        onResend={() => resend.mutate()}
      >
        {rememberRow}
      </CodeEntry>
      <div className={styles.links}>
        <Button variant="quiet" onClick={onPassword}>
          {t('auth.usePassword')}
        </Button>
        <Button variant="quiet" onClick={onOther}>
          {t('auth.otherEmail')}
        </Button>
      </div>
    </>
  );
}

function PasswordStep({
  login,
  captcha,
  remember,
  rememberRow,
  noEmail,
  onOther,
}: {
  login: string;
  captcha: Captcha;
  remember: boolean;
  rememberRow: ReactNode;
  noEmail: boolean;
  onOther: () => void;
}) {
  const { t } = useI18n();
  const signedIn = useSignedIn();
  const username = login.trim();
  const [password, setPassword] = useState('');
  const [checked, setChecked] = useState(false);
  // Answered on the first step, it needn't be asked again until it is used up.
  const [askCaptcha, setAskCaptcha] = useState(false);
  if (!askCaptcha && captcha.answer === '') setAskCaptcha(true);
  const answerRef = useRef<HTMLInputElement>(null);

  const signIn = useMutation({
    mutationFn: () =>
      api<LoginResponse>('POST', '/api/auth/login', {
        username,
        password,
        captchaId: captcha.captcha?.id,
        captchaAnswer: captcha.answer,
        remember,
      }),
    onSuccess: async (response) => {
      savePendingCode('signInCode', null);
      if (username.includes('@')) setUsesPassword(true);
      await signedIn(response);
    },
    onError: (error) => {
      captcha.setAnswer('');
      captcha.refresh();
      if (error instanceof ApiError && error.code === ErrorCode.CaptchaFailed) {
        answerRef.current?.focus();
      }
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (password && captcha.answer && captcha.captcha) signIn.mutate();
  }

  const required = (value: string, label: string) =>
    checked && !value ? t('auth.required', { field: label }) : null;
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1>{t('auth.enterPassword')}</h1>
      {noEmail && <Notice kind="info">{t('error.email_unavailable')}</Notice>}
      <p className={styles.intro}>{username}</p>
      {/* So a password manager knows whose password this is. */}
      <input
        className="visually-hidden"
        type="text"
        name="username"
        autoComplete="username"
        tabIndex={-1}
        aria-hidden="true"
        readOnly
        value={username}
      />
      <PasswordField
        label={t('auth.password')}
        autoComplete="current-password"
        autoFocus
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        error={required(password, t('auth.password'))}
      />
      {askCaptcha && (
        <CaptchaField
          captcha={captcha.captcha}
          failed={captcha.failed}
          onRefresh={captcha.refresh}
          answer={captcha.answer}
          onAnswer={captcha.setAnswer}
          error={required(captcha.answer, t('auth.captchaAnswer'))}
          inputRef={answerRef}
        />
      )}
      {rememberRow}
      <ApiNotice error={signIn.error} />
      <Button type="submit" variant="primary" wide disabled={signIn.isPending || !captcha.captcha}>
        {signIn.isPending ? t('auth.loggingIn') : t('auth.login')}
      </Button>
      <div className={styles.links}>
        <Link to="/forgot-password">{t('auth.toForgot')}</Link>
        <Button variant="quiet" onClick={onOther}>
          {t('auth.otherWay')}
        </Button>
      </div>
    </form>
  );
}

/** Second step for accounts with an authenticator (SYS_ADMINs always; others if they set one up). */
function TotpStep() {
  const { t, tError } = useI18n();
  const queryClient = useQueryClient();
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);

  const verify = useMutation({
    mutationFn: (body: { code: string }) => api<LoginResponse>('POST', '/api/auth/totp', body),
    onSuccess: async (response) => {
      setCsrfToken(response.csrfToken);
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    },
    onError: () => setCode(''),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    const ok = /^\d{6}$/.test(code);
    setInvalid(!ok);
    if (ok) verify.mutate({ code });
  }

  const error = verify.error instanceof ApiError ? verify.error : null;
  // Too many wrong codes ends the half-signed-in session on the server; start again from the password.
  const sessionEnded = error?.code === ErrorCode.RateLimited;

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1>{t('totp.title')}</h1>
      <p className={styles.intro}>{t('totp.intro')}</p>
      <TextField
        className={styles.code}
        label={t('totp.code')}
        inputMode="numeric"
        autoComplete="one-time-code"
        maxLength={6}
        autoFocus
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
        error={invalid ? t('totp.codeInvalid') : null}
        disabled={sessionEnded}
      />
      {error && (
        <Notice kind="error" requestId={error.requestId}>
          {tError(error.code)}
        </Notice>
      )}
      <Button type="submit" variant="primary" wide disabled={verify.isPending || sessionEnded}>
        {t('totp.submit')}
      </Button>
      <div className={styles.links}>
        <Button
          variant="quiet"
          onClick={() => {
            setCsrfToken(null);
            queryClient.setQueryData(SESSION_KEY, ANONYMOUS);
          }}
        >
          {t('totp.otherAccount')}
        </Button>
      </div>
    </form>
  );
}
