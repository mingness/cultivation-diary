/**
 * A comment of my own on an entry (spec §6.4, §5.4, D44): a small editor with 暫存 (only I see it) and Submit
 * (everyone who reads the entry sees it). The same box serves a reader's one comment and each of the author's
 * own. One set of rules for all (D44): plain formatting, no photos, 1,000 characters. The saved text loads as
 * the editor's initial content, so the caret never jumps (spec §5.2). Unsaved changes are protected by the
 * page's UnsavedGuard.
 */
import { useEffect, useRef, useState } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions';
import type { Node as PmNode } from '@tiptap/pm/model';
import {
  COMMENT_LIMITS,
  DAILY_LIMITS,
  ErrorCode,
  visibleCharCount,
  type MyComment,
} from '@diary/shared';
import { ApiError } from '../../api/client.js';
import { useSaveMyComment } from '../../api/leader.js';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { Icon } from '../../components/Icon.js';
import { Notice } from '../../components/Notice.js';
import { useToast } from '../../components/Toast.js';
import { useGuardedEditor } from '../../components/UnsavedGuard.js';
import { useI18n, useT, type MessageKey } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { useReportUnsaved } from '../../lib/unsaved.js';
import { contentExtensions } from '../diary/schema.js';
import { readToolbarState, Toolbar, type EditorMessage } from '../diary/editorParts.js';
import { RichContent } from '../diary/RichContent.js';
import contentStyles from '../diary/content.module.css';
import editorStyles from '../diary/EditorScreen.module.css';
import { commentButtons, mayAutosave, type CommentState } from './rules.js';
import styles from './review.module.css';

const AUTOSAVE_MS = 5 * 60 * 1000;

/** What saving a comment sends; the box doesn't care where it goes. */
export type SaveComment = (input: {
  body: string;
  state: 'draft' | 'submitted';
}) => Promise<unknown>;

/**
 * A reader's one comment on an entry (D44: leaders, TAs and classmates alike), kept small in a feed of many
 * entries: a Write a comment button until there is one, then once submitted it reads like the others with
 * Edit. Only a saved draft opens straight in the editor, since that's writing in progress.
 */
export function CommentEditor({
  documentId,
  saved,
}: {
  documentId: string;
  saved: MyComment | null;
}) {
  const save = useSaveMyComment(documentId);
  return <CommentBox saved={saved} save={(input) => save.mutateAsync(input)} />;
}

/**
 * One comment of mine, wherever it's saved: collapsed to `openLabel` until written (or `startOpen`), the
 * editor while a draft or being changed, and once submitted a card with Edit. `onDelete` adds Delete (the
 * author's own comments, D44); `onClose` folds a new one away again.
 */
