import { describe, expect, it } from 'vitest';
import { sysAdminPasswordProblem } from '../src/sys-admin-password.js';

const owner = { name: 'Mei Ling 陳美玲', username: 'admin.meiling', email: 'mlchan88@example.org' };

describe('a SYS_ADMIN’s password (spec §4.3)', () => {
  it.each([
    ['river-otter-9', 'short'],
    // 13 characters, though more in UTF-16.
    ['🌊🌊abcdefgxyzk', 'short'],
    ['aaaaaaaaaaaaaaaa', 'simple'],
    ['abababababababab', 'simple'],
    ['abcdefghijklmnop', 'simple'],
    ['12345678901234567', 'simple'],
    ['qwertyuiopasdfghjkl', 'common'],
    ['password123456', 'common'],
    ['P@ssw0rdP@ssw0rd', 'common'],
    ['Welcome2026!!2026', 'common'],
    ['correct horse battery staple', 'common'],
    ['iloveyou-iloveyou', 'common'],
    ['garden meiling lantern', 'personal'],
    ['quiet-美玲-lantern-41', null],
    ['quiet-陳美玲-lantern-41', 'personal'],
    ['harbour MLCHAN88 kite', 'personal'],
    ['harbour kite lantern', null],
    ['tR7mKq2vXw9ZbNhd', null],
    // One common word among others is fine.
    ['my dragon sails to Hobart', null],
  ])('%s → %s', (password, problem) => {
    expect(sysAdminPasswordProblem(password, owner)).toBe(problem);
  });

  it('a one-letter or short Latin name rules nothing out', () => {
    expect(sysAdminPasswordProblem('harbour kite lantern', { name: 'Li K' })).toBeNull();
  });
});
