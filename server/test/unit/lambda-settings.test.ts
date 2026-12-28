/** Settings on AWS Lambda (D57): from Parameter Store, over a verified connection or not at all. */
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ConfigError } from '../../src/config.js';
import { lambdaConfig, readParameters } from '../../src/lambda/settings.js';

const hex = () => randomBytes(32).toString('hex');
const POOLED = 'postgres://u:p@ep-x-pooler.eu-central-1.aws.neon.tech/diary?sslmode=verify-full';
const DIRECT = 'postgres://u:p@ep-x.eu-central-1.aws.neon.tech/diary?sslmode=verify-full';
const stored = {
  DATABASE_URL: POOLED,
  DATABASE_DIRECT_URL: DIRECT,
  DIARY_KEYRING: `v1:${hex()}`,
  PROFILE_KEYRING: `v1:${hex()}`,
  SESSION_SECRET: hex(),
  CRON_SECRET: hex(),
};
const env = { NODE_ENV: 'production', DATABASE_POOL_MAX: '5' };

function refused(parameters: Record<string, string>): readonly string[] {
  try {
    lambdaConfig(env, parameters);
  } catch (err) {
    if (err instanceof ConfigError) return err.invalidVariables;
    throw err;
  }
  return [];
}

describe('lambdaConfig', () => {
  it('joins the stored secrets with the template’s variables, which win', () => {
    const config = lambdaConfig(env, { ...stored, NODE_ENV: 'development' });
    expect(config).toMatchObject({
      env: 'production',
      databaseUrl: POOLED,
      databaseDirectUrl: DIRECT,
      databasePoolMax: 5,
    });
  });

  it.each(['', '?sslmode=disable', '?sslmode=require', '?sslmode=no-verify'])(
    'refuses a database connection ending "%s", whose certificate might not be checked',
    (ending) => {
      const url = POOLED.replace('?sslmode=verify-full', ending);
      expect(refused({ ...stored, DATABASE_URL: url })).toEqual(['DATABASE_URL']);
      expect(refused({ ...stored, DATABASE_DIRECT_URL: url })).toEqual(['DATABASE_DIRECT_URL']);
    },
  );
});

describe('readParameters', () => {
  it('reads every page, decrypted, naming each by the end of its path', async () => {
    const pages = [
      { Parameters: [{ Name: '/diary/dev/A', Value: '1' }], NextToken: 'more' },
      { Parameters: [{ Name: '/diary/dev/B', Value: '2' }] },
    ];
    const asked: unknown[] = [];
    const client = {
      send: async (command: { input: unknown }) => {
        asked.push(command.input);
        return pages[asked.length - 1];
      },
    };
    expect(await readParameters('/diary/dev', client as never)).toEqual({ A: '1', B: '2' });
    expect(asked).toMatchObject([{ WithDecryption: true }, { NextToken: 'more' }]);
  });
});
