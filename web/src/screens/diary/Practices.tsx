/**
 * Practices (D59): what a Diary entry touches on, chosen from one list for everyone (`shared/src/practices.ts`). The
 * names are long, so the editor lists them one to a row in a section that folds, and an entry shows its first few.
 */
import { useId, useState } from 'react';
import { inListOrder, PRACTICES, type Practice } from '@diary/shared';
import { Button } from '../../components/Button.js';
import { Chip } from '../../components/Chip.js';
import { Icon } from '../../components/Icon.js';
import { useT, type MessageKey } from '../../i18n/index.js';
import styles from './Practices.module.css';

const nameKey = (p: Practice): MessageKey => `practice.${p}`;

/** How many an entry shows before folding the rest away. */
const SHOWN = 3;

export interface PracticeChoice {
  readonly chosen: readonly Practice[];
  readonly onChange: (chosen: Practice[]) => void;
}

/** The whole list, one row each; any number may be ticked. */
export function PracticeChecklist({
  chosen,
  onChange,
  scrolls = false,
}: PracticeChoice & {
  /** Keeps to part of the screen and scrolls by itself, so a dialog's buttons stay in view. */
  scrolls?: boolean;
}) {
  const t = useT();
  return (
    <fieldset className={styles.group}>
      <legend className={styles.question}>{t('practice.ask')}</legend>
      <div className={scrolls ? styles.scrolls : styles.options}>
        {PRACTICES.map((p) => (
          <label key={p} className={styles.option}>
            <input
              type="checkbox"
              checked={chosen.includes(p)}
              onChange={(e) =>
                onChange(e.target.checked ? [...chosen, p] : chosen.filter((c) => c !== p))
              }
            />
            <span>{t(nameKey(p))}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The editor's section: the whole list, in the page and open at first, so it can't be missed. It folds to the
 * choices (or the question, while there are none). An entry that already has some opens folded: that writer has answered.
 */
export function PracticePicker({ chosen, onChange }: PracticeChoice) {
  const t = useT();
  const [open, setOpen] = useState(chosen.length === 0);
  const headingId = useId();
  return (
    <section className={styles.picker} aria-labelledby={headingId}>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className={styles.summary}>
          <span className={styles.chevron}>
            <Icon name="forward" size="1em" />
          </span>
          <h2 id={headingId} className={styles.label}>
            {t('practice.label')}
          </h2>
        </summary>
        <PracticeChecklist chosen={chosen} onChange={onChange} />
      </details>
      {!open &&
        (chosen.length > 0 ? (
          <Names practices={inListOrder(chosen)} />
        ) : (
          <p className={styles.question}>{t('practice.ask')}</p>
        ))}
    </section>
  );
}

/** An entry's practices, as its readers see them: the first few, and a button for the rest. */
export function PracticeList({ practices }: { practices: readonly Practice[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Also leaves out any this version of the app doesn't know yet (an installed app can be old).
  const known = inListOrder(practices);
  if (known.length === 0) return null;
  const hidden = known.length - SHOWN;
  return (
    <div className={styles.list}>
      <Names practices={open ? known : known.slice(0, SHOWN)} />
      {hidden > 0 && (
        <Button small variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? t('homework.showLess') : t('practice.more', { n: hidden })}
        </Button>
      )}
    </div>
  );
}

function Names({ practices }: { practices: readonly Practice[] }) {
  const t = useT();
  return (
    <ul className={styles.names} aria-label={t('practice.label')}>
      {practices.map((p) => (
        <li key={p}>
          <Chip>{t(nameKey(p))}</Chip>
        </li>
      ))}
    </ul>
  );
}
