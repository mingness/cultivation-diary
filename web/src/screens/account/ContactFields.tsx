/**
 * One way to reach a person (2026-12-10): Email (the default) or Phone, with only the chosen field shown. Saving
 * keeps only the chosen one and clears the other (`contactToSave`), so the app holds no more than it needs. Used on
 * the account page and in the admin's user form.
 */
import { useId } from 'react';
import { Email, isPhone } from '@diary/shared';
import { SegmentedControl, TextField } from '../../components/Field.js';
import { useT } from '../../i18n/index.js';
import styles from './AccountScreen.module.css';

export type ContactWay = 'email' | 'phone';

export interface Contact {
  via: ContactWay;
  /** Both are kept while the form is open, so switching back doesn't lose what was typed. */
  email: string;
  phone: string;
}

/** The form's starting state: Phone only for someone who gave a phone and no email. */
export function contactOf(email: string | null, phone: string): Contact {
  return { via: phone && !email ? 'phone' : 'email', email: email ?? '', phone };
}

/** What is saved: the chosen way, and the other cleared. */
export function contactToSave(contact: Contact): { email: string | null; phone: string } {
  return contact.via === 'email'
    ? { email: contact.email.trim() || null, phone: '' }
    : { email: null, phone: contact.phone.trim() };
}

/** Whether the chosen field holds something that can't be saved. */
export function contactBad(contact: Contact): boolean {
  const value = (contact.via === 'email' ? contact.email : contact.phone).trim();
  if (value === '') return false;
  return contact.via === 'email' ? !Email.safeParse(value).success : !isPhone(value);
}

export function ContactFields({
  value,
  onChange,
  checked,
  emailError,
  alertsByEmail,
}: {
  value: Contact;
  onChange: (next: Contact) => void;
  /** The form was submitted once, so a bad value says so. */
  checked: boolean;
  /** The server's refusal of the email (already taken), if any. */
  emailError: string | null;
  /** The person is a SYS_ADMIN: alerts go to their email, and choosing Phone means none. */
  alertsByEmail: boolean;
}) {
  const t = useT();
  const name = useId();
  const bad = checked && contactBad(value);
  return (
    <div className={styles.contact}>
      <SegmentedControl<ContactWay>
        legend={t('contact.label')}
        name={name}
        value={value.via}
        onChange={(via) => onChange({ ...value, via })}
        options={[
          { value: 'email', label: t('register.email') },
          { value: 'phone', label: t('register.phone') },
        ]}
      />
      <p className={styles.muted}>{t('contact.hint')}</p>
      {value.via === 'email' ? (
        <TextField
          label={t('register.email')}
          optional
          type="email"
          autoComplete="email"
          maxLength={200}
          value={value.email}
          onChange={(e) => onChange({ ...value, email: e.target.value })}
          error={emailError ?? (bad ? t('register.badEmail') : null)}
        />
      ) : (
        <>
          <TextField
            label={t('register.phone')}
            optional
            type="tel"
            autoComplete="tel"
            maxLength={30}
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
            error={bad ? t('register.badPhone') : null}
          />
          {alertsByEmail && <p className={styles.muted}>{t('contact.noAlerts')}</p>}
        </>
      )}
    </div>
  );
}
