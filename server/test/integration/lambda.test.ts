/** Running on AWS Lambda (D57): emails handed to the jobs function, its jobs, and migrations during a deploy. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import { pino } from 'pino';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { jobRuns, users } from '../../src/db/schema.js';
import { createHandler, type Deps, type MigrateEvent } from '../../src/lambda/jobs.js';
import { migrationsAreCurrent } from '../../src/db/migrate.js';
import { FakeMailer, type MailMessage } from '../../src/services/mailer.js';
import { EMPTY_PROFILE } from '../../src/services/profiles.js';
import { createUser } from '../../src/services/users.js';
import {
  CAPTCHA_ANSWER,
  createTestApp,
  newCaptcha,
  TEST_PASSWORD,
  type TestApp,
} from '../helpers/app.js';
import { createTestDatabase } from '../helpers/database.js';

/** Hands over as on Lambda, into a list. */
class HandoverMailer extends FakeMailer {
  readonly handed: MailMessage[] = [];
  handOver = async (message: MailMessage): Promise<void> => {
    if (this.failWith) throw this.failWith;
    this.handed.push(message);
  };
}

const web = new HandoverMailer();
const smtp = new FakeMailer();
const logs: string[] = [];
let t: TestApp;
let deps: Deps;
const handler = createHandler(async () => deps);

beforeAll(async () => {
  t = await createTestApp({ mailer: web });
  deps = {
    config: t.ctx.config,
    database: t.testDb.database,
    mailer: smtp,
    log: pino({}, { write: (line: string) => void logs.push(line) }),
  };
});
afterAll(async () => {
  await t?.close();
});
beforeEach(() => {
  web.handed.length = 0;
  web.failWith = null;
  smtp.sent.length = 0;
  smtp.failWith = null;
});

const ask = async (email: string) =>
  t.app.inject({
    method: 'POST',
    url: '/api/auth/email-code',
    payload: {
      email,
      lang: 'en',
      captchaId: await newCaptcha(t.app),
      captchaAnswer: CAPTCHA_ANSWER,
    },
  });

async function person(username: string): Promise<string> {
  const email = `${username}@example.com`;
  const { id } = await createUser(t.ctx, {
    username,
    password: TEST_PASSWORD,
    role: 'NORMAL_USER',
    email,
    profile: { ...EMPTY_PROFILE, name: 'Lin' },
  });
  await t.ctx.db.update(users).set({ emailVerifiedAt: t.clock.now() }).where(eq(users.id, id));
  return email;
}

describe('sign-in emails', () => {
  it('are handed over before the answer, and the jobs function sends a code that signs in', async () => {
    const email = await person('handed1');
    const { id } = (await ask(email)).json();
    expect(web.handed).toHaveLength(1);
    await handler({ type: 'email', message: web.handed[0]! });
    expect(smtp.sent[0]!.to).toEqual([email]);
    const code = /\d{6}/.exec(smtp.sent[0]!.text)![0];
    const res = await t.app.inject({
      method: 'POST',
      url: '/api/auth/email-code/login',
      payload: { id, code },
    });
    expect(res.statusCode).toBe(200);
  });

  it('hand over for an unknown address too, addressed to nobody, so both take the same time', async () => {
    expect((await ask('nobody@example.com')).statusCode).toBe(200);
    expect(web.handed.map((m) => m.to)).toEqual([[]]);
  });

  it('answer as usual when the hand-over fails', async () => {
    const email = await person('handed2');
    web.failWith = new Error(`cannot reach ${email}`);
    expect((await ask(email)).statusCode).toBe(200);
    expect(t.logs.join('')).toContain('code_email_failed');
    expect(t.logs.join('')).not.toContain(email);
  });

  it('are tried again by Lambda when sending fails, without naming the address', async () => {
    const message = { to: ['someone@example.com'], subject: 's', text: 't' };
    smtp.failWith = new Error('refused someone@example.com');
    const failure = await handler({ type: 'email', message }).catch((err: unknown) => err);
    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).cause).toBeUndefined();
    expect(`${String(failure)}${logs.join('')}`).not.toContain('someone@');
  });
});

describe('scheduled jobs', () => {
  it('run by name and are recorded', async () => {
    expect(await handler({ type: 'job', name: 'retention' })).toEqual({ result: 'ok' });
    const runs = await t.ctx.db.select().from(jobRuns).where(eq(jobRuns.job, 'retention'));
    expect(runs).toMatchObject([{ status: 'ok' }]);
  });

  it('refuse an unknown name, so a mistake in the template is noticed', async () => {
    await expect(handler({ type: 'job', name: 'retenton' })).rejects.toThrow('No such job');
  });
});

describe('migrations during a deploy', () => {
  const answers: Record<string, unknown>[] = [];
  let cloudFormation: Server;
  let event: MigrateEvent;
  beforeAll(async () => {
    cloudFormation = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        answers.push(JSON.parse(body));
        res.end();
      });
    });
    await new Promise<void>((done) => cloudFormation.listen(0, '127.0.0.1', done));
    event = {
      RequestType: 'Create',
      ResponseURL: `http://127.0.0.1:${(cloudFormation.address() as AddressInfo).port}/`,
      StackId: 's',
      RequestId: 'r',
      LogicalResourceId: 'Migrations',
    };
  });
  afterAll(() => new Promise((done) => cloudFormation.close(done)));
  beforeEach(() => {
    answers.length = 0;
  });

  it('are applied to an empty database, and CloudFormation is told', async () => {
    const fresh = await createTestDatabase();
    try {
      await createHandler(async () => ({ ...deps, database: fresh.database }))(event);
      expect(await migrationsAreCurrent(fresh.database.pool, deps.config.migrationsDir)).toBe(true);
      expect(answers).toMatchObject([{ Status: 'SUCCESS', RequestId: 'r', StackId: 's' }]);
    } finally {
      await fresh.drop();
    }
  });

  it('stop the deploy when they fail, even before the settings load, without giving details', async () => {
    await createHandler(async () => {
      throw new Error('password authentication failed for diary');
    })(event);
    expect(answers).toMatchObject([{ Status: 'FAILED' }]);
    expect(JSON.stringify(answers)).not.toContain('password');
  });

  it('do nothing when the stack is deleted, so deleting it never waits on a database', async () => {
    await createHandler(async () => {
      throw new Error('not reachable');
    })({ ...event, RequestType: 'Delete' });
    expect(answers).toMatchObject([{ Status: 'SUCCESS' }]);
  });
});
