/**
 * A person's name where their writing is shown. A deleted account (D47) keeps its name on everything it wrote,
 * greyed and followed by Former; people are otherwise shown as they are now, so a deleted account has no
 * leader's colour or badge.
 */
import type { ReactNode } from 'react';
import { useT } from '../i18n/index.js';
import { Chip } from './Chip.js';
import styles from './PersonName.module.css';

export function PersonName({
  former,
  children,
  className,
}: {
  /** The account was deleted. */
  former: boolean;
  /** The name as shown for a live account ("Leader Lin", a plain name…); for a former one, just the name. */
  children: ReactNode;
  className?: string | undefined;
}) {
  const t = useT();
  if (!former) return <span className={className}>{children}</span>;
  return (
    <span className={styles.former}>
      {children && <span>{children}</span>}
      <Chip>{t('person.former')}</Chip>
    </span>
  );
}
