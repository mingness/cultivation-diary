/**
 * The diary editor (FRONTEND.md §4.3, spec §5.2). Its first job is never to lose writing: a visible save
 * status, an autosave to this device (`useDeviceCopy`, D60;
 * only the buttons send anything to the server, and a save without a connection waits on the device for one), a warning before leaving with unsaved changes, and limits that refuse a
 * submit without touching the text.
 *
 * A new entry saved without a connection takes the day it was written (D62), and waits on the device under that day:
 * + Write on a later day starts another, and `?day=` opens a waiting one.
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
  type WrittenOffline,
  dayOf,
  deviceTimeZone,
} from '@diary/shared';
import { useAnnouncement } from '../../api/announcements.js';
import { existingEntry } from '../../api/uploadQueue.js';
import { ApiError, NETWORK_ERROR, failedToLoad } from '../../api/client.js';
import { useClasses, useFreshSession, useMe, useSession } from '../../api/session.js';
import {
  diaryKeys,
  saveEntry,
  storeOwnDocument,
  useEntry,
  useEntryToEdit,
  useClassesTakenToday,
  type EntryContent,
  type OwnerEntry,
} from '../../api/diary.js';
import { Button } from '../../components/Button.js';
import { useDeviceCopy } from '../../components/useDeviceCopy.js';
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
  dayName,
  dropCopy,
  holdCopy,
  keepCopy,
  readCopy,
  writtenDay,
  type QueuedSave,
} from '../../lib/deviceCopy.js';
import { readToolbarState, Toolbar, usePhotoInsert, type EditorMessage } from './editorParts.js';
import { HistorySheet } from './HistorySheet.js';
import { PracticePicker } from './Practices.js';
import { counterTone, editorButtons } from './rules.js';
import { contentExtensions, countImages } from './schema.js';
import { EditorVoiceNotes } from './VoiceNotes.js';
import { classPath, classWritePath, homeworkPath, openedFromPrompt } from '../class/paths.js';
import { usePlaceNames, useTab } from '../class/places.js';
import { PromptPanel } from '../class/PromptPanel.js';
import { AudienceControl } from './AudienceControl.js';
import { ClassPostControl } from './ClassPostControl.js';
import contentStyles from './content.module.css';
import styles from './EditorScreen.module.css';

/** Whether a new entry of this name already waits on the device: the one for `day`, or else today's. */
function useWaitingNew(name: string | null, day: string | null) {
  const userId = useMe().id;
  const asked = name && `${name} ${day ?? ''}`;
  const [found, setFound] = useState<{ asked: string; written: WrittenOffline | null } | null>(
    null,
  );
  useEffect(() => {
    if (!name || !asked) return;
    let gone = false;
    // A homework response has no day of its own (D41).
    const waits = name.startsWith('new:homework:')
      ? name
      : dayName(name, day ?? dayOf(new Date(), deviceTimeZone()));
    void readCopy(copyKey(userId, waits)).then((copy) => {
      if (!gone) setFound({ asked, written: (copy?.queued ?? copy?.needsWriter)?.written ?? null });
    });
    return () => {
      gone = true;
    };
  }, [userId, name, asked, day]);
  const settled = found !== null && found.asked === asked;
  return { pending: asked !== null && !settled, written: settled ? found.written : null };
}

