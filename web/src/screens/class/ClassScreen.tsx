/**
 * Community (社群; FRONTEND.md §4.9, spec §6.7, D42): a tab for each of my classes and one for Everyone (D53). A tab
 * holds its announcements, homework prompts and the entries members shared,
 * one month at a time as one feed. Pinned announcements sit above it in every month; a class admin's own
 * announcement drafts above that, and above everything the homework I still have to do (To do, D42), which
 * shows nowhere else until I answer or hide it.
 *
 * Class admins also review here (D42 merged 批閱 into Class): entries show with the other class admins'
 * comments, my comment and Stop sharing; Unread lists what they haven't read yet, paged, in place of the month;
 * and a COURSE_LEADER has To leaders, the month's entries sent to leaders alone, which show nowhere else.
 *
 * What someone may do in a tab follows their role in that class, not their highest one. Everyone has no homework,
 * so no To do, and nothing is sent to its leaders alone.
 *
 * The tab and filters live in the address, so a filtered view can be shared or returned to. The calendar shows under
 * every type, with a dot of its own colour for each kind; the day narrows announcements and entries alike, the
 * author entries only. Pinned announcements stay above whatever the day, so they get no dot.
 */
import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { AnnouncementSummary, MyClass } from '@diary/shared';
import { useAnnouncements, useOpenHomework } from '../../api/announcements.js';
import { useOpenDocuments } from '../../api/diary.js';
import { useLeaderDocuments, useUnreadCount } from '../../api/leader.js';
import { useFreshSession } from '../../api/session.js';
import { Button, buttonClass } from '../../components/Button.js';
import { Calendar } from '../../components/Calendar.js';
import { Chip } from '../../components/Chip.js';
import { SegmentedControl } from '../../components/Field.js';
import { FilterLayout } from '../../components/FilterLayout.js';
import { Icon } from '../../components/Icon.js';
import { Notice } from '../../components/Notice.js';
import { Pagination } from '../../components/Pagination.js';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.js';
import { changes, UnsavedGuard } from '../../components/UnsavedGuard.js';
import { useI18n } from '../../i18n/index.js';
import { formatDiaryDate, formatMonth, parseMonth, userDay, userMonth } from '../../lib/dates.js';
import { DownloadButton } from '../download/DownloadButton.js';
import { EntryFeed, FeedEntry, WhenNear } from '../diary/EntryFeed.js';
import feedStyles from '../diary/EntryFeed.module.css';
import { writePref } from '../../lib/storage.js';
import { applyFilter, authorsOf, dayCounts, type Author } from '../diary/openFilter.js';
import { FoldableAnnouncement } from './AnnouncementCard.js';
import { ClassTabs } from './ClassTabs.js';
import { announcementEditPath, membersPath } from './paths.js';
import { runs, TAB_PREF, usePlaceNames, useTab } from './places.js';
import { ToDo } from './ToDo.js';
import { WriteInClass } from './WriteInClass.js';
import {
  announcementDayCounts,
  announcementsOfType,
  announcementsOn,
  classFeed,
  classTypesFor,
  parseClassType,
  withoutToDo,
  typeShows,
  type ClassEntryRow,
  type ClassType,
} from './rules.js';
import styles from './class.module.css';

const TYPE_LABEL = {
  all: 'class.typeAll',
  announcements: 'class.typeAnnouncements',
  homework: 'class.typeHomework',
  diaries: 'class.typeDiaries',
  leaders: 'class.typeLeaders',
} as const;

const EMPTY_MONTH = {
  all: 'class.empty',
  announcements: 'class.emptyAnnouncements',
  homework: 'class.emptyHomework',
  diaries: 'open.empty',
  leaders: 'class.emptyLeaders',
} as const;

const NO_MATCH = {
  all: 'class.noMatch',
  announcements: 'class.noMatchAnnouncements',
  homework: 'class.noMatchHomework',
  diaries: 'open.noMatch',
  leaders: 'open.noMatch',
} as const;

/** A day's name on the calendar when it has nothing the type filter shows. */
const EMPTY_DAY = {
  all: 'class.dayNone',
  announcements: 'class.dayNoAnnouncements',
  homework: 'class.dayNoHomework',
  diaries: 'review.dayNone',
  leaders: 'review.dayNone',
} as const;

const DEFAULT_SIZE = 20;

function parsePositive(value: string | null, fallback: number, max: number): number {
  const n = Math.trunc(Number(value));
  return n >= 1 && n <= max ? n : fallback;
}

export function ClassScreen() {
  const [params] = useSearchParams();
  const tab = useTab(params.get('class'));
  // Someone added to a class since the app was opened sees its tab.
  useFreshSession();
  useEffect(() => {
    if (!tab.archived) writePref(TAB_PREF, tab.id);
  }, [tab]);
  const unread = runs(tab) && params.get('unread') === 'true';
  return (
    // Changing what the feed shows unmounts its comment editors: ask first if one has unsaved changes.
    <UnsavedGuard
      leaves={changes('class', 'type', 'date', 'user', 'month', 'unread', 'page', 'size')}
    >
      {unread ? <UnreadClass tab={tab} /> : <MonthClass tab={tab} />}
    </UnsavedGuard>
  );
}

