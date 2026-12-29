/**
 * The diary editor (FRONTEND.md §4.3, spec §5.2). Its first job is never to lose writing: a visible save
 * status, automatic saves a few seconds after each change (`useAutosave`), a copy on this device while the server
 * doesn't have it (`deviceCopy`, D60), a warning before leaving with unsaved changes, and limits that refuse a
 * submit without touching the text.
 *
 * A new entry exists only in the editor until its first save; that save creates it on the server and the
 * address changes from …/new… to the entry's own, without remounting the editor.
 *
 * It opens where the writing started: /diary/:id/edit, or /class/write/:id inside Class, so Back and the tab
 * stay there. Where it was written decides who reads it (D43): a Diary entry has the who-can-read choice; a new
 * entry started in a class or Everyone (`?class=`, D53) is for it, posted with its Post button. A homework response shows its prompt
 * above the editor (D48); in Class, Save and Publish take it back to the prompt's page, where it is listed.
 */
import { useEffect, useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import { Gapcursor, Placeholder, UndoRedo } from '@tiptap/extensions';
import type { Node as PmNode } from '@tiptap/pm/model';
import {
  DAILY_LIMITS,
  ENTRY_LIMITS,
  ErrorCode,
  inListOrder,
  isClassAdmin,
  samePractices,
  visibleCharCount,
  type Access,
  type EntryHomework,
  type Practice,
  type WriteOrigin,
} from '@diary/shared';
import { useAnnouncement } from '../../api/announcements.js';
import { ApiError, NETWORK_ERROR } from '../../api/client.js';
import { useClasses, useFreshSession, useSession } from '../../api/session.js';
import {
  diaryKeys,
  saveEntry,
  storeOwnDocument,
  useEntry,
  useClassesTakenToday,
  type EntryContent,
  type OwnerEntry,
} from '../../api/diary.js';
import { Button } from '../../components/Button.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { TextField } from '../../components/Field.js';
import { Icon } from '../../components/Icon.js';
import { Notice } from '../../components/Notice.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n, type MessageKey } from '../../i18n/index.js';
import { useAnyUnsaved, useReportUnsaved } from '../../lib/unsaved.js';
import { formatDateTime, formatTime } from '../../lib/dates.js';
import {
  copyKey,
  dropCopy,
  keepCopy,
  readCopy,
  whatToDoWith,
  type DeviceCopy,
} from '../../lib/deviceCopy.js';
import { readToolbarState, Toolbar, usePhotoInsert, type EditorMessage } from './editorParts.js';
import { HistorySheet } from './HistorySheet.js';
import { PracticePicker } from './Practices.js';
import { counterTone, editorButtons } from './rules.js';
import { useAutosave } from './useAutosave.js';
import { contentExtensions, countImages } from './schema.js';
import { EditorVoiceNotes } from './VoiceNotes.js';
import { classPath, classWritePath, homeworkPath, openedFromPrompt } from '../class/paths.js';
import { usePlaceNames, useTab } from '../class/places.js';
import { PromptPanel } from '../class/PromptPanel.js';
import { AudienceControl } from './AudienceControl.js';
import { ClassPostControl } from './ClassPostControl.js';
import contentStyles from './content.module.css';
import styles from './EditorScreen.module.css';

export function EditorScreen() {
  const { t } = useI18n();
  // Whether I have a leader to send to may have changed since the app was opened.
  useFreshSession();
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const query = useEntry(isNew ? null : id);
  // A new response to a homework prompt (D41) starts from its Respond button: /diary/new/edit?homework=…
  const [params] = useSearchParams();
  const homeworkId = isNew ? params.get('homework') : null;
  const prompt = useAnnouncement(homeworkId);
  // Opened inside Class (or by an old `?from=class` link): the writing belongs to Class.
  const inClass = useLocation().pathname.startsWith('/class') || params.get('from') === 'class';
  const tab = useTab(params.get('class'));
  // Back to the tab it belongs to: an existing entry's own, or the one it was started in.
  const place =
    (isNew
      ? prompt.data?.classId
      : query.data?.view === 'owner'
        ? query.data.classId
        : undefined) ?? tab.id;
  const home = inClass ? classPath(place) : '/diary';

  if (homeworkId && prompt.isPending) return <LoadingState />;
  if (homeworkId && (prompt.isError || prompt.data?.kind !== 'homework')) {
    return (
      <>
        <DetailHeader fallback={home} />
        <EmptyState title={t('homework.notFound')} />
      </>
    );
  }
  if (!isNew && query.isPending) return <LoadingState />;
  if (!isNew && (query.isError || query.data?.view !== 'owner')) {
    const notFound =
      query.data !== undefined ||
      (query.error instanceof ApiError && query.error.code === ErrorCode.NotFound);
    return (
      <>
        <DetailHeader fallback={home} />
        {notFound ? (
          <EmptyState title={t('entry.notFound')} />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </>
    );
  }
  const initial = isNew ? null : (query.data as OwnerEntry);
  const homework =
    initial?.homework ?? (prompt.data ? { id: prompt.data.id, title: prompt.data.title } : null);
  // In Class, a homework response goes back to its prompt; anything else to where it was opened.
  const back = inClass && homework ? homeworkPath(homework.id) : home;
  // A new entry started in Class is a Class entry (D43); an existing one keeps where it was written.
  const classEntry = initial ? initial.origin === 'class' : inClass && !homework;
  // Same element in both cases, so the first save of a new entry (which changes the address) keeps it mounted.
  return (
    <EntryEditor
      initial={initial}
      homework={homework}
      origin={classEntry ? 'class' : 'diary'}
      classId={place}
      back={back}
      doneTo={inClass && homework ? homeworkPath(homework.id) : null}
      addressOf={(entryId) => (inClass ? classWritePath(entryId) : `/diary/${entryId}/edit`)}
    />
  );
}

/** What the editor knows about the entry on the server, updated after every write. */
interface ServerState {
  id: string | null;
  /** When it was first posted or, until then, started (ISO). */
  datedAt: string;
  access: Access;
  submittedOnce: boolean;
  pendingDraft: boolean;
}

type SaveStatus =
  | { kind: 'idle'; at: string | null; submitted: boolean }
  | { kind: 'saving' }
  | { kind: 'saved'; at: string; submitted: boolean; auto: boolean }
  /** `kept`: this device has a copy. */
  | { kind: 'offline'; kept: boolean }
  | { kind: 'failed' };

type Message = EditorMessage;

function serverStateOf(entry: OwnerEntry | null): ServerState {
  return {
    id: entry?.id ?? null,
    datedAt: entry?.postedAt ?? entry?.createdAt ?? new Date().toISOString(),
    access: entry?.access ?? 'private',
    submittedOnce: entry ? entry.submitted !== null : false,
    pendingDraft: entry ? entry.draft !== null : false,
  };
}

/** When the saved version was saved: what this device's copy is written on top of. */
const baseOf = (entry: Pick<OwnerEntry, 'draft' | 'submitted'> | null) =>
  entry?.draft?.savedAt ?? entry?.submitted?.at ?? null;

function EntryEditor({
  initial,
  homework,
  origin,
  classId,
  back: backAtStart,
  doneTo,
  addressOf,
}: {
  initial: OwnerEntry | null;
  /** The homework prompt this entry answers (D41), fixed when it's created. */
  homework: EntryHomework;
  /** Written in the Diary or in Class (D43); a homework response passes `diary` and is its own kind. */
  origin: WriteOrigin;
  /** The class it's written for, or its prompt's (D53); means nothing for a Diary entry. */
  classId: string;
  /** Where Back goes when there's no page to return to. */
  back: string;
  /** Where Save and Publish lead once done (a homework response in Class: its prompt); null to stay. */
  doneTo: string | null;
  /** The editor's address for a saved entry: in Class or in the Diary, wherever it was opened. */
  addressOf: (id: string) => string;
}) {
  const { t, tError, lang } = useI18n();
  // The first save drops `?from=class` from the address; Back still goes where the writing started.
  const [back] = useState(backAtStart);
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();

  const start = initial?.draft ??
    initial?.submitted ?? {
      title: homework?.title ?? '',
      body: '',
      practices: [],
    };
  const [server, setServer] = useState<ServerState>(() => serverStateOf(initial));
  const [title, setTitle] = useState(start.title);
  // Only Diary entries have practices (D59); a response whose prompt was deleted is still a response.
  const takesPractices = origin === 'diary' && !homework && initial?.origin !== 'homework';
  const [practices, setPractices] = useState<readonly Practice[]>(start.practices);
  const [savedPractices, setSavedPractices] = useState<readonly Practice[]>(start.practices);
  const [status, setStatus] = useState<SaveStatus>(() => ({
    kind: 'idle',
    at: initial?.draft?.savedAt ?? initial?.submitted?.at ?? null,
    submitted: initial ? !initial.draft && initial.submitted !== null : false,
  }));
  const [message, setMessage] = useState<Message | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);

  // What was last saved, to tell whether there are unsaved changes. Comparing documents (not HTML) is cheap
  // even with photos, and undoing back to the saved text counts as unchanged.
  const savedDoc = useRef<PmNode | null>(null);
  const [savedTitle, setSavedTitle] = useState(start.title);
  /** The save under way, if any. Another one waits for it, except an automatic one, which tries again later. */
  const inFlight = useRef<Promise<unknown> | null>(null);
  /** The entry's ID and saved version as of the last answer, for a save that starts before the next render. */
  const saved = useRef({ id: initial?.id ?? null, base: baseOf(initial) });
  /** The last save failed, so its message goes once one works. */
  const failed = useRef(false);
  /** Sent on to an entry that already existed: nothing more is saved from here. */
  const replaced = useRef(false);
  /** The address the first save moves to, which the leave guard must let through. */
  const ownAddress = useRef<string | null>(null);
  /** Where a finished Save or Publish is going (`doneTo`), which the leave guard must let through too. */
  const leavingTo = useRef<string | null>(null);

  const editor = useEditor({
    extensions: [
      ...contentExtensions(),
      UndoRedo,
      // A cursor beside a photo with no text next to it (above the first, below the last), to write there.
      Gapcursor,
      Placeholder.configure({ placeholder: t('editor.placeholder') }),
    ],
    content: start.body,
    injectCSS: false,
    editorProps: {
      attributes: {
        'aria-label': t('editor.body'),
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

  // 誰可以閱讀 changes go straight to the server (AudienceControl) and land in the cached entry.
  const live = useEntry(server.id).data;
  const access = live?.view === 'owner' ? live.access : server.access;
  // Going back to 只有我 happens there too, so the cached entry also says whether leaders have it.
  const submittedOnce = live?.view === 'owner' ? live.submitted !== null : server.submittedOnce;
  const hasComments = live?.view === 'owner' && live.comments.length > 0;
  // Where it can be shared: a homework response with its prompt's class, a Diary entry with any of mine (D53).
  const classes = useClasses();
  const names = usePlaceNames();
  const places = homework ? [classId] : classes.filter((c) => !c.archived).map((c) => c.id);
  const sharedWith = live?.view === 'owner' ? live.classId : homework ? classId : null;
  // Those with another entry of mine for this entry's day (D43); before the first save, for today.
  const takenToday = useClassesTakenToday(places, !homework && origin === 'diary' && !server.id);
  const taken = homework ? [] : live?.view === 'owner' ? live.classesTaken : takenToday;
  // A new entry can't have been unshared; otherwise the server's answer decides (a refusal explains itself).
  const unsharedByLeader = live?.view === 'owner' && live.unsharedByLeader;
  // Voice notes (D35) are saved as they're kept, so the cached entry is their truth; pending ones need 更新.
  const notes = live?.view === 'owner' ? live.audio : (initial?.audio ?? []);
  const pendingAudio = notes.some((n) => n.pending !== null);
  const { data: session } = useSession();
  const canRecord = session?.status === 'ready' && isClassAdmin(session.me.highestRole);
  // A TA's own entries go to the leaders, like a student's (D41); only a leader's go to "the other leaders".
  const isLeader = session?.status === 'ready' && session.me.highestRole === 'COURSE_LEADER';

  const dirty =
    (view?.bodyChanged ?? false) ||
    title !== savedTitle ||
    !samePractices(practices, savedPractices);
  useReportUnsaved(dirty);
  // A recording not yet kept or discarded (the recorder reports it) also holds the user here.
  const anyUnsaved = useAnyUnsaved();
  const chars = view?.chars ?? 0;
  const saving = status.kind === 'saving';
  const buttons = editorButtons({
    dirty,
    autosaved: status.kind === 'saved' && status.auto,
    busy: saving,
    submittedOnce,
    pendingDraft: server.pendingDraft || pendingAudio,
    chars,
  });

  const latest = useRef({ dirty, title, practices });
  useEffect(() => {
    latest.current = { dirty, title, practices };
  });

  const userId = session?.status === 'ready' ? session.me.id : '';
  const newKey = copyKey(
    userId,
    homework
      ? `new:homework:${homework.id}`
      : origin === 'class'
        ? `new:class:${classId}`
        : 'new:diary',
  );
  const keyNow = () => (saved.current.id ? copyKey(userId, saved.current.id) : newKey);

  /** Writes what the editor holds to this device; false if it couldn't. */
  function keepOnDevice(at: { key: string; base: string | null }): Promise<boolean> {
    if (!editor || !userId) return Promise.resolve(false);
    return keepCopy({
      ...at,
      userId,
      title: latest.current.title,
      body: editor.getHTML(),
      practices: latest.current.practices,
    });
  }

  /**
   * Saves a draft or submits, after any save under way; on success the editor's contents become the saved
   * baseline. Returns the entry's ID, or null if nothing was saved.
   */
  async function persist(
    kind: 'draft' | 'submit',
    options: { leaving?: boolean; quiet?: boolean; auto?: boolean } = {},
  ): Promise<string | null> {
    if (inFlight.current) setStatus({ kind: 'saving' });
    while (inFlight.current) await inFlight.current;
    if (replaced.current) return null;
    const run = write(kind, options);
    inFlight.current = run;
    try {
      return await run;
    } finally {
      inFlight.current = null;
    }
  }

  async function write(
    kind: 'draft' | 'submit',
    options: { leaving?: boolean; quiet?: boolean; auto?: boolean },
  ): Promise<string | null> {
    if (!editor) return null;
    const auto = options.auto ?? false;
    const doc = editor.state.doc;
    const sentTitle = title;
    const sentPractices = practices;
    // A homework response has no title of its own: it carries its prompt's, kept current on every save, so
    // lists elsewhere (All my writing, review) still say what it answers.
    const content: EntryContent = {
      title: (homework ? homework.title : sentTitle).trim(),
      body: editor.getHTML(),
      ...(takesPractices ? { practices: sentPractices } : {}),
    };
    // An automatic save is quiet: the buttons stay usable and other notices stay up.
    if (!auto) {
      setStatus({ kind: 'saving' });
      setMessage(null);
    }
    try {
      let id = saved.current.id;
      let answer = null;
      if (!id) {
        // The first save creates the entry, with this content as its draft.
        answer = await saveEntry.create(
          content,
          homework?.id,
          origin,
          origin === 'class' ? classId : undefined,
        );
        id = answer.id;
        saved.current = { id, base: baseOf(answer) };
        void dropCopy(newKey);
        storeOwnDocument(queryClient, answer);
        if (!options.leaving) {
          ownAddress.current = addressOf(id);
          // Keeps the router state: whether it was opened from its prompt's page (`doneTo`).
          void navigate(ownAddress.current, { replace: true, state: location.state });
        }
      }
      if (kind === 'submit' || !answer) {
        answer = await (kind === 'submit' ? saveEntry.submit : saveEntry.draft)(id, content);
        storeOwnDocument(queryClient, answer);
      }
      saved.current = { id: answer.id, base: baseOf(answer) };
      savedDoc.current = doc;
      setSavedTitle(sentTitle);
      setSavedPractices(sentPractices);
      setServer({
        id: answer.id,
        datedAt: answer.postedAt ?? answer.createdAt,
        access: answer.access,
        submittedOnce: answer.submitted !== null,
        pendingDraft: answer.draft !== null,
      });
      setStatus({
        kind: 'saved',
        at: kind === 'submit' ? (answer.submitted?.at ?? answer.updatedAt) : answer.updatedAt,
        submitted: kind === 'submit',
        auto,
      });
      if (failed.current) setMessage(null);
      failed.current = false;
      // Written on meanwhile: this device keeps that, now on top of what was just saved.
      const written =
        !editor.state.doc.eq(doc) ||
        latest.current.title !== sentTitle ||
        !samePractices(latest.current.practices, sentPractices);
      if (written) void keepOnDevice({ key: keyNow(), base: saved.current.base });
      else void dropCopy(keyNow());
      if (kind === 'submit' && !options.quiet) {
        toast.show(t(submitNotice(submittedOnce, answer.access), { place: names.phrase(classId) }));
      }
      return answer.id;
    } catch (error) {
      const apiError = error instanceof ApiError ? error : null;
      // Already answered, or today's entry already written (on another device, say): open that one instead
      // (D41, D43). Only a first save creates, so only it meets these.
      const opensExisting =
        apiError?.code === ErrorCode.HomeworkAnswered ||
        (!saved.current.id &&
          (apiError?.code === ErrorCode.DayHasEntry ||
            apiError?.code === ErrorCode.DayHasSharedEntry));
      const existing = opensExisting && apiError?.details.documentId;
      if (apiError && existing) {
        toast.show(tError(apiError.code));
        // What was written here goes along: the entry's own editor offers it beside what is saved there. Its cached
        // copy goes, so that editor starts afresh from the server's.
        replaced.current = true;
        await keepOnDevice({ key: copyKey(userId, String(existing)), base: null });
        void dropCopy(newKey);
        queryClient.removeQueries({ queryKey: diaryKeys.entry(String(existing)) });
        ownAddress.current = addressOf(String(existing));
        void navigate(ownAddress.current, { replace: true });
        return null;
      }
      failed.current = true;
      const kept = await keepOnDevice({ key: keyNow(), base: saved.current.base });
      const offline = apiError?.code === NETWORK_ERROR;
      setStatus(offline ? { kind: 'offline', kept } : { kind: 'failed' });
      setMessage(
        offline && kept && kind === 'draft'
          ? { kind: 'info', text: t('copy.offline') }
          : messageFor(apiError),
      );
      return null;
    }
  }

  /**
   * Who can read the entry now: a leader's entry reaches the other leaders, anyone's shared entry the class
   * too. A first 提交 is never shared yet.
   */
  function submitNotice(wasSubmitted: boolean, access: Access): MessageKey {
    if (origin === 'class' && !homework && !wasSubmitted) return 'post.done';
    if (access !== 'private' && wasSubmitted) return 'editor.updatedShared';
    // A homework response reaches leaders and TAs (D41); a leader's own entry the other leaders.
    if (homework) return wasSubmitted ? 'editor.updatedHomework' : 'editor.submittedHomework';
    if (!wasSubmitted) return isLeader ? 'editor.submittedLeader' : 'editor.submitted';
    return isLeader ? 'editor.updatedLeader' : 'editor.updated';
  }

  /**
   * Save or Publish from the bar. A homework response in Class then goes back to its prompt, where it's listed
   * first: Back when it was opened from there, otherwise in place of the editor.
   */
  async function saveFromBar(kind: 'draft' | 'submit') {
    const savedId = await persist(kind);
    if (!savedId || !doneTo) return;
    // Publishing has said who reads it; a save says so here, as the editor is gone.
    if (kind === 'draft') {
      toast.show(t(submittedOnce ? 'homework.savedForLater' : 'homework.savedMe'));
    }
    leavingTo.current = doneTo;
    if (openedFromPrompt(location.state)) void navigate(-1);
    else void navigate(doneTo, { replace: true });
  }

  function messageFor(error: ApiError | null): Message {
    if (error?.code === ErrorCode.LimitReached) {
      const limit = String(error.details.limit ?? '');
      if (limit === 'submit' || limit === 'update') {
        return {
          kind: 'warning',
          text: `${t(`limit.${limit}`, { max: DAILY_LIMITS[limit] })} ${t('limit.resets')}`,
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

  useAutosave(editor, {
    dirty,
    title,
    practices,
    heavy: (view?.images ?? 0) > 0,
    offline: status.kind === 'offline' ? status : null,
    save: async () => {
      if (inFlight.current) return false;
      await persist('draft', { auto: true });
      return true;
    },
    keep: () => {
      if (dirty) void keepOnDevice({ key: keyNow(), base: saved.current.base });
      else void dropCopy(keyNow());
    },
  });

  /** Puts writing kept on this device into the editor, where it is saved like any other change. */
  function putBack(copy: Pick<DeviceCopy, 'title' | 'body' | 'practices'>) {
    if (!homework) setTitle(copy.title);
    if (takesPractices) setPractices(copy.practices);
    editor?.commands.setContent(copy.body, { emitUpdate: true });
  }

  // Writing this device kept because the server never got it (D60), looked for once, as the editor opens.
  const [unsettled, setUnsettled] = useState<DeviceCopy | null>(null);
  const timeOf = (copy: DeviceCopy) => formatDateTime(new Date(copy.at).toISOString(), lang);
  const onOpen = useRef<(copy: DeviceCopy) => void>(() => undefined);
  const found = (copy: DeviceCopy) => {
    const what = whatToDoWith(copy, { ...start, base: saved.current.base });
    if (what === 'drop') return void dropCopy(copy.key);
    if (what === 'ask' || latest.current.dirty) return setUnsettled(copy);
    putBack(copy);
    setMessage({ kind: 'info', text: t('copy.restored', { time: timeOf(copy) }) });
  };
  useEffect(() => {
    onOpen.current = found;
  });
  const openedAs = useRef(initial ? copyKey(userId, initial.id) : newKey);
  useEffect(() => {
    if (!editor) return;
    let gone = false;
    void readCopy(openedAs.current).then((copy) => {
      if (copy && !gone) onOpen.current(copy);
    });
    return () => {
      gone = true;
    };
  }, [editor]);

  function settle(choice: 'both' | 'device' | 'saved') {
    const copy = unsettled;
    if (!copy || !editor) return;
    setUnsettled(null);
    if (choice === 'saved') return void dropCopy(copy.key);
    if (choice === 'device') return putBack(copy);
    putBack({
      title: title.trim() ? title : copy.title,
      body: editor.getHTML() + copy.body,
      practices: inListOrder([...new Set([...practices, ...copy.practices])]),
    });
  }

  // Leaving with unsaved changes asks first. The address change after a new entry's first save is not leaving.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (dirty || anyUnsaved) &&
      currentLocation.pathname !== nextLocation.pathname &&
      nextLocation.pathname !== ownAddress.current &&
      nextLocation.pathname !== leavingTo.current,
  );

  const photo = usePhotoInsert(editor, setMessage);
  const tone = counterTone(chars);

  return (
    <div className={styles.page}>
      <DetailHeader fallback={back} aside={<StatusText status={status} dirty={dirty} />} />
      <h1 className="visually-hidden">
        {server.id ? t('editor.editTitle') : t('editor.newTitle')}
      </h1>

      {homework && <PromptPanel id={homework.id} writing={dirty} />}
      {!homework && (
        <TextField
          label={t('editor.title')}
          className={styles.titleInput}
          maxLength={ENTRY_LIMITS.titleChars}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      )}
      <div className={styles.date}>
        <span className={styles.dateLabel}>{t('editor.date')}</span>
        <span>{formatDateTime(server.datedAt, lang)}</span>
        <span className={styles.help}>{t('editor.dateHelp')}</span>
      </div>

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
          <span>
            {tone === 'over'
              ? t('editor.tooLong', { max: ENTRY_LIMITS.chars.toLocaleString() })
              : t('editor.lengthCare')}
          </span>
        </div>
      )}

      <EditorVoiceNotes
        documentId={server.id}
        notes={notes}
        canRecord={canRecord}
        ensureEntry={() => (server.id ? Promise.resolve(server.id) : persist('draft'))}
      />

      {takesPractices && <PracticePicker chosen={practices} onChange={setPractices} />}

      {origin === 'class' && !homework ? (
        <ClassPostControl
          documentId={server.id}
          place={names.phrase(classId)}
          sent={submittedOnce}
          unsharedByLeader={unsharedByLeader}
          hasComments={hasComments}
          canSend={buttons.canSend}
          send={() => persist('submit')}
        />
      ) : (
        <AudienceControl
          documentId={server.id}
          sent={submittedOnce}
          access={access}
          unsharedByLeader={unsharedByLeader}
          hasComments={hasComments}
          classId={sharedWith}
          places={places}
          taken={taken}
          canSend={buttons.canSend}
          send={({ quiet }) => persist('submit', { quiet })}
          homework={homework !== null}
          practices={takesPractices ? { chosen: practices, onChange: setPractices } : null}
        />
      )}

      <div aria-live="polite">
        {message && (
          <Notice kind={message.kind} requestId={message.requestId} live={false}>
            {message.text}
          </Notice>
        )}
      </div>

      <div className={styles.bar}>
        <Button
          variant={buttons.publish === null ? 'primary' : 'secondary'}
          disabled={!buttons.save}
          onClick={() => void saveFromBar('draft')}
        >
          {t(buttons.saveLabel === 'save' ? 'editor.save' : 'editor.saveForLater')}
        </Button>
        {buttons.publish !== null && (
          <Button
            variant="primary"
            disabled={!buttons.publish}
            onClick={() => void saveFromBar('submit')}
            aria-describedby={buttons.publishBlockedBy === 'tooLong' ? 'too-long' : undefined}
          >
            {t('editor.publish')}
          </Button>
        )}
        <Button
          variant="quiet"
          disabled={!server.id || !submittedOnce}
          onClick={() => setHistoryOpen(true)}
        >
          <Icon name="history" />
          {t('editor.history')}
        </Button>
        {buttons.publishBlockedBy === 'tooLong' && (
          <span id="too-long" className="visually-hidden">
            {t('editor.tooLong', { max: ENTRY_LIMITS.chars.toLocaleString() })}
          </span>
        )}
      </div>

      {server.id && (
        <HistorySheet
          documentId={server.id}
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
        />
      )}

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
                // Discarded means from this device too.
                void dropCopy(keyNow());
                blocker.proceed?.();
              }}
            >
              {t('leave.discard')}
            </Button>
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
          </>
        }
      >
        <p>{t('leave.body')}</p>
      </ConfirmDialog>

      {/* Escape doesn't close it: the two versions stay apart until one of these is chosen. */}
      <ConfirmDialog
        open={unsettled !== null}
        title={t('copy.title')}
        onCancel={() => undefined}
        actions={
          <>
            <Button variant="quiet" onClick={() => settle('saved')}>
              {t('copy.saved')}
            </Button>
            <Button onClick={() => settle('device')}>{t('copy.device')}</Button>
            <Button variant="primary" onClick={() => settle('both')}>
              {t('copy.both')}
            </Button>
          </>
        }
      >
        {unsettled && (
          <>
            <p>{t('copy.body', { time: timeOf(unsettled) })}</p>
            <blockquote className={styles.excerpt}>{excerptOf(unsettled)}</blockquote>
          </>
        )}
      </ConfirmDialog>
    </div>
  );
}

/** The start of a copy's text, so the writer can tell which one it is. */
function excerptOf(copy: DeviceCopy): string {
  const text = new DOMParser().parseFromString(
    copy.body.replace(/<\/(p|h[1-6]|li)>/g, ' '),
    'text/html',
  ).body.textContent;
  const words = [copy.title, text].join(' ').trim();
  return words.length > 160 ? `${words.slice(0, 160)}…` : words;
}

function StatusText({ status, dirty }: { status: SaveStatus; dirty: boolean }) {
  const { t, lang } = useI18n();
  let text = '';
  if (status.kind === 'saving') text = t('status.saving');
  else if (status.kind === 'offline') text = t(status.kept ? 'status.onDevice' : 'status.offline');
  else if (status.kind === 'failed') text = t('status.failed');
  else if (dirty) text = t('status.dirty');
  else if (status.at) {
    text = t(status.submitted ? 'status.submitted' : 'status.saved', {
      time: formatTime(status.at, lang),
    });
  }
  // Read out for a save the writer asked for or one that failed, not each automatic one.
  const quiet = dirty
    ? status.kind === 'idle' || status.kind === 'saved'
    : status.kind === 'saved' && status.auto;
  return (
    <span className={styles.status} role="status" aria-live={quiet ? 'off' : 'polite'}>
      {text}
    </span>
  );
}
