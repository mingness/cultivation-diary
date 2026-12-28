/**
 * The signed-in frame (FRONTEND.md §3): the app name and language toggle on top, and the
 * few destinations, always visible with an icon and a label. The menu names the page, so a screen that is a
 * destination keeps its own heading for screen readers only. A bottom tab bar on phones and tablets; the same
 * links in the top bar from 1024 px.
 */
import type { ReactNode } from 'react';
import { NavLink, useMatches } from 'react-router';
import { useAlertStatus, useHelpRequests } from '../api/admin.js';
import { useUnreadAnnouncements } from '../api/announcements.js';
import { useI18n, type MessageKey } from '../i18n/index.js';
import { Icon, type IconName } from './Icon.js';
import { InstallSuggestion } from './InstallHelp.js';
import { IssuedCodeNotice } from './IssuedCodeNotice.js';
import { PasswordReminder } from './PasswordReminder.js';
import { LanguageToggle } from './LanguageToggle.js';
import styles from './AppShell.module.css';

interface NavItem {
  to: string;
  label: MessageKey;
  /** A longer label for the desktop top bar, where there is room (FRONTEND.md §3). */
  wideLabel?: MessageKey;
  icon: IconName;
  /** Only in the desktop top bar; phones keep to four or five tabs. */
  desktopOnly?: boolean;
  /** What the badge counts: open flags and waiting resets (SYS_ADMINs), or unread announcements. */
  badge?: 'manage' | 'announcements';
}

// Destinations appear here as their screens are built (docs/ARCHITECTURE.md §11, Phase B).
const DIARY: NavItem = { to: '/diary', label: 'nav.diary', icon: 'diary' };
const CLASS: NavItem = {
  to: '/class',
  label: 'nav.class',
  icon: 'community',
  badge: 'announcements',
};
const COUNT: NavItem = { to: '/count', label: 'nav.count', icon: 'count' };
const ME: NavItem = { to: '/me', label: 'nav.me', icon: 'user' };

// Everyone has the same tabs: class admins review in Class (D42), and the SYS_ADMIN switch adds one more (D50), whose
// screens have a menu of their own, so a phone never has more than five.
const MEMBER_NAV: readonly NavItem[] = [{ ...DIARY, wideLabel: 'nav.myDiary' }, CLASS, COUNT];
const MANAGE: NavItem = { to: '/admin', label: 'nav.manage', icon: 'shield', badge: 'manage' };

export function useRouteFlag(flag: 'detail' | 'wide'): boolean {
  return useMatches().some(
    (match) => (match.handle as Partial<Record<typeof flag, boolean>> | undefined)?.[flag],
  );
}

/** A tab's count, shown as a number with words for screen readers; kept fresh by its query's polling. */
function Badge({ kind }: { kind: NonNullable<NavItem['badge']> }) {
  const { t } = useI18n();
  const alerts = useAlertStatus(kind === 'manage').data?.openCount ?? 0;
  const resets = useHelpRequests(kind === 'manage').data ?? 0;
  const announcements = useUnreadAnnouncements(kind === 'announcements').data?.count ?? 0;
  const count = kind === 'manage' ? alerts + resets : announcements;
  if (count === 0) return null;
  return (
    <span className={styles.badge}>
      <span aria-hidden="true">{count}</span>
      <span className="visually-hidden">
        {t(kind === 'announcements' ? 'nav.unread' : 'nav.waiting', { n: count })}
      </span>
    </span>
  );
}

export function AppShell({
  isSysAdmin,
  recitation,
  children,
}: {
  isSysAdmin: boolean;
  /** Whether the server has the recitation page switched on; without it there is no 持誦 tab. */
  recitation: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const items = [
    ...MEMBER_NAV.filter((item) => recitation || item !== COUNT),
    ...(isSysAdmin ? [MANAGE] : []),
    ME,
  ];
  const isDetail = useRouteFlag('detail');
  const isWide = useRouteFlag('wide');
  return (
    <>
      <InstallSuggestion />
      <PasswordReminder />
      <IssuedCodeNotice />
      <header className={styles.header}>
        <span className={styles.brand}>{t('app.title')}</span>
        <nav
          className={`${styles.nav} ${isDetail ? styles.navDetail : ''}`}
          aria-label={t('nav.label')}
        >
          <ul className={styles.tabs}>
            {items.map((item) => (
              <li key={item.to} className={item.desktopOnly ? styles.desktopOnly : undefined}>
                <NavLink to={item.to} className={styles.tab ?? ''}>
                  <span className={styles.icon}>
                    <Icon name={item.icon} size="1.4em" />
                    {item.badge && <Badge kind={item.badge} />}
                  </span>
                  {item.wideLabel ? (
                    <>
                      <span className={styles.phoneLabel}>{t(item.label)}</span>
                      <span className={styles.wideLabel}>{t(item.wideLabel)}</span>
                    </>
                  ) : (
                    <span>{t(item.label)}</span>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <LanguageToggle />
      </header>
      <main
        className={[styles.main, isDetail && styles.mainDetail, isWide && styles.wide]
          .filter(Boolean)
          .join(' ')}
      >
        {children}
      </main>
    </>
  );
}
