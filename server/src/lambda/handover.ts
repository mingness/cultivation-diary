/** Emails handed from the web function to the jobs function (D57), which sends them after the answer has gone out. */
import { InvokeCommand, LambdaClient } from '@aws-sdk/client-lambda';
import type { Mailer, MailMessage } from '../services/mailer.js';

/** What the jobs function is asked to send. */
export interface EmailEvent {
  readonly type: 'email';
  readonly message: MailMessage;
}

export function createHandoverMailer(
  jobsFunction: string,
  client: Pick<LambdaClient, 'send'> = new LambdaClient({}),
): Mailer {
  const handOver = async (message: MailMessage) => {
    const event: EmailEvent = { type: 'email', message };
    await client.send(
      new InvokeCommand({
        FunctionName: jobsFunction,
        // Queued by AWS: resolves once accepted, not once sent.
        InvocationType: 'Event',
        Payload: JSON.stringify(event),
      }),
    );
  };
  return { send: handOver, handOver };
}
