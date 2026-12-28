/**
 * 新增 / 編輯用戶 (spec §6.6, FRONTEND.md §4.8): role, one way to reach them, Name (required, D52) and photo; the username
 * is set once, and made up by the server when left empty. A new account gets a password chosen here (a generated one is shown once). An existing one has its
 * security actions below: a new password, removing the authenticator, signing out everywhere, locking, and
 * deleting the account. With several classes (D53) a new account is put in one here, and an existing one's role
 * is set in each class, on the Classes pages. The SYS_ADMIN switch is separate from the role (D50); turning it on gives a new password, shown once. The server
 * keeps at least two SYS_ADMINs and refuses actions on your own account.
 */
import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { ErrorCode, HighestRole, shownName, Username } from '@diary/shared';
import { ApiError } from '../../api/client.js';
import {
  useAdminUser,
  useCreateUser,
  useIssueCode,
  useUpdateUser,
  useUserAction,
  type AdminUser,
} from '../../api/admin.js';
import { useAdminClasses } from '../../api/classes.js';
import { useMe } from '../../api/session.js';
import { Avatar } from '../../components/Avatar.js';
import { Button } from '../../components/Button.js';
import { ConfirmButton } from '../../components/ConfirmButton.js';
import { DetailHeader } from '../../components/DetailHeader.js';
import { CheckboxRow, TextField } from '../../components/Field.js';
import { Notice } from '../../components/Notice.js';
import { IssueCodeButton } from '../../components/IssueCode.js';
import { PasswordReveal } from '../../components/PasswordReveal.js';
import { ErrorState, LoadingState } from '../../components/States.js';
import { useToast } from '../../components/Toast.js';
import { useI18n, type MessageKey } from '../../i18n/index.js';
import { prepareAvatar } from '../../lib/avatar.js';
import { formatDateTime } from '../../lib/dates.js';
import {
  ContactFields,
  contactProblem,
  contactOf,
  contactToSave,
  type Contact,
} from '../account/ContactFields.js';
import { roleKey } from './labels.js';
import {
  GENERATE,
  PasswordChoiceFields,
  passwordBody,
  SetPasswordButton,
  type PasswordChoice,
} from './NewPassword.js';
import styles from './admin.module.css';

export function UserFormScreen() {
  const { id = 'new' } = useParams();
  const isNew = id === 'new';
  const query = useAdminUser(isNew ? null : id);
  if (!isNew && query.isPending) return <LoadingState />;
  if (!isNew && query.isError) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  // Keyed, so the form starts afresh for each user.
  return <UserForm key={id} user={isNew ? null : (query.data ?? null)} />;
}

interface FormState {
  username: string;
  role: HighestRole;
  isSysAdmin: boolean;
  /** With several classes, the one a new account joins; '' for none. */
  classId: string;
  name: string;
  city: string;
  photo: string | null;
  contact: Contact;
}

