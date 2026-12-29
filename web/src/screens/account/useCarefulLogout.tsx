import { useState } from 'react';
import { useMe } from '../../api/session.js';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { useT } from '../../i18n/index.js';
import { keysOf } from '../../lib/deviceCopy.js';
import { useLogout } from './useLogout.js';

/** Signs out, asking first when that would delete writing only this device has (D60). Render `dialog`. */
export function useCarefulLogout() {
  const t = useT();
  const me = useMe();
  const logout = useLogout();
  const [asking, setAsking] = useState(false);
  return {
    run: () =>
      void keysOf(me.id).then((keys) => (keys.length > 0 ? setAsking(true) : logout.run())),
    isPending: logout.isPending,
    dialog: (
      <ConfirmDialog
        open={asking}
        title={t('copy.logoutTitle')}
        onCancel={() => setAsking(false)}
        actions={
          <>
            <Button
              variant="danger"
              onClick={() => {
                setAsking(false);
                logout.run();
              }}
            >
              {t('copy.logout')}
            </Button>
            <Button variant="primary" onClick={() => setAsking(false)}>
              {t('common.cancel')}
            </Button>
          </>
        }
      >
        <p>{t('copy.logoutBody')}</p>
      </ConfirmDialog>
    ),
  };
}
