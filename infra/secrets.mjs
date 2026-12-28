#!/usr/bin/env node
/**
 * One environment's secrets in Parameter Store (docs/DEPLOY-AWS.md). Needs AWS credentials and AWS_REGION.
 *   node infra/secrets.mjs dev init           makes the keys, once; never replaces one
 *   node infra/secrets.mjs dev set <NAME>     sets one, typed in and not shown
 *   node infra/secrets.mjs dev list           the names only
 *   node infra/secrets.mjs dev run <command>  runs a command with them in its environment, writing nothing to disk
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import {
  GetParametersByPathCommand,
  ParameterAlreadyExists,
  PutParameterCommand,
  SSMClient,
} from '@aws-sdk/client-ssm';

const SETTABLE = [
  'DATABASE_URL',
  'DATABASE_DIRECT_URL',
  'SMTP_URL',
  'MAIL_FROM',
  'TRANSLATE_API_URL',
  'TRANSLATE_API_KEY',
  'TRANSLATE_MODEL',
];
const hex = () => randomBytes(32).toString('hex');
const GENERATED = {
  DIARY_KEYRING: () => `v1:${hex()}`,
  PROFILE_KEYRING: () => `v1:${hex()}`,
  SESSION_SECRET: hex,
  CRON_SECRET: hex,
};

const [stage, action, ...rest] = process.argv.slice(2);
const fail = (message) => {
  console.error(message);
  process.exit(1);
};
if (!['dev', 'prod'].includes(stage) || !action) {
  fail('Usage: node infra/secrets.mjs dev|prod init | set <NAME> | list | run <command>');
}
const path = `/diary/${stage}`;
const ssm = new SSMClient({});

const put = (name, Value, Overwrite) =>
  ssm.send(
    new PutParameterCommand({ Name: `${path}/${name}`, Value, Type: 'SecureString', Overwrite }),
  );

async function readAll() {
  const found = {};
  let NextToken;
  do {
    const page = await ssm.send(
      new GetParametersByPathCommand({ Path: path, WithDecryption: true, NextToken }),
    );
    for (const { Name, Value } of page.Parameters ?? []) found[Name.slice(path.length + 1)] = Value;
    NextToken = page.NextToken;
  } while (NextToken);
  return found;
}

function askHidden(question) {
  process.stdout.write(question);
  const output = new Writable({ write: (_chunk, _encoding, done) => done() });
  const lines = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
  return new Promise((resolve) => {
    lines.question('', (answer) => {
      lines.close();
      process.stdout.write('\n');
      resolve(answer.trim());
    });
  });
}

if (action === 'init') {
  for (const [name, make] of Object.entries(GENERATED)) {
    try {
      await put(name, make(), false);
      console.log(`${name}: made`);
    } catch (err) {
      if (!(err instanceof ParameterAlreadyExists)) throw err;
      console.log(`${name}: already there, left alone`);
    }
  }
  console.log(
    '\nKeep a copy of DIARY_KEYRING and PROFILE_KEYRING offline, apart from any database backup: without them ' +
      'every diary and profile is lost.',
  );
} else if (action === 'set') {
  const [name] = rest;
  if (!SETTABLE.includes(name)) fail(`One of: ${SETTABLE.join(', ')}`);
  const value = await askHidden(`${name} for ${stage} (not shown): `);
  if (!value) fail('Nothing was typed; nothing changed.');
  if (name.startsWith('DATABASE_') && !/[?&]sslmode=verify-full(&|$)/.test(value)) {
    fail(
      'The address must end with ?sslmode=verify-full (in place of sslmode=require). Nothing changed.',
    );
  }
  await put(name, value, true);
  console.log(`${name}: set. Deploy again for the diary to use it.`);
} else if (action === 'list') {
  console.log(
    Object.keys(await readAll())
      .sort()
      .join('\n'),
  );
} else if (action === 'run') {
  if (rest.length === 0) fail('Give a command to run.');
  const env = { ...process.env, ...(await readAll()), NODE_ENV: 'production' };
  spawn(rest[0], rest.slice(1), { env, stdio: 'inherit' }).on('exit', (code) =>
    process.exit(code ?? 1),
  );
} else {
  fail(`Unknown: ${action}`);
}
