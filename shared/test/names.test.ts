import { describe, expect, it } from 'vitest';
import { shownName } from '../src/names.js';

describe('shownName', () => {
  it('is the Name as written, or the username when it is blank', () => {
    expect(shownName({ name: ' Nguyễn Văn An ' }, 'an')).toBe('Nguyễn Văn An');
    expect(shownName({ name: '  ' }, 'an')).toBe('an');
  });
});
