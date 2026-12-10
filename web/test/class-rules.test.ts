import { describe, expect, it } from 'vitest';
import type { AnnouncementSummary } from '@diary/shared';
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

const announcement = (id: string, publishedAt: string): AnnouncementSummary => ({
  id,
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
const entry = (id: string, diaryDate: string): OpenDocumentRow => ({
  id,
  title: id,
  diaryDate,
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

const SHANGHAI = 'Asia/Shanghai';

describe('課堂 feed', () => {
  it('interleaves by the reader’s day, newest first, announcements first on the same day', () => {
    const feed = classFeed(
      [
        announcement('a-12', '2026-11-12T03:00:00Z'),
        // 23:30 UTC on the 9th is the 10th in Shanghai.
        announcement('a-10', '2026-11-09T23:30:00Z'),
      ],
      [entry('e-12', '2026-11-12'), entry('e-11', '2026-11-11'), entry('e-10', '2026-11-10')],
      SHANGHAI,
    );
    expect(feed.map((item) => item.row.id)).toEqual(['a-12', 'e-12', 'e-11', 'a-10', 'e-10']);
  });

  it('reads the type filter from the address, anything unknown showing everything', () => {
    expect(parseClassType('homework')).toBe('homework');
    expect(parseClassType('nonsense')).toBe('all');
    expect(parseClassType(null)).toBe('all');
  });

  it('offers To leaders to a COURSE_LEADER only; anyone else asking for it sees everything (D42)', () => {
    expect(classTypesFor(true)).toEqual(['all', 'announcements', 'homework', 'diaries', 'leaders']);
    expect(classTypesFor(false)).toEqual(['all', 'announcements', 'homework', 'diaries']);
    expect(parseClassType('leaders', true)).toBe('leaders');
    expect(parseClassType('leaders', false)).toBe('all');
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
      // 03:00 on the 11th in Shanghai, before the day starts at 04:00 (D45): still the 10th.
      announcement('small-hours', '2026-11-10T19:00:00Z'),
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
