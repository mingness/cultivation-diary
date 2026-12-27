/** Community's Archive (D53): my finished classes, each still open to read. */
import { Link } from 'react-router';
import { useClasses } from '../../api/session.js';
import { EmptyState } from '../../components/States.js';
import { useT } from '../../i18n/index.js';
import styles from './class.module.css';
import { ClassTabs } from './ClassTabs.js';
import { classPath } from './paths.js';

export function ArchiveScreen() {
  const t = useT();
  const archived = useClasses().filter((c) => c.archived);
  return (
    <div className={styles.archive}>
      <h1 className="visually-hidden">{t('class.title')}</h1>
      <ClassTabs current="archive" />
      <h2>{t('class.archiveTitle')}</h2>
      {archived.length === 0 ? (
        <EmptyState title={t('class.archiveEmpty')} />
      ) : (
        <ul className={styles.writeChoices}>
          {archived.map((c) => (
            <li key={c.id}>
              <Link to={classPath(c.id)} className={styles.writeChoice}>
                <span className={styles.writeChoiceLabel}>{c.name}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
