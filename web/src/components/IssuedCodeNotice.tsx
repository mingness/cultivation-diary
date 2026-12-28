/**
 * Tells someone on every device they use that an admin made a code for their account, and where it was used (spec
 * §4.3): whoever makes a code could sign in with it. With no email yet, it also says how to need no code next time.
 */
import { useState } from 'react';
import { useMe } from '../api/session.js';
import { useI18n } from '../i18n/index.js';
import { formatDateTime } from '../lib/dates.js';
import { codeToNotice, issuedCodeSeen, lastEvent, setIssuedCodeSeen } from '../lib/issuedCodes.js';
import styles from './Banners.module.css';
import { Button } from './Button.js';

export function IssuedCodeNotice() {
  const { t, lang } = useI18n();
  const { issuedCodes, email } = useMe();
  const [seen, setSeen] = useState(issuedCodeSeen);
  const code = codeToNotice(issuedCodes, seen);
  if (!code) return null;
  const { by, createdAt, usedAt, device } = code;
  return (
    <div className={`${styles.banner} ${styles.offline}`} role="status">
      <span>
        {t('issued.made', { name: by, when: formatDateTime(createdAt, lang) })}{' '}
        {usedAt && t('issued.used', { device: device ?? '?', when: formatDateTime(usedAt, lang) })}{' '}
        {t('issued.notYou')} {!email && t('issued.addEmail')}
      </span>
      <Button
        small
        onClick={() => {
          setIssuedCodeSeen(lastEvent(code));
          setSeen(lastEvent(code));
        }}
      >
        {t('issued.ok')}
      </Button>
    </div>
  );
}
