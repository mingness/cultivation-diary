import { describe, expect, it } from 'vitest';
import {
  formatDateTime,
  formatDayChip,
  formatBeijingDateTime,
  formatDiaryDate,
  formatMonth,
  formatTime,
  parseMonth,
  shiftMonth,
  userDay,
  userMonth,
} from '../src/lib/dates.js';

describe('the day and month shown', () => {
  it('are the device zone’s date, from midnight', () => {
    // 16:00 UTC on 30 September is midnight, so 1 October, in Shanghai.
    expect(userDay(new Date('2026-09-30T16:00:00Z'), 'Asia/Shanghai')).toBe('2026-10-01');
    expect(userMonth(new Date('2026-09-30T16:00:00Z'), 'Asia/Shanghai')).toBe('2026-10');
    expect(userMonth(new Date('2026-09-30T15:59:00Z'), 'Asia/Shanghai')).toBe('2026-09');
  });
});

describe('shiftMonth', () => {
  it('crosses year boundaries both ways', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-10', -12)).toBe('2025-10');
  });
});

describe('parseMonth', () => {
  it('accepts only YYYY-MM with a real month', () => {
    expect(parseMonth('2026-10')).toBe('2026-10');
    expect(parseMonth('2026-13')).toBeNull();
    expect(parseMonth('2026-1')).toBeNull();
    expect(parseMonth(null)).toBeNull();
  });
});

describe('formatting (FRONTEND.md §7)', () => {
  it('writes diary dates as 10月14日 週三 / Wed 14 Oct / Thứ 4, 14 thg 10, whatever the device’s time zone', () => {
    expect(formatDiaryDate('2026-10-14', 'zh-Hant')).toBe('10月14日 週三');
    expect(formatDiaryDate('2026-10-14', 'zh-Hans')).toBe('10月14日 周三');
    expect(formatDiaryDate('2026-10-14', 'en')).toBe('Wed 14 Oct');
    expect(formatDiaryDate('2026-10-14', 'vi')).toBe('Thứ 4, 14 thg 10');
  });

  it('writes the 報數 date chips as day and weekday only', () => {
    expect(formatDayChip('2026-11-16', 'zh-Hant')).toBe('16日 週一');
    expect(formatDayChip('2026-11-16', 'zh-Hans')).toBe('16日 周一');
    expect(formatDayChip('2026-11-16', 'en')).toBe('Mon 16');
    expect(formatDayChip('2026-11-16', 'vi')).toBe('Thứ 2, 16');
  });

  it('writes months and 24-hour times', () => {
    expect(formatMonth('2026-10', 'zh-Hant')).toBe('2026 年 10 月');
    expect(formatMonth('2026-10', 'en')).toBe('October 2026');
    // A heading: Intl writes "tháng 10 năm 2026".
    expect(formatMonth('2026-10', 'vi')).toBe('Tháng 10 năm 2026');
    const iso = new Date(2026, 9, 14, 7, 5).toISOString();
    expect(formatTime(iso, 'zh-Hant')).toBe('07:05');
    expect(formatDateTime(iso, 'zh-Hant')).toBe('10月14日 07:05');
    expect(formatDateTime(iso, 'en')).toBe('14 Oct, 07:05');
  });
});

describe('formatBeijingDateTime', () => {
  it('shows Beijing time whatever the device’s zone (02:00 Beijing is 18:00 UTC the day before)', () => {
    expect(formatBeijingDateTime('2026-10-14T18:00:00.000Z', 'zh-Hant')).toBe('10月15日 02:00');
    expect(formatBeijingDateTime('2026-10-14T18:00:00.000Z', 'en')).toBe('15 Oct, 02:00');
    expect(formatBeijingDateTime('2026-10-14T18:00:00.000Z', 'vi')).toBe('15 thg 10, 02:00');
  });
});
