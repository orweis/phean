import nodemailer from "nodemailer";

import { emailConfig, type SmtpConfig } from "../config";

export interface Email {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Extra message headers, such as `List-Unsubscribe`. */
  headers?: Record<string, string>;
  /** The same on every try, so a mailbox that got one twice can tell: SMTP itself does not deduplicate. */
  messageId?: string;
}

/** Sends one email; senders take it as a parameter so tests can catch the mail instead. */
export type SendEmail = (email: Email) => Promise<void>;

/** The mail server says the mailbox does not exist, so trying again is no use. */
export class NoSuchMailboxError extends Error {}

/**
 * Whether an SMTP status (RFC 3463) blames the recipient's address: no such mailbox or domain, closed account. The rest of 5.x (refused by policy, listed sender, message too large) is about us.
 */
export const isDeadMailbox = (status: string): boolean => /^5\.(1\.(1|2|3|6|10)|2\.1|4\.4)$/.test(status);

const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1"]);

async function sendOverSmtp(smtp: SmtpConfig, email: Email): Promise<void> {
  const { host, port, auth, from } = smtp;
  const domain = /@([^\s>]+)/.exec(from)?.[1] ?? host;
  const transport = nodemailer.createTransport({
    host,
    port,
    // Introduces itself by the sending domain: Google's relay hangs up on the default, a bare local address.
    name: domain,
    secure: port === 465,
    // Mail and the password never cross the network in the clear.
    requireTLS: !LOOPBACK.has(host),
    ...(auth && { auth }),
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
  try {
    await transport.sendMail({
      from,
      to: { name: "", address: email.to },
      subject: email.subject,
      html: email.html,
      text: email.text,
      headers: email.headers,
      ...(email.messageId && { messageId: `<${email.messageId}@${domain}>` }),
    });
  } catch (error) {
    const { command, response } = error as { command?: string; response?: string };
    if (command === "RCPT TO" && isDeadMailbox(/^\d{3}[ -](\d\.\d{1,3}\.\d{1,3})/.exec(response ?? "")?.[1] ?? "")) throw new NoSuchMailboxError(response);
    throw error;
  } finally {
    transport.close();
  }
}

const RESEND_URL = "https://api.resend.com/emails";

/** Sends with what this deployment has set up, or refuses when it has nothing. */
export const sendEmail: SendEmail = async (email) => {
  const config = emailConfig();
  if (!config) throw new Error("Email is not set up: set SMTP_HOST and PHEAN_EMAIL_FROM.");
  if ("smtp" in config) return sendOverSmtp(config.smtp, email);
  const response = await fetch(RESEND_URL, {
    method: "POST",
    headers: { authorization: `Bearer ${config.apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from: config.from, to: [email.to], subject: email.subject, html: email.html, text: email.text }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Resend refused the email: ${response.status} ${(await response.text()).slice(0, 200)}`);
};
