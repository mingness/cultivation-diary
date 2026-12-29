/**
 * 誰可以閱讀 (D37): one choice for who reads an entry, in the editor and on the owner's entry. 只有我 keeps it to
 * the author; 導師 sends it (the first 提交), so leaders read and comment; 導師和同班學員 also shares it with a
 * class, or with Everyone (spec §5.3, D53): one choice for each, and one place at a time. Each change takes effect
 * at once. A place is greyed out when it already has another of the author's entries for this entry's day (D43). Sending, sharing and going back to 只有我 ask first;
 * going back is refused once someone else has commented, since it is a conversation by then. Someone with no leader
 * now isn't offered 導師 (`offersLeaders`).
 *
 * The first send also asks for practices (D59) when none are chosen, in the same confirmation: a suggestion, never a
 * condition.
 */
import { useId, useState } from 'react';
import { EVERYONE_CLASS_ID, type Access } from '@diary/shared';
import { useAccessChangeOf, useWithdraw } from '../../api/diary.js';
import { useSession } from '../../api/session.js';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { useToast } from '../../components/Toast.js';
import { useT, type MessageKey } from '../../i18n/index.js';
import { usePlaceNames } from '../class/places.js';
import styles from './AudienceControl.module.css';
import { PracticeChecklist, type PracticeChoice } from './Practices.js';
import { offersLeaders } from './rules.js';

/** Who reads it: only me, my leaders, or a class (by ID) and the leaders. */
type Audience =
  | { readonly kind: 'me' }
  | { readonly kind: 'leaders' }
  | { readonly kind: 'class'; readonly classId: string | null };

const ME: Audience = { kind: 'me' };
const LEADERS: Audience = { kind: 'leaders' };

const keyOf = (a: Audience) => (a.kind === 'class' ? `class:${a.classId}` : a.kind);

type Confirming =
  | { readonly what: 'send' | 'back' }
  | { readonly what: 'sendShare' | 'share'; readonly classId: string }
  | null;

