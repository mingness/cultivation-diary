import { describe, expect, it } from 'vitest';
import type { AnnouncementSummary, MyClass } from '@diary/shared';
import type { OpenDocumentRow } from '../src/api/diary.js';
import {
  announcementButtons,
  announcementDayCounts,
  announcementsOfType,
  announcementsOn,
  classFeed,
  classTypesFor,
  parseClassType,
  replyCounter,
} from '../src/screens/class/rules.js';
import { pickTab } from '../src/screens/class/places.js';

const announcement = (id: string, publishedAt: string): AnnouncementSummary => ({
  id,
  classId: 'sunday',
  title: id,
  state: 'published',
  authorName: '林 35',
  authorTa: false,
  authorFormer: false,
  mine: false,
  publishedAt,
  editedAt: null,
  pinned: false,
  kind: 'notice',
  dueOn: null,
  myResponse: null,
  sharedResponses: 0,
  replyCount: 0,
  unread: false,
});
const entry = (id: string, diaryDate: string, postedAt: string): OpenDocumentRow => ({
  id,
  title: id,
  diaryDate,
  postedAt,
  author: {
    id: 'p',
    username: 'p',
    name: '',
    leaderColour: null,
    ta: false,
    former: false,
    hasPhoto: false,
  },
  commentCount: 0,
});

const tab = (id: string, role: MyClass['role'], everyone = false): MyClass => ({
  id,
  name: id,
  everyone,
  archived: false,
  role,
});
const STUDENT = tab('sunday', 'student');
const LEADER = tab('weekday', 'leader');
const EVERYONE = tab('everyone', 'leader', true);

const SHANGHAI = 'Asia/Shanghai';

describe('課堂 feed', () => {
  it('interleaves by when each was posted, newest first, whatever date the writer’s zone gave it', () => {
    const feed = classFeed(
      [
        announcement('a-late', '2026-11-12T03:00:00Z'),
        announcement('a-early', '2026-11-10T20:00:00Z'),
      ],
      [
        entry('e-new-york', '2026-11-11', '2026-11-12T04:00:00Z'),
        // Posted before both of the above, though its writer was already on the 12th.
        entry('e-kiritimati', '2026-11-12', '2026-11-11T19:00:00Z'),
        entry('e-old', '2026-11-10', '2026-11-10T19:00:00Z'),
      ],
    );
    expect(feed.map((item) => item.row.id)).toEqual([
      'e-new-york',
      'a-late',
      'e-kiritimati',
      'a-early',
      'e-old',
    ]);
  });

  it('reads the type filter from the address, anything unknown showing everything', () => {
    expect(parseClassType('homework', STUDENT)).toBe('homework');
    expect(parseClassType('nonsense', STUDENT)).toBe('all');
    expect(parseClassType(null, STUDENT)).toBe('all');
  });

  it('offers To leaders to a class’s leader only; anyone else asking for it sees everything (D42)', () => {
    expect(classTypesFor(LEADER)).toEqual([
      'all',
      'announcements',
      'homework',
      'diaries',
      'leaders',
    ]);
    expect(classTypesFor(STUDENT)).toEqual(['all', 'announcements', 'homework', 'diaries']);
    expect(parseClassType('leaders', LEADER)).toBe('leaders');
    expect(parseClassType('leaders', STUDENT)).toBe('all');
  });

  it('offers neither Homework nor To leaders in Everyone, even to a leader (D53)', () => {
    expect(classTypesFor(EVERYONE)).toEqual(['all', 'announcements', 'diaries']);
    expect(parseClassType('homework', EVERYONE)).toBe('all');
  });

  it('opens the tab asked for, else the last one, else the first; never one the reader isn’t in', () => {
    const mine = [STUDENT, LEADER, EVERYONE];
    expect(pickTab(mine, 'weekday', 'everyone')).toBe(LEADER);
    expect(pickTab(mine, null, 'everyone')).toBe(EVERYONE);
    expect(pickTab(mine, 'someone-elses', 'left-long-ago')).toBe(STUDENT);
    expect(pickTab([], 'weekday', null)).toBeNull();
    // An archived class only when asked for by name.
    const old = { ...tab('autumn', 'student'), archived: true };
    expect(pickTab([old, ...mine], 'autumn', null)).toBe(old);
    expect(pickTab([old, ...mine], null, 'autumn')).toBe(STUDENT);
  });

  it('shows notices under Announcements, prompts under Homework, both under All', () => {
    const notice = announcement('n', '2026-11-12T03:00:00Z');
    const prompt = { ...announcement('h', '2026-11-12T03:00:00Z'), kind: 'homework' as const };
    const ids = (type: Parameters<typeof announcementsOfType>[1]) =>
      announcementsOfType([notice, prompt], type).map((a) => a.id);
    expect(ids('announcements')).toEqual(['n']);
    expect(ids('homework')).toEqual(['h']);
    expect(ids('all')).toEqual(['n', 'h']);
  });
});

describe('課堂 calendar', () => {
  it('counts and filters announcements by the reader’s publish day, drafts never', () => {
    const late = announcement('late', '2026-11-09T23:30:00Z'); // 07:30 on the 10th in Shanghai
    const list = [
      announcement('a', '2026-11-10T02:00:00Z'),
      late,
      announcement('b', '2026-11-09T12:00:00Z'),
      // 00:30 on the 10th in Shanghai: listed by midnight, not by the 04:00 writing day (D45).
      announcement('small-hours', '2026-11-09T16:30:00Z'),
      { ...announcement('draft', ''), state: 'draft' as const, publishedAt: null },
    ];
    expect(announcementDayCounts(list, SHANGHAI)).toEqual({ '2026-11-10': 3, '2026-11-09': 1 });
    expect(announcementsOn(list, '2026-11-10', SHANGHAI).map((a) => a.id)).toEqual([
      'a',
      'late',
      'small-hours',
    ]);
    expect(announcementsOn(list, null)).toBe(list);
  });
});

describe('announcement editor buttons', () => {
  const base = { dirty: false, busy: false, published: false, title: '週六共修', chars: 10 };

  it('publish a saved draft unchanged, but never without a title', () => {
    expect(announcementButtons(base)).toMatchObject({ publish: true, draft: false });
    expect(announcementButtons({ ...base, title: '  ' })).toMatchObject({
      publish: false,
      publishBlockedBy: 'noTitle',
    });
  });

  it('save an over-long draft, but refuse to publish it', () => {
    expect(announcementButtons({ ...base, dirty: true, chars: 5_001 })).toMatchObject({
      draft: true,
      publish: false,
      publishBlockedBy: 'tooLong',
    });
  });

  it('once published: no 暫存, and 更新 only with a change', () => {
    const published = { ...base, published: true };
    expect(announcementButtons(published)).toEqual({
      showDraft: false,
      draft: false,
      publish: false,
      publishLabel: 'update',
      publishBlockedBy: null,
    });
    expect(announcementButtons({ ...published, dirty: true }).publish).toBe(true);
  });
});

describe('reply counter', () => {
  it('appears from 800 characters and warns over 1,000', () => {
    expect(replyCounter(111)).toBe('hidden');
    expect(replyCounter(112)).toBe('quiet');
    expect(replyCounter(140)).toBe('quiet');
    expect(replyCounter(141)).toBe('over');
  });
});
