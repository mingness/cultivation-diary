/**
 * The profile (spec §4.4, D49): photo (300 × 300, made in the browser; initials without one), a Name and a way to
 * reach the person, email or phone, both required; and a City (D56), if they like.
 */
import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ErrorCode, shownName } from '@diary/shared';
import { useSaveProfile } from '../../api/account.js';
import { ApiError } from '../../api/client.js';
import { useMe } from '../../api/session.js';
import { Avatar } from '../../components/Avatar.js';
import { Button } from '../../components/Button.js';
import { TextField } from '../../components/Field.js';
import { Notice } from '../../components/Notice.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { prepareAvatar } from '../../lib/avatar.js';
import { ContactFields, contactOf, contactProblem, contactToSave } from './ContactFields.js';
import styles from './AccountScreen.module.css';

export function ProfileSection() {
  const { t, tError } = useI18n();
  const me = useMe();
  const toast = useToast();
  const save = useSaveProfile();
  const [name, setName] = useState(me.profile.name);
  const [city, setCity] = useState(me.profile.city);
  const [photo, setPhoto] = useState(me.profile.photo);
  const [contact, setContact] = useState(() =>
    contactOf(me.email, me.profile.phone, me.profile.contact),
  );
  const [checked, setChecked] = useState(false);

  async function choosePhoto(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      setPhoto(await prepareAvatar(file));
    } catch {
      toast.show(t('editor.imageUnreadable'));
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setChecked(true);
    if (name.trim() === '' || contactProblem(contact)) return;
    const { email, phone, via } = contactToSave(contact);
    save.mutate(
      { email, profile: { name: name.trim(), city: city.trim(), phone, photo, contact: via } },
      {
        onSuccess: () => {
          setContact(contactOf(email, phone, via));
          toast.show(t('account.profileSaved'));
        },
      },
    );
  }

  const error = save.error instanceof ApiError ? save.error : null;
  return (
    <section className={styles.section} aria-labelledby="profile-heading">
      <h2 id="profile-heading">{t('account.profile')}</h2>
      <form className={styles.form} onSubmit={submit} noValidate>
        <div className={styles.photoRow}>
          <Avatar photo={photo} name={shownName({ name }, me.username)} />
          <label className={styles.fileButton}>
            {t('userForm.choosePhoto')}
            <input
              type="file"
              accept="image/*"
              className="visually-hidden"
              onChange={(e) => void choosePhoto(e)}
            />
          </label>
          {photo && (
            <Button small variant="quiet" onClick={() => setPhoto(null)}>
              {t('userForm.removePhoto')}
            </Button>
          )}
        </div>
        <TextField
          label={t('profile.name')}
          hint={t('profile.nameHint')}
          required
          autoComplete="name"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={
            checked && name.trim() === '' ? t('auth.required', { field: t('profile.name') }) : null
          }
        />
        <TextField
          label={t('profile.city')}
          hint={t('profile.cityHint')}
          optional
          autoComplete="address-level2"
          maxLength={100}
          value={city}
          onChange={(e) => setCity(e.target.value)}
        />
        <ContactFields
          value={contact}
          onChange={setContact}
          checked={checked}
          emailError={error?.code === ErrorCode.EmailTaken ? tError(error.code) : null}
          alertsByEmail={me.role === 'SYS_ADMIN'}
        />
        {error && error.code !== ErrorCode.EmailTaken && (
          <Notice kind="error" requestId={error.requestId}>
            {tError(error.code)}
          </Notice>
        )}
        <div>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            {t('account.saveProfile')}
          </Button>
        </div>
      </form>
    </section>
  );
}
