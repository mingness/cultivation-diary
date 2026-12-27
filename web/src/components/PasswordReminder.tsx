/**
 * Asks a SYS_ADMIN whose password is weaker than theirs must be (spec §4.3) to change it. A reminder, not a barrier:
 * "Later" hides it until the app is next opened.
 */
import { useState } from 'react';
import { Link } from 'react-router';
import { useReminders } from '../api/session.js';
import { useT } from '../i18n/index.js';
import { Button, buttonClass } from './Button.js';
import styles from './Banners.module.css';

export function PasswordReminder() {
  const t = useT();
  const { strongerPassword } = useReminders();
  const [later, setLater] = useState(false);
  if (!strongerPassword || later) return null;
  return (
    <div className={`${styles.banner} ${styles.offline}`} role="status">
      <span>{t('password.stronger')}</span>
      <Link to="/me" className={buttonClass('primary')}>
        {t('account.password')}
      </Link>
      <Button small onClick={() => setLater(true)}>
        {t('password.later')}
      </Button>
    </div>
  );
}
