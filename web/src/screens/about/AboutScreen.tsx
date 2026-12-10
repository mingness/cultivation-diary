/**
 * About and licences, linked from Me: what the app is, and the open-source parts whose licences ask to be
 * credited where people can find them (the LGPL voice-note encoder, D35).
 */
import { Link } from 'react-router';
import { useI18n } from '../../i18n/index.js';
import styles from './AboutScreen.module.css';

/** Where the voice-note encoder's source is (`@breezystack/lamejs`, LGPL-3.0). */
const LAME_SOURCE = 'https://github.com/shijinyu/lamejs';

export function AboutScreen() {
  const { t } = useI18n();
  return (
    <div className={styles.page}>
      <p>
        <Link to="/me">{t('about.back')}</Link>
      </p>
      <h1>{t('about.title')}</h1>
      <p>{t('about.what')}</p>
      <section aria-labelledby="licences-heading">
        <h2 id="licences-heading">{t('about.licences')}</h2>
        <p>{t('about.openSource')}</p>
        <ul className={styles.list}>
          <li>
            {t('about.lame')}{' '}
            <a href={LAME_SOURCE} rel="noreferrer" target="_blank">
              {LAME_SOURCE.replace('https://', '')}
            </a>
          </li>
        </ul>
      </section>
    </div>
  );
}
