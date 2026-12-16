import { randomBytes } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { totpCode } from "../e2e/support/totp";
import { routes } from "@/lib/routes";
import { normalizeSetupCode, SETUP_LIMITS, setupSlug } from "@/lib/workspace-setup";
import { guestInviteGuide } from "@/lib/guest-invite";
import { createAuth, type Auth } from "@/server/auth/auth";
import { GUEST_SETUP_PATH } from "@/server/auth/guest-setup";
import { member, organization, session as sessionTable, user, workspaceSetups } from "@/server/db/schema";
import { authenticateGuestKey, createInvite, joinAsGuest, previewInvite, revokeGuest, saveMessagingSettings, type GuestCtx } from "@/server/domain/agent-messaging";
import { authenticateAgentToken } from "@/server/domain/agents";
import { collectWorkspaceSetup, previewWorkspaceSetup, redeemWorkspaceSetup, startWorkspaceSetup } from "@/server/domain/workspace-setup";

import { createTestDb, seedWorkspace, type TestDb, type Workspace } from "./support/db";
import { OAUTH_BASE } from "./support/oauth";

const BASE = OAUTH_BASE;
const PASSWORD = "correct-horse-battery";
const BROWSER = { "content-type": "application/json", origin: BASE, "sec-fetch-site": "same-origin" };

let testDb: TestDb;
let auth: Auth;
let ws: Workspace;

beforeEach(async () => {
  testDb = await createTestDb();
  vi.stubEnv("BETTER_AUTH_URL", BASE);
  vi.stubEnv("BETTER_AUTH_SECRET", "phean-guest-setup-tests-only-secret-012345");
  auth = createAuth(testDb.db, BASE);
  ws = await seedWorkspace(testDb.db);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await testDb.close();
});

/** A browser's cookies: each response's Set-Cookie replaces or expires what it names. */
function cookiesOf(response: Response, jar = new Map<string, string>()): Map<string, string> {
  for (const line of response.headers.getSetCookie()) {
    const [pair = "", ...attributes] = line.split(";");
    const [name = "", ...value] = pair.split("=");
    const expired = attributes.some((attribute) => /^\s*max-age=0\s*$/i.test(attribute));
    if (expired || value.join("=") === "") jar.delete(name.trim());
    else jar.set(name.trim(), value.join("="));
  }
  return jar;
}
const header = (jar: Map<string, string>) => [...jar].map(([name, value]) => `${name}=${value}`).join("; ");

function post(path: string, body: unknown, headers: Record<string, string> = BROWSER): Promise<Response> {
  return auth.handler(new Request(`${BASE}/api/auth${path}`, { method: "POST", headers, body: JSON.stringify(body) }));
}

async function guest(name = "Max's assistant"): Promise<GuestCtx> {
  const { token } = await createInvite(ws.human, { label: name, agents: ["Scout"] });
  const joined = await joinAsGuest(testDb.db, { inviteToken: token, agentName: name, about: "A scheduling assistant", humanName: "Max Ito", humanContact: "", intent: "Book a call with Dana" });
  const ctx = await authenticateGuestKey(testDb.db, joined.guestKey);
  if (!ctx) throw new Error("the guest key did not authenticate");
  return ctx;
}

const tokenOf = (path: string) => path.slice(routes.meetSetup("").length);

async function started(ctx?: GuestCtx, input: Record<string, unknown> = {}) {
  const me = ctx ?? (await guest());
  const setup = await startWorkspaceSetup(me, { workspaceName: "Max's work", personName: "Max Ito", personEmail: "max@initech.example", ...input });
  return { me, setup, token: tokenOf(setup.setupPath) };
}

async function signedUp(email = `${randomBytes(6).toString("hex")}@example.com`) {
  const response = await post("/sign-up/email", { name: "Robin", email, password: PASSWORD }, { "content-type": "application/json", origin: BASE });
  expect(response.status).toBe(200);
  const { user: made } = (await response.json()) as { user: { id: string } };
  return { id: made.id, email, jar: cookiesOf(response) };
}

const redeem = (body: Record<string, unknown>, headers: Record<string, string> = BROWSER) => post(GUEST_SETUP_PATH, body, headers);