/** Class admins' Unread button: the count, and pressing it again while showing it refreshes the list. */
function UnreadButton({
  tab,
  active,
  onClick,
}: {
  tab: MyClass;
  active: boolean;
  onClick: () => void;
}) {
  const { t } = useI18n();
  const count = useUnreadCount(tab.id).data;
  return (
    <div className={styles.quickFilters}>
      <Button
        small
        variant={active ? 'primary' : 'secondary'}
        aria-pressed={active}
        onClick={onClick}
      >
        {count === undefined ? t('review.unread') : t('review.unreadCount', { n: count })}
      </Button>
    </div>
  );
}

/** What this class admin hasn't read since it was last submitted (90 days), paged, in review. */
function UnreadClass({ tab }: { tab: MyClass }) {
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const page = parsePositive(params.get('page'), 1, 10_000);
  const size = parsePositive(params.get('size'), DEFAULT_SIZE, 100);
  const list = useLeaderDocuments({ classId: tab.id, unread: 'true', page, size });
  const show = (next: { page: number; size: number }) =>
    setParams(
      { class: tab.id, unread: 'true', page: String(next.page), size: String(next.size) },
      { replace: true },
    );
  const rows = list.data?.documents;

  const filters = (
    <>
      <UnreadButton
        tab={tab}
        active
        // Again while showing it: refresh, since the unread list holds still while reading.
        onClick={() => void list.refetch()}
      />
      <Button small variant="quiet" onClick={() => setParams({ class: tab.id }, { replace: true })}>
        {t('class.backToMonth')}
      </Button>
    </>
  );

  return (
    <FilterLayout
      title={t('class.title')}
      tabs={<ClassTabs current={tab} />}
      summary={t('review.unreadHeading')}
      filters={filters}
    >
      <h2>{t('review.unreadHeading')}</h2>
      <p className={styles.muted}>{t('review.unreadHint')}</p>
      {list.isPending ? (
        <LoadingState />
      ) : list.isError ? (
        <ErrorState error={list.error} onRetry={() => void list.refetch()} />
      ) : !rows || rows.length === 0 ? (
        <EmptyState title={t('review.unreadEmpty')} />
      ) : (
        <>
          <p className={styles.muted}>{t('review.total', { n: list.data.total })}</p>
          <EntryFeed rows={rows} context="review" />
        </>
      )}
      {list.data && list.data.total > 0 && (
        <Pagination
          page={page}
          size={size}
          total={list.data.total}
          onPage={(p) => show({ page: p, size })}
          onSize={(s) => show({ page: 1, size: s })}
        />
      )}
    </FilterLayout>
  );
}

