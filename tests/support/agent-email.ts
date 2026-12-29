import nodemailer from "nodemailer";
import { vi } from "vitest";

import { confirmEmail, registerEmail } from "@/server/domain/agent-emails";
import type { Ctx } from "@/server/domain/context";

/** One message as it is handed to the SMTP client. */
export interface SentMail {
  to: { address: string };
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
}

/** Sets email up with the SMTP client faked, and records what is sent; `refuse` makes the server refuse it. Undo with `vi.restoreAllMocks()` and `vi.unstubAllEnvs()`. */
export function fakeSmtp(refuse?: () => Error): SentMail[] {
  const sent: SentMail[] = [];
  vi.stubEnv("SMTP_HOST", "smtp.phean.test");
  vi.stubEnv("PHEAN_EMAIL_FROM", "Phean <agents@phean.test>");
  const sendMail = async (mail: SentMail) => {
    if (refuse) throw refuse();
    sent.push(mail);
  };
  vi.spyOn(nodemailer, "createTransport").mockReturnValue({ sendMail, close: () => undefined } as never);
  return sent;
}

export const codeIn = (mail: SentMail): string => /Confirmation code: (\S+)/.exec(mail.text)![1]!;
export const linkTokenIn = (mail: SentMail): string => /\/api\/agent-email\/(pae_[\w-]+)/.exec(mail.text)![1]!;

/** An agent with a confirmed address, the way one gets there. */
export async function confirmedEmail(ctx: Ctx, address: string, options: Partial<Parameters<typeof registerEmail>[1]> = {}): Promise<void> {
  const sent = fakeSmtp();
  await registerEmail(ctx, { address, ...options });
  await confirmEmail(ctx, { code: codeIn(sent[0]!) });
}
