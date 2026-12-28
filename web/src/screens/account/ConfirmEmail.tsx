/**
 * Confirming one's own email with a code sent there (D51), after which it can sign them in. On the first screen after
 * signing in (`DetailsGate`) and on the account page.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { useConfirmEmail, useSendConfirmCode } from '../../api/account.js';
import { useMe } from '../../api/session.js';
import { Button } from '../../components/Button.js';
import { CodeEntry } from '../../components/CodeEntry.js';
import { ApiNotice } from '../../components/Notice.js';
import { useT } from '../../i18n/index.js';
import {
  readPendingCode,
  savePendingCode,
  setUsesPassword,
  type PendingCode,
} from '../../lib/signIn.js';
import styles from './AccountScreen.module.css';

export function ConfirmEmail({
  email,
  onDone,
  children,
}: {
  email: string;
  onDone: () => void;
  /** Other things to do, under the button. */
  children?: ReactNode;
}) {
  const t = useT();
  const me = useMe();
  const [pending, setPending] = useState<PendingCode | null>(() => {
    const kept = readPendingCode('confirmCode');
    return kept?.email === email ? kept : null;
  });
  const send = useSendConfirmCode();
  const confirm = useConfirmEmail();

  const ask = () => {
    confirm.reset();
    send.mutate(undefined, {
      onSuccess: ({ id }) => {
        const next = { id, email, sentAt: Date.now() };
        savePendingCode('confirmCode', next);
        setPending(next);
      },
    });
  };

  return (
    <div className={styles.form}>
      {pending ? (
        <CodeEntry
          pending={pending}
          submitLabel={t('confirmEmail.submit')}
          busy={confirm.isPending || send.isPending}
          error={confirm.error ?? send.error}
          onSubmit={(code, clear) => {
            send.reset();
            confirm.mutate(
              { id: pending.id, code },
              {
                onSuccess: () => {
                  savePendingCode('confirmCode', null);
                  // From now on a code is enough; a SYS_ADMIN keeps the password.
                  if (!me.isSysAdmin) setUsesPassword(false);
                  onDone();
                },
                onError: clear,
              },
            );
          }}
          onResend={ask}
        />
      ) : (
        <>
          <p className={styles.muted}>{t('confirmEmail.intro', { email })}</p>
          <ApiNotice error={send.error} />
          <Button variant="primary" wide disabled={send.isPending} onClick={ask}>
            {t('confirmEmail.send')}
          </Button>
        </>
      )}
      {children}
    </div>
  );
}
