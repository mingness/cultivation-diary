/**
 * The test server runs main's schema (up to 0014) with real data. Fresh test databases never hold what a live
 * one can, such as several entries by one writer on one day from before D43, so this builds main's schema,
 * fills it, and applies the rest of the migrations as the server does at start.
 */
import { randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runMigrations } from '../../src/db/migrate.js';
import { testConfig } from '../helpers/app.js';
import { createTestDatabase, type TestDatabase } from '../helpers/database.js';

/** The newest migration on main, which the test server has applied. */
const DEPLOYED_LAST = '0014_recitations';

let testDb: TestDatabase;
let deployedDir: string;
const migrationsDir = testConfig().migrationsDir;

beforeAll(async () => {
  testDb = await createTestDatabase();
  deployedDir = await mkdtemp(path.join(tmpdir(), 'deployed-migrations-'));
  await cp(migrationsDir, deployedDir, { recursive: true });
  const journalPath = path.join(deployedDir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as { entries: { tag: string }[] };
  const last = journal.entries.findIndex((e) => e.tag === DEPLOYED_LAST);
  expect(last).toBeGreaterThan(0);
  journal.entries = journal.entries.slice(0, last + 1);
  await writeFile(journalPath, JSON.stringify(journal));
});

afterAll(async () => {
  await testDb.drop();
  await rm(deployedDir, { recursive: true, force: true });
});

it('keeps every entry when a writer had several on one day', async () => {
  await runMigrations(testDb.database, deployedDir);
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
