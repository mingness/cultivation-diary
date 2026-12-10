/**
 * To do (D42, ARCHITECTURE.md §8.17): every homework prompt I haven't sent a response to, due or not, at the
 * top of Class until I send one or hide it. While it's here it shows nowhere else in Class; once answered or
 * hidden it goes back to its place (pinned until due, then the feed). Nothing shows when there's none.
 */
import { Link } from 'react-router';
import type { OpenHomeworkList } from '@diary/shared';
import { useUnpinHomework } from '../../api/announcements.js';
import { Button, buttonClass } from '../../components/Button.js';
import { Icon } from '../../components/Icon.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDiaryDate } from '../../lib/dates.js';
import { classWritePath, homeworkPath, respondPath } from './paths.js';
import styles from './class.module.css';

export function ToDo({ items }: { items: OpenHomeworkList['homework'] }) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const hide = useUnpinHomework();
  if (items.length === 0) return null;
  return (
    <section className={styles.todo} aria-labelledby="class-todo">
      <h2 id="class-todo" className={styles.todoHeading}>
        {t('class.todo')}
      </h2>
      <ul className={styles.todoList}>
        {items.map((h) => {
          const title = h.title || t('entry.untitled');
          return (
            <li key={h.id} className={styles.todoItem}>
              <Link to={homeworkPath(h.id)} className={styles.todoTitle}>
                {title}
              </Link>
              {h.dueOn && (
                <span className={styles.todoDue}>
                  {t('homework.due', { date: formatDiaryDate(h.dueOn, lang) })}
                </span>
              )}
              <span className={styles.todoActions}>
                <Link
                  to={h.draftId ? classWritePath(h.draftId) : respondPath(h.id)}
                  className={buttonClass('primary', { small: true })}
                >
                  <Icon name="pen" />
                  {t(h.draftId ? 'homework.continue' : 'homework.respond')}
                </Link>
                <Button
                  small
                  variant="quiet"
                  disabled={hide.isPending}
                  aria-label={t('homework.hideLabel', { title })}
                  onClick={() =>
                    hide.mutate(h.id, {
                      onSuccess: () => toast.show(t('homework.hidden')),
                      onError: toast.showError,
                    })
                  }
                >
                  {t('homework.hide')}
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
