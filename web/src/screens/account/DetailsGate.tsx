/**
 * The first screen for someone whose details are incomplete (spec §4.2): Name, city and a way to reach them, then the code
 * that confirms their email. Decided once, when the app opens or they sign in, so it never takes the place of a screen
 * someone is writing on.
 */
import { useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { ErrorCode } from '@diary/shared';
import { useSaveProfile } from '../../api/account.js';
import { ApiError } from '../../api/client.js';
import type { Session } from '../../api/session.js';
import { AuthLayout } from '../../components/AuthLayout.js';
import { Button } from '../../components/Button.js';
import { TextField } from '../../components/Field.js';
import { ApiNotice } from '../../components/Notice.js';
import { useI18n } from '../../i18n/index.js';
import { confirmLaterAt, emailToConfirm, missingStep, setConfirmLater } from '../../lib/details.js';
import { ConfirmEmail } from './ConfirmEmail.js';
import { ContactFields, contactOf, contactProblem, contactToSave } from './ContactFields.js';
import styles from './AccountScreen.module.css';
import { useLogout } from './useLogout.js';

type Ready = Extract<Session, { status: 'ready' }>;

export function DetailsGate({ session, children }: { session: Ready; children: ReactNode }) {
  const { t } = useI18n();
  const logout = useLogout();
  const [opened] = useState(() => ({ at: Date.now(), laterAt: confirmLaterAt() }));
  const step = missingStep(session, opened.laterAt, opened.at);
  const [open, setOpen] = useState(step !== null);
  /** Back to the form from the confirming step, to correct the email. */
  const [editing, setEditing] = useState(false);
  // Complete: from here on it stays away, whatever changes later.
  if (open && step === null) setOpen(false);
  if (!open || step === null) return <>{children}</>;

  const email = emailToConfirm(session.me);
  return (
    <AuthLayout>
      {step === 'confirm' && email !== null && !editing ? (
        <>
          <h1>{t('confirmEmail.title')}</h1>
          <ConfirmEmail email={email} onDone={() => setOpen(false)}>
            <div className={styles.gateActions}>
              <Button variant="quiet" onClick={() => setEditing(true)}>
                {t('confirmEmail.change')}
              </Button>
              <Button
                variant="quiet"
                onClick={() => {
                  setConfirmLater(Date.now());
                  setOpen(false);
                }}
              >
                {t('password.later')}
              </Button>
            </div>
          </ConfirmEmail>
        </>
      ) : (
        <>
          <DetailsForm me={session.me} onSaved={() => setEditing(false)} />
          <div className={styles.gateActions}>
            <Button variant="quiet" onClick={logout.run} disabled={logout.isPending}>
              {t('account.logout')}
            </Button>
          </div>
        </>
      )}
    </AuthLayout>
  );
}

function DetailsForm({ me, onSaved }: { me: Ready['me']; onSaved: () => void }) {
  const { t, tError } = useI18n();
  const save = useSaveProfile();
  const [name, setName] = useState(me.profile.name);
  const [city, setCity] = useState(me.profile.city);
  const [contact, setContact] = useState(() =>
    contactOf(me.pendingEmail ?? me.email, me.profile.phone, me.profile.contact),
  );
  const [checked, setChecked] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (!name.trim() || !city.trim() || contactProblem(contact)) return;
    const { email, phone, via } = contactToSave(contact);
    save.mutate(
      {
        email,
        profile: { ...me.profile, name: name.trim(), city: city.trim(), phone, contact: via },
      },
      { onSuccess: onSaved },
    );
  }

  const taken = save.error instanceof ApiError && save.error.code === ErrorCode.EmailTaken;
  const required = (value: string, field: string) =>
    checked && !value.trim() ? t('auth.required', { field }) : null;
  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <h1>{t('details.title')}</h1>
      <p className={styles.muted}>{t('details.intro')}</p>
      <TextField
        label={t('profile.name')}
        hint={t('profile.nameHint')}
        required
        autoComplete="name"
        maxLength={100}
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={required(name, t('profile.name'))}
      />
      <TextField
        label={t('profile.city')}
        hint={t('profile.cityHint')}
        required
        autoComplete="address-level2"
        maxLength={100}
        value={city}
        onChange={(e) => setCity(e.target.value)}
        error={required(city, t('profile.city'))}
      />
      <ContactFields
        value={contact}
        onChange={setContact}
        checked={checked}
        emailError={taken ? tError(ErrorCode.EmailTaken) : null}
        alertsByEmail={me.isSysAdmin}
      />
      <ApiNotice error={taken ? null : save.error} />
      <Button type="submit" variant="primary" wide disabled={save.isPending}>
        {t('auth.continue')}
      </Button>
    </form>
  );
}
