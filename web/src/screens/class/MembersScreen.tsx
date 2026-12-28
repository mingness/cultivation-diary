/**
 * A class's Members (D55, FRONTEND.md §4.9), for its leaders and TAs: the invite link, then who is in the class, newest
 * first, so they can check who came in by it and take out a student who shouldn't be there, or
 * give a code to one who can't sign in (spec §4.3). Leaders and TAs are a
 * SYS_ADMIN's to change, on the class's page under Manage.
 */
import { useParams } from 'react-router';
import { ErrorCode, type ClassMember } from '@diary/shared';
import { useClassMembers, useIssueCodeInClass, useMemberWrites } from '../../api/classes.js';
import { ApiError } from '../../api/client.js';
import { useInvite } from '../../api/invites.js';
import { Avatar } from '../../components/Avatar.js';
import { Chip } from '../../components/Chip.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { IssueCodeButton } from '../../components/IssueCode.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDateTime } from '../../lib/dates.js';
import { InvitePanel } from './InvitePanel.js';
import styles from './members.module.css';
import { classPath } from './paths.js';

export function MembersScreen() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const query = useClassMembers(id);
  const back = classPath(id);

  if (query.isPending) return <LoadingState />;
  if (query.isError) {
    const gone = query.error instanceof ApiError && query.error.code === ErrorCode.NotFound;
    return (
      <>
        <DetailHeader fallback={back} />
        {gone ? (
          <EmptyState title={t('state.notFound')} />
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )}
      </>
    );
  }
  const { name, archived } = query.data;
  const members = [...query.data.members].sort((a, b) => b.joinedAt.localeCompare(a.joinedAt));
  return (
    <div className={styles.page}>
      <DetailHeader fallback={back} />
      <h1>{name}</h1>
      {!archived && <InvitePanel classId={id} />}
      <section className={styles.panel} aria-labelledby="members-list">
        <h2 id="members-list">{t('members.count', { n: members.length })}</h2>
        <p className={styles.muted}>{t('members.newest')}</p>
        <ul className={styles.list}>
          {members.map((m) => (
            <MemberRow key={m.person.id} classId={id} member={m} />
          ))}
        </ul>
      </section>
    </div>
  );
}

function MemberRow({
  classId,
  member: { person, city, role, joinedAt, byLink, canIssueCode, helpRequested },
}: {
  classId: string;
  member: ClassMember;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const { remove } = useMemberWrites(classId);
  const issue = useIssueCodeInClass(classId, person.id);
  const linkOpen = Boolean(useInvite(classId).data?.invite);
  const { name } = person;
  const when = formatDateTime(joinedAt, lang);
  return (
    <li className={styles.member}>
      <Avatar
        size="sm"
        name={name}
        photo={person.hasPhoto ? `/api/people/${person.id}/photo` : null}
      />
      <span className={styles.who}>
        <span>{name}</span>
        <span className={styles.muted}>
          {[city, t(byLink ? 'members.joinedByLink' : 'members.joined', { when })]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      {helpRequested && <Chip tone="amber">{t('members.helpRequested')}</Chip>}
      {canIssueCode && <IssueCodeButton small name={name} issue={issue} />}
      {role === 'student' ? (
        <ConfirmButton
          small
          label={t('members.remove')}
          title={t('members.removeTitle', { name })}
          body={[t('members.removeBody'), linkOpen && t('members.removeLinkOpen')]
            .filter(Boolean)
            .join(' ')}
          disabled={remove.isPending}
          onConfirm={() =>
            remove.mutate(person.id, {
              onSuccess: () => toast.show(t('members.removed', { name })),
              onError: toast.showError,
            })
          }
        />
      ) : (
        <Chip tone="blue">
          {t(role === 'leader' ? 'admin.role.COURSE_LEADER' : 'admin.role.TA')}
        </Chip>
      )}
    </li>
  );
}