function MonthClass({ tab }: { tab: MyClass }) {
  const { t, lang } = useI18n();
  const names = usePlaceNames();
  const admin = runs(tab);
  const [params, setParams] = useSearchParams();
  const month = parseMonth(params.get('month')) ?? userMonth(new Date());
  const type = parseClassType(params.get('type'), tab);
  const shows = typeShows(type);
  const date = params.get('date')?.startsWith(month) ? params.get('date') : null;
  const user = shows.announcements && !shows.shared ? null : params.get('user');

  const shared = useOpenDocuments(tab.id, month, shows.shared);
  const toLeaders = useLeaderDocuments(
    { classId: tab.id, month, audience: 'leaders' },
    shows.leaders,
  );
  const announcements = useAnnouncements(tab.id, month, shows.announcements);
  // Homework I still have to do sits in To do alone until answered or hidden (D42).
  const todo = useOpenHomework(tab.id, !tab.everyone && !tab.archived);
  const todoItems = type === 'all' || type === 'homework' ? (todo.data?.homework ?? []) : [];
  const entryQuery = shows.leaders ? toLeaders : shared;
  const rows: readonly ClassEntryRow[] = shows.leaders
    ? (toLeaders.data?.documents ?? [])
    : shows.shared
      ? (shared.data?.documents ?? [])
      : [];
  const authors = authorsOf(rows);
  const author = authors.find((a) => a.id === user) ?? null;
  const shownEntries = applyFilter(rows, { date, user: author ? user : null });
  const list = shows.announcements ? announcements.data : undefined;
  const pinned = withoutToDo(announcementsOfType(list?.pinned ?? [], type), todo.data);
  const drafts = announcementsOfType(list?.drafts ?? [], type);
  const monthAnnouncements = withoutToDo(
    announcementsOfType(list?.announcements ?? [], type),
    todo.data,
  );
  const feed = classFeed(announcementsOn(monthAnnouncements, date), shownEntries);
  const entryCounts = dayCounts(rows);
  const announcementCounts = announcementDayCounts(monthAnnouncements);
  // Class admins comment and stop sharing right in the feed (D42); everyone else reads.
  const context = admin ? 'review' : 'read';

  function dayLabel(day: string) {
    const when = formatDiaryDate(day, lang);
    const a = announcementCounts[day] ?? 0;
    const n = entryCounts[day] ?? 0;
    if (a && n) return t('class.dayBoth', { date: when, a, n });
    if (a && type === 'homework') return t('class.dayHomework', { date: when, n: a });
    if (a) return t('class.dayAnnouncements', { date: when, n: a });
    if (n) return t('review.dayCount', { date: when, n });
    return t(EMPTY_DAY[type], { date: when });
  }

  function set(next: {
    month?: string;
    type?: ClassType;
    date?: string | null;
    user?: string | null;
    unread?: boolean;
  }) {
    if (next.unread) {
      setParams({ class: tab.id, unread: 'true' }, { replace: true });
      return;
    }
    const values: Record<string, string> = { class: tab.id, month: next.month ?? month };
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
    names.tab(tab),
    formatMonth(month, lang),
    t(TYPE_LABEL[type]),
    date ? formatDiaryDate(date, lang) : null,
    author?.name ?? null,
  ]
    .filter(Boolean)
    .join(' · ');

  /** What a class admin's download asks for: what the filters show, for the time on screen or for every month. */
  function downloadList(span: 'shown' | 'all') {
    const query = new URLSearchParams({ classId: tab.id, type });
    if (span === 'shown') query.set(date ? 'date' : 'month', date ?? month);
    if (author) query.set('user', author.id);
    return `/api/downloads/class?${query}`;
  }

  const withEntries = shows.shared || shows.leaders;
  const filters = (
    <>
      {admin && <UnreadButton tab={tab} active={false} onClick={() => set({ unread: true })} />}
      <SegmentedControl<ClassType>
        legend={t('class.type')}
        name="class-type"
        options={classTypesFor(tab).map((value) => ({
          value,
          label: t(TYPE_LABEL[value]),
        }))}
        value={type}
        onChange={(value) => set({ type: value, user: null })}
      />
      <Calendar
        month={month}
        onMonthChange={(m) => set({ month: m, date: null })}
        today={userDay(new Date())}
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
    (withEntries && entryQuery.isPending) ||
    (shows.announcements && (announcements.isPending || todo.isLoading));
  const failed =
    withEntries && entryQuery.isError
      ? entryQuery
      : shows.announcements && announcements.isError
        ? announcements
        : null;
  const monthEmpty = rows.length === 0 && monthAnnouncements.length === 0 && todoItems.length === 0;

  let content;
  if (pending) content = <LoadingState />;
  else if (failed) {
    content = <ErrorState error={failed.error} onRetry={() => void failed.refetch()} />;
  } else {
    content = (
      <>
        <ToDo items={todoItems} />
        {drafts.length > 0 && <Drafts drafts={drafts} />}
        {pinned.length > 0 && (
          <section className={styles.group} aria-labelledby="class-pinned">
            <h2 id="class-pinned" className={styles.groupHeading}>
              <Icon name="pin" />
              {t('class.pinned')}
            </h2>
            <ol className={feedStyles.feed}>
              {pinned.map((a) => (
                <AnnouncementItem key={a.id} announcement={a} level={3} />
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
                      <FeedEntry id={item.row.id} context={context} level={2} />
                    </WhenNear>
                  </li>
                ),
              )}
            </ol>
            <p className={feedStyles.end}>{t('reading.end')}</p>
          </>
        ) : (
          <EmptyState title={t(monthEmpty ? EMPTY_MONTH[type] : NO_MATCH[type])} />
        )}
      </>
    );
  }

  return (
    <FilterLayout
      title={t('class.title')}
      tabs={<ClassTabs current={tab} />}
      summary={summary}
      filters={filters}
    >
      {tab.archived && <Notice kind="info">{t('class.archivedNote', { name: tab.name })}</Notice>}
      {(!tab.archived || admin) && (
        <div className={styles.top}>
          {admin && !tab.everyone && (
            <Link to={membersPath(tab.id)} className={buttonClass('secondary', { small: true })}>
              <Icon name="users" />
              {t('members.title')}
            </Link>
          )}
          {admin && (
            <DownloadButton
              own={false}
              title={names.tab(tab)}
              filters={[t(TYPE_LABEL[type]), author?.name].filter(Boolean).join(' · ')}
              period={date ? formatDiaryDate(date, lang) : formatMonth(month, lang)}
              list={downloadList}
            />
          )}
          {!tab.archived && <WriteInClass tab={tab} />}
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
        <FoldableAnnouncement announcement={announcement} level={level} />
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
            <Link to={announcementEditPath(d.id)}>{d.title || t('entry.untitled')}</Link>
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