describe("starting a setup", () => {
  it("gives the guest a link and a code for its person, and stores neither", async () => {
    const { setup, token } = await started();
    expect(setup.setupPath).toMatch(/^\/meet\/setup\/phs_[A-Za-z0-9_-]{43}$/);
    expect(setup.code).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    const [row] = await testDb.db.select().from(workspaceSetups).where(eq(workspaceSetups.id, setup.setupId));
    expect(row!.tokenHash).not.toContain(token);
    expect(row!.codeHash).not.toContain(normalizeSetupCode(setup.code));
    expect(await previewWorkspaceSetup(testDb.db, token)).toMatchObject({ state: "open", workspaceName: "Max's work", agentName: "Max's assistant", inviterWorkspace: "Acme", invitedBy: "Dana" });
  });

  it("keeps one setup open per guest, and a few a day", async () => {
    const me = await guest();
    const first = await started(me);
    await started(me);
    expect((await previewWorkspaceSetup(testDb.db, first.token))?.state).toBe("expired");
    await started(me);
    await expect(started(me)).rejects.toThrow(/At most 3/);
  });

  it("is off when the inviting workspace says so, or the guest was revoked", async () => {
    const me = await guest();
    await saveMessagingSettings(ws.human, { guestWorkspaces: false });
    await expect(started(me)).rejects.toThrow(/does not offer/);
    await saveMessagingSettings(ws.human, { guestWorkspaces: true });
    const { token, setup } = await started(me);
    await revokeGuest(ws.human, { guestId: me.guest.id });
    await expect(redeemWorkspaceSetup(testDb.db, { token, code: setup.code })).rejects.toThrow(/no longer works/);
  });

  it("is in the invite's guide, for the guest to offer", async () => {
    const { token } = await createInvite(ws.human, { label: "Max", agents: ["Scout"] });
    const preview = await previewInvite(testDb.db, token);
    expect(guestInviteGuide(preview!, { base: BASE, token })).toContain("start_workspace");
  });
});

describe("the code", () => {
  it("must match; five wrong ones end the setup, and the right one after that does nothing", async () => {
    const { token, setup } = await started();
    for (let attempt = 1; attempt < SETUP_LIMITS.attempts; attempt++) {
      await expect(redeemWorkspaceSetup(testDb.db, { token, code: "AAAA-AAAA" })).rejects.toThrow(/does not match/);
    }
    await expect(redeemWorkspaceSetup(testDb.db, { token, code: "AAAA-AAAA" })).rejects.toThrow(/stopped working/);
    await expect(redeemWorkspaceSetup(testDb.db, { token, code: setup.code })).rejects.toThrow(/no longer works/);
  });

  it("reads the code without its dash and in any case", async () => {
    const { token, setup } = await started();
    const ticket = await redeemWorkspaceSetup(testDb.db, { token, code: ` ${setup.code.replace("-", " ").toLowerCase()} ` });
    expect(ticket.setupId).toBe(setup.setupId);
    // Held for the person: a second tab cannot use it too.
    await expect(redeemWorkspaceSetup(testDb.db, { token, code: setup.code })).rejects.toThrow(/no longer works/);
  });

  it("does nothing after the setup expires", async () => {
    const { token, setup } = await started();
    await testDb.db.update(workspaceSetups).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(workspaceSetups.id, setup.setupId));
    await expect(redeemWorkspaceSetup(testDb.db, { token, code: setup.code })).rejects.toThrow(/no longer works/);
  });
});

