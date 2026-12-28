/**
 * The jobs function (D57): an ordinary Lambda for what the web function can't do, because nothing runs there between
 * requests. It is called by EventBridge Scheduler (the jobs of jobs.ts), by the web function (emails), and by
 * CloudFormation during a deploy (migrations, before traffic moves to the new version).
 */
import { pino, type Logger } from 'pino';
import { ConfigError, type Config } from '../config.js';
import { createContext } from '../context.js';
import { createDatabase, type Database } from '../db/client.js';
import { runMigrations } from '../db/migrate.js';
import { jobsFor } from '../jobs.js';
import { loggerOptions } from '../logging.js';
import { runJob } from '../scheduler.js';
import { logEmailFailure } from '../services/email-codes.js';
import { createSmtpMailer, type Mailer } from '../services/mailer.js';
import type { EmailEvent } from './handover.js';
import { loadLambdaConfig } from './settings.js';

export interface JobEvent {
  readonly type: 'job';
  readonly name: string;
}

/** A CloudFormation custom resource request; the answer goes to `ResponseURL`. */
export interface MigrateEvent {
  readonly RequestType: 'Create' | 'Update' | 'Delete';
  readonly ResponseURL: string;
  readonly StackId: string;
  readonly RequestId: string;
  readonly LogicalResourceId: string;
}

export type JobsEvent = JobEvent | EmailEvent | MigrateEvent;

export interface Deps {
  readonly config: Config;
  readonly database: Database;
  readonly mailer: Mailer | null;
  readonly log: Logger;
}

/** Runs one of the scheduled jobs. A failure is logged and recorded by `runJob`; the next run tries again. */
async function scheduledJob(deps: Deps, name: string): Promise<{ result: string }> {
  const job = jobsFor(deps.config).find((j) => j.name === name);
  if (!job) throw new Error(`No such job: ${name}`);
  const ctx = createContext(deps.config, deps.database.db, { mailer: deps.mailer });
  return { result: await runJob(ctx, deps.database.pool, job, deps.log) };
}

/** Throws after logging, so that Lambda tries once more; its own log then never shows the address. */
async function email(deps: Pick<Deps, 'mailer' | 'log'>, event: EmailEvent): Promise<void> {
  const failure = await deps.mailer?.send(event.message).then(
    () => null,
    (err: unknown) => ({ err }),
  );
  if (!failure) return;
  logEmailFailure(deps.log, failure.err);
  throw new Error('email not sent');
}

/** CloudFormation waits for this answer, so it is sent whatever happened. */
async function migrate(event: MigrateEvent, load: () => Promise<Deps>): Promise<void> {
  let reason: string | null = null;
  if (event.RequestType !== 'Delete') {
    try {
      const { database, config, log } = await load();
      await runMigrations(database, config.migrationsDir);
      log.info('migrations applied');
    } catch (err) {
      // The details may quote data, so they stay in the log. A ConfigError only names variables.
      reason = err instanceof ConfigError ? err.message : 'Migrations failed: see the jobs log';
      pino().error({ err }, 'migrations failed');
    }
  }
  const res = await fetch(event.ResponseURL, {
    method: 'PUT',
    body: JSON.stringify({
      Status: reason === null ? 'SUCCESS' : 'FAILED',
      Reason: reason ?? 'Migrations applied',
      PhysicalResourceId: 'migrations',
      StackId: event.StackId,
      RequestId: event.RequestId,
      LogicalResourceId: event.LogicalResourceId,
    }),
  });
  if (!res.ok) throw new Error(`CloudFormation refused the answer: ${res.status}`);
}

/** The function's behaviour, given a way to get its settings and connections. */
export function createHandler(load: () => Promise<Deps>) {
  return async (event: JobsEvent): Promise<unknown> => {
    if ('RequestType' in event) return migrate(event, load);
    const deps = await load();
    return event.type === 'email' ? email(deps, event) : scheduledJob(deps, event.name);
  };
}

let loaded: Promise<Deps> | undefined;

/** Once per copy of the function; tried again if it failed. */
function loadDeps(): Promise<Deps> {
  loaded ??= loadLambdaConfig()
    .then((config) => ({
      config,
      database: createDatabase(config.databaseDirectUrl, config.databasePoolMax),
      mailer: config.smtp ? createSmtpMailer(config.smtp) : null,
      log: pino(loggerOptions(config.logLevel)),
    }))
    .catch((err: unknown) => {
      loaded = undefined;
      throw err;
    });
  return loaded;
}

export const handler = createHandler(loadDeps);
