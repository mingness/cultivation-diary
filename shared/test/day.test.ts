import { describe, expect, it } from 'vitest';
import {
  addDays,
  canonicalTimeZone,
  localDate,
  localDateStart,
  dayOf,
  dayStart,
  nextDayStart,
} from '../src/day.js';

const at = (iso: string) => new Date(iso);

describe('dayOf (the day starts at 04:00 local)', () => {
  it.each([
    // [instant, zone, day]
    ['2026-12-10T19:59:59Z', 'Asia/Shanghai', '2026-12-10'], // 03:59:59 on the 11th: still the 10th
    ['2026-12-10T20:00:00Z', 'Asia/Shanghai', '2026-12-11'], // 04:00 on the 11th
    ['2026-12-10T15:30:00Z', 'Asia/Shanghai', '2026-12-10'], // 23:30 on the 10th
    ['2026-12-11T03:59:00Z', 'UTC', '2026-12-10'],
    ['2026-12-11T04:00:00Z', 'UTC', '2026-12-11'],
    ['2026-12-10T22:14:00Z', 'Asia/Kathmandu', '2026-12-10'], // UTC+5:45: 03:59 on the 11th
    ['2026-12-10T22:15:00Z', 'Asia/Kathmandu', '2026-12-11'],
    ['2026-12-11T14:59:00Z', 'Pacific/Pago_Pago', '2026-12-10'], // UTC−11: 03:59 on the 11th
    ['2027-01-01T03:00:00Z', 'America/New_York', '2026-12-31'], // 22:00 on New Year's Eve
    ['2027-01-01T08:59:00Z', 'America/New_York', '2026-12-31'], // 03:59 on New Year's Day
    ['2027-01-01T09:00:00Z', 'America/New_York', '2027-01-01'],
  ])('%s in %s is %s', (instant, zone, day) => {
    expect(dayOf(at(instant), zone)).toBe(day);
  });
});

describe('dayStart', () => {
  it.each([
    // [day, zone, starts at]
    ['2026-12-11', 'Asia/Shanghai', '2026-12-10T20:00:00.000Z'],
    ['2026-12-11', 'Asia/Kathmandu', '2026-12-10T22:15:00.000Z'],
    // New York moves its clocks forward at 02:00 on 2026-03-08 and back at 02:00 on 2026-11-01.
    ['2026-03-07', 'America/New_York', '2026-03-07T09:00:00.000Z'], // EST
    ['2026-03-08', 'America/New_York', '2026-03-08T08:00:00.000Z'], // EDT already by 04:00
    ['2026-11-01', 'America/New_York', '2026-11-01T09:00:00.000Z'], // EST again by 04:00
    // Lord Howe Island shifts by half an hour (UTC+11 in summer, +10:30 in winter) at 02:00 on 2026-04-05.
    ['2026-04-05', 'Australia/Lord_Howe', '2026-04-04T17:30:00.000Z'],
  ])('%s in %s starts at %s', (day, zone, start) => {
    expect(dayStart(day, zone).toISOString()).toBe(start);
  });

  it.each(['Asia/Shanghai', 'America/New_York', 'Europe/Paris', 'Australia/Lord_Howe', 'UTC'])(
    'round-trips with dayOf at both edges, across daylight-saving changes (%s)',
    (zone) => {
      for (const day of ['2026-03-08', '2026-03-29', '2026-04-05', '2026-10-25', '2026-11-01']) {
        const start = dayStart(day, zone);
        expect(dayOf(start, zone)).toBe(day);
        expect(dayOf(new Date(start.getTime() - 1), zone)).toBe(addDays(day, -1));
      }
    },
  );
});

describe('nextDayStart (when daily limits reset)', () => {
  it('is the next 04:00 local, also between midnight and 04:00', () => {
    expect(nextDayStart(at('2026-12-10T10:00:00Z'), 'Asia/Shanghai').toISOString()).toBe(
      '2026-12-10T20:00:00.000Z',
    );
    // 02:00 on the 11th in Shanghai is still the 10th's day, which ends at 04:00 that morning.
    expect(nextDayStart(at('2026-12-10T18:00:00Z'), 'Asia/Shanghai').toISOString()).toBe(
      '2026-12-10T20:00:00.000Z',
    );
  });
});

describe('canonicalTimeZone', () => {
  it('names a real zone canonically and rejects anything else', () => {
    expect(canonicalTimeZone('asia/shanghai')).toBe('Asia/Shanghai');
    expect(canonicalTimeZone('Europe/Paris')).toBe('Europe/Paris');
    expect(canonicalTimeZone('Mars/Olympus_Mons')).toBeNull();
    expect(canonicalTimeZone('')).toBeNull();
    expect(canonicalTimeZone(['UTC'])).toBeNull();
    expect(canonicalTimeZone('x'.repeat(65))).toBeNull();
  });
});

describe('addDays', () => {
  it('crosses month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});

describe('localDate and localDateStart: the calendar day a post is listed under, from midnight', () => {
  it.each([
    ['Asia/Shanghai', '2026-11-01', '2026-10-31T16:00:00.000Z'],
    ['America/New_York', '2026-11-01', '2026-11-01T04:00:00.000Z'],
    // The clocks change at midnight: 00:00 doesn't exist in Santiago, comes twice in Havana.
    ['America/Santiago', '2026-09-06', '2026-09-06T04:00:00.000Z'],
    ['America/Havana', '2026-11-01', '2026-11-01T04:00:00.000Z'],
  ])('%s: %s starts at %s', (zone, date, start) => {
    const at = localDateStart(date, zone);
    expect(at.toISOString()).toBe(start);
    expect(localDate(at, zone)).toBe(date);
    expect(localDate(new Date(at.getTime() - 1), zone)).toBe(addDays(date, -1));
  });
});
