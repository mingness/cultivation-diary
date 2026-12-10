/**
 * App-wide notices (FRONTEND.md §9): offline (the app shell still opens from the service worker, but nothing
 * can be saved or loaded), and a new version, offered as a reload only while nothing is unsaved.
 */
import { useSyncExternalStore } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useT } from '../i18n/index.js';
import { useAnyUnsaved } from '../lib/unsaved.js';
import { Button } from './Button.js';
import styles from './Banners.module.css';

const HOUR = 60 * 60 * 1000;
/** How long to wait for a new version to take over before reloading anyway. */
const TAKEOVER_MS = 3000;

/**
 * Reloads onto the newest version. A plain reload keeps a waiting service worker waiting (the old version
 * keeps serving the page), so a waiting one is told to take over first. The reload never depends on that
 * takeover being seen: another tab or the installed app may already have made it, and then there is no
 * waiting worker left and nothing to wait for.
 */
export async function reloadToNewest(url?: string): Promise<void> {
  const go = () => (url ? window.location.assign(url) : window.location.reload());
  const waiting =
    'serviceWorker' in navigator
      ? (await navigator.serviceWorker.getRegistration().catch(() => undefined))?.waiting
      : null;
  if (!waiting) return go();
  navigator.serviceWorker.addEventListener('controllerchange', go, { once: true });
  window.setTimeout(go, TAKEOVER_MS);
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

function useOnline(): boolean {
  return useSyncExternalStore(
    (listener) => {
      window.addEventListener('online', listener);
      window.addEventListener('offline', listener);
      return () => {
        window.removeEventListener('online', listener);
        window.removeEventListener('offline', listener);
      };
    },
    () => navigator.onLine,
  );
}

export function OfflineBanner() {
  const t = useT();
  const online = useOnline();
  if (online) return null;
  return (
    <div className={`${styles.banner} ${styles.offline}`} role="status">
      {t('pwa.offline')}
    </div>
  );
}

export function UpdateBanner() {
  const t = useT();
  const unsaved = useAnyUnsaved();
  // Not the plugin's updateServiceWorker: it reloads only if it sees the takeover, so its button can do nothing.
  const {
    needRefresh: [needRefresh],
  } = useRegisterSW({
    // An installed app can stay open for days: look for a new version every hour as well.
    onRegisteredSW: (_url, registration) => {
      if (registration) window.setInterval(() => void registration.update(), HOUR);
    },
  });
  // Never while writing is unsaved: reloading would lose it. The offer appears once it's saved.
  if (!needRefresh || unsaved) return null;
  return (
    <div className={`${styles.banner} ${styles.update}`} role="status">
      <span>{t('pwa.update')}</span>
      <Button small variant="primary" onClick={() => void reloadToNewest()}>
        {t('pwa.reload')}
      </Button>
    </div>
  );
}
