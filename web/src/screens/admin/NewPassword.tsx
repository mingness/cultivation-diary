/**
 * Choosing a password for someone (spec §4.3, §6.6): generate one, shown once, or type one.
 * Used when creating a user, editing one, and answering a reset request.
 */
import { useState } from 'react';
import { Password, type PasswordOwner } from '@diary/shared';
import { useSetPassword, type AdminUser, type NewPassword } from '../../api/admin.js';
import { Button } from '../../components/Button.js';
import { ConfirmDialog } from '../../components/Dialog.js';
import { PasswordField, SegmentedControl } from '../../components/Field.js';
import { PasswordReveal } from '../../components/PasswordReveal.js';
import { useToast } from '../../components/Toast.js';
import { useT } from '../../i18n/index.js';
import { sysAdminPasswordKey } from '../../lib/sysAdminPassword.js';

export interface PasswordChoice {
  mode: 'generate' | 'typed';
  typed: string;
}

export const GENERATE: PasswordChoice = { mode: 'generate', typed: '' };

/** The request body for a choice, or null while a typed password isn't valid yet. */
export function passwordBody(
  choice: PasswordChoice,
  /** Whose it is, when they are a SYS_ADMIN and it must meet stricter rules (spec §4.3). */
  sysAdmin: PasswordOwner | null,
): NewPassword | null {
  if (choice.mode === 'generate') return { generate: true };
  if (sysAdmin && sysAdminPasswordKey(choice.typed, sysAdmin)) return null;
  return Password.safeParse(choice.typed).success ? { password: choice.typed } : null;
}

export function PasswordChoiceFields({
  value,
  onChange,
  name,
  sysAdmin,
}: {
  value: PasswordChoice;
  onChange: (choice: PasswordChoice) => void;
  name: string;
  sysAdmin: PasswordOwner | null;
}) {
  const t = useT();
  const invalid =
    value.mode === 'typed' && value.typed !== '' && passwordBody(value, sysAdmin) === null;
  const problem = sysAdmin && sysAdminPasswordKey(value.typed, sysAdmin);
  return (
    <>
      <SegmentedControl<PasswordChoice['mode']>
        legend={t('userForm.password')}
        name={name}
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
        options={[
          { value: 'generate', label: t('userForm.generate') },
          { value: 'typed', label: t('userForm.typed') },
        ]}
      />
      {value.mode === 'typed' && (
        <PasswordField
          label={t('userForm.password')}
          hint={t(sysAdmin ? 'password.sysAdminHint' : 'register.passwordHint')}
          autoComplete="new-password"
          value={value.typed}
          onChange={(e) => onChange({ ...value, typed: e.target.value })}
          error={invalid ? t(problem ?? 'register.badPassword') : null}
        />
      )}
    </>
  );
}

function ownerOf(user: AdminUser): PasswordOwner {
  return { name: user.profile.name, username: user.username, email: user.email };
}

/** "設定密碼" for one user: choose, confirm, and show a generated password once. */
export function SetPasswordButton({ user, small = false }: { user: AdminUser; small?: boolean }) {
  const t = useT();
  const toast = useToast();
  const sysAdmin = user.isSysAdmin ? ownerOf(user) : null;
  const set = useSetPassword(user.id);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<PasswordChoice>(GENERATE);
  const [revealed, setRevealed] = useState<string | null>(null);
  const body = passwordBody(choice, sysAdmin);

  return (
    <>
      <Button small={small} variant="primary" onClick={() => setOpen(true)}>
        {t('users.setPassword')}
      </Button>
      <ConfirmDialog
        open={open}
        title={`${t('userForm.newPassword')}: ${user.displayName}`}
        onCancel={() => setOpen(false)}
        actions={
          <>
            <Button onClick={() => setOpen(false)}>{t('common.cancel')}</Button>
            <Button
              variant="primary"
              disabled={!body || set.isPending}
              onClick={() =>
                body &&
                set.mutate(body, {
                  onSuccess: ({ generatedPassword }) => {
                    setOpen(false);
                    setChoice(GENERATE);
                    if (generatedPassword) setRevealed(generatedPassword);
                    else toast.show(t('password.set'));
                  },
                  onError: toast.showError,
                })
              }
            >
              {t('users.setPassword')}
            </Button>
          </>
        }
      >
        <p>{t('userForm.passwordNote')}</p>
        <PasswordChoiceFields
          value={choice}
          onChange={setChoice}
          name={`password-${user.id}`}
          sysAdmin={sysAdmin}
        />
      </ConfirmDialog>
      <PasswordReveal password={revealed} onClose={() => setRevealed(null)} />
    </>
  );
}
