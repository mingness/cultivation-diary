/**
 * + Write in a class or Everyone (D42, ARCHITECTURE.md §8.17): everything written for the class starts here. A student goes
 * straight to their entry; a class admin first picks what to write: an announcement, homework (an announcement
 * that asks for responses; not in Everyone, D53) or an entry of their own.
 *
 * An entry written here is for the class (D43), one a day: once the class has today's entry from me (written
 * here, or a Diary entry shared with it), the choice reads Today's entry and opens it. Otherwise opening asks
 * the server, which carries a Class draft never posted into today, so the thought can go on.
 */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { MyClass } from '@diary/shared';
import { ApiError, NETWORK_ERROR } from '../../api/client.js';
import { useOpenTodayInClass, useToday } from '../../api/diary.js';
import { Button } from '../../components/Button.js';
import { Sheet } from '../../components/Dialog.js';
import { Icon } from '../../components/Icon.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { classWritePath, newAnnouncementPath, newClassEntryPath } from './paths.js';
import { runs } from './places.js';
import styles from './class.module.css';

/** Opens today's entry in this class: today's, a draft carried over, or a new one. */
function useOpenEntry(classId: string, todays: string | null) {
  const navigate = useNavigate();
  const toast = useToast();
  const open = useOpenTodayInClass();
  return {
    busy: open.isPending,
    go: () =>
      open.mutate(classId, {
        onSuccess: ({ id }) => void navigate(id ? classWritePath(id) : newClassEntryPath(classId)),
        onError: (error) => {
          // Without a connection it can still be written; its upload sorts out what is there already (D60).
          if (error instanceof ApiError && error.code === NETWORK_ERROR) {
            void navigate(todays ? classWritePath(todays) : newClassEntryPath(classId));
          } else toast.showError(error);
        },
      }),
  };
}

export function WriteInClass({ tab }: { tab: MyClass }) {
  const { t } = useI18n();
  const [choosing, setChoosing] = useState(false);
  const todays = useToday(tab.id).data?.class ?? null;
  const entry = useOpenEntry(tab.id, todays);
  if (!runs(tab)) {
    return (
      <Button small variant="primary" disabled={entry.busy} onClick={entry.go}>
        <Icon name="pen" />
        {t(todays ? 'diary.today' : 'class.write')}
      </Button>
    );
  }
  const choices = [
    {
      to: newAnnouncementPath(tab.id),
      label: t('class.writeAnnouncement'),
      hint: t('class.writeAnnouncementHint'),
    },
    ...(tab.everyone
      ? []
      : [
          {
            to: newAnnouncementPath(tab.id, 'homework'),
            label: t('class.writeHomework'),
            hint: t('class.writeHomeworkHint'),
          },
        ]),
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
