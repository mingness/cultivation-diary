/**
 * How to reach a person (D49): Email (the default) or Phone, with only the chosen field shown, and required. The
 * other one, if given before, is kept as it was saved, so switching back doesn't mean typing it again. Used on the
 * account page and in the admin's user form, where it may be left empty (`optional`).
 */
import { useId } from 'react';
import { Email, isPhone } from '@diary/shared';
import { SegmentedControl, TextField } from '../../components/Field.js';
import { useT } from '../../i18n/index.js';
import styles from './AccountScreen.module.css';

export type ContactWay = 'email' | 'phone';

export interface Contact {
  via: ContactWay;
  email: string;
  phone: string;
  /** As last saved: what is kept for the way not chosen, whatever was typed into it meanwhile. */
  saved: { email: string; phone: string };
}

export function contactOf(email: string | null, phone: string, via: ContactWay): Contact {
  const saved = { email: email ?? '', phone };
  return { via, ...saved, saved };
}

/** What is saved: the chosen way as typed, the other as it was. */
export function contactToSave(contact: Contact): {
  email: string | null;
  phone: string;
  via: ContactWay;
} {
  const email = contact.via === 'email' ? contact.email.trim() : contact.saved.email;
  const phone = contact.via === 'phone' ? contact.phone.trim() : contact.saved.phone;
  return { email: email || null, phone, via: contact.via };
}

/** Why the chosen field can't be saved, if it can't: empty (unless `optional`), or not an email address / phone number. */
export function contactProblem(contact: Contact, optional = false): 'missing' | 'bad' | null {
  const value = (contact.via === 'email' ? contact.email : contact.phone).trim();
  if (value === '') return optional ? null : 'missing';
  const ok = contact.via === 'email' ? Email.safeParse(value).success : isPhone(value);
  return ok ? null : 'bad';
}

export function ContactFields({
  value,
  onChange,
  checked,
  emailError,
  alertsByEmail,
  optional = false,
}: {
  value: Contact;
  onChange: (next: Contact) => void;
  /** The form was submitted once, so a missing or bad value says so. */
  checked: boolean;
  /** The server's refusal of the email (already taken), if any. */
  emailError: string | null;
  /** The person is a SYS_ADMIN: alerts go to their email, so Phone without one means none. */
  alertsByEmail: boolean;
  /** An admin creating or editing an account may not know how to reach the person yet. */
  optional?: boolean;
}) {
  const t = useT();
  const name = useId();
  const problem = checked ? contactProblem(value, optional) : null;
  const message =
    problem === 'missing'
      ? t('auth.required', {
          field: t(value.via === 'email' ? 'register.email' : 'register.phone'),
        })
      : problem === 'bad'
        ? t(value.via === 'email' ? 'register.badEmail' : 'register.badPhone')
        : null;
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
      {value.via === 'email' ? (
        <TextField
          label={t('register.email')}
          {...(optional ? { optional: true } : { required: true })}
          type="email"
          autoComplete="email"
          maxLength={200}
          value={value.email}
          onChange={(e) => onChange({ ...value, email: e.target.value })}
          error={emailError ?? message}
        />
      ) : (
        <>
          <TextField
            label={t('register.phone')}
            {...(optional ? { optional: true } : { required: true })}
            type="tel"
            autoComplete="tel"
            maxLength={30}
            value={value.phone}
            onChange={(e) => onChange({ ...value, phone: e.target.value })}
            error={message}
          />
          {alertsByEmail && !value.saved.email && (
            <p className={styles.muted}>{t('contact.noAlerts')}</p>
          )}
        </>
      )}
    </div>
  );
}