function UserForm({ user }: { user: AdminUser | null }) {
  const { t, tError, lang } = useI18n();
  const toast = useToast();
  const navigate = useNavigate();
  const me = useMe();
  const create = useCreateUser();
  const update = useUpdateUser(user?.id ?? '');
  const [form, setForm] = useState<FormState>({
    username: user?.username ?? '',
    role: user?.highestRole ?? 'NORMAL_USER',
    isSysAdmin: user?.isSysAdmin ?? false,
    classId: '',
    name: user?.profile.name ?? '',
    city: user?.profile.city ?? '',
    photo: user?.profile.photo ?? null,
    contact: contactOf(
      user?.email ?? null,
      user?.profile.phone ?? '',
      user?.profile.contact ?? 'email',
    ),
  });
  const [password, setPassword] = useState<PasswordChoice>(GENERATE);
  const [revealed, setRevealed] = useState<string | null>(null);
  /** The new account's page, opened once its generated password has been seen. */
  const [created, setCreated] = useState<AdminUser | null>(null);
  const openCreated = (id: string) => void navigate(`/admin/users/${id}`, { replace: true });
  const [problem, setProblem] = useState<{
    field: 'username' | 'email' | 'form';
    text: string;
    ref?: string | null;
  } | null>(null);
  const [checked, setChecked] = useState(false);

  const classes = (useAdminClasses().data?.classes ?? []).filter((c) => !c.archived);
  const several = classes.length > 1;
  // A role is one in a class (D53), so with several it is set on the class's page.
  const roleFixed = user !== null && several;
  const asksClass = user === null && several;
  // Only a student can go without a class: they still have Everyone.
  const classMissing = asksClass && form.role !== 'NORMAL_USER' && form.classId === '';

  const typedUsername = form.username.trim();
  const usernameBad =
    user === null && typedUsername !== '' && !Username.safeParse(typedUsername).success;
  const nameMissing = form.name.trim() === '';
  const contactWrong = contactProblem(form.contact, true) !== null;
  const sysAdminOwner = form.isSysAdmin
    ? { name: form.name, username: typedUsername, email: contactToSave(form.contact).email }
    : null;
  const newPassword = passwordBody(password, sysAdminOwner);
  const passwordMissing = user === null && newPassword === null;

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const photo = await prepareAvatar(file);
      setForm((f) => ({ ...f, photo }));
    } catch {
      toast.show(t('editor.imageUnreadable'));
    }
  }

  function fail(error: unknown) {
    const apiError = error instanceof ApiError ? error : null;
    const code = apiError?.code;
    if (code === ErrorCode.UsernameTaken) setProblem({ field: 'username', text: tError(code) });
    else if (code === ErrorCode.EmailTaken) setProblem({ field: 'email', text: tError(code) });
    else
      setProblem({
        field: 'form',
        text: tError(code ?? ErrorCode.Internal),
        ref: apiError?.requestId ?? null,
      });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    setProblem(null);
    if (usernameBad || nameMissing || contactWrong || passwordMissing || classMissing) return;
    const { email, phone, via } = contactToSave(form.contact);
    const common = {
      role: form.role,
      isSysAdmin: form.isSysAdmin,
      email,
      profile: {
        name: form.name.trim(),
        city: form.city.trim(),
        phone,
        photo: form.photo,
        contact: via,
      },
    };
    if (user === null) {
      create.mutate(
        {
          ...common,
          ...(typedUsername ? { username: typedUsername } : {}),
          credentials: newPassword,
          ...(asksClass && form.classId ? { classId: form.classId } : {}),
        },
        {
          onSuccess: ({ user: newUser, generatedPassword }) => {
            toast.show(t('userForm.created'));
            // Show the password before leaving: the new account's page starts a fresh form, and the
            // password is never shown again.
            if (generatedPassword) {
              setCreated(newUser);
              setRevealed(generatedPassword);
            } else {
              openCreated(newUser.id);
            }
          },
          onError: fail,
        },
      );
    } else {
      update.mutate(common, {
        onSuccess: ({ generatedPassword }) => {
          setForm((f) => ({ ...f, contact: contactOf(email, phone, via) }));
          toast.show(t('userForm.saved'));
          if (generatedPassword) setRevealed(generatedPassword);
        },
        onError: fail,
      });
    }
  }

  const busy = create.isPending || update.isPending;
  return (
    <div className={styles.page}>
      <DetailHeader fallback="/admin/users" />
      <h1>{user ? t('userForm.editTitle') : t('userForm.newTitle')}</h1>
      <form className={styles.section} onSubmit={submit} noValidate>
        {user ? (
          <div>
            <p className={styles.cardTitle}>{user.displayName}</p>
            <p className={styles.muted}>
              {t('userForm.username')}: {user.username}. {t('userForm.usernameFixed')}{' '}
              {user.lastLoginAt
                ? t('userForm.lastLogin', { time: formatDateTime(user.lastLoginAt, lang) })
                : t('userForm.neverLoggedIn')}
            </p>
          </div>
        ) : (
          <TextField
            label={t('userForm.username')}
            hint={t('userForm.usernameHint')}
            optional
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            maxLength={32}
            value={form.username}
            onChange={(e) => setForm((f) => ({ ...f, username: e.target.value }))}
            error={
              problem?.field === 'username'
                ? problem.text
                : checked && usernameBad
                  ? t('register.badUsername')
                  : null
            }
          />
        )}
        {roleFixed ? (
          <div>
            <p>
              {t('users.role')}: <strong>{t(roleKey(form.role))}</strong>
            </p>
            <p className={styles.muted}>
              {t('userForm.rolePerClass')}{' '}
              <Link to="/admin/users/classes">{t('classes.title')}</Link>
            </p>
          </div>
        ) : (
          <label className={styles.label}>
            {t('users.role')}
            <select
              className={styles.select}
              value={form.role}
              onChange={(e) => setForm((f) => ({ ...f, role: e.target.value as HighestRole }))}
            >
              {HighestRole.options.map((r) => (
                <option key={r} value={r}>
                  {t(roleKey(r))}
                </option>
              ))}
            </select>
          </label>
        )}
        <CheckboxRow
          label={t('admin.role.SYS_ADMIN')}
          hint={t('userForm.sysAdminHint')}
          checked={form.isSysAdmin}
          onChange={(e) => setForm((f) => ({ ...f, isSysAdmin: e.target.checked }))}
        />
        {user && form.isSysAdmin && !user.isSysAdmin ? (
          <Notice kind="info">{t('userForm.sysAdminOn')}</Notice>
        ) : (
          user &&
          (form.role !== user.highestRole || form.isSysAdmin !== user.isSysAdmin) && (
            <p className={styles.muted}>{t('userForm.roleChangeNote')}</p>
          )
        )}
        {asksClass && (
          <label className={styles.label}>
            {t('classes.name')}
            <select
              className={styles.select}
              value={form.classId}
              aria-invalid={checked && classMissing}
              aria-describedby={checked && classMissing ? 'class-missing' : undefined}
              onChange={(e) => setForm((f) => ({ ...f, classId: e.target.value }))}
            >
              <option value="">{t('userForm.noClass')}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {checked && classMissing && (
          <div id="class-missing">
            <Notice kind="error">{t('userForm.classMissing')}</Notice>
          </div>
        )}
        <TextField
          label={t('profile.name')}
          hint={t('profile.nameHint')}
          error={checked && nameMissing ? t('auth.required', { field: t('profile.name') }) : null}
          autoComplete="off"
          maxLength={100}
          value={form.name}
          onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
        />
        <TextField
          label={t('profile.city')}
          hint={t('profile.cityHint')}
          optional
          autoComplete="off"
          maxLength={100}
          value={form.city}
          onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
        />
        <ContactFields
          value={form.contact}
          onChange={(contact) => setForm((f) => ({ ...f, contact }))}
          checked={checked}
          emailError={problem?.field === 'email' ? problem.text : null}
          alertsByEmail={form.isSysAdmin}
          optional
        />
        <fieldset className={styles.fieldset}>
          <legend className={styles.cardTitle}>{t('userForm.photo')}</legend>
          <div className={styles.photoRow}>
            <Avatar
              photo={form.photo}
              name={shownName({ name: form.name }, form.username)}
              size="lg"
            />
            <label className={styles.fileButton}>
              {t('userForm.choosePhoto')}
              <input
                type="file"
                accept="image/*"
                // Visually hidden, not `hidden`: keyboard users still reach it through the label.
                className="visually-hidden"
                onChange={(e) => void choosePhoto(e)}
              />
            </label>
            {form.photo && (
              <Button small variant="quiet" onClick={() => setForm((f) => ({ ...f, photo: null }))}>
                {t('userForm.removePhoto')}
              </Button>
            )}
          </div>
          <p className={styles.muted}>{t('userForm.photoHint')}</p>
        </fieldset>
        {user === null && (
          <PasswordChoiceFields
            value={password}
            onChange={setPassword}
            name="new-user-password"
            sysAdmin={sysAdminOwner}
          />
        )}
        {problem?.field === 'form' && (
          <Notice kind="error" requestId={problem.ref ?? null}>
            {problem.text}
          </Notice>
        )}
        <div className={styles.actions}>
          <Button type="submit" variant="primary" disabled={busy}>
            {user ? t('userForm.save') : t('userForm.create')}
          </Button>
        </div>
      </form>

      {user && <Security user={user} isMe={user.id === me.id} />}
      <PasswordReveal
        password={revealed}
        username={created?.username ?? null}
        onClose={() => {
          setRevealed(null);
          if (created) openCreated(created.id);
        }}
      />
    </div>
  );
}

function Security({ user, isMe }: { user: AdminUser; isMe: boolean }) {
  const t = useI18n().t;
  const toast = useToast();
  const navigate = useNavigate();
  const act = useUserAction(user.id);
  const issue = useIssueCode(user.id);
  const name = user.displayName;
  const run = (
    action: 'sign-out-all' | 'lock' | 'remove-totp' | 'delete',
    done: MessageKey,
    after?: () => void,
  ) =>
    act.mutate(action, {
      onSuccess: () => {
        toast.show(t(done));
        after?.();
      },
      onError: toast.showError,
    });

  return (
    <>
      <section className={styles.section} aria-labelledby="security-heading">
        <h2 id="security-heading">{t('userForm.security')}</h2>
        <p className={styles.muted}>{t('userForm.passwordNote')}</p>
        <div className={styles.actions}>
          {!user.isSysAdmin && (
            <IssueCodeButton name={name} issue={issue} locked={user.status === 'reset_pending'} />
          )}
          <SetPasswordButton user={user} />
          {user.totpEnabled && !isMe && (
            <ConfirmButton
              danger={false}
              label={t('userForm.removeTotp')}
              title={t('userForm.removeTotpTitle', { name })}
              body={t('userForm.removeTotpBody')}
              disabled={act.isPending}
              onConfirm={() => run('remove-totp', 'userForm.totpRemoved')}
            />
          )}
          <ConfirmButton
            danger={false}
            label={t('attention.signOutAll')}
            title={t('attention.signOutTitle', { name })}
            body={t('attention.signOutBody')}
            disabled={act.isPending}
            onConfirm={() => run('sign-out-all', 'attention.signedOut')}
          />
          {!isMe && (
            <ConfirmButton
              label={t('attention.lock')}
              title={t('attention.lockTitle', { name })}
              body={t('attention.lockBody')}
              disabled={act.isPending}
              onConfirm={() => run('lock', 'attention.locked')}
            />
          )}
        </div>
      </section>
      {!isMe && (
        <section className={styles.section} aria-labelledby="danger-heading">
          <h2 id="danger-heading">{t('userForm.danger')}</h2>
          <p className={styles.muted}>{t('userForm.deleteBody')}</p>
          <div className={styles.actions}>
            <ConfirmButton
              label={t('users.delete')}
              title={t('users.deleteTitle', { name })}
              body={t('userForm.deleteBody')}
              disabled={act.isPending}
              onConfirm={() =>
                run('delete', 'userForm.deletedOne', () => void navigate('/admin/users'))
              }
            />
          </div>
        </section>
      )}
    </>
  );
}
