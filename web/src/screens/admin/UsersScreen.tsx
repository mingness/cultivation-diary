/**
 * 用戶 (spec §6.5.1, §6.5.4, FRONTEND.md §4.8): search with ? and *, filter by role, and Asked for help for people
 * who forgot their password (answered right on their row, with a code). Students can be deleted several at a time; any
 * account one at a time, after a confirmation, except your own.
 */
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Role } from '@diary/shared';
import {
  useAdminUsers,
  useBatchDelete,
  useIssueCode,
  useUserAction,
  useHelpRequests,
  type AdminUser,
} from '../../api/admin.js';
import { useMe } from '../../api/session.js';
import { buttonClass } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { DataTable, tableStyles } from '../../components/DataTable.js';
import { SegmentedControl, TextField } from '../../components/Field.js';
import { Icon } from '../../components/Icon.js';
import { IssueCodeButton, IssuedCodeDialog, type IssuedFor } from '../../components/IssueCode.js';
import { Pagination } from '../../components/Pagination.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { formatDiaryDate } from '../../lib/dates.js';
import { formatBytes } from '../../lib/images.js';
import { roleKey } from './labels.js';
import { SetPasswordButton } from './NewPassword.js';
import styles from './admin.module.css';

const FILTERS = ['help', 'reset_pending', 'unconfirmed', 'deleted'] as const;
type StatusFilter = 'all' | (typeof FILTERS)[number];

export function UsersScreen() {
  const { t } = useI18n();
  const toast = useToast();
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const roleParam = params.get('role');
  const role = Role.safeParse(roleParam).success ? (roleParam as AdminUser['role']) : undefined;
  const status: StatusFilter = FILTERS.find((f) => f === params.get('status')) ?? 'all';
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1);
  const size = Math.min(100, Math.max(1, Math.trunc(Number(params.get('size'))) || 20));

  const users = useAdminUsers({
    ...(q ? { q } : {}),
    ...(role ? { role } : {}),
    ...(status !== 'all' ? { status } : {}),
    page,
    size,
  });
  const waiting = useHelpRequests(true).data;
  const batchDelete = useBatchDelete();
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [issued, setIssued] = useState<IssuedFor | null>(null);

  const set = (next: Record<string, string | undefined>) => {
    const values: Record<string, string> = {};
    for (const [key, value] of Object.entries({
      q: q || undefined,
      role,
      status: status === 'all' ? undefined : status,
      page: '1',
      size: String(size),
      ...next,
    })) {
      if (value !== undefined && value !== '') values[key] = value;
    }
    setParams(values, { replace: true });
    setSelected(new Set());
  };

  // The search follows typing, a moment after the last key.
  const [search, setSearch] = useState(q);
  useEffect(() => {
    if (search === q) return;
    const timer = window.setTimeout(() => set({ q: search || undefined }), 300);
    return () => window.clearTimeout(timer);
  });

  // The server's batch delete takes students only (spec §6.5).
  const deletable = (user: AdminUser) =>
    user.highestRole === 'NORMAL_USER' &&
    !user.isSysAdmin &&
    user.id !== me.id &&
    user.status !== 'deleted';
  const toggle = (id: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <div className={styles.page}>
      <div className={styles.sectionHead}>
        <h1 className="visually-hidden">{t('users.title')}</h1>
        <span className={styles.actions}>
          <Link to="/admin/users/classes" className={buttonClass('secondary')}>
            <Icon name="community" />
            {t('classes.title')}
          </Link>
          <Link to="/admin/users/new" className={buttonClass('primary')}>
            <Icon name="user" />
            {t('users.new')}
          </Link>
        </span>
      </div>
      <div className={styles.filters}>
        <div className={styles.grow}>
          <TextField
            type="search"
            label={t('users.search')}
            hint={t('users.searchHint')}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <label className={styles.label}>
          {t('users.role')}
          <select
            className={styles.select}
            value={role ?? ''}
            onChange={(e) => set({ role: e.target.value || undefined })}
          >
            <option value="">{t('users.allRoles')}</option>
            {Role.options.map((r) => (
              <option key={r} value={r}>
                {t(roleKey(r))}
              </option>
            ))}
          </select>
        </label>
      </div>
      <SegmentedControl<StatusFilter>
        legend={t('users.status')}
        name="status"
        value={status}
        onChange={(s) => set({ status: s === 'all' ? undefined : s })}
        options={[
          { value: 'all', label: t('users.everyone') },
          { value: 'help', label: t('users.help', { n: waiting ?? '…' }) },
          { value: 'reset_pending', label: t('users.locked') },
          // Who can't sign in with an emailed code yet (D51).
          { value: 'unconfirmed', label: t('users.unconfirmed') },
          // Deleted accounts are kept (D47), and listed only here.
          { value: 'deleted', label: t('users.statusDeleted') },
        ]}
      />

      {selected.size > 0 && (
        <div className={styles.bar}>
          <span>{t('users.selected', { n: selected.size })}</span>
          <ConfirmButton
            small
            label={t('users.deleteSelected')}
            title={t('users.deleteSelectedTitle', { n: selected.size })}
            body={t('users.deleteBody')}
            disabled={batchDelete.isPending}
            onConfirm={() =>
              batchDelete.mutate([...selected], {
                onSuccess: ({ deleted, skipped }) => {
                  setSelected(new Set());
                  toast.show(
                    [
                      t('users.deleted', { n: deleted.length }),
                      skipped.length > 0 && t('users.skipped', { n: skipped.length }),
                    ]
                      .filter(Boolean)
                      .join(' '),
                  );
                },
                onError: toast.showError,
              })
            }
          />
        </div>
      )}

      {users.isPending ? (
        <LoadingState />
      ) : users.isError ? (
        <ErrorState error={users.error} onRetry={() => void users.refetch()} />
      ) : users.data.users.length === 0 ? (
        <EmptyState title={t('users.empty')} />
      ) : (
        <DataTable caption={t('users.title')}>
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">{t('users.selected', { n: '' })}</span>
              </th>
              <th scope="col">{t('users.name')}</th>
              <th scope="col">{t('userForm.username')}</th>
              <th scope="col">{t('users.role')}</th>
              <th scope="col">{t('users.status')}</th>
              <th scope="col" className={tableStyles.num}>
                {t('users.storage')}
              </th>
              <th scope="col">{t('users.created')}</th>
              <th scope="col">{t('admin.actions')}</th>
            </tr>
          </thead>
          <tbody>
            {users.data.users.map((user) => (
              <UserRow
                key={user.id}
                user={user}
                isMe={user.id === me.id}
                selectable={deletable(user)}
                selected={selected.has(user.id)}
                onToggle={() => toggle(user.id)}
                onIssued={setIssued}
              />
            ))}
          </tbody>
        </DataTable>
      )}
      <IssuedCodeDialog result={issued} onClose={() => setIssued(null)} />
      {users.data && users.data.total > 0 && (
        <Pagination
          page={page}
          size={size}
          total={users.data.total}
          onPage={(p) => set({ page: String(p) })}
          onSize={(s) => set({ size: String(s) })}
        />
      )}
    </div>
  );
}

