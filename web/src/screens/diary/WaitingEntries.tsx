/** Entries saved on this device that wait for a connection (D60): the server's list below can't show them yet. */
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useMe } from '../../api/session.js';
import { writingPath } from '../../api/uploadQueue.js';
import { useI18n } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { copiesOf, onCopiesChanged } from '../../lib/deviceCopy.js';
import styles from './lists.module.css';

interface Row {
  key: string;
  title: string;
  /** When it was written: for a new entry, what will date it. */
  at: string;
  path: string;
}

export function WaitingEntries() {
  const { t, lang } = useI18n();
  const userId = useMe().id;
  const [rows, setRows] = useState<readonly Row[]>([]);
  useEffect(() => {
    let gone = false;
    const look = () =>
      void copiesOf(userId).then((copies) => {
        if (gone) return;
        setRows(
          copies
            .flatMap((copy) => {
              const path = copy.queued && writingPath(copy);
              const at = copy.queued?.written?.at ?? new Date(copy.at).toISOString();
              return path ? [{ key: copy.key, title: copy.title.trim(), at, path }] : [];
            })
            .sort((a, b) => b.at.localeCompare(a.at)),
        );
      });
    look();
    const unsubscribe = onCopiesChanged(look);
    return () => {
      gone = true;
      unsubscribe();
    };
  }, [userId]);
  if (rows.length === 0) return null;
  return (
    <section className={styles.waiting} aria-labelledby="waiting-heading">
      <h2 id="waiting-heading">{t('queue.waiting')}</h2>
      <ul>
        {rows.map(({ key, title, at, path }) => (
          <li key={key}>
            <Link to={path}>
              {title || t('entry.untitled')} · {formatDateTime(at, lang)}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
