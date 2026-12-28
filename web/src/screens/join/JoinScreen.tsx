/**
 * Joining a class by invite link (D55, spec §4.5, FRONTEND.md §4.1): `/join#<code>`, usually scanned as a QR code. Someone
 * signed in joins with one tap; anyone else enters their email and the code sent there, and someone new then gives their
 * name and city, which makes their account. It works in or out of a session, so it sits outside both layouts.
 */
import { useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Email,
  ErrorCode,
  type EmailCodeSent,
  type JoinCodeResult,
  type JoinPreview,
  type LoginResponse,
} from '@diary/shared';
import { ApiError, api } from '../../api/client.js';
import { useJoinPreview } from '../../api/invites.js';
import { SESSION_KEY, useSession, type Me } from '../../api/session.js';
import { AuthLayout } from '../../components/AuthLayout.js';
import { Button, buttonClass } from '../../components/Button.js';
import { CodeEntry } from '../../components/CodeEntry.js';
import { TextField } from '../../components/Field.js';
import { InstallSteps } from '../../components/InstallHelp.js';
import { ApiNotice, Notice } from '../../components/Notice.js';
import { ErrorState, LoadingState } from '../../components/States.js';
import { useI18n } from '../../i18n/index.js';
import { currentPlatform } from '../../lib/install.js';
import { signInToJoin } from '../../lib/joining.js';
import { readPendingCode, savePendingCode, type PendingCode } from '../../lib/signIn.js';
import { useLogout } from '../account/useLogout.js';
import { CaptchaField, useCaptcha } from '../auth/Captcha.js';
import { RememberRow } from '../auth/RememberRow.js';
import { useSignedIn } from '../auth/useSignedIn.js';
import styles from '../auth/auth.module.css';
import { classPath } from '../class/paths.js';

const isCode = (error: unknown, code: ErrorCode) =>
  error instanceof ApiError && error.code === code;

export function JoinScreen() {
  const invite = useLocation().hash.slice(1);
  // Another link opened in the same tab starts again.
  return (
    <AuthLayout>
      <Join key={invite} invite={invite} />
    </AuthLayout>
  );
}

function Join({ invite }: { invite: string }) {
  const { t } = useI18n();
  const session = useSession();
  const me = session.data?.status === 'ready' ? session.data.me : null;
  const preview = useJoinPreview(invite, me?.id ?? null);
  const [here, setHere] = useState(() => currentPlatform() !== 'wechat');
  const [joined, setJoined] = useState<JoinPreview | null>(null);

  if (joined) return <Joined place={joined} />;
  // First of all: whoever signs in inside WeChat isn't signed in in their own browser.
  if (!here) return <OutOfWeChat onStay={() => setHere(true)} />;
  if (invite === '' || isCode(preview.error, ErrorCode.InviteClosed)) {
    return (
      <Message title={t('join.closedTitle')} text={t('join.closed')}>
        <Link to="/" className={buttonClass('secondary', { wide: true })}>
          {t('join.openApp')}
        </Link>
      </Message>
    );
  }
  if (session.isPending || preview.isPending) return <LoadingState />;
  if (session.isError) {
    return <ErrorState error={session.error} onRetry={() => void session.refetch()} />;
  }
  if (preview.isError) {
    return <ErrorState error={preview.error} onRetry={() => void preview.refetch()} />;
  }
  if (session.data.status === 'enrol') return <Navigate to="/" replace />;
  // An account with an authenticator still has its code to enter, on the sign-in page.
  if (session.data.status === 'totp') {
    return <Navigate to="/login" state={signInToJoin(invite)} replace />;
  }

  const place = preview.data;
  if (me && place.member) {
    return (
      <Message title={t('join.already', { class: place.className })}>
        <OpenClass classId={place.classId} />
      </Message>
    );
  }
  const onClosed = () => void preview.refetch();
  if (me) {
    return (
      <JoinAsMe
        invite={invite}
        place={place}
        me={me}
        onJoined={() => setJoined(place)}
        onClosed={onClosed}
      />
    );
  }
  if (place.full) return <Full place={place} />;
  return (
    <JoinByEmail
      invite={invite}
      place={place}
      onJoined={() => setJoined(place)}
      onClosed={onClosed}
    />
  );
}

function Message({
  title,
  text,
  children,
}: {
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className={styles.form}>
      <h1>{title}</h1>
      {text && <p>{text}</p>}
      {children}
    </div>
  );
}

function OpenClass({ classId }: { classId: string }) {
  const { t } = useI18n();
  return (
    <Link to={classPath(classId)} className={buttonClass('primary', { wide: true })}>
      {t('join.open')}
    </Link>
  );
}

function Full({ place }: { place: JoinPreview }) {
  const { t } = useI18n();
  return <Message title={t('join.title', { class: place.className })} text={t('join.full')} />;
}

