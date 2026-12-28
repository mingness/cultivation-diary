/** Limits on attempts, counted in the database so that every copy of the server counts together (D57). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { throttleHits } from '../../src/db/schema.js';
import { purgeExpired } from '../../src/jobs.js';
import { Throttle } from '../../src/services/throttle.js';
import { createTestApp, login, type TestApp } from '../helpers/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.close();
});

const make = (scope: string, max = 3) => new Throttle(t.ctx, { scope, max, windowMs: 1000 });

describe('Throttle', () => {
  it('refuses after the limit until the oldest attempt leaves the window', async () => {
    const throttle = make('window');
    expect(await throttle.take('k')).toBe(true);
    t.clock.advance(600);
    expect([await throttle.take('k'), await throttle.take('k')]).toEqual([true, true]);
    expect(await throttle.isBlocked('k')).toBe(true);
    expect(await throttle.take('k')).toBe(false);
    expect(await throttle.isBlocked('other')).toBe(false);
    // Only the first has left: one more may go ahead, and the refused try wasn't counted.
    t.clock.advance(400);
    expect([await throttle.take('k'), await throttle.take('k')]).toEqual([true, false]);
    await throttle.reset('k');
    expect(await throttle.take('k')).toBe(true);
  });

  it('counts across copies of the server, and lets no extra attempts through at once', async () => {
    for (let round = 0; round < 5; round++) {
      const tries = Array.from({ length: 12 }, () => make('race').take(`k${round}`));
      expect((await Promise.all(tries)).filter(Boolean)).toHaveLength(3);
    }
  });

  it('keeps scopes apart and takes a limit of its own for a key', async () => {
    expect(await make('a', 1).take('same')).toBe(true);
    expect(await make('b', 1).take('same')).toBe(true);
    expect(await make('a', 1).take('same', 2)).toBe(true);
    expect(await make('a', 1).take('same', 2)).toBe(false);
  });

  it('stores nothing readable, as a password is sometimes typed as the username', async () => {
    await login(t.app, 'my-secret-password', 'x');
    const { rows } = await t.testDb.database.pool.query(
      'SELECT t::text AS row FROM throttle_hits t',
    );
    expect(rows.length).toBeGreaterThan(0);
    const stored = rows.map((r: { row: string }) => r.row).join('');
    expect(stored).not.toContain('my-secret-password');
    expect(stored).not.toContain(Buffer.from('my-secret-password').toString('hex'));
  });

  it('is cleaned up once it no longer counts', async () => {
    t.clock.advance(60 * 60 * 1000);
    await make('fresh').take('k');
    await purgeExpired(t.ctx);
    expect(await t.ctx.db.select().from(throttleHits)).toHaveLength(1);
  });
});
