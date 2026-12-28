/**
 * One class, for a SYS_ADMIN (D53, FRONTEND.md §4.8): rename it, say who is in it and with which role, archive it
 * or delete it.
 */
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { ErrorCode, type ClassMember, type ClassRole } from '@diary/shared';
import {
  useClassMembers,
  useClassState,
  useMemberWrites,
  useRenameClass,
} from '../../api/classes.js';
import { ApiError } from '../../api/client.js';
import { Avatar } from '../../components/Avatar.js';
import { Button } from '../../components/Button.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { TextField } from '../../components/Field.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { InvitePanel } from '../class/InvitePanel.js';
import adminStyles from './admin.module.css';
import styles from './classes.module.css';

const ROLES: readonly ClassRole[] = ['student', 'ta', 'leader'];
const ROLE_LABEL = {
  student: 'admin.role.NORMAL_USER',
  ta: 'admin.role.TA',
  leader: 'admin.role.COURSE_LEADER',
} as const;

export function ClassEditScreen() {
  const { t } = useI18n();
  const { id = '' } = useParams();
  const query = useClassMembers(id);
  const back = '/admin/users/classes';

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
  const { name, members, archived } = query.data;
  return (
    <div className={adminStyles.page}>
      <DetailHeader fallback={back} />
      <h1>{name}</h1>
      <RenameForm key={name} id={id} name={name} />
      {!archived && <InvitePanel classId={id} />}
      <AddForm id={id} />
      <section className={adminStyles.section} aria-labelledby="members-list">
        <h2 id="members-list">{t('members.count', { n: members.length })}</h2>
        {members.length === 0 ? (
          <p className={adminStyles.muted}>{t('members.none')}</p>
        ) : (
          <ul className={styles.list}>
            {members.map((m) => (
              <MemberRow key={m.person.id} classId={id} member={m} />
            ))}
          </ul>
        )}
      </section>
      <ClassState id={id} name={name} archived={archived} />
    </div>
  );
}

/** Archive or bring back, and delete a class made by mistake (the server refuses one with anything in it). */
function ClassState({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const { t } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const { archive, remove } = useClassState(id);
  const set = (next: boolean) =>
    archive.mutate(next, {
      onSuccess: () => toast.show(t(next ? 'classes.archivedDone' : 'classes.restored')),
      onError: toast.showError,
    });
  return (
    <section className={adminStyles.section} aria-labelledby="class-state">
      <h2 id="class-state">{t('classes.finish')}</h2>
      <p className={adminStyles.muted}>{t('classes.finishHint')}</p>
      <div className={adminStyles.actions}>
        {archived ? (
          <Button disabled={archive.isPending} onClick={() => set(false)}>
            {t('classes.restore')}
          </Button>
        ) : (
          <ConfirmButton
            danger={false}
            label={t('classes.archive')}
            title={t('classes.archiveTitle', { name })}
            body={t('classes.archiveBody')}
            disabled={archive.isPending}
            onConfirm={() => set(true)}
          />
        )}
        <ConfirmButton
          label={t('classes.delete')}
          title={t('classes.deleteTitle', { name })}
          body={t('classes.deleteBody')}
          disabled={remove.isPending}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                toast.show(t('classes.deleted'));
                void navigate('/admin/users/classes', { replace: true });
              },
              onError: toast.showError,
            })
          }
        />
      </div>
    </section>
  );
}

function RenameForm({ id, name }: { id: string; name: string }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const rename = useRenameClass(id);
  const [value, setValue] = useState(name);
  const changed = value.trim() !== '' && value.trim() !== name;
  function submit(event: FormEvent) {
    event.preventDefault();
    if (changed) {
      rename.mutate(value.trim(), { onSuccess: () => toast.show(t('classes.renamed')) });
    }
  }
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <TextField
        label={t('classes.name')}
        maxLength={40}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={
          rename.error
            ? tError(rename.error instanceof ApiError ? rename.error.code : ErrorCode.Internal)
            : null
        }
      />
      <Button type="submit" disabled={!changed || rename.isPending}>
        {t('classes.rename')}
      </Button>
    </form>
  );
}

function RoleSelect({
  value,
  disabled,
  label,
  onChange,
}: {
  value: ClassRole;
  disabled?: boolean;
  label: string;
  onChange: (role: ClassRole) => void;
}) {
  const { t } = useI18n();
  return (
    <select
      className={adminStyles.select}
      aria-label={label}
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as ClassRole)}
    >
      {ROLES.map((role) => (
        <option key={role} value={role}>
          {t(ROLE_LABEL[role])}
        </option>
      ))}
    </select>
  );
}

function AddForm({ id }: { id: string }) {
  const { t, tError } = useI18n();
  const toast = useToast();
  const { put } = useMemberWrites(id);
  const [username, setUsername] = useState('');
  const [role, setRole] = useState<ClassRole>('student');
  const code = put.error instanceof ApiError ? put.error.code : ErrorCode.Internal;
  function submit(event: FormEvent) {
    event.preventDefault();
    const name = username.trim();
    if (!name) return;
    put.mutate(
      { username: name, role },
      {
        onSuccess: () => {
          setUsername('');
          toast.show(t('members.added', { name }));
        },
      },
    );
  }
  return (
    <section className={adminStyles.section} aria-labelledby="members-add">
      <h2 id="members-add">{t('members.addAnyone')}</h2>
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label={t('userForm.username')}
          hint={t('members.usernameHint')}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          maxLength={64}
          value={username}
          onChange={(e) => {
            setUsername(e.target.value);
            put.reset();
          }}
          error={
            put.error ? (code === ErrorCode.NotFound ? t('members.noUser') : tError(code)) : null
          }
        />
        <RoleSelect value={role} label={t('users.role')} onChange={setRole} />
        <Button type="submit" variant="primary" disabled={!username.trim() || put.isPending}>
          {t('members.add')}
        </Button>
      </form>
    </section>
  );
}

function MemberRow({
  classId,
  member: { person, city, role },
}: {
  classId: string;
  member: ClassMember;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { put, remove } = useMemberWrites(classId);
  const name = person.name || person.username;
  return (
    <li className={styles.member}>
      <Avatar
        size="sm"
        name={name}
        photo={person.hasPhoto ? `/api/people/${person.id}/photo` : null}
      />
      <span className={styles.who}>
        <span>{name}</span>
        <span className={adminStyles.muted}>
          {[city, name !== person.username && person.username].filter(Boolean).join(' · ')}
        </span>
      </span>
      <RoleSelect
        value={role}
        disabled={put.isPending}
        label={t('members.roleOf', { name })}
        onChange={(next) =>
          put.mutate(
            { username: person.username, role: next },
            {
              onSuccess: () => toast.show(t('members.roleSaved')),
              onError: toast.showError,
            },
          )
        }
      />
      <ConfirmButton
        small
        label={t('members.remove')}
        title={t('members.removeTitle', { name })}
        body={t('members.removeBody')}
        disabled={remove.isPending}
        onConfirm={() =>
          remove.mutate(person.id, {
            onSuccess: () => toast.show(t('members.removed', { name })),
            onError: toast.showError,
          })
        }
      />
    </li>
  );
}
