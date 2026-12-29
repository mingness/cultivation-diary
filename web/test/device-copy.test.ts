import { describe, expect, it } from 'vitest';
import { whatToDoWith } from '../src/lib/deviceCopy.js';

const saved = {
  base: '2026-12-29T02:00:00.000Z',
  title: 'Today',
  body: '<p>One</p>',
  practices: [],
};

describe('whatToDoWith (writing found on the device, D60)', () => {
  it('drops a copy the server already has, even if its answer never arrived', () => {
    expect(whatToDoWith({ ...saved, base: null, title: 'Today ' }, saved)).toBe('drop');
  });

  it('brings back writing on top of the version still saved', () => {
    expect(whatToDoWith({ ...saved, body: '<p>One two</p>' }, saved)).toBe('restore');
    expect(whatToDoWith({ ...saved, practices: ['bodhi_mind'] }, saved)).toBe('restore');
  });

  it('asks when the entry was saved from elsewhere since', () => {
    const copy = { ...saved, base: '2026-12-29T01:00:00.000Z', body: '<p>One two</p>' };
    expect(whatToDoWith(copy, saved)).toBe('ask');
  });
});
