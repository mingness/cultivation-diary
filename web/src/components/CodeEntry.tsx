/**
 * Entering a code that was emailed (D51), when signing in and when confirming an email: the six digits, and "Send again"
 * once a minute has passed.
 */
import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { EMAIL_CODE_RESEND_SECONDS } from '@diary/shared';
import { useI18n } from '../i18n/index.js';
import type { PendingCode } from '../lib/signIn.js';
import { Button } from './Button.js';
import { TextField } from './Field.js';
import { ApiNotice } from './Notice.js';
import styles from './CodeEntry.module.css';

/** Whole seconds until another code may be sent. */
function useWait(sentAt: number): number {
  const [now, setNow] = useState(() => Date.now());
  const left = Math.ceil((sentAt + EMAIL_CODE_RESEND_SECONDS * 1000 - now) / 1000);
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [waiting, sentAt]);
  return Math.min(Math.max(left, 0), EMAIL_CODE_RESEND_SECONDS);
}

export function CodeEntry({
  pending,
  submitLabel,
  busy,
  error,
  onSubmit,
  onResend,
  children,
}: {
  pending: PendingCode;
  submitLabel: string;
  busy: boolean;
  error: Error | null;
  /** `clear` empties the box, for a code that was refused. */
  onSubmit: (code: string, clear: () => void) => void;
  onResend: () => void;
  /** Goes between the digits and the button. */
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [invalid, setInvalid] = useState(false);
  const wait = useWait(pending.sentAt);

  function submit(event: FormEvent) {
    event.preventDefault();
    const ok = /^\d{6}$/.test(code);
    setInvalid(!ok);
    if (ok) onSubmit(code, () => setCode(''));
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <p className={styles.sent}>{t('code.sent', { email: pending.email })}</p>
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
      />
      {children}
      <ApiNotice error={error} />
      <Button type="submit" variant="primary" wide disabled={busy}>
        {submitLabel}
      </Button>
      <Button wide disabled={busy || wait > 0} onClick={onResend}>
        {wait > 0 ? t('code.againIn', { n: wait }) : t('code.again')}
      </Button>
    </form>
  );
}
