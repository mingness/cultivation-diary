/**
 * Class (班級; FRONTEND.md §4.9, spec §6.7): class admins' announcements and the entries members shared, one
 * month at a time as one feed. Pinned announcements and pinned entries (D36) sit above it in every month; a
 * class admin's own announcement drafts above that.
 * The type filter, day and author live in the address, so a filtered view can be shared or returned to. The
 * calendar shows under every type, with a dot of its own colour for each kind; the day narrows announcements
 * and shared entries alike, the author shared entries only. Pinned announcements stay above whatever the day,
 * so they get no dot.
 */
import { Link, useSearchParams } from 'react-router';
import { isClassAdmin, type AnnouncementSummary } from '@diary/shared';
import { useAnnouncements } from '../../api/announcements.js';
import { useOpenDocuments } from '../../api/diary.js';
import { useMe } from '../../api/session.js';
import { Button, buttonClass } from '../../components/Button.js';
import { Calendar } from '../../components/Calendar.js';
import { Chip } from '../../components/Chip.js';
import { SegmentedControl } from '../../components/Field.js';
import { FilterLayout } from '../../components/FilterLayout.js';
import { Icon } from '../../components/Icon.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { useI18n } from '../../i18n/index.js';
import {
  beijingDate,
  beijingMonth,
  formatDiaryDate,
  formatMonth,
  parseMonth,
} from '../../lib/dates.js';
import { FeedEntry, WhenNear } from '../diary/EntryFeed.js';
import feedStyles from '../diary/EntryFeed.module.css';
import { authorsOf, dayCounts, feedSections, type Author } from '../diary/openFilter.js';
import { AnnouncementCard, editPath } from './AnnouncementCard.js';
import {
  announcementDayCounts,
  announcementsOn,
  classFeed,
  parseClassType,
  type ClassType,
} from './rules.js';
import styles from './class.module.css';

const TYPE_LABEL = {
  all: 'class.typeAll',
  announcements: 'class.typeAnnouncements',
  diaries: 'class.typeDiaries',
} as const;

const EMPTY_MONTH = {
  all: 'class.empty',
  announcements: 'class.emptyAnnouncements',
  diaries: 'open.empty',
} as const;

const NO_MATCH = {
  all: 'class.noMatch',
  announcements: 'class.noMatchAnnouncements',
  diaries: 'open.noMatch',
} as const;

/** A day's name on the calendar when it has nothing the type filter shows. */
const EMPTY_DAY = {
  all: 'class.dayNone',
  announcements: 'class.dayNoAnnouncements',
  diaries: 'review.dayNone',
} as const;

