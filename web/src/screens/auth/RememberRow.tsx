import { CheckboxRow } from '../../components/Field.js';
import { useI18n } from '../../i18n/index.js';

/** "Remember this device", wherever someone signs in. */
export function RememberRow({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const { t } = useI18n();
  return (
    <CheckboxRow
      label={t('auth.remember')}
      hint={t('auth.rememberHint')}
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  );
}