export function AudienceControl({
  documentId,
  sent,
  access,
  unsharedByLeader,
  hasComments,
  classId,
  places,
  taken,
  canSend,
  send,
  homework = false,
  practices = null,
}: {
  /** Null for a new entry not saved yet; `send` saves it first. */
  documentId: string | null;
  /** Leaders have it (submitted at least once). */
  sent: boolean;
  access: Access;
  unsharedByLeader: boolean;
  /** Someone else has sent a comment, so it can't go back to 只有我. */
  hasComments: boolean;
  /** The class it's shared with, or was until a leader stopped it; null otherwise. */
  classId: string | null;
  /** The classes it can be shared with: mine and Everyone, or a homework response's own. */
  places: readonly string[];
  /** Those that already have another of my entries for this entry's day (D43). */
  taken: readonly string[];
  /** Whether the writing can be sent now (e.g. within the length limit). */
  canSend: boolean;
  /**
   * The first 提交 of the writing as it stands; resolves to the entry's ID, or null if it didn't go (the
   * caller has said why). `quiet` leaves the notice to this control, when a share follows.
   */
  send: (options: { quiet: boolean }) => Promise<string | null>;
  /** A homework response (D41): sending reaches leaders and TAs, and the words say so. */
  homework?: boolean;
  /** The entry's practices (D59), still in the editor; null for writing that has none. */
  practices?: PracticeChoice | null;
}) {
  const t = useT();
  const toast = useToast();
  const names = usePlaceNames();
  const name = useId();
  const { data: session } = useSession();
  const isLeader = session?.status === 'ready' && session.me.highestRole === 'COURSE_LEADER';
  const id = documentId ?? '';
  const accessChange = useAccessChangeOf();
  const withdraw = useWithdraw(id);
  const [confirming, setConfirming] = useState<Confirming>(null);
  // Decided as the confirmation opens, so the list stays while they tick.
  const [suggesting, setSuggesting] = useState(false);
  // The choice follows the tap at once; the server's answer (or a refusal) settles it.
  const [pending, setPending] = useState<Audience | null>(null);
  const busy = accessChange.isPending || withdraw.isPending || pending !== null;

  const current: Audience = !sent
    ? ME
    : access === 'private'
      ? LEADERS
      : { kind: 'class', classId };
  const shown = pending ?? current;
  const settle = () => setPending(null);

  const share = (entryId: string, to: string) =>
    accessChange.mutate(
      { id: entryId, change: { action: 'share', scope: 'course', classId: to } },
      {
        onSuccess: () => toast.show(t('audience.classDone', { place: names.phrase(to) })),
        onError: toast.showError,
        onSettled: settle,
      },
    );

  function choose(target: Audience) {
    if (keyOf(target) === keyOf(current) || busy) return;
    setSuggesting(current.kind === 'me' && practices?.chosen.length === 0);
    if (target.kind === 'me') return setConfirming({ what: 'back' });
    if (target.kind === 'class') {
      if (target.classId === null) return;
      const what = current.kind === 'me' ? 'sendShare' : 'share';
      return setConfirming({ what, classId: target.classId });
    }
    if (current.kind === 'me') return setConfirming({ what: 'send' });
    // From the class back to leaders only: nothing to confirm, as with unticking the old share box.
    setPending(LEADERS);
    accessChange.mutate(
      { id, change: { action: 'unshare' } },
      {
        onSuccess: () => toast.show(t('audience.leadersDone', { place: names.phrase(classId) })),
        onError: toast.showError,
        onSettled: settle,
      },
    );
  }

  async function confirm() {
    if (!confirming) return;
    const chosen = confirming;
    setConfirming(null);
    if (chosen.what === 'send') {
      setPending(LEADERS);
      await send({ quiet: false });
      return settle();
    }
    if (chosen.what === 'sendShare') {
      setPending({ kind: 'class', classId: chosen.classId });
      const newId = await send({ quiet: true });
      return newId ? share(newId, chosen.classId) : settle();
    }
    if (chosen.what === 'share') {
      setPending({ kind: 'class', classId: chosen.classId });
      return share(id, chosen.classId);
    }
    if (chosen.what === 'back') {
      setPending(ME);
      withdraw.mutate(undefined, {
        onSuccess: () => toast.show(t('audience.backDone')),
        onError: toast.showError,
        onSettled: settle,
      });
    }
  }

  const inClass = current.kind === 'class';
  // Shared with a class I've since left, or one now archived: it still shows where it is, though it can't go back there.
  const left = current.kind === 'class' && (classId === null || !places.includes(classId));
  const leadersOffered = offersLeaders({
    hasLeaders: session?.status === 'ready' && session.hasLeaders,
    homework,
    shown: shown.kind,
    hasComments,
  });
  const options: { value: Audience; label: string; disabled: boolean }[] = [
    { value: ME, label: t('audience.me'), disabled: sent && hasComments },
    ...(leadersOffered
      ? [
          {
            value: LEADERS,
            label: t(
              homework
                ? 'audience.homeworkAdmins'
                : isLeader
                  ? 'audience.otherLeaders'
                  : 'audience.leaders',
            ),
            disabled: !sent && !canSend,
          },
        ]
      : []),
    ...places.map((place) => ({
      value: { kind: 'class', classId: place } as const,
      label: homework ? t('audience.homeworkClass') : names.readers(place, 'choice'),
      disabled:
        (!sent && !canSend) ||
        (unsharedByLeader && !inClass) ||
        (taken.includes(place) && place !== classId),
    })),
    ...(left ? [{ value: current, label: names.readers(classId, 'choice'), disabled: false }] : []),
  ];
  const blocked = taken.filter(
    (place) => places.includes(place) && !(inClass && place === classId),
  );
  const hint: MessageKey =
    shown.kind === 'me'
      ? 'audience.meHint'
      : shown.kind === 'class'
        ? shown.classId === EVERYONE_CLASS_ID
          ? 'audience.everyoneHint'
          : 'audience.classHint'
        : homework
          ? 'audience.homeworkAdminsHint'
          : isLeader
            ? 'audience.otherLeadersHint'
            : 'audience.leadersHint';
  const hintId = `${name}-hint`;

  const dialog: Record<
    Exclude<Confirming, null>['what'],
    { title: MessageKey; body: MessageKey; ok: MessageKey }
  > = {
    send: {
      title: homework
        ? 'audience.sendTitleHomework'
        : isLeader
          ? 'audience.sendTitleLeader'
          : 'audience.sendTitle',
      body: 'audience.sendBody',
      ok: 'audience.send',
    },
    sendShare: { title: 'share.confirmTitle', body: 'share.confirmBody', ok: 'share.confirm' },
    share: { title: 'share.confirmTitle', body: 'share.confirmBody', ok: 'share.confirm' },
    back: { title: 'audience.backTitle', body: 'audience.backBody', ok: 'audience.back' },
  };
  const open = confirming ? dialog[confirming.what] : null;
  const place = names.phrase(confirming && 'classId' in confirming ? confirming.classId : null);

  return (
    <>
      <fieldset className={styles.group} aria-describedby={hintId}>
        <legend className={styles.legend}>{t('audience.label')}</legend>
        <div className={styles.options}>
          {options.map((option) => (
            <label key={keyOf(option.value)} className={styles.option}>
              <input
                type="radio"
                name={name}
                value={keyOf(option.value)}
                checked={keyOf(shown) === keyOf(option.value)}
                disabled={option.disabled || busy}
                onChange={() => choose(option.value)}
              />
              <span>{option.label}</span>
            </label>
          ))}
        </div>
        <div id={hintId} className={styles.hints}>
          <span>{t(hint)}</span>
          {sent && hasComments && <span>{t('audience.meLocked')}</span>}
          {unsharedByLeader && !inClass && <span>{t('share.unsharedByLeader')}</span>}
          {blocked.map((id) => (
            <span key={id}>{t('audience.classTaken', { place: names.phrase(id) })}</span>
          ))}
        </div>
      </fieldset>
      <ConfirmDialog
        open={open !== null}
        title={open ? t(open.title) : ''}
        onCancel={() => setConfirming(null)}
        actions={
          <>
            <Button onClick={() => setConfirming(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" onClick={() => void confirm()}>
              {open ? t(open.ok) : ''}
            </Button>
          </>
        }
      >
        {open && <p>{t(open.body, { place })}</p>}
        {suggesting && practices && <PracticeChecklist {...practices} scrolls />}
      </ConfirmDialog>
    </>
  );
}
