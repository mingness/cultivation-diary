/**
 * Servers hold real data on older schemas: main's was up to 0014, the live server's up to 0030 (2026-12-28).
 * Fresh test databases never hold what a live one can, such as several entries by one writer on one day from before D43, so these build the older schema,
 * fill it, and apply the rest of the migrations as the server does at start.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { EVERYONE_CLASS_ID } from '@diary/shared';
import { sealText } from '../../src/domain/crypto/aead.js';
import { dekContext, fieldAad } from '../../src/domain/crypto/contexts.js';
import { generateDek, wrapDek } from '../../src/domain/crypto/dek.js';
import { newSessionToken } from '../../src/domain/auth/sessions.js';
import { EMPTY_PROFILE, sealProfile } from '../../src/services/profiles.js';
import { createTestApp, testConfig } from '../helpers/app.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

const migrationsDir = testConfig().migrationsDir;
const opened: { testDb: TestDatabase; dir: string }[] = [];

afterAll(async () => {
  for (const { testDb, dir } of opened) {
    await testDb.drop();
    await rm(dir, { recursive: true, force: true });
  }
});

/** A database as a server had it: every migration up to `last`. */
async function databaseAt(last: string): Promise<TestDatabase> {
  const testDb = await createTestDatabase();
  const dir = await mkdtemp(path.join(tmpdir(), 'deployed-migrations-'));
  opened.push({ testDb, dir });
  await cp(migrationsDir, dir, { recursive: true });
  const journalPath = path.join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { tag: string }[] };
  const at = journal.entries.findIndex((e) => e.tag === last);
  expect(at).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, at + 1);
  await writeFile(journalPath, JSON.stringify(journal));
  await runMigrations(testDb.database, dir);
  return testDb;
}

it('keeps every entry when a writer had several on one day', async () => {
  const testDb = await databaseAt('0014_recitations');
  const db = testDb.database.db;
  const writer = randomUUID();
  const blob = Buffer.from('x');
  await db.execute(sql`
    INSERT INTO users (id, username, role, password_hash, profile_ct, profile_nonce, profile_dek_wrapped)
    VALUES (${writer}, 'writer', 'NORMAL_USER', 'h', ${blob}, ${blob}, ${blob})`);
  // One day: a private entry, then two shared with the class. Another day: one entry, unshared by a leader.
  const entries = [
    {
      key: 'private',
      date: '2026-11-20',
      access: 'private',
      at: '2026-11-20T01:00:00Z',
      unshared: null,
    },
    {
      key: 'shared1',
      date: '2026-11-20',
      access: 'course',
      at: '2026-11-20T02:00:00Z',
      unshared: null,
    },
    {
      key: 'shared2',
      date: '2026-11-20',
      access: 'course',
      at: '2026-11-20T03:00:00Z',
      unshared: null,
    },
    {
      key: 'alone',
      date: '2026-11-21',
      access: 'private',
      at: '2026-11-21T01:00:00Z',
      unshared: '2026-11-21T05:00:00Z',
    },
  ] as const;
  const ids = new Map<string, string>();
  for (const e of entries) {
    const id = randomUUID();
    ids.set(e.key, id);
    const submitted = e.access === 'course' || e.unshared ? e.at : null;
    await db.execute(sql`
      INSERT INTO documents (id, owner_id, title, diary_date, access, content_ct, content_nonce,
        first_submitted_at, unshared_by_leader_at, dek_wrapped, key_version, created_at, updated_at)
      VALUES (${id}, ${writer}, ${e.key}, ${e.date}, ${e.access},
        ${submitted ? blob : null}, ${submitted ? blob : null}, ${submitted}, ${e.unshared},
        ${blob}, 1, ${e.at}, ${e.at})`);
  }

  await runMigrations(testDb.database, migrationsDir);

  const rows = await db.execute<{ id: string; origin: string; access: string; diary_date: string }>(
    sql`SELECT id, origin, access, diary_date FROM documents`,
  );
  const byKey = Object.fromEntries(
    [...ids].map(([key, id]) => [key, rows.rows.find((r) => r.id === id)]),
  );
  expect(rows.rows).toHaveLength(4);
  // The class keeps the first shared entry as the day's; the others stay as they were, outside one-a-day.
  expect(byKey.shared1).toMatchObject({
    origin: 'diary',
    access: 'course',
    diary_date: '2026-11-20',
  });
  expect(byKey.shared2).toMatchObject({
    origin: 'homework',
    access: 'course',
    diary_date: '2026-11-20',
  });
  expect(byKey.private).toMatchObject({
    origin: 'homework',
    access: 'private',
    diary_date: '2026-11-20',
  });
  expect(byKey.alone).toMatchObject({ origin: 'diary', diary_date: '2026-11-21' });
});

