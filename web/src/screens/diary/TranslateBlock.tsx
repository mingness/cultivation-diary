/**
 * 翻譯 / Translate (spec §8): one small button that translates into the language the reader is using (D34; the
 * server works out the source language), with the result as plain text below the writing, never in a text box;
 * a new click replaces it. Greyed out (the reason in its tooltip) when the server has no translation provider;
 * a note beside every button would repeat down a whole feed.
 *
 * `useTranslation` gives the button and the result apart, so the button can sit on a header line (a comment's
 * name and date) while the result goes under the text; `TranslateBlock` keeps them together, button at the right.
 */
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ApiError } from '../../api/client.js';
import { useTranslate, type TranslateSource } from '../../api/diary.js';
import { useSession } from '../../api/session.js';
import { Button } from '../../components/Button.js';
import { Notice } from '../../components/Notice.js';
import { useI18n } from '../../i18n/index.js';
import styles from './TranslateBlock.module.css';

export function useTranslation(source: TranslateSource): { button: ReactNode; result: ReactNode } {
  const { t, tError, lang } = useI18n();
  const { data: session } = useSession();
  const available = session?.status === 'ready' && session.features.translation;
  const translate = useTranslate();
  const [text, setText] = useState<string | null>(null);

  function run() {
    setText(null);
    translate.mutate({ ...source, target: lang }, { onSuccess: (r) => setText(r.text) });
  }

  const error = translate.error instanceof ApiError ? translate.error : null;
  const button = (
    <Button
      small
      variant="quiet"
      title={available ? undefined : t('translate.off')}
      disabled={!available || translate.isPending}
      onClick={run}
    >
      {t('translate.button')}
    </Button>
  );
  const result = (
    <>
      <div aria-live="polite">
        {translate.isPending && <p>{t('translate.working')}</p>}
        {text !== null && (
          <p className={styles.result}>
            <span className={styles.resultLabel}>{t('translate.result')}</span>
            {text}
          </p>
        )}
      </div>
      {error && (
        <Notice kind="error" requestId={error.requestId}>
          {tError(error.code)}
        </Notice>
      )}
    </>
  );
  return { button, result };
}

export function TranslateBlock({
  source,
  before,
}: {
  source: TranslateSource;
  /**
   * Buttons at the start of the same row (the owner's Edit). Translate stays at the right, as it is everywhere,
   * so readers always find it in the same place.
   */
  before?: ReactNode;
}) {
  const { button, result } = useTranslation(source);
  return (
    <div className={styles.block}>
      <div className={before ? `${styles.buttons} ${styles.split}` : styles.buttons}>
        {before}
        {button}
      </div>
      {result}
    </div>
  );
}
