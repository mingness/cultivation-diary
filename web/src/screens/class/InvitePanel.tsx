/**
 * A class's invite link (D55, spec §4.5): how many people can join with it, then the QR code to hold up, how many have
 * joined so far, and closing it once everyone is in. For the class's leaders and TAs, and SYS_ADMINs.
 */
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { InvitePlaces, MAX_INVITE_PLACES, type ClassInvite } from '@diary/shared';
import { classKeys } from '../../api/classes.js';
import { useInvite, useInviteWrites } from '../../api/invites.js';
import { useFeatures } from '../../api/session.js';
import { Button, buttonClass } from '../../components/Button.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { TextField } from '../../components/Field.js';
import { Notice } from '../../components/Notice.js';
import { ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import styles from './members.module.css';

export function InvitePanel({ classId }: { classId: string }) {
  const { t } = useI18n();
  const query = useInvite(classId);
  const { emailCodes } = useFeatures();
  return (
    <section className={styles.panel} aria-labelledby="invite-heading">
      <h2 id="invite-heading">{t('invite.title')}</h2>
      {!emailCodes && <Notice kind="warning">{t('invite.noEmail')}</Notice>}
      {query.isPending ? (
        <LoadingState />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.invite ? (
        <OpenInvite classId={classId} invite={query.data.invite} />
      ) : (
        <NewInvite classId={classId} />
      )}
    </section>
  );
}

function NewInvite({ classId }: { classId: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const { create } = useInviteWrites(classId);
  return (
    <>
      <p className={styles.muted}>{t('invite.about')}</p>
      <PlacesForm
        label={t('invite.make')}
        primary
        busy={create.isPending}
        onSave={(places) => create.mutate(places, { onError: toast.showError })}
      />
    </>
  );
}

function OpenInvite({ classId, invite }: { classId: string; invite: ClassInvite }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { resize, close } = useInviteWrites(classId);
  const { joined, places, url } = invite;
  // Whoever just joined shows in the list below.
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: classKeys.members(classId) });
  }, [queryClient, classId, joined]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      toast.show(t('invite.copied'));
    } catch {
      toast.show(t('invite.copyFailed'));
    }
  }

  return (
    <>
      <p className={styles.muted}>{t('invite.scan')}</p>
      <img className={styles.qr} src={invite.qr} alt={t('invite.qr')} />
      <p className={styles.joined} role="status">
        {t('invite.joined', { n: joined, places })}
      </p>
      {joined >= places && <Notice kind="warning">{t('invite.full')}</Notice>}
      <p className={`${styles.muted} ${styles.until}`}>
        {t('invite.until', { when: formatDateTime(invite.expiresAt, lang) })}
      </p>
      <div className={styles.actions}>
        <a className={buttonClass('secondary')} href={invite.qr} download="invite.png">
          {t('invite.save')}
        </a>
        <Button onClick={() => void copy()}>{t('invite.copy')}</Button>
        <ConfirmButton
          label={t('invite.close')}
          title={t('invite.closeTitle')}
          body={t('invite.closeBody')}
          disabled={close.isPending}
          onConfirm={() =>
            close.mutate(undefined, {
              onSuccess: () => toast.show(t('invite.closed')),
              onError: toast.showError,
            })
          }
        />
      </div>
      <PlacesForm
        key={places}
        places={places}
        label={t('invite.change')}
        busy={resize.isPending}
        onSave={(next) =>
          resize.mutate(next, {
            onSuccess: () => toast.show(t('invite.changed')),
            onError: toast.showError,
          })
        }
      />
    </>
  );
}

function PlacesForm({
  places,
  label,
  primary = false,
  busy,
  onSave,
}: {
  places?: number;
  label: string;
  primary?: boolean;
  busy: boolean;
  onSave: (places: number) => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(places === undefined ? '' : String(places));
  const [invalid, setInvalid] = useState(false);
  const unchanged = value === String(places);
  function submit(event: FormEvent) {
    event.preventDefault();
    const parsed = InvitePlaces.safeParse(Number(value));
    setInvalid(!parsed.success);
    if (parsed.success) onSave(parsed.data);
  }
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <TextField
        label={t('invite.places')}
        hint={t('invite.placesHint')}
        inputMode="numeric"
        autoComplete="off"
        maxLength={3}
        value={value}
        onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
        error={invalid ? t('invite.placesInvalid', { max: MAX_INVITE_PLACES }) : null}
      />
      <Button
        type="submit"
        variant={primary ? 'primary' : 'secondary'}
        disabled={busy || unchanged}
      >
        {label}
      </Button>
    </form>
  );
}