it('puts everybody and everything in one class, plus Everyone (D53)', async () => {
  const testDb = await databaseAt('0023_kept_accounts');
  const db = testDb.database.db;
  const blob = Buffer.from('x');
  const user = async (name: string, role: string, deleted = false) => {
    const id = randomUUID();
    await db.execute(sql`
      INSERT INTO users (id, username, role, password_hash, profile_ct, profile_nonce, profile_dek_wrapped,
        created_at, deleted_at)
      VALUES (${id}, ${name}, ${role}, 'h', ${blob}, ${blob}, ${blob}, '2026-10-01T00:00:00Z',
        ${deleted ? '2026-11-01T00:00:00Z' : null})`);
    return id;
  };
  const [leader, ta, student, gone, admin, oncePupil] = [
    await user('leader', 'COURSE_LEADER'),
    await user('ta', 'TA'),
    await user('student', 'NORMAL_USER'),
    await user('gone', 'NORMAL_USER', true),
    await user('admin', 'SYS_ADMIN'),
    await user('once.pupil', 'SYS_ADMIN'),
  ];
  const entry = async (owner: string, date: string, origin: string, state: string) => {
    const id = randomUUID();
    const at = `${date}T01:00:00Z`;
    const sent = state === 'draft' ? null : at;
    await db.execute(sql`
      INSERT INTO documents (id, owner_id, title, diary_date, origin, access, content_ct, content_nonce,
        first_submitted_at, last_submitted_at, unshared_by_leader_at, dek_wrapped, key_version, created_at,
        updated_at)
      VALUES (${id}, ${owner}, 'e', ${date}, ${origin}, ${state === 'shared' ? 'course' : 'private'},
        ${sent ? blob : null}, ${sent ? blob : null}, ${sent}, ${sent}, ${state === 'unshared' ? at : null},
        ${blob}, 1, ${at}, ${at})`);
    return id;
  };
  const toLeaders = await entry(student, '2026-11-20', 'diary', 'sent');
  const placed = [
    await entry(student, '2026-11-21', 'diary', 'shared'),
    await entry(student, '2026-11-22', 'diary', 'unshared'),
    await entry(student, '2026-11-23', 'class', 'draft'),
    await entry(oncePupil, '2026-11-23', 'homework', 'sent'),
  ];
  await db.execute(sql`
    INSERT INTO announcements (id, author_id, title, body_ct, body_nonce, state, published_at, dek_wrapped,
      key_version, created_at, updated_at)
    VALUES (${randomUUID()}, ${leader}, 'a', ${blob}, ${blob}, 'published', now(), ${blob}, 1, now(), now())`);

  await runMigrations(testDb.database, migrationsDir);

  const classes = await db.execute<{ id: string; name: string }>(sql`SELECT id, name FROM classes`);
  expect(classes.rows.map((c) => c.name).sort()).toEqual(['Class', 'Everyone']);
  expect(classes.rows.find((c) => c.name === 'Everyone')?.id).toBe(EVERYONE_CLASS_ID);
  const theClass = classes.rows.find((c) => c.name === 'Class')?.id;
  const members = await db.execute<{ user_id: string; role: string }>(
    sql`SELECT user_id, role FROM class_members WHERE class_id = ${theClass}`,
  );
  // The deleted student stays a member, so leaders keep reading what they sent; so does an administrator who
  // wrote entries. One who never did has no place.
  expect(Object.fromEntries(members.rows.map((m) => [m.user_id, m.role]))).toEqual({
    [leader]: 'leader',
    [ta]: 'ta',
    [student]: 'student',
    [gone]: 'student',
    [oncePupil]: 'student',
  });
  expect(members.rows.some((m) => m.user_id === admin)).toBe(false);
  const docs = await db.execute<{ id: string; class_id: string | null }>(
    sql`SELECT id, class_id FROM documents`,
  );
  const classOf = new Map(docs.rows.map((d) => [d.id, d.class_id]));
  expect(classOf.get(toLeaders)).toBeNull();
  expect(placed.map((id) => classOf.get(id))).toEqual(placed.map(() => theClass));
  const posted = await db.execute<{ class_id: string }>(sql`SELECT class_id FROM announcements`);
  expect(posted.rows).toEqual([{ class_id: theClass }]);
});

