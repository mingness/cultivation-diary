/**
 * Comments under my own entry (D44): everyone else's and my own, one card each in the order sent, none a reply
 * to another. In my diary (`editable`) my own comments have Edit (and, in the editor, Delete), drafts stay open,
 * and Add a comment writes another; elsewhere they are read like the rest. A class admin may also unpublish
 * other people's comments on their own entry.
 */
import { useState } from 'react';
import { shownName } from '@diary/shared';
import { useOwnComments, type OwnerEntry } from '../../api/diary.js';
import { useSession } from '../../api/session.js';
import { Button } from '../../components/Button.js';
import { Icon } from '../../components/Icon.js';
import { useT } from '../../i18n/index.js';
import { useFindCopy } from '../../components/useDeviceCopy.js';
import { CommentBox } from '../review/CommentEditor.js';
import { CommentList, UnpublishButton, type ListedComment } from './CommentList.js';
import styles from './CommentList.module.css';

export function OwnerComments({
  entry,
  editable,
  admin,
  level,
}: {
  entry: OwnerEntry;
  editable: boolean;
  admin: boolean;
  /** The comments heading's level, one below the entry's title. */
  level: 2 | 3 | 4;
}) {
  const t = useT();
  const { data: session } = useSession();
  const { save, remove } = useOwnComments(entry.id);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const nameOf = (id: string) => `comment:${entry.id}:${id}`;
  // Writing this device kept (D60) opens its editor again.
  const sentOnes = entry.ownComments.filter((c) => c.state === 'submitted');
  useFindCopy(
    editable && entry.submitted ? [nameOf('new'), ...sentOnes.map((c) => nameOf(c.id))] : [],
    (name) => (name === nameOf('new') ? setAdding(true) : setEditing(name.split(':')[2] ?? null)),
  );

  const me = session?.status === 'ready' ? session.me : null;
  const myName = me ? shownName(me.profile, me.username) : null;
  const mineSent: ListedComment[] = entry.ownComments.flatMap((c) =>
    c.state === 'submitted' && c.submittedAt && c.id !== editing
      ? [
          {
            id: c.id,
            byOwner: true,
            authorColour: me?.leaderColour ?? null,
            authorName: myName,
            authorTa: me?.highestRole === 'TA',
            authorFormer: false,
            submittedAt: c.submittedAt,
            body: c.body,
          },
        ]
      : [],
  );
  const shown = [...entry.comments, ...mineSent].sort((a, b) =>
    a.submittedAt.localeCompare(b.submittedAt),
  );
  const isMine = (id: string) => entry.ownComments.some((c) => c.id === id);
  const sent = entry.submitted !== null;

  const actions = (comment: ListedComment) => {
    if (isMine(comment.id)) {
      return editable ? (
        <div className={styles.actions}>
          <Button small variant="quiet" onClick={() => setEditing(comment.id)}>
            <Icon name="pen" />
            {t('comment.edit')}
          </Button>
        </div>
      ) : null;
    }
    return admin ? <UnpublishButton documentId={entry.id} commentId={comment.id} /> : null;
  };
  const changing = entry.ownComments.find((c) => c.id === editing);

  return (
    <>
      <CommentList comments={shown} actions={actions} level={level} />
      {editable && (
        <>
          {changing && (
            <CommentBox
              key={changing.id}
              name={nameOf(changing.id)}
              saved={changing}
              startOpen
              save={(input) => save.mutateAsync({ commentId: changing.id, ...input })}
              onDelete={async () => {
                await remove.mutateAsync(changing.id);
                setEditing(null);
              }}
              onClose={() => setEditing(null)}
            />
          )}
          {entry.ownComments
            .filter((c) => c.state === 'draft')
            .map((c) => (
              <CommentBox
                key={c.id}
                name={nameOf(c.id)}
                saved={c}
                save={(input) => save.mutateAsync({ commentId: c.id, ...input })}
                onDelete={() => remove.mutateAsync(c.id).then(() => undefined)}
              />
            ))}
          {sent &&
            (adding ? (
              <CommentBox
                name={nameOf('new')}
                saved={null}
                startOpen
                save={async (input) => {
                  // Once saved it is one of my comments, listed (or open as a draft) like the others.
                  await save.mutateAsync(input);
                  setAdding(false);
                }}
                onClose={() => setAdding(false)}
              />
            ) : (
              <div className={styles.actions}>
                <Button small variant="secondary" onClick={() => setAdding(true)}>
                  <Icon name="pen" />
                  {t('comment.add')}
                </Button>
              </div>
            ))}
        </>
      )}
    </>
  );
}
