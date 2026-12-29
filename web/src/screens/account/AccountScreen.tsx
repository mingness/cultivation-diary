/**
 * The account page (FRONTEND.md §4.6, spec §4.4): profile, appearance, storage used, password, the
 * authenticator (SYS_ADMINs), signed-in devices (with how to install the app), signing out, and a link to About.
 */
import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { shownName, type MeResponse } from '@diary/shared';
import { api } from '../../api/client.js';
import { SESSION_KEY, sessionFromMe, useMe, type Session } from '../../api/session.js';
import { Avatar } from '../../components/Avatar.js';
import { Button } from '../../components/Button.js';
import { SegmentedControl } from '../../components/Field.js';
import { Icon } from '../../components/Icon.js';
import { useToast } from '../../components/Toast.js';
import { useI18n, useT } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { formatBytes } from '../../lib/images.js';
import { DevicesSection } from './DevicesSection.js';
import { PasswordButton } from './PasswordSheet.js';
import { ProfileSection } from './ProfileSection.js';
import { TotpChangeButton } from './TotpChangeSheet.js';
import {
  FONT_SIZES,
  PALETTES,
  type Appearance,
  type FontSize,
  type Palette,
  type Theme,
} from '../../lib/appearance.js';
import { useCarefulLogout } from './useCarefulLogout.js';
import styles from './AccountScreen.module.css';

export function AccountScreen() {
  const { t } = useI18n();
  const me = useMe();
  const logout = useCarefulLogout();

  return (
    <div className={styles.page}>
      <h1 className="visually-hidden">{t('account.title')}</h1>
      <div className={styles.who}>
        <Avatar photo={me.profile.photo} name={shownName(me.profile, me.username)} />
        <div>
          <p className={styles.name}>{shownName(me.profile, me.username)}</p>
          <p className={styles.username}>{me.username}</p>
          {/* The account's space on the server, so it sits with the account rather than with the devices. */}
          <p className={styles.username}>
            {t('account.storage', { size: formatBytes(me.storageBytes) })}
          </p>
        </div>
      </div>
      <ProfileSection />
      <AppearanceSection />
      {/* Someone who joined by invite link (D55) has neither. */}
      {(me.hasPassword || me.isSysAdmin) && (
        <section className={styles.section} aria-labelledby="security-heading">
          <h2 id="security-heading">{t('userForm.security')}</h2>
          {me.hasPassword && (
            <div className={styles.rowButtons}>
              <PasswordButton />
            </div>
          )}
          {me.isSysAdmin && (
            <div>
              <h3>{t('account.authenticator')}</h3>
              <p>{t('account.totpOn')}</p>
              <div>
                <TotpChangeButton />
              </div>
              <p className={styles.username}>{t('account.totpReset')}</p>
            </div>
          )}
        </section>
      )}
      <IssuedCodes />
      <DevicesSection />
      <div>
        <Button variant="danger" onClick={logout.run} disabled={logout.isPending}>
          <Icon name="logout" />
          {t('account.logout')}
        </Button>
        {logout.dialog}
      </div>
      {/* The licences (the voice-note encoder's LGPL asks to be findable) live on their own page. */}
      <p className={styles.credits}>
        <Link to="/about">{t('about.link')}</Link>
      </p>
    </div>
  );
}

/** Every code an admin made for me lately (spec §4.3); without any, nothing. */
function IssuedCodes() {
  const { t, lang } = useI18n();
  const { issuedCodes } = useMe();
  if (issuedCodes.length === 0) return null;
  return (
    <section className={styles.section} aria-labelledby="codes-heading">
      <h2 id="codes-heading">{t('issued.title')}</h2>
      <ul className={styles.devices}>
        {issuedCodes.map(({ id, by, createdAt, usedAt, device }) => (
          <li key={id}>
            {t('issued.made', { name: by, when: formatDateTime(createdAt, lang) })}{' '}
            <span className={styles.muted}>
              {usedAt
                ? t('issued.used', { device: device ?? '?', when: formatDateTime(usedAt, lang) })
                : t('issued.unused')}
            </span>
          </li>
        ))}
      </ul>
      <p className={styles.muted}>{t('issued.notYou')}</p>
    </section>
  );
}

const APPEARANCE = ['appearance'] as const;

function AppearanceSection() {
  const t = useT();
  const me = useMe();
  const toast = useToast();
  const queryClient = useQueryClient();
  // What the user just picked, shown until the server answers. React state updates within the click, whereas
  // the query cache notifies a tick later, which would let the controlled radio snap back meanwhile.
  const [picked, setPicked] = useState<Partial<Appearance>>({});

  const save = useMutation({
    mutationKey: APPEARANCE,
    // One save at a time, in order: two quick changes must not race, or the first reply (with the old theme)
    // could land last and undo the second.
    scope: { id: 'appearance' },
    mutationFn: ({ change }: { change: Partial<Appearance>; previous: Session }) =>
      api<MeResponse>('PUT', '/api/me', change),
    // Only the last queued save's reply has every change in it; earlier ones would briefly undo later picks.
    onSuccess: (response) => {
      if (queryClient.isMutating({ mutationKey: APPEARANCE }) <= 1) {
        queryClient.setQueryData(SESSION_KEY, sessionFromMe(response));
      }
    },
    onError: (error, { previous }) => {
      queryClient.setQueryData(SESSION_KEY, previous);
      toast.showError(error);
    },
    onSettled: (_data, _error, { change }) =>
      setPicked(
        (current) =>
          Object.fromEntries(
            Object.entries(current).filter(([key]) => !(key in change)),
          ) as Partial<Appearance>,
      ),
  });

  // Optimistic: the page changes at once (the shell applies the session's appearance) and goes back if the
  // server refuses.
  function change(patch: Partial<Appearance>) {
    const previous = queryClient.getQueryData<Session>(SESSION_KEY);
    if (previous?.status !== 'ready') return;
    setPicked((current) => ({ ...current, ...patch }));
    const next: Session = { ...previous, me: { ...previous.me, ...patch } };
    queryClient.setQueryData<Session>(SESSION_KEY, next);
    save.mutate({ change: patch, previous });
  }

  const sizeLabels: Record<FontSize, string> = {
    16: t('account.size16'),
    18: t('account.size18'),
    20: t('account.size20'),
    22: t('account.size22'),
  };

  return (
    <section className={styles.section} aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">{t('account.appearance')}</h2>
      <SegmentedControl<FontSize>
        legend={t('account.textSize')}
        name="fontSize"
        value={picked.fontSize ?? me.fontSize}
        onChange={(fontSize) => change({ fontSize })}
        options={FONT_SIZES.map((size) => ({ value: size, label: sizeLabels[size] }))}
      />
      <p className={styles.preview}>
        <span className={styles.previewLabel}>{t('account.previewLabel')}</span>
        {t('account.preview')}
      </p>
      <SegmentedControl<Theme>
        legend={t('account.theme')}
        name="theme"
        value={picked.theme ?? me.theme}
        onChange={(theme) => change({ theme })}
        options={[
          { value: 'light', label: t('account.themeLight') },
          { value: 'dark', label: t('account.themeDark') },
          { value: 'system', label: t('account.themeSystem') },
        ]}
      />
      <SegmentedControl<Palette>
        legend={t('account.palette')}
        name="palette"
        value={picked.palette ?? me.palette}
        onChange={(palette) => change({ palette })}
        options={PALETTES.map((palette) => ({
          value: palette,
          label: t(`account.palette.${palette}`),
        }))}
      />
    </section>
  );
}
