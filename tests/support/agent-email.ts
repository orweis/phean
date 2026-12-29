import { vi } from "vitest";

import { confirmEmail, registerEmail } from "@/server/domain/agent-emails";
import type { Ctx } from "@/server/domain/context";

/** One request to Resend, as it would leave the server. */
export interface SentMail {
  to: string[];
  subject: string;
  html: string;
  text: string;
  headers: Record<string, string>;
  key: string | null;
}

/** Sets email up with Resend faked at `fetch`, and records what is sent. Undo with `vi.unstubAllGlobals()` and `vi.unstubAllEnvs()`. */
export function fakeResend(respond: () => number = () => 200): SentMail[] {
  const sent: SentMail[] = [];
  vi.stubEnv("RESEND_API_KEY", "re_test");
  vi.stubEnv("PHEAN_EMAIL_FROM", "Phean <agents@phean.test>");
  vi.stubGlobal("fetch", async (url: string | URL, init?: RequestInit) => {
    if (String(url) !== "https://api.resend.com/emails") throw new Error(`Unexpected request to ${String(url)}`);
    sent.push({ ...(JSON.parse(String(init!.body)) as Omit<SentMail, "key">), key: new Headers(init!.headers).get("idempotency-key") });
    return new Response("{}", { status: respond() });
  });
  return sent;
}

export const codeIn = (mail: SentMail): string => /Confirmation code: (\S+)/.exec(mail.text)![1]!;
export const linkTokenIn = (mail: SentMail): string => /\/api\/agent-email\/(pae_[\w-]+)/.exec(mail.text)![1]!;

/** An agent with a confirmed address, the way one gets there. */
export async function confirmedEmail(ctx: Ctx, address: string, options: Partial<Parameters<typeof registerEmail>[1]> = {}): Promise<void> {
  const realFetch = globalThis.fetch;
  const sent = fakeResend();
  try {
    await registerEmail(ctx, { address, ...options });
    await confirmEmail(ctx, { code: codeIn(sent[0]!) });
  } finally {
    vi.stubGlobal("fetch", realFetch);
  }
}
