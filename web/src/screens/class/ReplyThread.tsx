/**
 * The replies under an announcement (FRONTEND.md §4.9): one thread the whole class sees, oldest first, then
 * a plain text box. Under homework they are questions about it. Folded to one line (with an arrow that says it
 * opens) unless something in it is new, so a long thread doesn't bury the prompt. Short (140 characters) and
 * lean: set in from the announcement, small text, no boxes, class admins' names marked as theirs. Authors edit
 * or delete their own replies; leaders may delete any.
 */
import { useId, useState } from 'react';
import {
  ANNOUNCEMENT_LIMITS,
  DAILY_LIMITS,
  ErrorCode,
  visibleCharCount,
  type AnnouncementView,
  type Reply,
} from '@diary/shared';
import { useDeleteReply, useEditReply, usePostReply } from '../../api/announcements.js';
import { ApiError } from '../../api/client.js';
import { Button } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { Icon } from '../../components/Icon.js';
import { PersonName } from '../../components/PersonName.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { Notice } from '../../components/Notice.js';
import { useI18n } from '../../i18n/index.js';
import { formatDateTime, formatTime } from '../../lib/dates.js';
import { useReportUnsaved } from '../../lib/unsaved.js';
import { TranslateBlock } from '../diary/TranslateBlock.js';
import { useRuns } from './places.js';
import { replyCounter } from './rules.js';
import styles from './class.module.css';

export function ReplyThread({
  announcement,
  level,
}: {
  announcement: AnnouncementView;
  /** The thread heading's level: one below the announcement's title. */
  level: 2 | 3 | 4;
}) {
  const { t } = useI18n();
  const post = usePostReply(announcement.id);
  const moderates = useRuns(announcement.classId);
  const Heading = `h${level}` as const;
  const count = announcement.replies.length;
  const homework = announcement.kind === 'homework';
  const [open, setOpen] = useState(() => announcement.replies.some((r) => r.isNew));
  const summary = homework
    ? count === 0
      ? t('question.none')
      : t('question.summary', { n: count })
    : count === 0
      ? t('reply.none')
      : t(count === 1 ? 'reply.one' : 'reply.many', { n: count });
  return (
    <details
      className={styles.thread}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className={styles.threadSummary}>
        <span className={styles.chevron}>
          <Icon name="forward" size="1em" />
        </span>
        <Heading className={styles.threadHeading}>{summary}</Heading>
      </summary>
      {count > 0 && (
        <ul className={styles.replies}>
          {announcement.replies.map((reply) => (
            <ReplyItem
              key={reply.id}
              announcementId={announcement.id}
              reply={reply}
              moderates={moderates}
            />
          ))}
        </ul>
      )}
      <ReplyForm
        label={t(homework ? 'question.label' : 'reply.label')}
        submitLabel={t(homework ? 'question.send' : 'reply.send')}
        initial=""
        clearOnSuccess
        onSubmit={async (body) => {
          await post.mutateAsync(body);
        }}
      />
    </details>
  );
}

