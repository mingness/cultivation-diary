/**
 * The leader's announcement editor (FRONTEND.md §4.9): the diary editor's toolbar, limits and counter, a
 * title (needed to publish), 置頂, and 暫存 / 發布 (更新 once published). Like the diary editor it never loses
 * writing: it autosaves to this device (`useDeviceCopy`, D60), and leaving with unsaved changes asks first. Only the
 * buttons send anything to the server.
 */
import { useEffect, useRef, useState } from 'react';
import { useBlocker, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions';
import type { Node as PmNode } from '@tiptap/pm/model';
import {
  DAILY_LIMITS,
  ENTRY_LIMITS,
  ErrorCode,
  visibleCharCount,
  type AnnouncementView,
  type MyClass,
} from '@diary/shared';
import {
  saveAnnouncement,
  storeAnnouncement,
  useAnnouncement,
  type AnnouncementContent,
} from '../../api/announcements.js';
import { ApiError, NETWORK_ERROR } from '../../api/client.js';
import { Button } from '../../components/Button.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { CheckboxRow, TextField } from '../../components/Field.js';
import { Notice } from '../../components/Notice.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useDeviceCopy } from '../../components/useDeviceCopy.js';
import { useI18n } from '../../i18n/index.js';
import { formatTime } from '../../lib/dates.js';
import { useReportUnsaved } from '../../lib/unsaved.js';
import {
  readToolbarState,
  Toolbar,
  usePhotoInsert,
  type EditorMessage,
} from '../diary/editorParts.js';
import { counterTone } from '../diary/rules.js';
import { contentExtensions, countImages } from '../diary/schema.js';
import contentStyles from '../diary/content.module.css';
import styles from '../diary/EditorScreen.module.css';
import { announcementEditPath, classPath } from './paths.js';
import { runs, usePlaceNames, useTab } from './places.js';
import { announcementButtons } from './rules.js';

export function AnnouncementEditorScreen() {
  const { t } = useI18n();
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const query = useAnnouncement(isNew ? null : id);
  const [params] = useSearchParams();
  // The class it's for (D53): an existing one's own, a new one's from the tab it was started in.
  const tab = useTab(query.data?.classId ?? params.get('class'));
  const allowed = runs(tab);

  if (!isNew && query.isPending) return <LoadingState />;
  if (!allowed || (!isNew && (query.isError || !query.data?.mine))) {
    const notFound =
      !allowed ||
      query.data !== undefined ||
      (query.error instanceof ApiError && query.error.code === ErrorCode.NotFound);
    return (
      <>
        <DetailHeader fallback={classPath(tab.id)} />
        {notFound ? (
          <EmptyState title={t('announcement.notFound')} />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </>
    );
  }
  // Same element in both cases, so the first save of a new one (which changes the address) keeps it mounted.
  return (
    <Editor
      tab={tab}
      initial={isNew ? null : (query.data as AnnouncementView)}
      // Class's + Write → Homework (D42) starts with "This is homework" ticked.
      startAsHomework={isNew && !tab.everyone && params.get('kind') === 'homework'}
    />
  );
}

type SaveStatus =
  | { kind: 'idle' }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string }
  | { kind: 'offline' }
  | { kind: 'failed' };

/** Tells one saved version from another, for the copy on this device: its content in a few characters. */
function versionOf(a: AnnouncementView): string {
  let hash = 0;
  for (const c of JSON.stringify([a.title, a.body, a.pinned, a.kind, a.dueOn])) {
    hash = (hash * 31 + (c.codePointAt(0) ?? 0)) | 0;
  }
  return String(hash);
}

function Editor({
  tab,
  initial,
  startAsHomework,
}: {
  /** Where it's posted: a class or Everyone, fixed when it's created. */
  tab: MyClass;
  initial: AnnouncementView | null;
  startAsHomework: boolean;
}) {
  const { t, tError } = useI18n();
  const names = usePlaceNames();
  const back = classPath(tab.id);
  const toast = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [server, setServer] = useState({
    id: initial?.id ?? null,
    published: initial?.state === 'published',
  });
  const [title, setTitle] = useState(initial?.title ?? '');
  // Homework is pinned by default (D41), so a new one started as homework is too.
  const [pinned, setPinned] = useState(initial?.pinned ?? startAsHomework);
  // Homework (D41): fixed once published; the due date is optional.
  const [homework, setHomework] = useState(initial ? initial.kind === 'homework' : startAsHomework);
  const [dueOn, setDueOn] = useState(initial?.dueOn ?? '');
  // Starting as homework isn't a change of its own: nothing is unsaved until something is written.
  const [saved, setSaved] = useState({
    title: initial?.title ?? '',
    pinned: initial?.pinned ?? startAsHomework,
    homework: initial ? initial.kind === 'homework' : startAsHomework,
    dueOn: initial?.dueOn ?? '',
  });
  const [status, setStatus] = useState<SaveStatus>({ kind: 'idle' });
  const [message, setMessage] = useState<EditorMessage | null>(null);
  /** The ID and saved version as of the last answer. */
  const current = useRef({ id: initial?.id ?? null, base: initial && versionOf(initial) });
  const savedDoc = useRef<PmNode | null>(null);
  const busy = useRef(false);
  /** Addresses the editor moves to itself, which the leave guard must let through. */
  const ownAddress = useRef<string | null>(null);

  const editor = useEditor({
    extensions: [
      ...contentExtensions(),
      UndoRedo,
      // A cursor beside a photo with no text next to it (above the first, below the last), to write there.
      Gapcursor,
      Placeholder.configure({ placeholder: t('announcementEditor.placeholder') }),
    ],
    content: initial?.body ?? '',
    injectCSS: false,
    editorProps: {
      attributes: {
        'aria-label': t('announcementEditor.body'),
        'aria-multiline': 'true',
        role: 'textbox',
        class: styles.body ?? '',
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
        bodyChanged: savedDoc.current !== null && !e.state.doc.eq(savedDoc.current),
        chars: visibleCharCount(e.state.doc.textContent),
        images: countImages(e.state.doc),
        ...readToolbarState(e),
      },
  });

  const dirty =
    (view?.bodyChanged ?? false) ||
    title !== saved.title ||
    pinned !== saved.pinned ||
    homework !== saved.homework ||
    (homework && dueOn !== saved.dueOn);
  useReportUnsaved(dirty);
  const chars = view?.chars ?? 0;
  const saving = status.kind === 'saving';
  const buttons = announcementButtons({
    dirty,
    busy: saving,
    published: server.published,
    title,
    chars,
  });

  const newName = `announcement:new:${tab.id}`;
  const device = useDeviceCopy({
    editor,
    name: () => (current.current.id ? `announcement:${current.current.id}` : newName),
    base: () => current.current.base,
    dirty,
    fields: {
      title,
      practices: [],
      announcement: { pinned, homework, dueOn: homework ? dueOn : '' },
    },
    opened: {
      title: initial?.title ?? '',
      body: initial?.body ?? '',
      practices: [],
      announcement: {
        pinned: initial?.pinned ?? startAsHomework,
        homework: initial ? initial.kind === 'homework' : startAsHomework,
        dueOn: initial?.dueOn ?? '',
      },
    },
    putBack: (writing) => {
      setTitle(writing.title);
      if (writing.announcement) {
        setPinned(writing.announcement.pinned);
        if (!server.published) setHomework(writing.announcement.homework);
        setDueOn(writing.announcement.dueOn);
      }
      editor?.commands.setContent(writing.body, { emitUpdate: true });
    },
    onRestored: (_copy, time) => setMessage({ kind: 'info', text: t('copy.restored', { time }) }),
  });

  async function persist(
    state: 'draft' | 'published',
    options: { leaving?: boolean } = {},
  ): Promise<boolean> {
    if (!editor || busy.current) return false;
    busy.current = true;
    const doc = editor.state.doc;
    const sent = { title, pinned, homework, dueOn: homework ? dueOn : '' };
    const content: AnnouncementContent = {
      title: title.trim(),
      // An empty editor still holds an empty paragraph; send nothing, so the card shows no empty box.
      body: editor.isEmpty ? '' : editor.getHTML(),
      state,
      pinned,
      kind: homework ? 'homework' : 'notice',
      dueOn: homework && dueOn ? dueOn : null,
    };
    setStatus({ kind: 'saving' });
    setMessage(null);
    try {
      const result = server.id
        ? await saveAnnouncement.update(server.id, content)
        : await saveAnnouncement.create(tab.id, content);
      storeAnnouncement(queryClient, result);
      current.current = { id: result.id, base: versionOf(result) };
      void device.drop(newName);
      savedDoc.current = doc;
      setSaved(sent);
      setServer({ id: result.id, published: result.state === 'published' });
      setStatus({ kind: 'saved', at: new Date().toISOString() });
      if (state === 'published') {
        toast.show(
          t(server.published ? 'announcementEditor.updated' : 'announcementEditor.published'),
        );
        if (!options.leaving) {
          // The guard compares paths only, so leave the tab out of what it lets through.
          ownAddress.current = '/class';
          void navigate(back);
        }
      } else if (!server.id && !options.leaving) {
        ownAddress.current = announcementEditPath(result.id);
        void navigate(ownAddress.current, { replace: true });
      }
      return true;
    } catch (error) {
      const apiError = error instanceof ApiError ? error : null;
      const offline = apiError?.code === NETWORK_ERROR;
      const kept = await device.keep();
      setStatus({ kind: offline ? 'offline' : 'failed' });
      if (offline && kept) {
        setMessage({ kind: 'info', text: t('copy.offline') });
        // It comes back when this is opened again, so a lost connection needn't hold its writer here.
        if (options.leaving) toast.show(t('copy.leftKept'));
        return options.leaving === true;
      }
      setMessage(messageFor(apiError));
      return false;
    } finally {
      busy.current = false;
    }
  }

  function messageFor(error: ApiError | null): EditorMessage {
    if (error?.code === ErrorCode.LimitReached) {
      const limit = String(error.details.limit ?? '');
      if (limit === 'announce') {
        return {
          kind: 'warning',
          text: `${t('limit.announce', { max: DAILY_LIMITS.announce })} ${t('limit.resets')}`,
        };
      }
      if (limit === 'images' || limit === 'chars') {
        return {
          kind: 'warning',
          text: `${t(`limit.${limit}`, { max: ENTRY_LIMITS[limit] })} ${t('limit.kept')}`,
        };
      }
    }
    if (error?.code === ErrorCode.TooLarge || error?.code === ErrorCode.PayloadTooLarge) {
      return { kind: 'warning', text: `${tError(error.code)} ${t('limit.kept')}` };
    }
    return {
      kind: 'error',
      text: `${tError(error?.code ?? ErrorCode.Internal)} ${t('limit.kept')}`,
      requestId: error?.requestId ?? null,
    };
  }

  useEffect(() => {
    const onUnload = (event: BeforeUnloadEvent) => {
      if (dirty) event.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      currentLocation.pathname !== nextLocation.pathname &&
      nextLocation.pathname !== ownAddress.current,
  );

  const photo = usePhotoInsert(editor, setMessage);
  const tone = counterTone(chars);
  const blockedId = 'publish-blocked';

  return (
    <div className={styles.page}>
      <DetailHeader
        fallback={back}
        aside={<StatusText status={status} dirty={dirty} kept={device.kept} />}
      />
      <h1 className="visually-hidden">
        {t(server.id ? 'announcementEditor.editTitle' : 'announcementEditor.newTitle')}
      </h1>
      <p className={styles.help}>{t('announcementEditor.for', { place: names.phrase(tab.id) })}</p>

      <TextField
        label={t('editor.title')}
        {...(server.published ? {} : { hint: t('announcementEditor.titleHint') })}
        className={styles.titleInput}
        maxLength={ENTRY_LIMITS.titleChars}
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      {!tab.everyone && (
        <CheckboxRow
          label={t('announcementEditor.homework')}
          hint={t(
            server.published
              ? 'announcementEditor.homeworkFixed'
              : 'announcementEditor.homeworkHint',
          )}
          checked={homework}
          disabled={server.published}
          onChange={(e) => {
            setHomework(e.target.checked);
            // Homework is pinned unless the writer says otherwise (D41).
            if (e.target.checked && !saved.homework) setPinned(true);
          }}
        />
      )}
      {homework && (
        <TextField
          type="date"
          label={t('announcementEditor.dueOn')}
          hint={t('announcementEditor.dueOnHint')}
          optional
          value={dueOn}
          onChange={(e) => setDueOn(e.target.value)}
        />
      )}
      <CheckboxRow
        label={t('announcementEditor.pin')}
        hint={t('announcementEditor.pinHint')}
        checked={pinned}
        onChange={(e) => setPinned(e.target.checked)}
      />

      {editor && view && (
        <Toolbar
          editor={editor}
          state={view}
          images={view.images}
          photoBusy={photo.busy}
          onPhoto={photo.choose}
        />
      )}
      {photo.input}

      <EditorContent editor={editor} className={`${contentStyles.content} ${styles.editor}`} />

      {tone !== 'hidden' && (
        <div className={`${styles.counter} ${tone === 'quiet' ? '' : styles.counterNear}`}>
          <span>
            {t('editor.counter', {
              n: chars.toLocaleString(),
              max: ENTRY_LIMITS.chars.toLocaleString(),
            })}
          </span>
          {tone === 'over' && (
            <span>{t('editor.tooLong', { max: ENTRY_LIMITS.chars.toLocaleString() })}</span>
          )}
        </div>
      )}

      <div aria-live="polite">
        {message && (
          <Notice kind={message.kind} requestId={message.requestId} live={false}>
            {message.text}
          </Notice>
        )}
      </div>

      <div className={`${styles.bar} ${styles.floating}`}>
        {buttons.showDraft && (
          <Button disabled={!buttons.draft} onClick={() => void persist('draft')}>
            {t('editor.save')}
          </Button>
        )}
        <Button
          variant="primary"
          disabled={!buttons.publish}
          onClick={() => void persist('published')}
          aria-describedby={buttons.publishBlockedBy ? blockedId : undefined}
        >
          {t(buttons.publishLabel === 'update' ? 'editor.publish' : 'announcementEditor.publish')}
        </Button>
        {buttons.publishBlockedBy && (
          <span id={blockedId} className="visually-hidden">
            {buttons.publishBlockedBy === 'noTitle'
              ? t('announcementEditor.titleHint')
              : t('editor.tooLong', { max: ENTRY_LIMITS.chars.toLocaleString() })}
          </span>
        )}
      </div>

      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={t('leave.title')}
        onCancel={() => blocker.reset?.()}
        actions={
          <>
            <Button variant="quiet" onClick={() => blocker.reset?.()}>
              {t('leave.stay')}
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                device.stop();
                void device.drop().then(() => blocker.proceed?.());
              }}
            >
              {t('leave.discard')}
            </Button>
            {/* Saving a published announcement shows the change to the class: not a quiet "save and leave". */}
            {!server.published && (
              <Button
                variant="primary"
                disabled={saving}
                onClick={() =>
                  void persist('draft', { leaving: true }).then((ok) =>
                    ok ? blocker.proceed?.() : blocker.reset?.(),
                  )
                }
              >
                {t('leave.save')}
              </Button>
            )}
          </>
        }
      >
        <p>{t(server.published ? 'announcementEditor.leaveBody' : 'leave.body')}</p>
      </ConfirmDialog>
      {device.dialog}
    </div>
  );
}

function StatusText({
  status,
  dirty,
  kept,
}: {
  status: SaveStatus;
  dirty: boolean;
  kept: boolean;
}) {
  const { t, lang } = useI18n();
  let text = '';
  if (status.kind === 'saving') text = t('status.saving');
  else if (dirty && kept) text = t('status.onDevice');
  else if (status.kind === 'offline') text = t('status.offline');
  else if (status.kind === 'failed') text = t('status.failed');
  else if (dirty) text = t('status.dirty');
  else if (status.kind === 'saved') text = t('status.saved', { time: formatTime(status.at, lang) });
  // Read out for a save or its failure, not each time writing is kept on the device.
  const quiet = dirty && status.kind !== 'saving';
  return (
    <span className={styles.status} role="status" aria-live={quiet ? 'off' : 'polite'}>
      {text}
    </span>
  );
}