export function EditorScreen() {
  const { t } = useI18n();
  // Whether I have a leader to send to may have changed since the app was opened.
  useFreshSession();
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const query = useEntryToEdit(isNew ? null : id);
  const [round, setRound] = useState(0);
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

  const newName = !isNew
    ? null
    : homeworkId
      ? `new:homework:${homeworkId}`
      : inClass
        ? `new:class:${place}`
        : 'new:diary';
  const waiting = useWaitingNew(newName, params.get('day'));

  if (homeworkId && prompt.isPending) return <LoadingState />;
  if (homeworkId && (prompt.isError || prompt.data?.kind !== 'homework')) {
    return (
      <>
        <DetailHeader fallback={home} />
        <EmptyState title={t('homework.notFound')} />
      </>
    );
  }
  if (waiting.pending || (!isNew && query.waiting)) return <LoadingState />;
  if (!isNew && (failedToLoad(query) || query.data?.view !== 'owner')) {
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
  // `round` starts the editor afresh when the entry turned out to have changed elsewhere.
  // Same element in both cases, so the first save of a new entry (which changes the address) keeps it mounted.
  return (
    <EntryEditor
      key={round}
      onChangedElsewhere={() => setRound((n) => n + 1)}
      initial={initial}
      homework={homework}
      newName={newName}
      waitingSince={waiting.written}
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
  | { kind: 'saved'; at: string; submitted: boolean }
  | { kind: 'offline' }
  /** Saved on this device; goes up when there is a connection. */
  | { kind: 'queued' }
  | { kind: 'failed' };

type Message = EditorMessage;

function serverStateOf(entry: OwnerEntry | null, written: WrittenOffline | null): ServerState {
  return {
    id: entry?.id ?? null,
    datedAt: entry?.postedAt ?? entry?.createdAt ?? written?.at ?? new Date().toISOString(),
    access: entry?.access ?? 'private',
    submittedOnce: entry ? entry.submitted !== null : false,
    pendingDraft: entry ? entry.draft !== null : false,
  };
}

/** When the saved version was saved: what this device's copy is written on top of. */
const baseOf = (entry: Pick<OwnerEntry, 'draft' | 'submitted'> | null) =>
  entry?.draft?.savedAt ?? entry?.submitted?.at ?? null;

/** For a waiting save, in case the device doesn't notice its connection is back. */
const RETRY_MS = 30_000;

type SavedContent = Required<EntryContent>;

/** What was sent, when the answer doesn't repeat it. */
const sentContent = (sent: EntryContent): SavedContent => ({
  ...sent,
  practices: sent.practices ?? [],
});

function EntryEditor({
  initial,
  homework,
  newName: newNameAtStart,
  waitingSince,
  origin,
  classId,
  back: backAtStart,
  doneTo,
  addressOf,
  onChangedElsewhere,
}: {
  initial: OwnerEntry | null;
  /** The homework prompt this entry answers (D41), fixed when it's created. */
  homework: EntryHomework;
  /** What a new entry is kept under on this device; null for one the server has. */
  newName: string | null;
  /** When this new entry was saved here without a connection, if it waits to upload. */
  waitingSince: WrittenOffline | null;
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
  /** The entry was saved from elsewhere since; its cached copy is up to date, and this one's writing is on the device. */
  onChangedElsewhere: () => void;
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
  const [server, setServer] = useState<ServerState>(() => serverStateOf(initial, waitingSince));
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
  const busy = useRef(false);
  /** The entry's ID and saved version as of the last answer, for what runs before the next render. */
  const saved = useRef({
    id: initial?.id ?? null,
    base: baseOf(initial),
    content: start as SavedContent,
  });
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

  /** What Save put on this device for want of a connection; null when nothing waits. */
  const waitsNow = useRef(false);
  const [queued, setQueued] = useState<{
    doc: PmNode;
    title: string;
    practices: readonly Practice[];
    body: string;
  } | null>(null);
  const dirty =
    (view?.bodyChanged ?? false) ||
    title !== savedTitle ||
    !samePractices(practices, savedPractices);
  // Once a save waits, only what was written after it still needs saving.
  const unsaved = queued
    ? !editor?.state.doc.eq(queued.doc) ||
      title !== queued.title ||
      !samePractices(practices, queued.practices)
    : dirty;
  useReportUnsaved(unsaved);
  // A recording not yet kept or discarded (the recorder reports it) also holds the user here.
  const anyUnsaved = useAnyUnsaved();
  const chars = view?.chars ?? 0;
  const saving = status.kind === 'saving';
  const buttons = editorButtons({
    dirty: unsaved,
    busy: saving,
    submittedOnce,
    pendingDraft: server.pendingDraft || pendingAudio || queued !== null,
    chars,
  });

  const userId = session?.status === 'ready' ? session.me.id : '';
  // Kept from the start, as the first save on the server turns this into an existing entry.
  const [undatedName] = useState(newNameAtStart ?? 'new:diary');
  /** Set by the first Save without a connection: from then on the entry has its day. */
  const written = useRef(waitingSince);
  const nameWith = (when: WrittenOffline | null) =>
    when && !undatedName.startsWith('new:homework:')
      ? dayName(undatedName, writtenDay(when))
      : undatedName;
  const newName = () => nameWith(written.current);
  const queuedSave = (): QueuedSave => ({
    id: saved.current.id,
    origin,
    ...(origin === 'class' ? { classId } : {}),
    ...(homework ? { homeworkId: homework.id } : {}),
    takesPractices,
    ...(!saved.current.id && written.current ? { written: written.current } : {}),
    inClass: location.pathname.startsWith('/class'),
  });
  // Counts up when a waiting save was found on opening, to try it again once it is in the editor.
  const [resume, setResume] = useState(0);
  const device = useDeviceCopy({
    editor,
    name: () => saved.current.id ?? newName(),
    base: () => saved.current.base,
    dirty,
    fields: { title, practices },
    opened: start,
    putBack: (writing) => {
      if (!homework) setTitle(writing.title);
      if (takesPractices) setPractices(inListOrder(writing.practices));
      editor?.commands.setContent(writing.body, { emitUpdate: true });
    },
    onRestored: (copy, time) => {
      if (copy.queued) setResume((n) => n + 1);
      else setMessage({ kind: 'info', text: t('copy.restored', { time }) });
    },
    // Still queued with what was written since: its writer has asked for this entry to be saved.
    queued: () => (queued || (written.current && !saved.current.id) ? queuedSave() : undefined),
  });
  const [heldName, setHeldName] = useState(() => nameWith(waitingSince));
  useEffect(
    () => (userId ? holdCopy(copyKey(userId, server.id ?? heldName)) : undefined),
    [userId, server.id, heldName],
  );

  // Taking the entry back changes when it was saved, not what: carry on from there (the cached entry has it).
  useEffect(() => {
    if (live?.view !== 'owner') return;
    const now = live.draft ?? live.submitted;
    const { content } = saved.current;
    if (
      now?.body === content.body &&
      now.title === content.title &&
      samePractices(now.practices, content.practices)
    ) {
      saved.current.base = baseOf(live);
    }
  }, [live]);

  /**
   * Saves a draft or submits; on success the editor's contents become the saved baseline. Returns the
   * entry's ID, or null if nothing was saved.
   */
  async function persist(
    kind: 'draft' | 'submit',
    options: { leaving?: boolean; quiet?: boolean; again?: boolean } = {},
  ): Promise<string | null> {
    if (!editor || busy.current) return null;
    busy.current = true;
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
    setStatus({ kind: 'saving' });
    // A waiting save tried again keeps its notice until it works.
    if (!options.again) setMessage(null);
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
          written.current ?? undefined,
        );
        id = answer.id;
        saved.current = { id, base: baseOf(answer), content: answer.draft ?? sentContent(content) };
        void device.drop(newName());
        storeOwnDocument(queryClient, answer);
        if (!options.leaving) {
          ownAddress.current = addressOf(id);
          // Keeps the router state: whether it was opened from its prompt's page (`doneTo`).
          void navigate(ownAddress.current, { replace: true, state: location.state });
        }
      }
      if (kind === 'submit' || !answer) {
        answer = await (kind === 'submit' ? saveEntry.submit : saveEntry.draft)(id, {
          ...content,
          base: saved.current.base,
        });
        storeOwnDocument(queryClient, answer);
      }
      saved.current = {
        id: answer.id,
        base: baseOf(answer),
        content: answer.draft ?? answer.submitted ?? sentContent(content),
      };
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
      });
      setQueued(null);
      waitsNow.current = false;
      if (options.again) setMessage(null);
      if (kind === 'submit' && !options.quiet) {
        toast.show(t(submitNotice(submittedOnce, answer.access), { place: names.phrase(classId) }));
      }
      return answer.id;
    } catch (error) {
      const apiError = error instanceof ApiError ? error : null;
      // Already answered, or today's entry already written (on another device, say): open that one instead
      // (D41, D43). Only a first save creates, so only it meets these.
      const existing =
        saved.current.id && apiError?.code !== ErrorCode.HomeworkAnswered
          ? null
          : existingEntry(apiError);
      if (apiError && existing) {
        toast.show(tError(apiError.code));
        // What was written here goes along: the entry's own editor offers it beside what is saved there. Its cached
        // copy goes, so that editor starts afresh from the server's.
        device.stop();
        await device.keep({ name: existing, base: null });
        await dropCopy(copyKey(userId, newName()));
        queryClient.removeQueries({ queryKey: diaryKeys.entry(existing) });
        ownAddress.current = addressOf(existing);
        void navigate(ownAddress.current, { replace: true });
        return null;
      }
      if (apiError?.code === ErrorCode.EntryChanged && saved.current.id) {
        // Saved from another device since: start again from that version, and the copy kept here is offered beside it.
        device.stop();
        await device.keep({ name: saved.current.id, base: saved.current.base });
        await queryClient.refetchQueries({ queryKey: diaryKeys.entry(saved.current.id) });
        onChangedElsewhere();
        return null;
      }
      const offline = apiError?.code === NETWORK_ERROR;
      const waits = offline && kind === 'draft';
      // The first Save of a new entry gives it its day, and with it a place of its own on the device.
      const before = newName();
      const dated = waits && !saved.current.id && !written.current;
      if (dated) {
        written.current = { at: new Date().toISOString(), timeZone: deviceTimeZone() };
        // At once, so the upload queue leaves it to this editor.
        holdCopy(copyKey(userId, newName()));
        setHeldName(newName());
      }
      const kept = await device.keep({
        name: saved.current.id ?? newName(),
        base: saved.current.base,
        ...(waits || queued ? { queued: queuedSave() } : {}),
      });
      if (dated && !kept) written.current = null;
      if (dated && kept && before !== newName()) await dropCopy(copyKey(userId, before));
      if (waits && kept) {
        // A retry leaves alone what its writer last saved: they may have written on since.
        if (!options.again) {
          setQueued({ doc, title: sentTitle, practices: sentPractices, body: content.body });
        }
        waitsNow.current = true;
        setStatus({ kind: 'queued' });
        setMessage({ kind: 'info', text: t('copy.queued') });
        return null;
      }
      setStatus({ kind: offline ? 'offline' : 'failed' });
      setMessage(messageFor(apiError));
      return null;
    } finally {
      busy.current = false;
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

  // A waiting save is tried again when the connection returns, and now and then in case the device misjudges it.
  const retry = useRef<() => void>(() => undefined);
  const persistNow = useRef<() => Promise<unknown>>(() => Promise.resolve());
  useEffect(() => {
    retry.current = () => void persist('draft', { again: true });
    persistNow.current = () => persist('draft');
  });
  const waiting = queued !== null;
  useEffect(() => {
    if (!waiting) return;
    const go = () => retry.current();
    window.addEventListener('online', go);
    const timer = window.setInterval(go, RETRY_MS);
    return () => {
      window.removeEventListener('online', go);
      window.clearInterval(timer);
    };
  }, [waiting]);
  useEffect(() => {
    if (resume > 0) void persistNow.current();
  }, [resume]);

  useEffect(() => {
    const onUnload = (event: BeforeUnloadEvent) => {
      if (unsaved) event.preventDefault();
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [unsaved]);

  /** Leaves without what was written since the last save, waiting ones included. */
  async function discard(): Promise<void> {
    device.stop();
    if (!queued) return device.drop();
    await keepCopy({
      key: copyKey(userId, saved.current.id ?? newName()),
      userId,
      base: saved.current.base,
      title: queued.title,
      body: queued.body,
      practices: queued.practices,
      queued: queuedSave(),
    });
  }

  // Leaving with unsaved changes asks first. The address change after a new entry's first save is not leaving.
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (unsaved || anyUnsaved) &&
      currentLocation.pathname !== nextLocation.pathname &&
      nextLocation.pathname !== ownAddress.current &&
      nextLocation.pathname !== leavingTo.current,
  );

  const photo = usePhotoInsert(editor, setMessage);
  const tone = counterTone(chars);

  return (
    <div className={styles.page}>
      <DetailHeader
        fallback={back}
        aside={<StatusText status={status} dirty={unsaved} kept={device.kept} />}
      />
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
                void discard().then(() => blocker.proceed?.());
              }}
            >
              {t('leave.discard')}
            </Button>
            <Button
              variant="primary"
              disabled={saving}
              onClick={() =>
                void persist('draft', { leaving: true }).then((ok) =>
                  // Without a connection it is saved here and goes up by itself, so leaving is fine.
                  ok || waitsNow.current ? blocker.proceed?.() : blocker.reset?.(),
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
  else if (status.kind === 'queued' && !dirty) text = t('status.queued');
  else if (dirty && kept) text = t('status.onDevice');
  else if (status.kind === 'offline') text = t('status.offline');
  else if (status.kind === 'failed') text = t('status.failed');
  else if (dirty) text = t('status.dirty');
  else if (status.kind !== 'queued' && status.at) {
    text = t(status.submitted ? 'status.submitted' : 'status.saved', {
      time: formatTime(status.at, lang),
    });
  }
  // Read out for a save or its failure, not each time writing is kept on the device.
  const quiet = dirty && status.kind !== 'saving';
  return (
    <span className={styles.status} role="status" aria-live={quiet ? 'off' : 'polite'}>
      {text}
    </span>
  );
}
