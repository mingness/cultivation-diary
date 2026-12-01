/**
 * The leader's calendar (spec §6.3): Chinese weekday headers, today ringed, the chosen day filled, and a dot on
 * days with submitted entries. A real table of buttons, each named with its date and entry count.
 * 課堂 also marks announcements, in their own colour beside the entries' dot, with a legend under the grid.
 */
import { useI18n } from '../i18n/index.js';
import { formatDiaryDate, formatMonth, monthGrid, shiftMonth, weekdayNames } from '../lib/dates.js';
import { Button } from './Button.js';
import styles from './Calendar.module.css';

interface CalendarProps {
  month: string;
  onMonthChange: (month: string) => void;
  today: string;
  selected: string | null;
  /** Entries per day (the blue dot). */
  counts: Readonly<Record<string, number>>;
  /** Announcements per day (a dot in the 公告 chip's colour). */
  announcementCounts?: Readonly<Record<string, number>>;
  /** Names the two dots under the grid, when both kinds can appear. */
  legend?: { announcements: string; entries: string } | undefined;
  /** Each day button's accessible name; by default its date and entry count. */
  dayLabel?: (date: string) => string;
  onSelect: (date: string) => void;
}

export function Calendar({
  month,
  onMonthChange,
  today,
  selected,
  counts,
  announcementCounts = {},
  legend,
  dayLabel,
  onSelect,
}: CalendarProps) {
  const { t, lang } = useI18n();
  const defaultLabel = (date: string) =>
    counts[date]
      ? t('review.dayCount', { date: formatDiaryDate(date, lang), n: counts[date] })
      : t('review.dayNone', { date: formatDiaryDate(date, lang) });
  return (
    <section className={styles.calendar} aria-label={t('review.calendar')}>
      <div className={styles.head}>
        <Button
          variant="quiet"
          aria-label={t('month.prev')}
          onClick={() => onMonthChange(shiftMonth(month, -1))}
        >
          <span aria-hidden="true">‹</span>
        </Button>
        <h2 className={styles.month} aria-live="polite">
          {formatMonth(month, lang)}
        </h2>
        <Button
          variant="quiet"
          aria-label={t('month.next')}
          onClick={() => onMonthChange(shiftMonth(month, 1))}
        >
          <span aria-hidden="true">›</span>
        </Button>
      </div>
      <table className={styles.grid}>
        <thead>
          <tr>
            {weekdayNames(lang).map((name) => (
              <th key={name} scope="col">
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthGrid(month).map((week, i) => (
            <tr key={i}>
              {week.map((date, j) => (
                <td key={j}>
                  {date && (
                    <button
                      type="button"
                      className={[
                        styles.day,
                        date === today && styles.today,
                        date === selected && styles.selected,
                      ]
                        .filter(Boolean)
                        .join(' ')}
                      aria-pressed={date === selected}
                      aria-current={date === today ? 'date' : undefined}
                      aria-label={(dayLabel ?? defaultLabel)(date)}
                      onClick={() => onSelect(date)}
                    >
                      {Number(date.slice(8))}
                      {announcementCounts[date] || counts[date] ? (
                        <span className={styles.dots} aria-hidden="true">
                          {announcementCounts[date] ? (
                            <span
                              className={`${styles.dot} ${styles.announcementDot}`}
                              data-mark="announcement"
                            />
                          ) : null}
                          {counts[date] ? <span className={styles.dot} data-mark="entry" /> : null}
                        </span>
                      ) : null}
                    </button>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {legend && (
        <p className={styles.legend} aria-hidden="true">
          <span>
            <span className={`${styles.dot} ${styles.announcementDot}`} />
            {legend.announcements}
          </span>
          <span>
            <span className={styles.dot} />
            {legend.entries}
          </span>
        </p>
      )}
    </section>
  );
}
