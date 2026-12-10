/**
 * + Write in Class (D42, ARCHITECTURE.md §8.17): everything written for the class starts here. A student goes
 * straight to their entry; a class admin first picks what to write: an announcement, homework (an announcement
 * that asks for responses) or an entry of their own.
 *
 * An entry written here is for the class (D43), one a day: once the class has today's entry from me (written
 * here, or a Diary entry shared with it), the choice reads Today's entry and opens it. Otherwise opening asks
 * the server, which carries a Class draft never posted into today, so the thought can go on.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useOpenTodayInClass, useToday } from '../../api/diary.js';
import { Button } from '../../components/Button.js';
import { Sheet } from '../../components/Dialog.js';
import { Icon } from '../../components/Icon.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { editPath } from './AnnouncementCard.js';
import { entryFromClassPath, homeworkEditPath } from './paths.js';
import styles from './class.module.css';

/** Opens today's entry in Class: today's, a draft carried over, or a new one. */
function useOpenEntry() {
  const navigate = useNavigate();
  const toast = useToast();
  const open = useOpenTodayInClass();
  return {
    busy: open.isPending,
    go: () =>
      open.mutate(undefined, {
        onSuccess: ({ id }) =>
          void navigate(id ? `/diary/${id}/edit?from=class` : entryFromClassPath),
        onError: toast.showError,
      }),
  };
}

export function WriteInClass({ admin }: { admin: boolean }) {
  const { t } = useI18n();
  const [choosing, setChoosing] = useState(false);
  const todays = useToday().data?.class ?? null;
  const entry = useOpenEntry();
  if (!admin) {
    return (
      <Button small variant="primary" disabled={entry.busy} onClick={entry.go}>
        <Icon name="pen" />
        {t(todays ? 'diary.today' : 'class.write')}
      </Button>
    );
  }
  const choices = [
    {
      to: editPath('new'),
      label: t('class.writeAnnouncement'),
      hint: t('class.writeAnnouncementHint'),
    },
    { to: homeworkEditPath, label: t('class.writeHomework'), hint: t('class.writeHomeworkHint') },
  ];
  return (
    <>
      <Button small variant="primary" onClick={() => setChoosing(true)}>
        <Icon name="pen" />
        {t('class.write')}
      </Button>
      <Sheet open={choosing} title={t('class.writeTitle')} onClose={() => setChoosing(false)}>
        <ul className={styles.writeChoices}>
          {choices.map((c) => (
            <li key={c.to}>
              <Link to={c.to} className={styles.writeChoice}>
                <span className={styles.writeChoiceLabel}>{c.label}</span>
                <span className={styles.writeChoiceHint}>{c.hint}</span>
              </Link>
            </li>
          ))}
          <li>
            <button
              type="button"
              className={styles.writeChoice}
              disabled={entry.busy}
              onClick={entry.go}
            >
              <span className={styles.writeChoiceLabel}>
                {t(todays ? 'diary.today' : 'class.writeEntry')}
              </span>
              <span className={styles.writeChoiceHint}>{t('class.writeEntryHint')}</span>
            </button>
          </li>
        </ul>
      </Sheet>
    </>
  );
}
