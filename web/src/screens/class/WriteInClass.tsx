/**
 * + Write in Class (D42, ARCHITECTURE.md §8.17): everything written for the class starts here. A student goes
 * straight to the entry editor; a class admin first picks what to write: an announcement, homework (an
 * announcement that asks for responses) or an entry of their own. Entries written here are ordinary entries:
 * the editor's who-can-read choice still decides who reads them.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { Button, buttonClass } from '../../components/Button.js';
import { Sheet } from '../../components/Dialog.js';
import { Icon } from '../../components/Icon.js';
import { useI18n } from '../../i18n/index.js';
import { editPath } from './AnnouncementCard.js';
import { entryFromClassPath, homeworkEditPath } from './paths.js';
import styles from './class.module.css';

export function WriteInClass({ admin }: { admin: boolean }) {
  const { t } = useI18n();
  const [choosing, setChoosing] = useState(false);
  if (!admin) {
    return (
      <Link to={entryFromClassPath} className={buttonClass('primary', { small: true })}>
        <Icon name="pen" />
        {t('class.write')}
      </Link>
    );
  }
  const choices = [
    {
      to: editPath('new'),
      label: t('class.writeAnnouncement'),
      hint: t('class.writeAnnouncementHint'),
    },
    { to: homeworkEditPath, label: t('class.writeHomework'), hint: t('class.writeHomeworkHint') },
    { to: entryFromClassPath, label: t('class.writeEntry'), hint: t('class.writeEntryHint') },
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
        </ul>
      </Sheet>
    </>
  );
}
