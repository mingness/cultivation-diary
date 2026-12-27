import { describe, expect, it } from 'vitest';
import { searchMatcher } from '../../../src/domain/admin/search.js';

describe('searchMatcher', () => {
  it.each([
    // [typed, matches, does not match]
    ['chen', ['chen', 'chenmd', 'xchen', 'CHEN'], ['che', 'chn']],
    ['chen*', ['chen', 'chenmd'], ['xchen']],
    ['*md', ['chenmd', 'md', 'mdxmd'], ['mdx']],
    ['user?', ['user1', 'userx'], ['user', 'user12']],
    ['u??r', ['user', 'uaar'], ['usr', 'useer']],
    ['a*b*c', ['abc', 'aXbXbXc'], ['acb', 'ab']],
    ['*', ['anything', 'a'], []],
    ['  chen  ', ['xchenx'], ['xchexn']],
    // Names: any script, and accents don't have to be typed.
    ['大同', ['王大同'], ['王同大']],
    ['nguyen van', ['Nguyễn Văn An'], ['Nguyễn An']],
    ['Đỗ', ['do.minh'], ['da']],
    // Characters that mean something in SQL or a regular expression are only themselves.
    ['a_b', ['a_b'], ['axb']],
    ['100%', ['x100%y'], ['100abc']],
    ['a.b', ['a.b'], ['axb']],
  ])('%j', (typed, yes, no) => {
    const matches = searchMatcher(typed);
    for (const v of yes) expect(matches(v), `${typed} should match ${v}`).toBe(true);
    for (const v of no) expect(matches(v), `${typed} should not match ${v}`).toBe(false);
  });
});