export function ClassScreen() {
  const { t, lang } = useI18n();
  const me = useMe();
  const canPost = isClassAdmin(me.role);
  const [params, setParams] = useSearchParams();
  const month = parseMonth(params.get('month')) ?? beijingMonth(new Date());
  const type = parseClassType(params.get('type'));
  const withEntries = type !== 'announcements';
  const withAnnouncements = type !== 'diaries';
  const date = params.get('date')?.startsWith(month) ? params.get('date') : null;
  const user = withEntries ? params.get('user') : null;

  const entries = useOpenDocuments(month, withEntries);
  const announcements = useAnnouncements(month, withAnnouncements);
  const rows = withEntries ? (entries.data?.documents ?? []) : [];
  const authors = authorsOf(rows);
  const author = authors.find((a) => a.id === user) ?? null;
  // Unfiltered, pinned entries head the page and leave the month below; filtered, they show where they fall.
  const sections = feedSections(rows, withEntries ? (entries.data?.pinned ?? []) : [], {
    date,
    user: author ? user : null,
  });
  const list = withAnnouncements ? announcements.data : undefined;
  const pinned = list?.pinned ?? [];
  const drafts = list?.drafts ?? [];
  const monthAnnouncements = list?.announcements ?? [];
  const feed = classFeed(announcementsOn(monthAnnouncements, date), sections.rows);
  const entryCounts = dayCounts(rows);
  const announcementCounts = announcementDayCounts(monthAnnouncements);

  function dayLabel(day: string) {
    const when = formatDiaryDate(day, lang);
    const a = announcementCounts[day] ?? 0;
    const n = entryCounts[day] ?? 0;
    if (a && n) return t('class.dayBoth', { date: when, a, n });
    if (a) return t('class.dayAnnouncements', { date: when, n: a });
    if (n) return t('review.dayCount', { date: when, n });
    return t(EMPTY_DAY[type], { date: when });
  }

  function set(next: {
    month?: string;
    type?: ClassType;
    date?: string | null;
    user?: string | null;
  }) {
    const values: Record<string, string> = { month: next.month ?? month };
    const nextType = next.type ?? type;
    const nextDate = next.date === undefined ? date : next.date;
    const nextUser = next.user === undefined ? user : next.user;
    if (nextType !== 'all') values.type = nextType;
    if (nextDate && nextDate.startsWith(values.month ?? '')) values.date = nextDate;
    if (nextUser) values.user = nextUser;
    setParams(values, { replace: true });
  }

  const filtered = date !== null || author !== null;
  const summary = [
    formatMonth(month, lang),
    t(TYPE_LABEL[type]),
    date ? formatDiaryDate(date, lang) : null,
    author?.name ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  const filters = (
    <>
      <SegmentedControl<ClassType>
        legend={t('class.type')}
        name="class-type"
        options={(['all', 'announcements', 'diaries'] as const).map((value) => ({
          value,
          label: t(TYPE_LABEL[value]),
        }))}
        value={type}
        onChange={(value) => set({ type: value })}
      />
      <Calendar
        month={month}
        onMonthChange={(m) => set({ month: m, date: null })}
        today={beijingDate(new Date())}
        selected={date}
        counts={entryCounts}
        announcementCounts={announcementCounts}
        legend={
          type === 'all'
            ? { announcements: t('class.typeAnnouncements'), entries: t('class.typeDiaries') }
            : undefined
        }
        dayLabel={dayLabel}
        onSelect={(d) => set({ date: d === date ? null : d })}
      />
      {withEntries && (
        <Authors
          authors={authors}
          selected={author?.id ?? null}
          onSelect={(id) => set({ user: id === user ? null : id })}
        />
      )}
      {filtered && (
        <Button small variant="quiet" onClick={() => set({ date: null, user: null })}>
          {t('open.clear')}
        </Button>
      )}
    </>
  );

  const pending =
    (withEntries && entries.isPending) || (withAnnouncements && announcements.isPending);
  const failed =
    withEntries && entries.isError
      ? entries
      : withAnnouncements && announcements.isError
        ? announcements
        : null;
  const monthEmpty = rows.length === 0 && monthAnnouncements.length === 0;
  // Everything this month is pinned above: nothing to repeat, and nothing missing either.
  const allPinned = !monthEmpty && !filtered && feed.length === 0;

  let content;
  if (pending) content = <LoadingState />;
  else if (failed) {
    content = <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />;
  } else {
    content = (
      <>
        {drafts.length > 0 && <Drafts drafts={drafts} />}
        {pinned.length + sections.pinned.length > 0 && (
          <section className={styles.group} aria-labelledby="class-pinned">
            <h2 id="class-pinned" className={styles.groupHeading}>
              <Icon name="pin" />
              {t('class.pinned')}
            </h2>
            <ol className={feedStyles.feed}>
              {pinned.map((a) => (
                <AnnouncementItem key={a.id} announcement={a} level={3} />
              ))}
              {sections.pinned.map((row) => (
                <li key={row.id} className={feedStyles.item}>
                  <WhenNear title={row.title || t('entry.untitled')} level={3}>
                    <FeedEntry id={row.id} context="read" level={3} />
                  </WhenNear>
                </li>
              ))}
            </ol>
          </section>
        )}
        {feed.length > 0 ? (
          <>
            <ol className={feedStyles.feed}>
              {feed.map((item) =>
                item.kind === 'announcement' ? (
                  <AnnouncementItem key={item.row.id} announcement={item.row} level={2} />
                ) : (
                  <li key={item.row.id} className={feedStyles.item}>
                    <WhenNear title={item.row.title || t('entry.untitled')} level={2}>
                      <FeedEntry id={item.row.id} context="read" level={2} />
                    </WhenNear>
                  </li>
                ),
              )}
            </ol>
            <p className={feedStyles.end}>{t('reading.end')}</p>
          </>
        ) : allPinned ? null : (
          <EmptyState title={t(monthEmpty ? EMPTY_MONTH[type] : NO_MATCH[type])} />
        )}
      </>
    );
  }

  return (
    <FilterLayout title={t('class.title')} summary={summary} filters={filters}>
      {canPost && (
        <div className={styles.top}>
          <Link to={editPath('new')} className={buttonClass('primary', { small: true })}>
            <Icon name="pen" />
            {t('class.write')}
          </Link>
        </div>
      )}
      {content}
    </FilterLayout>
  );
}

function AnnouncementItem({
  announcement,
  level,
}: {
  announcement: AnnouncementSummary;
  level: 2 | 3;
}) {
  const { t } = useI18n();
  return (
    <li className={`${feedStyles.item} ${styles.announcement}`}>
      <WhenNear title={announcement.title || t('entry.untitled')} level={level}>
        <AnnouncementCard id={announcement.id} unread={announcement.unread} level={level} />
      </WhenNear>
    </li>
  );
}

/** A leader's unpublished announcements: only they see them, so just a way back into the editor. */
function Drafts({ drafts }: { drafts: readonly AnnouncementSummary[] }) {
  const { t } = useI18n();
  return (
    <section className={styles.group} aria-labelledby="class-drafts">
      <h2 id="class-drafts" className={styles.groupHeading}>
        {t('class.drafts')}
      </h2>
      <ul className={styles.drafts}>
        {drafts.map((d) => (
          <li key={d.id} className={styles.draft}>
            <Chip tone="amber">{t('class.draftChip')}</Chip>
            <Link to={editPath(d.id)}>{d.title || t('entry.untitled')}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Authors({
  authors,
  selected,
  onSelect,
}: {
  authors: readonly Author[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  const { t } = useI18n();
  if (authors.length === 0) return null;
  return (
    <section className={styles.authors} aria-labelledby="open-authors">
      <h2 id="open-authors" className={styles.authorsHeading}>
        {t('open.authors')}
      </h2>
      <ul className={styles.authorList}>
        {authors.map((a) => (
          <li key={a.id}>
            <button
              type="button"
              className={styles.author}
              aria-pressed={a.id === selected}
              onClick={() => onSelect(a.id)}
            >
              <span>{a.name}</span>
              <span className={styles.count}>{a.entries}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
