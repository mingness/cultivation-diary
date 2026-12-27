/**
 * Community's tabs (D53): my classes by name, then Everyone, each with its unread announcements, and the Archive
 * when a class of mine is in it. They are links,
 * so a tab can be opened, shared and gone back to like any page. With one place there is nothing to switch.
 */
import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import type { MyClass } from '@diary/shared';
import { useUnreadAnnouncements } from '../../api/announcements.js';
import { useClasses } from '../../api/session.js';
import { useT } from '../../i18n/index.js';
import { archivePath, classPath } from './paths.js';
import { usePlaceNames } from './places.js';
import styles from './class.module.css';

export function ClassTabs({ current }: { current: MyClass | 'archive' }) {
  const t = useT();
  const all = useClasses();
  const classes = all.filter((c) => !c.archived);
  const hasArchive = all.length > classes.length;
  const names = usePlaceNames();
  const unread = useUnreadAnnouncements(true).data?.byClass;
  // An archived class is reached through the Archive, so that is its tab.
  const currentId = current === 'archive' || current.archived ? 'archive' : current.id;
  const row = useRef<HTMLElement>(null);
  // On a phone the open tab may be past the edge of the row: bring it to the middle, without moving the page.
  useEffect(() => {
    const open = row.current?.querySelector<HTMLElement>('[aria-current]');
    if (!row.current || !open) return;
    row.current.scrollLeft = open.offsetLeft - (row.current.clientWidth - open.offsetWidth) / 2;
  }, [currentId, unread]);
  if (classes.length < 2 && !hasArchive) return null;
  return (
    <nav ref={row} className={styles.tabs} aria-label={t('class.tabs')}>
      <ul>
        {classes.map((place) => {
          const n = unread?.[place.id] ?? 0;
          return (
            <li key={place.id}>
              <Link
                to={classPath(place.id)}
                className={styles.tab}
                aria-current={place.id === currentId ? 'page' : undefined}
              >
                {names.tab(place)}
                {n > 0 && (
                  <span className={styles.tabCount}>
                    <span aria-hidden="true">{n}</span>
                    <span className="visually-hidden">{t('nav.unread', { n })}</span>
                  </span>
                )}
              </Link>
            </li>
          );
        })}
        {hasArchive && (
          <li>
            <Link
              to={archivePath}
              className={styles.tab}
              aria-current={currentId === 'archive' ? 'page' : undefined}
            >
              {t('class.archive')}
            </Link>
          </li>
        )}
      </ul>
    </nav>
  );
}