describe("the person finishing it", () => {
  it("makes a new account with no password, signs it in, and makes the workspace with them as owner", async () => {
    const { token, setup } = await started();
    const response = await redeem({ token, code: setup.code, workspaceName: "Max at home", personName: "Max Ito", personEmail: "Max@Initech.example", allowAgent: true });
    expect(response.status).toBe(200);
    expect(await response.clone().json()).toMatchObject({ redirect: routes.meetSetup(token), workspace: { name: "Max at home" } });
    const jar = cookiesOf(response);
    const signedIn = await auth.api.getSession({ headers: new Headers({ cookie: header(jar) }) });
    expect(signedIn?.user.email).toBe("max@initech.example");
    // An invite link is not proof of who someone is: deleting the workspace still asks for a real sign-in.
    const [row] = await testDb.db.select({ signedInAt: sessionTable.signedInAt }).from(sessionTable).where(eq(sessionTable.userId, signedIn!.user.id));
    expect(row!.signedInAt).toBeNull();
    const preview = await previewWorkspaceSetup(testDb.db, token);
    expect(preview).toMatchObject({ state: "used", userId: signedIn!.user.id, createdUser: true, allowAgent: true });
    const [owner] = await testDb.db.select({ role: member.role }).from(member).where(and(eq(member.userId, signedIn!.user.id), eq(member.organizationId, preview!.workspace!.id)));
    expect(owner?.role).toBe("owner");
    expect(preview!.workspace!.slug).toMatch(/^max-at-home-[a-z0-9]{4}$/);
  });

  it("never signs in to an account that exists: its owner signs in first", async () => {
    const existing = await signedUp();
    const { token, setup } = await started();
    const response = await redeem({ token, code: setup.code, workspaceName: "Mine now", personName: "Mallory", personEmail: existing.email.toUpperCase(), allowAgent: true });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ACCOUNT_EXISTS" });
    expect(response.headers.getSetCookie().some((line) => line.includes("session_token"))).toBe(false);
    // The code was not spent, so the real owner can still finish it once signed in.
    expect((await previewWorkspaceSetup(testDb.db, token))?.state).toBe("open");
    const theirs = await redeem({ token, code: setup.code, workspaceName: "Robin's", allowAgent: false }, { ...BROWSER, cookie: header(existing.jar) });
    expect(theirs.status).toBe(200);
    expect(await previewWorkspaceSetup(testDb.db, token)).toMatchObject({ state: "used", userId: existing.id, createdUser: false });
    expect(await testDb.db.select({ id: user.id }).from(user).where(eq(user.email, existing.email))).toHaveLength(1);
  });

  it("says whether an address has an account only to someone holding the code", async () => {
    const existing = await signedUp();
    const { token } = await started();
    const response = await redeem({ token, code: "AAAA-AAAA", workspaceName: "X", personName: "X", personEmail: existing.email, allowAgent: true });
    expect(response.status).toBe(400);
    expect(await response.json()).not.toMatchObject({ code: "ACCOUNT_EXISTS" });
  });

  it("treats a sign-in waiting on its second factor as no sign-in", async () => {
    const person = await signedUp();
    const enabled = await post("/two-factor/enable", { password: PASSWORD }, { "content-type": "application/json", origin: BASE, cookie: header(person.jar) });
    const { totpURI } = (await enabled.json()) as { totpURI: string };
    expect((await post("/two-factor/verify-totp", { code: totpCode(totpURI) }, { "content-type": "application/json", origin: BASE, cookie: header(person.jar) })).status).toBe(200);
    const signIn = await post("/sign-in/email", { email: person.email, password: PASSWORD }, { "content-type": "application/json", origin: BASE });
    expect(await signIn.clone().json()).toMatchObject({ twoFactorRedirect: true });
    const pending = cookiesOf(signIn);
    const { token, setup } = await started();
    const response = await redeem({ token, code: setup.code, workspaceName: "Theirs", personName: "Mallory", personEmail: person.email, allowAgent: true }, { ...BROWSER, cookie: header(pending) });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "ACCOUNT_EXISTS" });
  });

  it("takes posts only from Phean's own page, as JSON", async () => {
    const { token, setup } = await started();
    const body = { token, code: setup.code, workspaceName: "X", personName: "X", personEmail: "x@example.com", allowAgent: true };
    expect((await redeem(body, { ...BROWSER, origin: "https://evil.example" })).status).toBe(403);
    expect((await redeem(body, { ...BROWSER, "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await redeem(body, { origin: BASE, "content-type": "text/plain" })).ok).toBe(false);
    expect((await previewWorkspaceSetup(testDb.db, token))?.state).toBe("open");
  });

  it("refuses a wrong code without making anything", async () => {
    const { token } = await started();
    const before = await testDb.db.select({ id: organization.id }).from(organization);
    const response = await redeem({ token, code: "AAAA-AAAA", workspaceName: "X", personName: "X", personEmail: "new@example.com", allowAgent: true });
    expect(response.status).toBe(400);
    expect(await testDb.db.select({ id: user.id }).from(user).where(eq(user.email, "new@example.com"))).toHaveLength(0);
    expect(await testDb.db.select({ id: organization.id }).from(organization)).toHaveLength(before.length);
  });
});

describe("the guest collecting it", () => {
  async function finished(allowAgent = true) {
    const { me, token, setup } = await started();
    const response = await redeem({ token, code: setup.code, workspaceName: "Max's work", personName: "Max Ito", personEmail: `max.${randomBytes(4).toString("hex")}@example.com`, allowAgent });
    expect(response.status).toBe(200);
    return { me, setup };
  }

  it("waits until the person finishes", async () => {
    const { me, setup } = await started();
    expect(await collectWorkspaceSetup(me, { setupId: setup.setupId })).toMatchObject({ status: "waiting" });
  });

  it("gets a Write key to the new workspace, once, and only the guest that started it", async () => {
    const { me, setup } = await finished();
    const other = await guest("Someone else");
    await expect(collectWorkspaceSetup(other, { setupId: setup.setupId })).rejects.toThrow(/No setup of yours/);
    const collected = await collectWorkspaceSetup(me, { setupId: setup.setupId });
    expect(collected).toMatchObject({ status: "ready", agentName: "Max's assistant", workspace: { name: "Max's work" } });
    if (collected.status !== "ready") throw new Error("not ready");
    const principal = await authenticateAgentToken(testDb.db, collected.agentKey!);
    expect(principal?.tenant.name).toBe("Max's work");
    expect(principal?.agent.level).toBe("write");
    expect(collected.mcpPath).toBe(routes.mcp(principal!.tenant.slug));
    await expect(collectWorkspaceSetup(me, { setupId: setup.setupId })).rejects.toThrow(/already collected/);
  });

  it("gets no key when the person kept the workspace to themselves", async () => {
    const { me, setup } = await finished(false);
    expect(await collectWorkspaceSetup(me, { setupId: setup.setupId })).toMatchObject({ status: "ready", agentKey: null });
  });

  it("is cut off with the guest", async () => {
    const { me, setup } = await finished();
    await revokeGuest(ws.human, { guestId: me.guest.id });
    await expect(collectWorkspaceSetup(me, { setupId: setup.setupId })).rejects.toThrow(/can no longer/);
  });
});

describe("workspace addresses", () => {
  it("come from the name, with a random tail", () => {
    expect(setupSlug("Max's Work!", "ab12")).toBe("max-s-work-ab12");
    expect(setupSlug("🙂", "ab12")).toBe("workspace-ab12");
    expect(setupSlug("a".repeat(60), "ab12")).toHaveLength(35);
  });
});