function OutOfWeChat({ onStay }: { onStay: () => void }) {
  const { t } = useI18n();
  return (
    <Message title={t('join.wechatTitle')} text={t('join.wechat')}>
      <Button variant="quiet" wide onClick={onStay}>
        {t('join.wechatStay')}
      </Button>
    </Message>
  );
}

/** In: how to keep the app on the phone, then the class. */
function Joined({ place }: { place: JoinPreview }) {
  const { t } = useI18n();
  const platform = currentPlatform();
  const phone = window.matchMedia('(pointer: coarse)').matches;
  return (
    <Message title={t('join.done', { class: place.className })}>
      {phone && platform !== 'installed' && (
        <section className={styles.form} aria-labelledby="join-install">
          <h2 id="join-install">{t('install.title')}</h2>
          <InstallSteps />
          {platform === 'ios' && <p>{t('join.signInAgain')}</p>}
        </section>
      )}
      <OpenClass classId={place.classId} />
    </Message>
  );
}

interface JoinProps {
  invite: string;
  place: JoinPreview;
  onJoined: () => void;
  /** The link stopped working, or filled up, meanwhile: look again. */
  onClosed: () => void;
}

const stopped = (error: unknown) =>
  isCode(error, ErrorCode.InviteClosed) || isCode(error, ErrorCode.InviteFull);

function JoinAsMe({ invite, place, me, onJoined, onClosed }: JoinProps & { me: Me }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const logout = useLogout();
  const join = useMutation({
    mutationFn: () => api('POST', '/api/join', { invite }),
    onSuccess: async () => {
      onJoined();
      // My classes are part of the session.
      await queryClient.invalidateQueries({ queryKey: SESSION_KEY });
    },
    onError: (error) => {
      if (stopped(error)) onClosed();
    },
  });
  if (place.full) return <Full place={place} />;
  return (
    <Message
      title={t('join.title', { class: place.className })}
      text={t('join.as', { name: me.profile.name || me.username })}
    >
      <ApiNotice error={join.error} />
      <Button variant="primary" wide disabled={join.isPending} onClick={() => join.mutate()}>
        {t('join.join')}
      </Button>
      <Button variant="quiet" wide disabled={logout.isPending} onClick={logout.run}>
        {t('join.notMe')}
      </Button>
    </Message>
  );
}

/** Someone new who entered the right code. */
interface Proven {
  readonly id: string;
  readonly email: string;
  readonly proof: string;
}

function JoinByEmail(props: JoinProps) {
  const { t, lang } = useI18n();
  const { invite, place, onJoined, onClosed } = props;
  const signedIn = useSignedIn();
  const [remember, setRemember] = useState(true);
  // Reading the email means leaving the page, and a phone may close it meanwhile.
  const [pending, setPending] = useState<PendingCode | null>(() => readPendingCode('joinCode'));
  const [proven, setProven] = useState<Proven | null>(null);

  function keep(next: PendingCode | null) {
    savePendingCode('joinCode', next);
    setPending(next);
  }
  const sent = (id: string, email: string) => keep({ id, email, sentAt: Date.now() });
  async function arrive(response: LoginResponse) {
    // Before the session changes, so the page doesn't show someone in the class as already in it.
    if (response.status === 'ok') onJoined();
    await signedIn(response);
  }

  const enter = useMutation({
    mutationFn: ({ id, email, code }: { id: string; email: string; code: string }) =>
      api<JoinCodeResult>('POST', '/api/join/code/enter', { invite, id, email, code, remember }),
    onSuccess: async ({ login, proof }, { id, email }) => {
      keep(null);
      if (login) await arrive(login);
      else if (proof) setProven({ id, email, proof });
    },
    onError: (error) => {
      if (stopped(error)) onClosed();
    },
  });
  const resend = useMutation({
    mutationFn: ({ id, email }: PendingCode) =>
      api<EmailCodeSent>('POST', '/api/join/code/resend', { invite, id, email, lang }),
    onMutate: () => enter.reset(),
    onSuccess: ({ id }, { email }) => sent(id, email),
    onError: (error) => {
      if (stopped(error)) onClosed();
    },
  });

  if (proven) {
    return (
      <Details
        {...props}
        proven={proven}
        remember={remember}
        onArrive={arrive}
        onAgain={() => setProven(null)}
      />
    );
  }
  const password = (
    <Link to="/login" state={signInToJoin(invite)}>
      {t('join.password')}
    </Link>
  );
  if (!pending) {
    return (
      <EmailStep invite={invite} place={place} onClosed={onClosed} onSent={sent}>
        {password}
      </EmailStep>
    );
  }
  return (
    <>
      <h1>{t('join.title', { class: place.className })}</h1>
      <CodeEntry
        pending={pending}
        submitLabel={t('auth.continue')}
        busy={enter.isPending || resend.isPending}
        error={enter.error ?? resend.error}
        onSubmit={(code, clear) => {
          resend.reset();
          enter.mutate({ id: pending.id, email: pending.email, code }, { onError: clear });
        }}
        onResend={() => resend.mutate(pending)}
      >
        <RememberRow checked={remember} onChange={setRemember} />
      </CodeEntry>
      <div className={styles.links}>
        {password}
        <Button variant="quiet" onClick={() => keep(null)}>
          {t('auth.otherEmail')}
        </Button>
      </div>
    </>
  );
}

