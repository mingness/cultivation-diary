/**
 * Signed-in devices (spec §4.1, §4.4): each with its name from the browser, this device marked, when it was
 * last used, and 登出. Signing out this device is the same as 登出. Below them, how to add the app to this
 * device's home screen, and whether it keeps my diary for when there is no connection (D61).
 */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { keepsDiary, setKeepsDiary } from '../../api/kept.js';
import { useSession } from '../../api/session.js';
import { useDevices, useSignOutDevice } from '../../api/account.js';
import { Button } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { CheckboxRow } from '../../components/Field.js';
import { InstallButton } from '../../components/InstallHelp.js';
import { ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { useCarefulLogout } from './useCarefulLogout.js';
import styles from './AccountScreen.module.css';

export function DevicesSection() {
  const { t, lang } = useI18n();
  const toast = useToast();
  const devices = useDevices();
  const signOut = useSignOutDevice();
  const logout = useCarefulLogout();
  return (
    <section className={styles.section} aria-labelledby="devices-heading">
      <h2 id="devices-heading">{t('account.devices')}</h2>
      {devices.isPending ? (
        <LoadingState />
      ) : devices.isError ? (
        <ErrorState error={devices.error} onRetry={() => void devices.refetch()} />
      ) : (
        <ul className={styles.devices}>
          {devices.data.sessions.map((device) => (
            <li key={device.id} className={styles.device}>
              <span className={styles.deviceName}>
                {device.deviceLabel}
                {device.current && <Chip tone="green">{t('account.thisDevice')}</Chip>}
                {device.kind === 'device' && <Chip>{t('account.remembered')}</Chip>}
              </span>
              <span className={styles.muted}>
                {t('account.lastUsed', { time: formatDateTime(device.lastSeenAt, lang) })}
              </span>
              <Button
                small
                variant="danger"
                aria-label={t('account.signOutDeviceLabel', { device: device.deviceLabel })}
                disabled={signOut.isPending || logout.isPending}
                onClick={() =>
                  device.current
                    ? logout.run()
                    : signOut.mutate(device.id, {
                        onSuccess: () => toast.show(t('account.signedOutDevice')),
                        onError: toast.showError,
                      })
                }
              >
                {t('account.signOutDevice')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {logout.dialog}
      <KeepDiary />
      <div>
        <InstallButton />
      </div>
    </section>
  );
}

/** Only where it can apply: a device not remembered at sign-in keeps nothing. */
function KeepDiary() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const [on, setOn] = useState(keepsDiary);
  if (session?.status !== 'ready' || !session.remembered) return null;
  return (
    <CheckboxRow
      label={t('account.keepDiary')}
      hint={t('account.keepDiaryHint')}
      checked={on}
      onChange={(event) => {
        setOn(event.target.checked);
        setKeepsDiary(event.target.checked, queryClient);
      }}
    />
  );
}
