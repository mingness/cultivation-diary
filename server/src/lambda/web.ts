/**
 * Entry point on AWS Lambda Web Functions (D57): the same app as main.ts, without migrations (the deploy runs them) or
 * timers (EventBridge calls jobs.ts). Must be listening within 10 seconds of starting.
 */
import { buildApp } from '../app.js';
import { ConfigError } from '../config.js';
import { createDatabase } from '../db/client.js';
import { createHandoverMailer } from './handover.js';
import { loadLambdaConfig } from './settings.js';

async function main(): Promise<void> {
  const { JOBS_FUNCTION, AWS_LAMBDA_HTTP_ENDPOINT } = process.env;
  if (!JOBS_FUNCTION) throw new ConfigError(['JOBS_FUNCTION']);
  const config = await loadLambdaConfig();
  const database = createDatabase(config.databaseUrl, config.databasePoolMax);
  const app = await buildApp({
    config,
    database,
    overrides: { mailer: config.smtp ? createHandoverMailer(JOBS_FUNCTION) : null },
  });

  // Lambda allows one second from here.
  process.once('SIGTERM', () => {
    void Promise.allSettled([app.close(), database.close()]).then(() => process.exit(0));
  });

  const [host = config.host, port = String(config.port)] =
    AWS_LAMBDA_HTTP_ENDPOINT?.split(':') ?? [];
  await app.listen({ host, port: Number(port) });
}

main().catch((err: unknown) => {
  // A ConfigError names the variables, never their values.
  console.error(err instanceof ConfigError ? err.message : err);
  process.exit(1);
});
