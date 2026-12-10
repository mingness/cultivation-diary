/**
 * Avatars: a person's profile photo for anyone signed in, flagged on the people the app lists (`hasPhoto`);
 * never for a deleted account (D47), whose writing shows greyed initials.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { ErrorBody } from '@diary/shared';
import { users } from '../../src/db/schema.js';
import { peopleByIds } from '../../src/services/people.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import { as, createTestApp, login, TEST_PASSWORD, type TestApp } from '../helpers/app.js';

let t: TestApp;
beforeAll(async () => {
  t = await createTestApp();
});
afterAll(async () => {
  await t?.close();
});

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
const PHOTO = `data:image/jpeg;base64,${JPEG.toString('base64')}`;

let n = 0;
async function person(
  role: 'NORMAL_USER' | 'COURSE_LEADER' | 'TA' = 'NORMAL_USER',
  photo: string | null = null,
) {
  const username = `p${++n}x${Date.now() % 10000}`;
  const user = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role,
    profile: { ...EMPTY_PROFILE, name: `陳${n}`, photo },
  });
  return { ...(await login(t.app, username, TEST_PASSWORD)), id: user.id };
}

const photoOf = (who: Awaited<ReturnType<typeof person>> | null, id: string) =>
  t.app.inject({ method: 'GET', url: `/api/people/${id}/photo`, headers: who ? as(who) : {} });

describe('avatars', () => {
  it('serves the photo to everyone signed in, uncached, and to nobody else', async () => {
    const owner = await person('NORMAL_USER', PHOTO);
    for (const who of [await person(), await person('TA'), await person('COURSE_LEADER')]) {
      const res = await photoOf(who, owner.id);
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.rawPayload.equals(JPEG)).toBe(true);
    }
    expect((await photoOf(null, owner.id)).statusCode).toBe(401);
    expect((await peopleByIds(t.ctx, [owner.id])).get(owner.id)?.hasPhoto).toBe(true);
  });

  it('has none without a photo or for a deleted account', async () => {
    const reader = await person();
    const plain = await person();
    const departed = await person('COURSE_LEADER', PHOTO);
    await t.ctx.db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, departed.id));

    for (const id of [plain.id, departed.id, '00000000-0000-4000-8000-000000000000']) {
      const res = await photoOf(reader, id);
      expect(res.statusCode).toBe(404);
      expect(ErrorBody.parse(res.json()).code).toBe('not_found');
    }
    const listed = await peopleByIds(t.ctx, [plain.id, departed.id]);
    expect(listed.get(plain.id)?.hasPhoto).toBe(false);
    expect(listed.get(departed.id)?.hasPhoto).toBe(false);
  });
});
