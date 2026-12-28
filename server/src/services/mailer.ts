/**
 * Outgoing email (D27, D51): admin alerts, and one-time codes to the person signing in. Only when SMTP is configured. Behind an interface so tests use
 * a fake and never send anything.
 */
import nodemailer from 'nodemailer';

export interface MailMessage {
  /** One recipient sees their own address; several are hidden from each other. */
  readonly to: readonly string[];
  readonly subject: string;
  readonly text: string;
}

export interface Mailer {
  /** Sends the message; to nobody, does nothing. */
  send(message: MailMessage): Promise<void>;
  /**
   * Set where nothing may run after the answer (Lambda, D57): passes the message to something that sends it, which is
   * quick and is waited for. Callers pass on a message to nobody too, so that both take the same time.
   */
  handOver?(message: MailMessage): Promise<void>;
}

export function createSmtpMailer(smtp: { url: string; from: string }): Mailer {
  const transport = nodemailer.createTransport(smtp.url);
  return {
    async send(message) {
      const [only, ...others] = message.to;
      if (only === undefined) return;
      await transport.sendMail({
        from: smtp.from,
        // Several go in BCC so admins don't see each other's addresses.
        ...(others.length === 0 ? { to: only } : { to: smtp.from, bcc: [...message.to] }),
        subject: message.subject,
        text: message.text,
      });
    },
  };
}

/** Collects messages instead of sending them; optionally fails, to test retries. */
export class FakeMailer implements Mailer {
  readonly sent: MailMessage[] = [];
  failWith: Error | null = null;

  async send(message: MailMessage): Promise<void> {
    if (this.failWith) throw this.failWith;
    this.sent.push(message);
  }
}
