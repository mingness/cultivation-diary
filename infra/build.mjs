#!/usr/bin/env node
/**
 * Builds what the AWS deployment uploads (docs/DEPLOY-AWS.md) into infra/dist/:
 *   web.zip    the API, for the Web Function
 *   jobs.zip   scheduled jobs, emails and migrations, for the jobs function
 *   site/      the built web app, for S3
 *
 * Lambda runs on arm64. `--arch x64` builds for an ordinary computer instead, for infra/smoke.mjs.
 */
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('..', import.meta.url));
const out = path.join(root, 'infra/dist');
const arch = process.argv.includes('--arch') ? process.argv.at(-1) : 'arm64';
if (arch !== 'arm64' && arch !== 'x64') throw new Error('--arch must be arm64 or x64');

const run = (command, args, options = {}) =>
  execFileSync(command, args, { cwd: root, stdio: 'inherit', ...options });

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
run('npm', ['run', 'build', '-w', 'shared']);

/** argon2 is compiled code, so it can't be bundled: the locked version for Lambda's processor goes beside the bundle. */
const staging = mkdtempSync(path.join(tmpdir(), 'diary-native-'));
try {
  for (const file of ['package.json', 'package-lock.json']) {
    cpSync(path.join(root, file), path.join(staging, file));
  }
  for (const workspace of ['shared', 'server', 'web']) {
    cpSync(
      path.join(root, workspace, 'package.json'),
      path.join(staging, workspace, 'package.json'),
    );
  }
  run(
    'npm',
    [
      'ci',
      '--workspace=server',
      '--include-workspace-root=false',
      '--omit=dev',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--os=linux',
      `--cpu=${arch}`,
      '--libc=glibc',
    ],
    { cwd: staging },
  );

  for (const name of ['web', 'jobs']) {
    const dir = path.join(out, name);
    await build({
      entryPoints: [path.join(root, `server/src/lambda/${name}.ts`)],
      outfile: path.join(dir, 'index.js'),
      bundle: true,
      platform: 'node',
      target: 'node26',
      // Lambda loads index.js as CommonJS; ES modules aren't documented for Web Functions.
      format: 'cjs',
      external: ['@node-rs/argon2'],
      define: { 'import.meta.url': '__moduleUrl' },
      banner: {
        js:
          "const __moduleUrl = require('node:url').pathToFileURL(__filename).href;\n" +
          "process.env.MIGRATIONS_DIR ??= require('node:path').join(__dirname, 'db/migrations');",
      },
      sourcemap: 'linked',
      sourcesContent: false,
      logLevel: 'warning',
    });
    writeFileSync(path.join(dir, 'package.json'), '{"type":"commonjs"}\n');
    cpSync(path.join(staging, 'node_modules/@node-rs'), path.join(dir, 'node_modules/@node-rs'), {
      recursive: true,
    });
    cpSync(path.join(root, 'db/migrations'), path.join(dir, 'db/migrations'), { recursive: true });
    run('zip', ['-qr', '-X', path.join(out, `${name}.zip`), '.'], { cwd: dir });
  }
} finally {
  rmSync(staging, { recursive: true, force: true });
}

run('npm', ['run', 'build', '-w', 'web']);
cpSync(path.join(root, 'web/dist'), path.join(out, 'site'), { recursive: true });