export function CommentBox({
  saved,
  save,
  openLabel = 'comment.write',
  startOpen = false,
  onDelete,
  onClose,
}: {
  saved: MyComment | null;
  save: SaveComment;
  openLabel?: MessageKey;
  startOpen?: boolean;
  onDelete?: () => Promise<void>;
  onClose?: () => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(startOpen || saved?.state === 'draft');
  if (!editing && saved?.state === 'submitted') {
    return <PostedComment saved={saved} onEdit={() => setEditing(true)} />;
  }
  if (!editing) {
    return (
      <div className={styles.commentCollapsed}>
        <Button small variant="secondary" onClick={() => setEditing(true)}>
          <Icon name="pen" />
          {t(openLabel)}
        </Button>
      </div>
    );
  }
  const close = () => {
    setEditing(false);
    onClose?.();
  };
  return (
    <CommentForm
      saved={saved}
      save={save}
      onSubmitted={close}
      {...(onDelete ? { onDelete } : {})}
      // A draft has nowhere to fold back to; a submitted comment or an empty one does.
      {...(saved?.state !== 'draft' ? { onCancel: close } : {})}
    />
  );
}

function PostedComment({ saved, onEdit }: { saved: MyComment; onEdit: () => void }) {
  const { t, lang } = useI18n();
  return (
    <div className={styles.comment}>
      <div className={styles.commentHead}>
        <h2>{t('comment.title')}</h2>
        <Button small variant="quiet" onClick={onEdit}>
          <Icon name="pen" />
          {t('comment.edit')}
        </Button>
      </div>
      {saved.submittedAt && (
        <span className={styles.muted}>
          {t('comment.submittedAt', { time: formatDateTime(saved.submittedAt, lang) })}
        </span>
      )}
      <RichContent html={saved.body} />
    </div>
  );
}

function CommentForm({
  saved,
  save,
  onSubmitted,
  onCancel,
  onDelete,
}: {
  saved: MyComment | null;
  save: SaveComment;
  onSubmitted: () => void;
  /** Closes the editor of a submitted comment, unchanged. */
  onCancel?: () => void;
  /** Deletes the comment (the author's own, D44), after a confirm. */
  onDelete?: () => Promise<void>;
}) {
  const { t, tError, lang } = useI18n();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [message, setMessage] = useState<EditorMessage | null>(null);
  const savedDoc = useRef<PmNode | null>(null);
  const state: CommentState = saved?.state ?? 'none';

  const editor = useEditor({
    extensions: [
      ...contentExtensions(),
      UndoRedo,
      // A cursor beside a photo with no text next to it (above the first, below the last), to write there.
      Gapcursor,
      Placeholder.configure({ placeholder: t('comment.placeholder') }),
    ],
    content: saved?.body ?? '',
    injectCSS: false,
    editorProps: {
      attributes: {
        'aria-label': t('comment.body'),
        'aria-multiline': 'true',
        role: 'textbox',
        class: `${editorStyles.body ?? ''} ${styles.commentBody ?? ''}`,
      },
    },
    onCreate: ({ editor: created }) => {
      savedDoc.current = created.state.doc;
    },
  });

  const view = useEditorState({
    editor,
    selector: ({ editor: e }) =>
      e && {
        dirty: savedDoc.current !== null && !e.state.doc.eq(savedDoc.current),
        chars: visibleCharCount(e.state.doc.textContent),
        ...readToolbarState(e),
      },
  });
  const dirty = view?.dirty ?? false;
  useReportUnsaved(dirty);
  const chars = view?.chars ?? 0;
  const buttons = commentButtons({
    dirty,
    busy,
    state,
    hasContent: chars > 0,
    chars,
    needsChange: saved?.needsChange ?? false,
  });

  async function persist(next: 'draft' | 'submitted'): Promise<boolean> {
    if (!editor || busy) return false;
    const doc = editor.state.doc;
    setMessage(null);
    setBusy(true);
    try {
      await save({ body: editor.getHTML(), state: next });
      savedDoc.current = doc;
      toast.show(t(next === 'submitted' ? 'comment.sent' : 'comment.saved'));
      if (next === 'submitted') onSubmitted();
      return true;
    } catch (error) {
      setMessage(messageFor(error instanceof ApiError ? error : null));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function messageFor(apiError: ApiError | null): EditorMessage {
    const limit = apiError?.code === ErrorCode.LimitReached ? apiError.details.limit : null;
    if (limit === 'chars') {
      return {
        kind: 'warning',
        text: `${t('limit.commentChars', { max: COMMENT_LIMITS.chars })} ${t('limit.kept')}`,
      };
    }
    if (limit === 'comment') {
      return {
        kind: 'warning',
        text: `${t('limit.comment', { max: DAILY_LIMITS.comment })} ${t('limit.resets')} ${t('limit.kept')}`,
      };
    }
    return {
      kind: 'error',
      text: `${tError(apiError?.code ?? ErrorCode.Internal)} ${t('limit.kept')}`,
      requestId: apiError?.requestId ?? null,
    };
  }

  async function remove() {
    setConfirmingDelete(false);
    if (!onDelete) return;
    setBusy(true);
    try {
      await onDelete();
      toast.show(t('comment.deleted'));
    } catch (error) {
      toast.showError(error);
    } finally {
      setBusy(false);
    }
  }

  // Autosave drafts only (see mayAutosave), every 5 minutes and when the app goes to the background.
  const latest = useRef({ dirty, state, persist });
  useEffect(() => {
    latest.current = { dirty, state, persist };
  });
  useEffect(() => {
    const autosave = () => {
      const { dirty: d, state: s, persist: p } = latest.current;
      if (mayAutosave(s, d)) void p('draft');
    };
    const timer = window.setInterval(autosave, AUTOSAVE_MS);
    const onHide = () => {
      if (document.visibilityState === 'hidden') autosave();
    };
    const onUnload = (event: BeforeUnloadEvent) => {
      if (latest.current.dirty) event.preventDefault();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  // The page's guard asks before a navigation would lose unsaved changes.
  useGuardedEditor({
    dirty,
    canSaveDraft: state !== 'submitted',
    saveDraft: () => persist('draft'),
  });

  // The counter shows from 80% of the limit and turns amber over it.
  const tone =
    chars < COMMENT_LIMITS.counterFrom ? 'hidden' : chars > COMMENT_LIMITS.chars ? 'over' : 'quiet';
  const statusText =
    state === 'submitted' && saved?.submittedAt
      ? t('comment.submittedAt', { time: formatDateTime(saved.submittedAt, lang) })
      : state === 'draft'
        ? t('comment.draft')
        : t('comment.none');

  return (
    <div className={styles.comment}>
      <div className={styles.commentHead}>
        <h2>{t('comment.title')}</h2>
        <span className={styles.muted} role="status">
          {statusText}
        </span>
      </div>
      {saved?.unpublished && (
        <Notice kind="warning" live={false}>
          {t('comment.unpublished')}
        </Notice>
      )}
      {editor && view && <Toolbar compact editor={editor} state={view} />}
      <EditorContent
        editor={editor}
        className={`${contentStyles.content} ${editorStyles.editor}`}
      />
      {tone !== 'hidden' && (
        <p className={tone === 'quiet' ? styles.muted : styles.amber}>
          {t('editor.counter', {
            n: chars.toLocaleString(),
            max: COMMENT_LIMITS.chars.toLocaleString(),
          })}
        </p>
      )}
      {state === 'submitted' && dirty && <p className={styles.muted}>{t('comment.retract')}</p>}
      {buttons.submitBlockedBy === 'empty' && dirty && (
        <p className={styles.muted}>{t('comment.needsContent')}</p>
      )}
      {buttons.submitBlockedBy === 'tooLong' && (
        <p className={styles.amber}>
          {t('limit.commentChars', { max: COMMENT_LIMITS.chars.toLocaleString() })}
        </p>
      )}
      <div aria-live="polite">
        {message && (
          <Notice kind={message.kind} requestId={message.requestId} live={false}>
            {message.text}
          </Notice>
        )}
      </div>
      <div className={styles.commentActions}>
        {onDelete && saved && (
          <Button small variant="quiet" disabled={busy} onClick={() => setConfirmingDelete(true)}>
            {t('comment.delete')}
          </Button>
        )}
        {onCancel && (
          <Button small variant="quiet" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <Button small disabled={!buttons.draft} onClick={() => void persist('draft')}>
          {t('comment.saveDraft')}
        </Button>
        <Button
          small
          variant="primary"
          disabled={!buttons.submit}
          onClick={() => void persist('submitted')}
        >
          {t(buttons.submitLabel === 'update' ? 'comment.update' : 'comment.submit')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirmingDelete}
        title={t('comment.deleteTitle')}
        onCancel={() => setConfirmingDelete(false)}
        actions={
          <>
            <Button onClick={() => setConfirmingDelete(false)}>{t('common.cancel')}</Button>
            <Button variant="danger" onClick={() => void remove()}>
              {t('comment.delete')}
            </Button>
          </>
        }
      >
        <p>{t('comment.deleteBody')}</p>
      </ConfirmDialog>
    </div>
  );
}
