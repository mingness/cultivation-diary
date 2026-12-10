/**
 * A person's picture: their profile photo, or their initials on a tinted circle when they have none (so an empty
 * grey circle never stands in for a person). Decorative: the name is always written beside it.
 */
import { initials } from '../lib/initials.js';
import styles from './Avatar.module.css';

export function Avatar({
  photo,
  name,
  size = 'md',
}: {
  photo: string | null;
  /** The name as shown (or the username), for the initials. */
  name: string;
  /** `sm` beside a name in a list or feed; `md`/`lg` on a profile. */
  size?: 'sm' | 'md' | 'lg';
}) {
  const className = `${styles.avatar} ${styles[size]}`;
  if (photo) return <img className={className} src={photo} alt="" />;
  return (
    <span className={`${className} ${styles.initials}`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
