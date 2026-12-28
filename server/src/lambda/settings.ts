/**
 * Settings on AWS Lambda (D57, docs/ARCHITECTURE.md §8.22). Secrets are kept in Parameter Store under
 * PARAMETERS_PATH, one per variable of `.env.example`, and read once when a copy starts. They never pass through the
 * function's own environment, where anyone who may view the function could read them.
 */
import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm';
import { ConfigError, loadConfig, type Config } from '../config.js';

type Env = Readonly<Record<string, string | undefined>>;

/** Every parameter directly under `path`, by its last name: `/diary/dev/DATABASE_URL` is `DATABASE_URL`. */
export async function readParameters(
  path: string,
  client: Pick<SSMClient, 'send'> = new SSMClient({}),
): Promise<Record<string, string>> {
  const found: Record<string, string> = {};
  let next: string | undefined;
  do {
    const page = await client.send(
      new GetParametersByPathCommand({ Path: path, WithDecryption: true, NextToken: next }),
    );
    for (const { Name, Value } of page.Parameters ?? []) {
      if (Name && Value !== undefined) found[Name.slice(Name.lastIndexOf('/') + 1)] = Value;
    }
    next = page.NextToken;
  } while (next);
  return found;
}

/** Whether a connection would be encrypted and the server's certificate checked. */
function verifiesTls(databaseUrl: string): boolean {
  return new URL(databaseUrl).searchParams.get('sslmode') === 'verify-full';
}

/**
 * The template's variables win over the stored ones. The database is reached over the internet, so anything less than a
 * checked certificate is refused.
 */
export function lambdaConfig(env: Env, parameters: Record<string, string>): Config {
  const merged = { ...parameters, ...env };
  const config = loadConfig(merged);
  const unverified = [
    ...(verifiesTls(config.databaseUrl) ? [] : ['DATABASE_URL']),
    ...(verifiesTls(config.databaseDirectUrl) ? [] : ['DATABASE_DIRECT_URL']),
  ];
  if (unverified.length > 0) throw new ConfigError(unverified);
  return config;
}

export async function loadLambdaConfig(env: Env = process.env): Promise<Config> {
  if (!env.PARAMETERS_PATH) throw new ConfigError(['PARAMETERS_PATH']);
  return lambdaConfig(env, await readParameters(env.PARAMETERS_PATH));
}