function ReplyItem({
  announcementId,
  reply,
  moderates,
}: {
  announcementId: string;
  reply: Reply;
  /** I run the announcement's class, so I may delete anyone's reply. */
  moderates: boolean;
}) {
  const { t, tError, lang } = useI18n();
  const edit = useEditReply(announcementId);
  const remove = useDeleteReply(announcementId);
  const [editing, setEditing] = useState(false);
  const canDelete = reply.mine || moderates;
  const error = remove.error instanceof ApiError ? remove.error : null;

  return (
    <li className={styles.reply}>
      <div className={styles.replyMeta}>
        <PersonName
          former={reply.authorFormer}
          className={reply.authorAdmin ? styles.replyAuthorAdmin : styles.replyAuthor}
        >
          {reply.authorAdmin
            ? t(reply.authorAdmin === 'ta' ? 'entry.ta' : 'entry.leader', {
                name: reply.authorName,
              })
            : reply.authorName}
        </PersonName>
        <span>{formatDateTime(reply.createdAt, lang)}</span>
        {reply.editedAt && (
          <span>{t('announcement.edited', { time: formatTime(reply.editedAt, lang) })}</span>
        )}
        {reply.isNew && (
          <Chip tone="blue" strong>
            {t('entry.newComment')}
          </Chip>
        )}
      </div>
      {editing ? (
        <ReplyForm
          label={t('reply.editLabel')}
          submitLabel={t('reply.save')}
          initial={reply.body}
          onCancel={() => setEditing(false)}
          onSubmit={async (body) => {
            await edit.mutateAsync({ id: reply.id, body });
            setEditing(false);
          }}
        />
      ) : (
        <>
          <p className={styles.replyText}>{reply.body}</p>
          <div className={styles.replyFooter}>
            <div className={styles.actions}>
              {reply.mine && (
                <Button small variant="quiet" onClick={() => setEditing(true)}>
                  {t('entry.edit')}
                </Button>
              )}
              {canDelete && (
                <ConfirmButton
                  small
                  label={t('reply.delete')}
                  title={t('reply.deleteTitle')}
                  body={t('reply.deleteBody')}
                  disabled={remove.isPending}
                  onConfirm={() => remove.mutate(reply.id)}
                />
              )}
            </div>
            <TranslateBlock source={{ replyId: reply.id }} />
          </div>
          {error && (
            <Notice kind="error" requestId={error.requestId}>
              {tError(error.code)}
            </Notice>
          )}
        </>
      )}
    </li>
  );
}

/** A plain text box with its counter and button; keeps the text when sending fails. */
function ReplyForm({
  label,
  submitLabel,
  initial,
  clearOnSuccess = false,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  initial: string;
  clearOnSuccess?: boolean;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const { t, tError } = useI18n();
  const id = useId();
  const [text, setText] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const changed = text.trim() !== initial.trim();
  useReportUnsaved(changed);
  const chars = visibleCharCount(text);
  const counter = replyCounter(chars);
  const max = ANNOUNCEMENT_LIMITS.replyChars.toLocaleString();

  async function send() {
    setBusy(true);
    setError(null);
    try {
      await onSubmit(text.trim());
      if (clearOnSuccess) setText('');
    } catch (caught) {
      setError(caught instanceof ApiError ? caught : null);
      if (!(caught instanceof ApiError)) throw caught;
    } finally {
      setBusy(false);
    }
  }

  const message =
    error?.code === ErrorCode.LimitReached
      ? `${t('limit.reply', { max: DAILY_LIMITS.reply })} ${t('limit.resets')}`
      : error
        ? tError(error.code)
        : null;

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label className={styles.formLabel} htmlFor={id}>
        {label}
      </label>
      <textarea
        id={id}
        className={styles.textarea}
        value={text}
        rows={2}
        aria-describedby={counter === 'hidden' ? undefined : `${id}-count`}
        onChange={(event) => setText(event.target.value)}
      />
      <div className={styles.formRow}>
        {counter !== 'hidden' && (
          <span
            id={`${id}-count`}
            className={`${styles.counter} ${counter === 'over' ? styles.counterOver : ''}`}
          >
            {counter === 'over'
              ? t('reply.tooLong', { max })
              : t('editor.counter', { n: chars.toLocaleString(), max })}
          </span>
        )}
        {onCancel && (
          <Button small variant="quiet" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button
          small
          type="submit"
          variant="primary"
          disabled={busy || !changed || chars === 0 || counter === 'over'}
        >
          {submitLabel}
        </Button>
      </div>
      {message && (
        <Notice
          kind={error?.code === ErrorCode.LimitReached ? 'warning' : 'error'}
          requestId={error?.code === ErrorCode.LimitReached ? null : (error?.requestId ?? null)}
        >
          {message}
        </Notice>
      )}
    </form>
  );
}
