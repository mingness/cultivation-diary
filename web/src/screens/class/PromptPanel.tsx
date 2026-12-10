/**
 * The homework prompt above its response editor (D41, D48): what was asked, its due date, the description and
 * the questions about it, so a student answers without going back and forth. Open at first; it folds to one
 * line once they start writing, and opens again with a tap; an arrow says so.
 */
import { useState } from 'react';
import { useAnnouncement } from '../../api/announcements.js';
import { Chip } from '../../components/Chip.js';
import { Icon } from '../../components/Icon.js';
import { LoadingState } from '../../components/States.js';
import { useI18n } from '../../i18n/index.js';
import { formatDiaryDate } from '../../lib/dates.js';
import { RichContent } from '../diary/RichContent.js';
import { TranslateBlock } from '../diary/TranslateBlock.js';
import { ReplyThread } from './ReplyThread.js';
import styles from './class.module.css';

export function PromptPanel({ id, writing }: { id: string; writing: boolean }) {
  const { t, lang } = useI18n();
  const prompt = useAnnouncement(id);
  // Folds once, when writing starts (and stays folded after a save); after that it's the student's to toggle.
  const [wrote, setWrote] = useState(false);
  if (writing && !wrote) setWrote(true);
  const [chosen, setChosen] = useState<boolean | null>(null);
  const open = chosen ?? !wrote;

  if (prompt.isPending) return <LoadingState />;
  // The response stays writable without it; the prompt's own page says what went wrong.
  if (prompt.isError) return null;
  const a = prompt.data;
  return (
    <details
      className={styles.prompt}
      open={open}
      onToggle={(event) => {
        if (event.currentTarget.open !== open) setChosen(event.currentTarget.open);
      }}
    >
      <summary className={styles.promptSummary}>
        <span className={styles.chevron}>
          <Icon name="forward" size="1em" />
        </span>
        <Chip tone="primary" strong>
          {t('homework.chip')}
        </Chip>
        <span className={styles.promptTitle}>{a.title || t('entry.untitled')}</span>
        {a.dueOn && (
          <span className={styles.promptDue}>
            {t('homework.due', { date: formatDiaryDate(a.dueOn, lang) })}
          </span>
        )}
      </summary>
      <div className={styles.promptBody}>
        {a.body && (
          <div className={styles.description}>
            <RichContent html={a.body} plain />
          </div>
        )}
        <TranslateBlock source={{ announcementId: a.id }} />
        {/* Straight under the editor's h1: the prompt's own title is the summary line, not a heading. */}
        <ReplyThread announcement={a} level={2} />
      </div>
    </details>
  );
}