function EmailStep({
  invite,
  place,
  onClosed,
  onSent,
  children,
}: Omit<JoinProps, 'onJoined'> & {
  onSent: (id: string, email: string) => void;
  children: ReactNode;
}) {
  const { t, lang } = useI18n();
  const { captcha, failed, refresh } = useCaptcha();
  const [answer, setAnswer] = useState('');
  const [email, setEmail] = useState('');
  const [checked, setChecked] = useState(false);
  const answerRef = useRef<HTMLInputElement>(null);
  const typed = email.trim();
  const badEmail = typed !== '' && !Email.safeParse(typed).success;

  const ask = useMutation({
    mutationFn: () =>
      api<EmailCodeSent>('POST', '/api/join/code', {
        invite,
        email: typed,
        lang,
        captchaId: captcha?.id,
        captchaAnswer: answer,
      }),
    onSuccess: ({ id }) => onSent(id, typed),
    onError: (error) => {
      if (stopped(error)) onClosed();
      if (isCode(error, ErrorCode.CaptchaFailed)) answerRef.current?.focus();
    },
    onSettled: () => {
      // The CAPTCHA was used up by this attempt, whatever came of it.
      setAnswer('');
      refresh();
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (typed && !badEmail && answer && captcha) ask.mutate();
  }

  const required = (value: string, field: string) =>
    checked && !value ? t('auth.required', { field }) : null;
  const unsendable = isCode(ask.error, ErrorCode.EmailUnavailable);
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1>{t('join.title', { class: place.className })}</h1>
      <TextField
        label={t('register.email')}
        hint={t('join.emailHint')}
        type="email"
        autoComplete="email"
        maxLength={200}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={
          required(typed, t('register.email')) ??
          (checked && badEmail ? t('register.badEmail') : null)
        }
      />
      <CaptchaField
        captcha={captcha}
        failed={failed}
        onRefresh={refresh}
        answer={answer}
        onAnswer={setAnswer}
        error={required(answer, t('auth.captchaAnswer'))}
        inputRef={answerRef}
      />
      {unsendable ? (
        <Notice kind="error">{t('join.noEmail')}</Notice>
      ) : (
        <ApiNotice error={ask.error} />
      )}
      <Button type="submit" variant="primary" wide disabled={ask.isPending || !captcha}>
        {t('auth.continue')}
      </Button>
      <div className={styles.links}>{children}</div>
    </form>
  );
}

/** The last step for someone new: the account is made here. */
function Details({
  invite,
  place,
  proven,
  remember,
  onArrive,
  onClosed,
  onAgain,
}: JoinProps & {
  proven: Proven;
  remember: boolean;
  onArrive: (response: LoginResponse) => Promise<void>;
  /** Back to the email, once the half hour for these details has passed. */
  onAgain: () => void;
}) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [city, setCity] = useState('');
  const [checked, setChecked] = useState(false);
  const join = useMutation({
    mutationFn: () =>
      api<LoginResponse>('POST', '/api/join/new', {
        invite,
        ...proven,
        name: name.trim(),
        city: city.trim(),
        remember,
      }),
    onSuccess: onArrive,
    onError: (error) => {
      if (stopped(error)) onClosed();
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (name.trim() && city.trim()) join.mutate();
  }
  const required = (value: string, field: string) =>
    checked && !value.trim() ? t('auth.required', { field }) : null;
  const late = isCode(join.error, ErrorCode.CodeInvalid);
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1>{t('join.title', { class: place.className })}</h1>
      <p className={styles.intro}>{t('join.details')}</p>
      <TextField
        label={t('profile.name')}
        hint={t('profile.nameHint')}
        required
        autoFocus
        autoComplete="name"
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={required(name, t('profile.name'))}
      />
      <TextField
        label={t('profile.city')}
        hint={t('profile.cityHint')}
        required
        autoComplete="address-level2"
        maxLength={100}
        value={city}
        onChange={(e) => setCity(e.target.value)}
        error={required(city, t('profile.city'))}
      />
      {late ? (
        <>
          <Notice kind="error">{t('join.tooLate')}</Notice>
          <Button wide onClick={onAgain}>
            {t('join.again')}
          </Button>
        </>
      ) : (
        <ApiNotice error={join.error} />
      )}
      <Button type="submit" variant="primary" wide disabled={join.isPending || late}>
        {t('join.join')}
      </Button>
    </form>
  );
}
