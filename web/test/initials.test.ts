import { describe, expect, it } from 'vitest';
import { initials } from '../src/lib/initials.js';

describe('initials', () => {
  it('takes the family name of a name in Chinese characters', () => {
    expect(initials('陳明德')).toBe('陳');
    expect(initials('歐陽修')).toBe('歐');
  });

  it('takes the first and last words’ first letters otherwise, in capitals', () => {
    expect(initials('Nguyễn Văn An')).toBe('NA');
    expect(initials('claudine chen')).toBe('CC');
    expect(initials('  Lan  ')).toBe('L');
    // A username shown when no name is given.
    expect(initials('student.new')).toBe('S');
  });

  it('is empty for a blank name', () => {
    expect(initials('   ')).toBe('');
  });
});
