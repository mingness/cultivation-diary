/**
 * Someone in a SYS_ADMIN list (D52): their Name, with the username small beside it, since names can repeat.
 * Without a Name the username is the name, so it isn't shown twice.
 */
import styles from './admin.module.css';

export function PersonCell({
  name,
  username,
  usernameOnly = false,
}: {
  name: string;
  username: string;
  /** Just the small username, for a name that is already shown as a link. */
  usernameOnly?: boolean;
}) {
  return (
    <>
      {!usernameOnly && name}
      {name !== username && (
        <>
          {' '}
          <span className={styles.muted}>{username}</span>
        </>
      )}
    </>
  );
}
