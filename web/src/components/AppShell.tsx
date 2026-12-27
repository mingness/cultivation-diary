/**
 * The signed-in frame (FRONTEND.md §3): the page's name (on desktop the app's) and language toggle on top, and the
 * role's few destinations, always visible with an icon and a label. The menu names the page, so a screen that is a
 * destination keeps its own heading for screen readers only. A bottom tab bar on phones and tablets; the same
 * links in the top bar from 1024 px.
 */
import type { ReactNode } from 'react';
import { NavLink, useLocation, useMatches } from 'react-router';
import { useAlertStatus, useWaitingResets } from '../api/admin.js';
import { useUnreadAnnouncements } from '../api/announcements.js';
import type { Role } from '@diary/shared';
import { useI18n, type MessageKey } from '../i18n/index.js';
import { Icon, type IconName } from './Icon.js';
import { InstallSuggestion } from './InstallHelp.js';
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
  /** What the badge counts: open flags or waiting resets (SYS_ADMINs), or unread announcements. */
  badge?: 'alerts' | 'resets' | 'announcements';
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

// Everyone who keeps a diary has the same tabs: class admins review in Class (D42).
const WRITER_NAV: readonly NavItem[] = [{ ...DIARY, wideLabel: 'nav.myDiary' }, CLASS, COUNT, ME];

const NAV: Record<Role, readonly NavItem[]> = {
  NORMAL_USER: WRITER_NAV,
  TA: WRITER_NAV,
  COURSE_LEADER: WRITER_NAV,
  SYS_ADMIN: [
    { to: '/admin/attention', label: 'nav.attention', icon: 'bell', badge: 'alerts' },
    { to: '/admin/users', label: 'nav.users', icon: 'users', badge: 'resets' },
    {
      to: '/admin/documents',
      label: 'nav.documents',
      wideLabel: 'nav.documentsWide',
      icon: 'book',
    },
    COUNT,
    ME,
  ],
};

function useRouteFlag(flag: 'detail' | 'wide'): boolean {
  return useMatches().some(
    (match) => (match.handle as Partial<Record<typeof flag, boolean>> | undefined)?.[flag],
  );
}

/** A tab's count, shown as a number with words for screen readers; kept fresh by its query's polling. */
function Badge({ kind }: { kind: NonNullable<NavItem['badge']> }) {
  const { t } = useI18n();
  const alerts = useAlertStatus(kind === 'alerts').data?.openCount;
  const resets = useWaitingResets(kind === 'resets').data;
  const announcements = useUnreadAnnouncements(kind === 'announcements').data?.count;
  const count = { alerts, resets, announcements }[kind] ?? 0;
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
  role,
  recitation,
  children,
}: {
  role: Role;
  /** Whether the server has the recitation page switched on; without it there is no 持誦 tab. */
  recitation: boolean;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const items = recitation ? NAV[role] : NAV[role].filter((item) => item !== COUNT);
  const isDetail = useRouteFlag('detail');
  const isWide = useRouteFlag('wide');
  const { pathname } = useLocation();
  const current = items.find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));
  return (
    <>
      <InstallSuggestion />
      <header className={styles.header}>
        <span className={`${styles.brand} ${current ? styles.wideOnly : ''}`}>
          {t('app.title')}
        </span>
        {current && (
          // Phones have the menu at the bottom, so its choice is named here too. Screen readers get the heading.
          <span className={`${styles.brand} ${styles.pageName}`} aria-hidden="true">
            {t(current.label)}
          </span>
        )}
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
