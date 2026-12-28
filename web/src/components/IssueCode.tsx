/**
 * "Give code" (spec §4.3): a class admin or SYS_ADMIN makes a sign-in code for someone who can't sign in, and gets a
 * message with everything they need, to paste into a chat. It is shown this once. Used on Members and in the user list.
 */
import { useState } from 'react';
import type { UseMutationResult } from '@tanstack/react-query';
import { ISSUED_CODE_DAYS, type IssuedCode } from '@diary/shared';
import { useI18n } from '../i18n/index.js';
import { formatDateTime } from '../lib/dates.js';
import { Button } from './Button.js';
import { ConfirmButton } from './ConfirmButton.js';
import { ConfirmDialog } from './Dialog.js';
import styles from './PasswordReveal.module.css';
import { useToast } from './Toast.js';

export interface IssuedFor {
  readonly name: string;
  readonly issued: IssuedCode;
}

export function IssueCodeButton({
  name,
  issue,
  small = false,
  locked = false,
  onIssued,
}: {
  name: string;
  issue: UseMutationResult<IssuedCode, Error, void>;
  small?: boolean;
  /** The code also unlocks the account, and its old password goes. */
  locked?: boolean;
  /** For a list whose row goes once the person is helped: it shows `IssuedCodeDialog` itself, or the code would go too. */
  onIssued?: (result: IssuedFor) => void;
}) {
  const { t } = useI18n();
  const toast = useToast();
  // Kept here rather than read from the mutation, so that closing the dialog forgets it.
  const [result, setResult] = useState<IssuedFor | null>(null);
  return (
    <>
      <ConfirmButton
        small={small}
        danger={false}
        label={t('issue.button')}
        title={t('issue.title', { name })}
        body={[t('issue.body', { days: ISSUED_CODE_DAYS }), locked && t('issue.unlocks')]
          .filter(Boolean)
          .join(' ')}
        disabled={issue.isPending}
        onConfirm={() =>
          issue.mutate(undefined, {
            onSuccess: (issued) => {
              (onIssued ?? setResult)({ name, issued });
              issue.reset();
            },
            onError: toast.showError,
          })
        }
      />
      <IssuedCodeDialog result={result} onClose={() => setResult(null)} />
    </>
  );
}

export function IssuedCodeDialog({
  result,
  onClose,
}: {
  result: IssuedFor | null;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const message =
    result &&
    t('issue.message', {
      app: t('app.title'),
      url: `${window.location.origin}/login`,
      username: result.issued.username,
      code: result.issued.code,
      until: formatDateTime(result.issued.expiresAt, lang),
    });

  async function copy() {
    try {
      await navigator.clipboard.writeText(message ?? '');
      toast.show(t('password.copied'));
    } catch {
      toast.show(t('issue.copyFailed'));
    }
  }

  return (
    <ConfirmDialog
      open={result !== null}
      title={t('issue.ready', { name: result?.name ?? '' })}
      onCancel={onClose}
      actions={
        <>
          <Button onClick={() => void copy()}>{t('issue.copy')}</Button>
          <Button variant="primary" onClick={onClose}>
            {t('issue.done')}
          </Button>
        </>
      }
    >
      <p>{t('issue.once')}</p>
      <p className={styles.message}>{message}</p>
    </ConfirmDialog>
  );
}
