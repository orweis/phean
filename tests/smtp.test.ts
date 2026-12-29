import type { AddressInfo } from "node:net";

import { SMTPServer } from "smtp-server";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isDeadMailbox, NoSuchMailboxError, sendEmail } from "@/server/digest/email";

/** A real SMTP server on this machine, as Google's relay or any other would answer. */
async function listen(options: { startTls?: boolean; refuse?: string } = {}) {
  const seen: { user?: string; helo?: string; from?: string; to: string[]; raw: string }[] = [];
  const server = new SMTPServer({
    allowInsecureAuth: true,
    disabledCommands: options.startTls ? [] : ["STARTTLS"],
    onAuth: (auth, _session, done) => (auth.password === "right" ? done(null, { user: auth.username }) : done(new Error("Invalid login"))),
    onRcptTo: (_address, _session, done) => (options.refuse ? done(Object.assign(new Error(options.refuse), { responseCode: 550 })) : done()),
    onData(stream, session, done) {
      let raw = "";
      stream.on("data", (chunk: Buffer) => (raw += chunk.toString()));
      stream.on("end", () => {
        const { mailFrom, rcptTo } = session.envelope;
        seen.push({ user: session.user, helo: session.hostNameAppearsAs, from: mailFrom ? mailFrom.address : undefined, to: rcptTo.map((one) => one.address), raw });
        done();
      });
    },
  });
  server.on("error", () => undefined);
  await new Promise<void>((resolve) => server.listen(0, "0.0.0.0", resolve));
  stop = () => new Promise((resolve) => server.close(() => resolve()));
  vi.stubEnv("SMTP_HOST", "127.0.0.1");
  vi.stubEnv("SMTP_PORT", String((server.server.address() as AddressInfo).port));
  vi.stubEnv("SMTP_USER", "agents@phean.test");
  vi.stubEnv("SMTP_PASSWORD", "right");
  vi.stubEnv("PHEAN_EMAIL_FROM", "Phean <agents@phean.test>");
  return seen;
}

let stop: () => Promise<void> = async () => undefined;
afterEach(async () => {
  await stop();
  vi.unstubAllEnvs();
});

const email = { to: "scout@example.com", subject: "One\r\nBcc: victim@example.com", html: "<p>Hi</p>", text: "Hi", headers: { "List-Unsubscribe": "<https://phean.test/x>" }, messageId: "dl_1_2_3" };

describe("sending over SMTP", () => {
  it("signs in, names itself by its domain and sends one message with its own id, to one address only", async () => {
    const seen = await listen();
    await sendEmail(email);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ user: "agents@phean.test", helo: "phean.test", from: "agents@phean.test", to: ["scout@example.com"] });
    expect(seen[0]!.raw).toContain("Message-ID: <dl_1_2_3@phean.test>");
    expect(seen[0]!.raw).toContain("List-Unsubscribe: <https://phean.test/x>");
    expect(seen[0]!.raw).not.toMatch(/^Bcc:/m);
  });

  it("tells an address nobody has from every other refusal", async () => {
    await listen({ refuse: "5.1.1 No such user" });
    await expect(sendEmail(email)).rejects.toBeInstanceOf(NoSuchMailboxError);
    await stop();
    await listen({ refuse: "5.4.5 Daily SMTP relay limit exceeded for user" });
    const limited = await sendEmail(email).catch((error: unknown) => error);
    expect(String(limited)).toContain("5.4.5");
    expect(limited).not.toBeInstanceOf(NoSuchMailboxError);
    expect(["5.1.1", "5.1.2", "5.2.1"].every(isDeadMailbox)).toBe(true);
    expect(["5.0.0", "5.1.8", "5.2.2", "5.7.1", "4.1.1"].some(isDeadMailbox)).toBe(false);
  });

  it("refuses a wrong password, and never sends without encryption to a server elsewhere", async () => {
    const seen = await listen();
    vi.stubEnv("SMTP_PASSWORD", "wrong");
    await expect(sendEmail(email)).rejects.toThrow(/Invalid login/);
    // The same server by a name that is not this machine's: it offers no TLS, so nothing goes out.
    vi.stubEnv("SMTP_PASSWORD", "right");
    vi.stubEnv("SMTP_HOST", "127.0.0.2");
    await expect(sendEmail(email)).rejects.toThrow(/STARTTLS/i);
    expect(seen).toEqual([]);
  });
});
