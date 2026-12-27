/**
 * Classes (D53, FRONTEND.md §4.8): a SYS_ADMIN creates classes here and opens one to rename it and set its leaders,
 * TAs and students. Everyone isn't listed: it holds every member by itself.
 */
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { ErrorCode } from '@diary/shared';
import { useAdminClasses, useCreateClass } from '../../api/classes.js';
import { ApiError } from '../../api/client.js';
import { Button } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { DataTable, tableStyles } from '../../components/DataTable.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { TextField } from '../../components/Field.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import memberStyles from './classes.module.css';
import styles from './admin.module.css';

export function ClassesScreen() {
  const { t, tError } = useI18n();
  const toast = useToast();
  const classes = useAdminClasses();
  const create = useCreateClass();
  const [name, setName] = useState('');

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) return;
    create.mutate(name.trim(), {
      onSuccess: () => {
        setName('');
        toast.show(t('classes.created'));
      },
    });
  }

  return (
    <div className={styles.page}>
      <DetailHeader fallback="/admin/users" />
      <h1>{t('classes.title')}</h1>
      <p className={styles.muted}>{t('classes.about')}</p>
      <form className={memberStyles.form} onSubmit={submit} noValidate>
        <TextField
          label={t('classes.newName')}
          maxLength={40}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            create.reset();
          }}
          error={
            create.error
              ? tError(create.error instanceof ApiError ? create.error.code : ErrorCode.Internal)
              : null
          }
        />
        <Button type="submit" variant="primary" disabled={!name.trim() || create.isPending}>
          {t('classes.create')}
        </Button>
      </form>
      {classes.isPending ? (
        <LoadingState />
      ) : classes.isError ? (
        <ErrorState error={classes.error} onRetry={() => void classes.refetch()} />
      ) : classes.data.classes.length === 0 ? (
        <EmptyState title={t('classes.none')} />
      ) : (
        <DataTable caption={t('classes.title')}>
          <thead>
            <tr>
              <th scope="col">{t('classes.name')}</th>
              <th scope="col" className={tableStyles.num}>
                {t('classes.leaders')}
              </th>
              <th scope="col" className={tableStyles.num}>
                {t('classes.tas')}
              </th>
              <th scope="col" className={tableStyles.num}>
                {t('classes.students')}
              </th>
            </tr>
          </thead>
          <tbody>
            {classes.data.classes.map((c) => (
              <tr key={c.id}>
                <td>
                  <Link to={`/admin/users/classes/${c.id}`}>{c.name}</Link>{' '}
                  {c.archived && <Chip>{t('classes.archived')}</Chip>}
                </td>
                <td className={tableStyles.num}>{c.leaders}</td>
                <td className={tableStyles.num}>{c.tas}</td>
                <td className={tableStyles.num}>{c.students}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}
