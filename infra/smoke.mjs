#!/usr/bin/env node
/**
 * Starts the bundles infra/build.mjs made, as Lambda would, against a stand-in for Parameter Store: a dependency that
 * can't be bundled fails here and not in a deploy. Needs no AWS account or database. Run after
 * `node infra/build.mjs --arch x64` (or arm64, on an arm64 computer).
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dist = fileURLToPath(new URL('dist', import.meta.url));
const hex = () => randomBytes(32).toString('hex');
const secrets = {
  DATABASE_URL: 'postgres://u:p@localhost:1/diary?sslmode=verify-full',
  DIARY_KEYRING: `v1:${hex()}`,
  PROFILE_KEYRING: `v1:${hex()}`,
  SESSION_SECRET: hex(),
  CRON_SECRET: hex(),
};

/** Answers Parameter Store's one call, and stands in for CloudFormation's answer address. */
const answers = [];
const aws = createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    if (req.method === 'PUT') answers.push(JSON.parse(body));
    res.setHeader('content-type', 'application/x-amz-json-1.1');
    const Parameters = Object.entries(secrets).map(([name, Value]) => ({
      Name: `/diary/smoke/${name}`,
      Value,
    }));
    res.end(JSON.stringify({ Parameters }));
  });
});
aws.listen(0, '127.0.0.1');
await once(aws, 'listening');
const awsUrl = `http://127.0.0.1:${aws.address().port}`;

const free = createServer().listen(0, '127.0.0.1');
await once(free, 'listening');
const endpoint = `127.0.0.1:${free.address().port}`;
free.close();
await once(free, 'close');

const env = {
  NODE_ENV: 'production',
  PARAMETERS_PATH: '/diary/smoke',
  JOBS_FUNCTION: 'smoke-jobs',
  AWS_LAMBDA_HTTP_ENDPOINT: endpoint,
  AWS_REGION: 'eu-west-1',
  AWS_ACCESS_KEY_ID: 'smoke',
  AWS_SECRET_ACCESS_KEY: 'smoke',
  AWS_ENDPOINT_URL: awsUrl,
};

const started = Date.now();
const web = spawn(process.execPath, [path.join(dist, 'web/index.js')], { env, stdio: 'inherit' });
try {
  let status = 0;
  // Lambda gives a copy 10 seconds to start listening.
  while (status !== 200 && Date.now() - started < 10_000 && web.exitCode === null) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    status = await fetch(`http://${endpoint}/healthz`).then(
      (res) => res.status,
      () => 0,
    );
  }
  if (status !== 200) throw new Error('The web bundle did not start');
  console.log(`web: answering after ${Date.now() - started} ms`);

  const stopped = once(web, 'exit');
  web.kill('SIGTERM');
  const [code] = await stopped;
  if (code !== 0) throw new Error(`The web bundle stopped with ${code}`);

  Object.assign(process.env, env);
  const { handler } = createRequire(import.meta.url)(path.join(dist, 'jobs/index.js'));
  // Nothing listens at the database's address, so this also shows that a failed migration stops a deploy.
  await handler({ RequestType: 'Create', ResponseURL: `${awsUrl}/answer`, StackId: 's' });
  if (
    answers[0]?.Status !== 'FAILED' ||
    answers[0].Reason !== 'Migrations failed: see the jobs log'
  ) {
    throw new Error(`Unexpected answer from the jobs bundle: ${JSON.stringify(answers)}`);
  }
  console.log('jobs: loads its settings and answers CloudFormation');
} finally {
  web.kill('SIGKILL');
  aws.close();
}
process.exit(0);