function UserRow({
  user,
  isMe,
  selectable,
  selected,
  onToggle,
  onIssued,
}: {
  user: AdminUser;
  isMe: boolean;
  selectable: boolean;
  selected: boolean;
  onToggle: () => void;
  onIssued: (result: IssuedFor) => void;
}) {
  const { t, lang } = useI18n();
  const toast = useToast();
  const act = useUserAction(user.id);
  const issue = useIssueCode(user.id);
  const name = user.displayName;
  const waiting = user.helpRequested || user.status === 'reset_pending';
  return (
    <tr>
      <td>
        {selectable && (
          <input
            type="checkbox"
            className={styles.check}
            aria-label={t('users.select', { name })}
            checked={selected}
            onChange={onToggle}
          />
        )}
      </td>
      <td>
        {name}
        {user.profile.city && <span className={styles.muted}> · {user.profile.city}</span>}
      </td>
      <td>{user.username}</td>
      <td>
        <span className={styles.actions}>
          {t(roleKey(user.highestRole))}
          {user.isSysAdmin && <Chip tone="blue">{t('admin.role.SYS_ADMIN')}</Chip>}
        </span>
      </td>
      <td>
        <span className={styles.actions}>
          {user.status === 'reset_pending' && <Chip tone="amber">{t('users.locked')}</Chip>}
          {user.helpRequested && <Chip tone="amber">{t('members.helpRequested')}</Chip>}
          {user.status !== 'deleted' && !user.emailConfirmed && (
            <Chip>{t(user.email ? 'users.unconfirmed' : 'users.noEmail')}</Chip>
          )}
          {user.status === 'deleted' && <Chip>{t('users.statusDeleted')}</Chip>}
          {user.totpEnabled && <Chip tone="green">{t('admin.totpOn')}</Chip>}
          {/* How to pass the code on (spec §4.3). */}
          {waiting && <span>{[user.email, user.profile.phone].filter(Boolean).join(' · ')}</span>}
        </span>
      </td>
      <td className={tableStyles.num}>{formatBytes(user.storageBytes)}</td>
      <td>{formatDiaryDate(user.createdAt.slice(0, 10), lang)}</td>
      <td>
        {/* A deleted account is closed for good (D47): nothing left to do to it. */}
        <span className={styles.actions} hidden={user.status === 'deleted'}>
          {waiting &&
            (user.isSysAdmin ? (
              <SetPasswordButton small user={user} />
            ) : (
              <IssueCodeButton
                small
                name={name}
                issue={issue}
                onIssued={onIssued}
                locked={user.status === 'reset_pending'}
              />
            ))}
          <Link
            to={`/admin/users/${user.id}`}
            className={buttonClass('secondary', { small: true })}
          >
            {t('users.edit')}
          </Link>
          {!isMe && (
            <ConfirmButton
              small
              label={t('users.delete')}
              title={t('users.deleteTitle', { name })}
              body={t('userForm.deleteBody')}
              disabled={act.isPending}
              onConfirm={() =>
                act.mutate('delete', {
                  onSuccess: () => toast.show(t('userForm.deletedOne')),
                  onError: toast.showError,
                })
              }
            />
          )}
        </span>
      </td>
    </tr>
  );
}