it('keeps everyone signed in, with the same entries and permissions (D50–D52)', async () => {
  const testDb = await databaseAt('0023_kept_accounts');
  const db = testDb.database.db;
  const env = {
    DIARY_KEYRING: `v1:${randomBytes(32).toString('hex')}`,
    PROFILE_KEYRING: `v1:${randomBytes(32).toString('hex')}`,
  };
  const { diaryKeyring, profileKeyring } = testConfig(env);

  /** An account with a remembered device: the cookie that device still sends after the upgrade. */
  const signedIn = async (username: string, role: string) => {
    const id = randomUUID();
    const p = sealProfile(profileKeyring, id, { ...EMPTY_PROFILE, name: `Name of ${username}` });
    const { token, idHash } = newSessionToken();
    await db.execute(sql`
      INSERT INTO users (id, username, role, password_hash, profile_ct, profile_nonce, profile_dek_wrapped)
      VALUES (${id}, ${username}, ${role}, 'h', ${p.profileCt}, ${p.profileNonce}, ${p.profileDekWrapped})`);
    await db.execute(sql`
      INSERT INTO sessions (id_hash, user_id, kind, device_label, csrf_token, mfa, created_at, last_seen_at, expires_at)
      VALUES (${idHash}, ${id}, 'device', 'iPhone · Safari', 'csrf',
        ${role === 'SYS_ADMIN' ? 'verified' : 'not_required'},
        '2026-10-13T00:00:00Z', '2026-10-13T00:00:00Z', '2026-10-30T00:00:00Z')`);
    return { id, headers: { cookie: `sid=${token}` } };
  };
  const writer = await signedIn('writer', 'NORMAL_USER');
  const classmate = await signedIn('classmate', 'NORMAL_USER');
  const ta = await signedIn('ta', 'TA');
  const leader = await signedIn('leader', 'COURSE_LEADER');
  const admin = await signedIn('admin', 'SYS_ADMIN');

  // Sent to leaders only, so each role should get a different answer.
  const entry = randomUUID();
  const dek = generateDek();
  const content = sealText(
    dek,
    '<p>written before the upgrade</p>',
    fieldAad.documentContent(entry),
  );
  await db.execute(sql`
    INSERT INTO documents (id, owner_id, title, diary_date, origin, access, content_ct, content_nonce,
      first_submitted_at, last_submitted_at, dek_wrapped, key_version, created_at, updated_at)
    VALUES (${entry}, ${writer.id}, 'old', '2026-10-12', 'diary', 'private', ${content.ciphertext},
      ${content.nonce}, '2026-10-12T01:00:00Z', '2026-10-12T01:00:00Z',
      ${wrapDek(diaryKeyring, dek, dekContext.document(entry))}, 1, '2026-10-12T01:00:00Z', '2026-10-12T01:00:00Z')`);

  // Building the app applies the remaining migrations, as the server does at start. `afterAll` drops the database.
  const t = await createTestApp({ testDb, env });
  try {
    const get = (url: string, who: { headers: { cookie: string } }) =>
      t.app.inject({ method: 'GET', url, headers: who.headers });

    for (const who of [writer, classmate, ta, leader, admin]) {
      const me = await get('/api/me', who);
      expect(me.statusCode).toBe(200);
      expect(me.json().user.id).toBe(who.id);
      expect(me.json().user.profile.name).toMatch(/^Name of /);
    }
    for (const who of [writer, leader]) {
      const read = await get(`/api/documents/${entry}`, who);
      expect(read.statusCode).toBe(200);
      expect(read.body).toContain('written before the upgrade');
    }
    for (const who of [classmate, ta, admin]) {
      const refused = await get(`/api/documents/${entry}`, who);
      expect([403, 404]).toContain(refused.statusCode);
      expect(refused.body).not.toContain('written before the upgrade');
    }
    expect((await get('/api/admin/users', admin)).statusCode).toBe(200);
    expect((await get('/api/admin/users', leader)).statusCode).toBe(403);
  } finally {
    await t.app.close();
  }
});

