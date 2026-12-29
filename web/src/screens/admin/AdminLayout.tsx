/**
 * The frame of the management screens (D50, FRONTEND.md §4.8): one tab in the main menu, since a SYS_ADMIN also has a
 * member's tabs, and here the sections as a small menu of their own. While there is only one SYS_ADMIN it asks for a
 * second (spec §2). Detail screens have a back button instead of the menu.
 */
import { Link, NavLink, Outlet } from 'react-router';
import { useAlertStatus, useHelpRequests } from '../../api/admin.js';
import { useReminders } from '../../api/session.js';
import { useRouteFlag } from '../../components/AppShell.js';
import { Notice } from '../../components/Notice.js';
import { useI18n, type MessageKey } from '../../i18n/index.js';
import styles from './AdminLayout.module.css';

export function AdminLayout() {
  const { t } = useI18n();
  const isDetail = useRouteFlag('detail');
  const { secondSysAdmin } = useReminders();
  const alerts = useAlertStatus().data?.openCount ?? 0;
  const resets = useHelpRequests(true).data ?? 0;
  const sections: { to: string; label: MessageKey; waiting: number }[] = [
    { to: '/admin/attention', label: 'nav.attention', waiting: alerts },
    { to: '/admin/users', label: 'nav.users', waiting: resets },
    { to: '/admin/classes', label: 'classes.title', waiting: 0 },
    { to: '/admin/documents', label: 'nav.documents', waiting: 0 },
  ];
  return (
    <>
      {!isDetail && (
        <nav className={styles.nav} aria-label={t('manage.sections')}>
          <ul className={styles.list}>
            {sections.map(({ to, label, waiting }) => (
              <li key={to}>
                <NavLink to={to} className={styles.link ?? ''}>
                  {t(label)}
                  {waiting > 0 && (
                    <>
                      <span className={styles.count} aria-hidden="true">
                        {waiting}
                      </span>
                      <span className="visually-hidden"> {t('nav.waiting', { n: waiting })}</span>
                    </>
                  )}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {!isDetail && secondSysAdmin && (
        <div className={styles.notice}>
          <Notice kind="warning">
            {t('manage.secondAdmin')} <Link to="/admin/users">{t('nav.users')}</Link>
          </Notice>
        </div>
      )}
      <Outlet />
    </>
  );
}