it('stores being a SYS_ADMIN apart from the class role, which their classes decide (D50)', async () => {
  const testDb = await databaseAt('0026_palettes');
  const db = testDb.database.db;
  const blob = Buffer.from('x');
  const classId = randomUUID();
  await db.execute(sql`INSERT INTO classes (id, name) VALUES (${classId}, 'Sunday')`);
  const user = async (name: string, role: string, classRole: string | null, password = 'h') => {
    const id = randomUUID();
    await db.execute(sql`
      INSERT INTO users (id, username, role, password_hash, profile_ct, profile_nonce, profile_dek_wrapped)
      VALUES (${id}, ${name}, ${role}, ${password}, ${blob}, ${blob}, ${blob})`);
    if (classRole) {
      await db.execute(sql`
        INSERT INTO class_members (class_id, user_id, role, joined_at)
        VALUES (${classId}, ${id}, ${classRole}, now())`);
    }
  };
  await user('admin', 'SYS_ADMIN', null);
  await user('admin.led', 'SYS_ADMIN', 'leader');
  await user('admin.helped', 'SYS_ADMIN', 'ta');
  await user('leader', 'COURSE_LEADER', 'leader');
  await user('gone', 'NORMAL_USER', 'student', '!deleted');

  await runMigrations(testDb.database, migrationsDir);

  const { rows } = await db.execute(
    sql`SELECT username, role, is_sys_admin AS admin, password_hash AS hash FROM users ORDER BY username`,
  );
  expect(rows).toEqual([
    { username: 'admin', role: 'NORMAL_USER', admin: true, hash: 'h' },
    { username: 'admin.helped', role: 'TA', admin: true, hash: 'h' },
    { username: 'admin.led', role: 'COURSE_LEADER', admin: true, hash: 'h' },
    { username: 'gone', role: 'NORMAL_USER', admin: false, hash: null },
    { username: 'leader', role: 'COURSE_LEADER', admin: false, hash: 'h' },
  ]);
});

it('lists whoever is locked for the admins to help, and keeps them locked', async () => {
  const testDb = await databaseAt('0030_class_invites');
  const db = testDb.database.db;
  const blob = Buffer.from('x');
  const at = '2026-12-20T01:00:00Z';
  for (const [name, locked] of [
    ['waiting', true],
    ['fine', false],
  ] as const) {
    await db.execute(sql`
      INSERT INTO users (id, username, role, password_hash, profile_ct, profile_nonce, profile_dek_wrapped,
        reset_pending, updated_at)
      VALUES (${randomUUID()}, ${name}, 'NORMAL_USER', 'h', ${blob}, ${blob}, ${blob}, ${locked}, ${at})`);
  }
  await runMigrations(testDb.database, migrationsDir);
  const { rows } = await db.execute(sql`
    SELECT username, reset_pending AS locked, reset_requested_at IS NOT NULL AS help FROM users ORDER BY username`);
  expect(rows).toEqual([
    { username: 'fine', locked: false, help: false },
    { username: 'waiting', locked: true, help: true },
  ]);
});
