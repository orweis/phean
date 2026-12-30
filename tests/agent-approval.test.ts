import { randomUUID } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { DAY_MS } from "@/lib/dates";
import { agentStatus, longerLifetimes } from "@/lib/domain";
import { agents, events, member, oauthClient, oauthRefreshToken, tasks, user } from "@/server/db/schema";
import {
  agentContext,
  approveAgent,
  approveAgentThen,
  archiveAgent,
  authenticateAgentToken,
  canExtend,
  canRevoke,
  createAgent,
  createSubagent,
  extendAgent,
  findLastApprovedAgent,
  findReconnectableAgent,
  findRenewableAgent,
  listAgents,
  listOwnAgents,
  resolveNamedSubagent,
  resolveOAuthAgent,
  revokeAgent,
} from "@/server/domain/agents";
import type { Ctx } from "@/server/domain/context";
import { getAgentWorkload } from "@/server/domain/overview";
import { captureTasks, claimTask } from "@/server/domain/tasks";

import { addMember, asUser, createTestDb, seedUser, seedWorkspace, type TestDb, type TestUser, type Workspace } from "./support/db";

let testDb: TestDb;
let ws: Workspace;
let owner: Ctx;
let mia: TestUser;
let miaCtx: Ctx;

const grant = { level: "write", lifetimeDays: 30, oauthClientId: "client_1" } as const;

async function rowOf(id: string) {
  const [row] = await testDb.db.select().from(agents).where(eq(agents.id, id));
  return row!;
}

async function eventsOf(id: string): Promise<string[]> {
  const rows = await testDb.db.select({ action: events.action }).from(events).where(eq(events.entityId, id)).orderBy(events.id);
  return rows.map((row) => row.action);
}

/** A refresh token as the provider stores it, so these tests revoke without loading the auth module. */
async function seedRefreshToken(agentId: string, person: TestUser): Promise<void> {
  const clientId = randomUUID();
  await testDb.db.insert(oauthClient).values({ id: randomUUID(), clientId, redirectUris: ["http://127.0.0.1/callback"] });
  await testDb.db.insert(oauthRefreshToken).values({
    id: randomUUID(),
    token: randomUUID(),
    clientId,
    userId: person.id,
    referenceId: agentId,
    expiresAt: new Date(Date.now() + DAY_MS),
    createdAt: new Date(),
    scopes: ["phean:write"],
  });
}

const refreshTokensOf = async (agentId: string) => (await testDb.db.select({ id: oauthRefreshToken.id }).from(oauthRefreshToken).where(eq(oauthRefreshToken.referenceId, agentId))).length;

/** Makes deleting this agent's refresh tokens fail inside the service's transaction, for as long as `run` lasts. */
async function whileTokensCannotBeDeleted(agentId: string, run: () => Promise<void>): Promise<void> {
  const statements = [
    "create function refuse_token_delete() returns trigger language plpgsql as $$ begin raise exception 'no'; end $$",
    `create trigger refuse_token_delete before delete on oauth_refresh_token for each row when (old.reference_id = '${agentId}') execute function refuse_token_delete()`,
  ];
  for (const statement of statements) await testDb.db.execute(sql.raw(statement));
  try {
    await run();
  } finally {
    await testDb.db.execute(sql.raw("drop trigger refuse_token_delete on oauth_refresh_token"));
    await testDb.db.execute(sql.raw("drop function refuse_token_delete()"));
  }
}

const expire = (id: string) => testDb.db.update(agents).set({ accessExpiresAt: new Date(Date.now() - 1000) }).where(eq(agents.id, id));

const leave = (ctx: Ctx, person: { id: string }) =>
  testDb.db.delete(member).where(and(eq(member.organizationId, ctx.tenant.id), eq(member.userId, person.id)));

const setRole = (ctx: Ctx, person: { id: string }, role: string) =>
  testDb.db.update(member).set({ role }).where(and(eq(member.organizationId, ctx.tenant.id), eq(member.userId, person.id)));

/** An agent's context the way the OAuth path builds it. */
async function signedIn(agentId: string): Promise<Ctx> {
  const principal = await resolveOAuthAgent(testDb.db, agentId);
  if (!principal) throw new Error("agent did not resolve");
  return agentContext(testDb.db, principal);
}

async function joinWorkspace(name: string, role: "admin" | "member") {
  const person = await seedUser(testDb.db, name);
  await addMember(testDb.db, ws.tenant, person, role);
  return { person, ctx: asUser(testDb.db, ws.tenant, person, role) };
}

afterEach(() => vi.useRealTimers());

beforeAll(async () => {
  testDb = await createTestDb();
});

beforeEach(async () => {
  ws = await seedWorkspace(testDb.db);
  owner = ws.human;
  ({ person: mia, ctx: miaCtx } = await joinWorkspace("Mia", "member"));
});

afterAll(() => testDb.close());

describe("approving an agent", () => {
  it("approving creates an oauth agent with the chosen level and expiry", async () => {
    const before = Date.now();
    const { agent, renewed } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(renewed).toBe(false);
    expect(agent).toMatchObject({ authKind: "oauth", accessLevel: "write", oauthClientId: "client_1", createdByUserId: mia.id, parentAgentId: null });
    expect(agent.accessExpiresAt!.getTime()).toBeGreaterThanOrEqual(before + 30 * DAY_MS);
    expect(agent.accessExpiresAt!.getTime()).toBeLessThanOrEqual(Date.now() + 30 * DAY_MS);
    expect(agent).not.toHaveProperty("tokenHash");
    const row = await rowOf(agent.id);
    expect(row.tokenHash).toBeNull();
    expect(row.tenantId).toBe(ws.tenant.id);
    expect(await eventsOf(agent.id)).toEqual(["agent.created"]);
  });

  it("a member cannot approve admin", async () => {
    await expect(approveAgent(miaCtx, { name: "Laptop", ...grant, level: "admin" })).rejects.toMatchObject({ code: "forbidden" });
    const rows = await testDb.db.select().from(agents).where(and(eq(agents.tenantId, ws.tenant.id), eq(agents.name, "Laptop")));
    expect(rows).toEqual([]);
  });

  it("an owner can approve admin", async () => {
    const { agent } = await approveAgent(owner, { name: "Laptop", ...grant, level: "admin" });
    expect(agent.accessLevel).toBe("admin");
  });

  it("an agent cannot approve, even at Admin", async () => {
    const { agent } = await approveAgent(owner, { name: "Lead", ...grant, level: "admin" });
    await expect(approveAgent(await signedIn(agent.id), { name: "Other", ...grant })).rejects.toMatchObject({ code: "forbidden" });
    await expect(approveAgent(ws.scout.ctx, { name: "Other", ...grant })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("refuses a lifetime outside the choices, a bad name and an unknown level", async () => {
    await expect(approveAgent(miaCtx, { ...grant, name: "Laptop", lifetimeDays: 14 })).rejects.toMatchObject({ code: "invalid" });
    await expect(approveAgent(miaCtx, { ...grant, name: "Laptop", lifetimeDays: undefined })).rejects.toMatchObject({ code: "invalid" });
    await expect(approveAgent(miaCtx, { ...grant, name: "  " })).rejects.toMatchObject({ code: "invalid" });
    await expect(approveAgent(miaCtx, { ...grant, name: "x".repeat(81) })).rejects.toMatchObject({ code: "invalid" });
    await expect(approveAgent(miaCtx, { ...grant, name: "Laptop", level: "root" as "read" })).rejects.toMatchObject({ code: "invalid" });
  });
});

describe("extending an agent's access", () => {
  it("adds time without touching the connection, and brings back one whose access ended", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant, lifetimeDays: 7 });
    await seedRefreshToken(agent.id, mia);
    const extended = await extendAgent(miaCtx, { agentId: agent.id, lifetimeDays: 90 });
    expect(extended).toMatchObject({ accessLevel: "write", oauthClientId: "client_1", tokensNotBefore: null });
    expect(extended.accessExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 89 * DAY_MS);
    expect(await refreshTokensOf(agent.id)).toBe(1);
    expect(await eventsOf(agent.id)).toEqual(["agent.created", "agent.renewed"]);

    await expire(agent.id);
    expect(await resolveOAuthAgent(testDb.db, agent.id)).toBeNull();
    // What the page's form posts.
    await extendAgent(owner, { agentId: agent.id, lifetimeDays: "1" });
    expect(await resolveOAuthAgent(testDb.db, agent.id)).not.toBeNull();
  });

  it("is a person's call: the approver's, or an owner's or admin's", async () => {
    const { ctx: sam } = await joinWorkspace("Sam", "member");
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    const { agent: lead } = await approveAgent(owner, { name: "Lead", ...grant, level: "admin" });
    for (const ctx of [sam, await signedIn(lead.id), await signedIn(agent.id)]) {
      expect(canExtend(ctx.actor, agent)).toBe(false);
      await expect(extendAgent(ctx, { agentId: agent.id, lifetimeDays: 90 })).rejects.toMatchObject({ code: "forbidden" });
    }
    expect(canExtend(miaCtx.actor, agent)).toBe(true);
    expect(canExtend(owner.actor, agent)).toBe(true);
  });

  it("offers only the lifetimes that add time", () => {
    const now = Date.UTC(2026, 0, 1);
    expect(longerLifetimes(new Date(now + 30 * DAY_MS - 60_000), now)).toEqual([90, 365]);
    expect(longerLifetimes(new Date(now - 1), now)).toEqual([1, 7, 30, 90, 365]);
    expect(longerLifetimes(new Date(now + 365 * DAY_MS), now)).toEqual([]);
    expect(longerLifetimes(null, now)).toEqual([]);
  });
});

describe("renewing an agent", () => {
  it("same person, workspace and name renews the row", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant, lifetimeDays: 1 });
    await seedRefreshToken(agent.id, mia);
    const { agent: again, renewed } = await approveAgent(miaCtx, { name: "Laptop", level: "read", lifetimeDays: 90, oauthClientId: "client_2" });
    expect(renewed).toBe(true);
    expect(again.id).toBe(agent.id);
    expect(again).toMatchObject({ accessLevel: "read", oauthClientId: "client_2" });
    expect(again.accessExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 89 * DAY_MS);
    expect(await refreshTokensOf(agent.id)).toBe(0);
    expect(await eventsOf(agent.id)).toEqual(["agent.created", "agent.renewed"]);
  });

  it("renews an agent whose access has lapsed", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await expire(agent.id);
    const { agent: again, renewed } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(renewed).toBe(true);
    expect(again.id).toBe(agent.id);
    expect(await resolveOAuthAgent(testDb.db, agent.id)).not.toBeNull();
  });

  it("rolls the renewal back when the old tokens cannot be revoked", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await seedRefreshToken(agent.id, mia);
    await whileTokensCannotBeDeleted(agent.id, () => expect(approveAgent(miaCtx, { name: "Laptop", ...grant, level: "read" })).rejects.toThrow());
    expect(await refreshTokensOf(agent.id)).toBe(1);
    expect((await rowOf(agent.id)).accessLevel).toBe("write");
    expect(await eventsOf(agent.id)).toEqual(["agent.created"]);
  });

  it("a different name creates a new agent", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await seedRefreshToken(agent.id, mia);
    const { agent: other, renewed } = await approveAgent(miaCtx, { name: "Desktop", ...grant });
    expect(renewed).toBe(false);
    expect(other.id).not.toBe(agent.id);
    // Compared as the unique index does: a different case is a different name.
    const { agent: cased } = await approveAgent(miaCtx, { name: "laptop", ...grant });
    expect(cased.id).not.toBe(agent.id);
    expect(await refreshTokensOf(agent.id)).toBe(1);
  });

  it("a revoked agent is never renewed", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await revokeAgent(miaCtx, { agentId: agent.id });
    const { agent: fresh, renewed } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(renewed).toBe(false);
    expect(fresh.id).not.toBe(agent.id);
    expect((await rowOf(agent.id)).revokedAt).toBeInstanceOf(Date);
    expect(await resolveOAuthAgent(testDb.db, agent.id)).toBeNull();
  });

  it("an archived agent and its sub-agents stay cut off, off the admin list, and are never renewed", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    const { agent: worker } = await createSubagent(await signedIn(agent.id), { name: "Worker" });
    await revokeAgent(miaCtx, { agentId: agent.id });
    await expect(archiveAgent(miaCtx, { agentId: agent.id })).rejects.toMatchObject({ code: "forbidden" });
    expect(await archiveAgent(owner, { agentId: agent.id })).toEqual({ archived: 2 });

    expect(await resolveOAuthAgent(testDb.db, agent.id)).toBeNull();
    expect(await findRenewableAgent(miaCtx, "Laptop")).toBeNull();
    const listed = await listAgents(owner, {});
    expect(listed.filter(({ id }) => id === agent.id || id === worker.id).map(({ live, archivedAt }) => ({ live, archived: archivedAt !== null }))).toEqual([
      { live: false, archived: true },
      { live: false, archived: true },
    ]);
    const { agent: fresh, renewed } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(renewed).toBe(false);
    expect(fresh.id).not.toBe(agent.id);
  });

  it("two approvals at once leave one agent", async () => {
    const results = await Promise.all([
      approveAgent(miaCtx, { name: "Laptop", ...grant }),
      approveAgent(miaCtx, { name: "Laptop", ...grant }),
    ]);
    expect(results[0].agent.id).toBe(results[1].agent.id);
    expect(results.map((result) => result.renewed).sort()).toEqual([false, true]);
    const rows = await testDb.db.select().from(agents).where(and(eq(agents.tenantId, ws.tenant.id), eq(agents.name, "Laptop")));
    expect(rows).toHaveLength(1);
  });

  it("another member's agent of the same name is not renewed", async () => {
    const { agent } = await approveAgent(owner, { name: "Laptop", ...grant });
    const { agent: mine, renewed } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(renewed).toBe(false);
    expect(mine.id).not.toBe(agent.id);
    expect((await rowOf(agent.id)).createdByUserId).toBe(owner.actor.id);
  });

  it("the same person's agent in another workspace is not renewed", async () => {
    const other = await seedWorkspace(testDb.db, { name: "Globex", owner: "Eli" });
    await addMember(testDb.db, other.tenant, mia, "member");
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    const { agent: there, renewed } = await approveAgent(asUser(testDb.db, other.tenant, mia, "member"), { name: "Laptop", ...grant });
    expect(renewed).toBe(false);
    expect(there.id).not.toBe(agent.id);
  });

  it("finds what an approval would renew, and nothing else", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await createAgent(owner, { name: "Fixed" });
    expect((await findRenewableAgent(miaCtx, "Laptop"))?.id).toBe(agent.id);
    expect((await findRenewableAgent(miaCtx, "  Laptop "))?.id).toBe(agent.id);
    expect(await findRenewableAgent(miaCtx, "laptop")).toBeNull();
    expect(await findRenewableAgent(owner, "Laptop")).toBeNull();
    expect(await findRenewableAgent(owner, "Fixed")).toBeNull();

    await expire(agent.id);
    expect((await findRenewableAgent(miaCtx, "Laptop"))?.id).toBe(agent.id);
    await revokeAgent(miaCtx, { agentId: agent.id });
    expect(await findRenewableAgent(miaCtx, "Laptop")).toBeNull();
  });
});

describe("resolving an agent", () => {
  it("resolves a live agent to its level and tenant, and records last seen", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(await resolveOAuthAgent(testDb.db, agent.id)).toEqual({ agent: { id: agent.id, name: "Laptop", level: "write" }, accessExpiresAt: agent.accessExpiresAt, tenant: ws.tenant });
    expect((await rowOf(agent.id)).lastSeenAt).toBeInstanceOf(Date);
  });

  it("resolve refuses revoked, expired and orphaned agents", async () => {
    const revoked = (await approveAgent(miaCtx, { name: "Revoked", ...grant })).agent;
    await revokeAgent(miaCtx, { agentId: revoked.id });
    expect(await resolveOAuthAgent(testDb.db, revoked.id)).toBeNull();

    const expired = (await approveAgent(miaCtx, { name: "Expired", ...grant })).agent;
    await expire(expired.id);
    expect(await resolveOAuthAgent(testDb.db, expired.id)).toBeNull();

    const orphaned = (await approveAgent(miaCtx, { name: "Orphaned", ...grant })).agent;
    await leave(miaCtx, mia);
    expect(await resolveOAuthAgent(testDb.db, orphaned.id)).toBeNull();

    const { person, ctx } = await joinWorkspace("Gone", "member");
    const accountDeleted = (await approveAgent(ctx, { name: "Deleted", ...grant })).agent;
    await testDb.db.delete(user).where(eq(user.id, person.id));
    expect((await rowOf(accountDeleted.id)).createdByUserId).toBeNull();
    expect(await resolveOAuthAgent(testDb.db, accountDeleted.id)).toBeNull();

    expect(await resolveOAuthAgent(testDb.db, "ag_unknown")).toBeNull();
  });

  it("refuses a token issued before the last renewal, to the second its iat can say", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect((await rowOf(agent.id)).tokensNotBefore).toBeNull();
    const before = Date.now();
    await approveAgent(miaCtx, { name: "Laptop", ...grant, oauthClientId: "client_2" });
    expect((await rowOf(agent.id)).tokensNotBefore!.getTime()).toBeGreaterThanOrEqual(before);

    const renewedAt = new Date("2026-11-06T10:00:00.700Z");
    await testDb.db.update(agents).set({ tokensNotBefore: renewedAt }).where(eq(agents.id, agent.id));
    const second = Math.floor(renewedAt.getTime() / 1000);
    const token = (issuedAt: number) => ({ issuedAt, clientId: "client_2" });
    expect(await resolveOAuthAgent(testDb.db, agent.id, token(second - 1))).toBeNull();
    expect(await resolveOAuthAgent(testDb.db, agent.id, token(second))).not.toBeNull();
    expect(await resolveOAuthAgent(testDb.db, agent.id, token(second + 60))).not.toBeNull();
    // Only the client it was last approved for.
    expect(await resolveOAuthAgent(testDb.db, agent.id, { issuedAt: second + 60, clientId: "client_1" })).toBeNull();
  });

  it("resumes when the approver returns", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await leave(miaCtx, mia);
    expect(await resolveOAuthAgent(testDb.db, agent.id)).toBeNull();
    await addMember(testDb.db, ws.tenant, mia, "member");
    expect(await resolveOAuthAgent(testDb.db, agent.id)).not.toBeNull();
  });

  it("refuses a keyed agent: only an OAuth agent signs in with OAuth", async () => {
    expect(await resolveOAuthAgent(testDb.db, ws.scout.agentId)).toBeNull();
  });

  it("resolve lowers the level when the approver is demoted", async () => {
    const { person, ctx } = await joinWorkspace("Ada", "admin");
    const { agent } = await approveAgent(ctx, { name: "Laptop", ...grant, level: "admin" });
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.agent.level).toBe("admin");

    await setRole(ctx, person, "member");
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.agent.level).toBe("write");
    expect((await signedIn(agent.id)).actor.role).toBe("agent_write");
    expect((await rowOf(agent.id)).accessLevel).toBe("admin");

    await setRole(ctx, person, "admin");
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.agent.level).toBe("admin");
  });

  it("reads the approver's role the way Better Auth stores it", async () => {
    const { person, ctx } = await joinWorkspace("Ada", "admin");
    const { agent } = await approveAgent(ctx, { name: "Laptop", ...grant, level: "admin" });
    await setRole(ctx, person, "member,admin");
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.agent.level).toBe("admin");
    await setRole(ctx, person, "something-else");
    expect((await resolveOAuthAgent(testDb.db, agent.id))?.agent.level).toBe("write");
  });

  it("an approver leaving does not affect a fixed key they issued", async () => {
    const { person, ctx } = await joinWorkspace("Ada", "admin");
    const { agent, token } = await createAgent(ctx, { name: "Fixed" });
    await leave(ctx, person);
    expect(await authenticateAgentToken(testDb.db, token)).toEqual({ agent: { id: agent.id, name: "Fixed", level: "write" }, accessExpiresAt: null, tenant: ws.tenant });
  });
});

describe("sub-agents and their parent", () => {
  async function parentWithKey(level: "write" | "admin" = "write", approver = miaCtx) {
    const { agent } = await approveAgent(approver, { name: "Lead", ...grant, level });
    const { agent: sub, token } = await createSubagent(await signedIn(agent.id), { name: "Worker" });
    return { parent: agent, sub, token };
  }

  it("a sub-agent key stops when its OAuth parent expires, and resumes on renewal", async () => {
    const { parent, sub, token } = await parentWithKey();
    expect((await authenticateAgentToken(testDb.db, token))?.agent.id).toBe(sub.id);
    await expire(parent.id);
    expect(await authenticateAgentToken(testDb.db, token)).toBeNull();
    await approveAgent(miaCtx, { name: "Lead", ...grant });
    expect((await authenticateAgentToken(testDb.db, token))?.agent.id).toBe(sub.id);
  });

  it("a sub-agent key stops when its parent's approver leaves", async () => {
    const { token } = await parentWithKey();
    expect(await authenticateAgentToken(testDb.db, token)).not.toBeNull();
    await leave(miaCtx, mia);
    expect(await authenticateAgentToken(testDb.db, token)).toBeNull();
  });

  it("a sub-agent key stops when its keyed parent's row is revoked outside the cascade", async () => {
    const { agent: sub, token } = await createAgent(owner, { name: "Worker", parentAgentId: ws.scout.agentId });
    expect(sub.authKind).toBe("key");
    await testDb.db.update(agents).set({ revokedAt: new Date() }).where(eq(agents.id, ws.scout.agentId));
    expect(await authenticateAgentToken(testDb.db, token)).toBeNull();
  });

  it("a sub-agent never exceeds its parent's level", async () => {
    const { sub, token } = await parentWithKey("admin", owner);
    expect(sub.accessLevel).toBe("write");
    expect((await authenticateAgentToken(testDb.db, token))?.agent.level).toBe("write");

    await approveAgent(owner, { name: "Lead", ...grant, level: "read" });
    expect((await rowOf(sub.id)).accessLevel).toBe("write");
    expect((await authenticateAgentToken(testDb.db, token))?.agent.level).toBe("read");
  });

  it("a named sub-agent on an OAuth token inherits the parent's level and liveness", async () => {
    const { agent: parent } = await approveAgent(miaCtx, { name: "Lead", ...grant });
    const principal = (await resolveOAuthAgent(testDb.db, parent.id))!;
    const named = await resolveNamedSubagent(testDb.db, principal, "Helper");
    expect(named).toMatchObject({ agent: { name: "Helper", level: "write" }, tenant: ws.tenant });
    expect(named!.agent.id).not.toBe(parent.id);

    await approveAgent(miaCtx, { name: "Lead", ...grant, level: "read" });
    const lowered = (await resolveOAuthAgent(testDb.db, parent.id))!;
    expect((await resolveNamedSubagent(testDb.db, lowered, "Helper"))?.agent.level).toBe("read");

    await expire(parent.id);
    expect(await resolveNamedSubagent(testDb.db, principal, "Helper")).toBeNull();

    await approveAgent(miaCtx, { name: "Lead", ...grant });
    expect((await resolveNamedSubagent(testDb.db, principal, "Helper"))?.agent.id).toBe(named!.agent.id);

    await leave(miaCtx, mia);
    expect(await resolveNamedSubagent(testDb.db, principal, "Helper")).toBeNull();
  });

  it("a named sub-agent stays capped at Write under an Admin parent", async () => {
    const { agent: parent } = await approveAgent(owner, { name: "Lead", ...grant, level: "admin" });
    const principal = (await resolveOAuthAgent(testDb.db, parent.id))!;
    expect(principal.agent.level).toBe("admin");
    const named = await resolveNamedSubagent(testDb.db, principal, "Helper");
    expect(named?.agent.level).toBe("write");
    expect((await rowOf(named!.agent.id)).accessLevel).toBe("write");
  });

  it("a named sub-agent stays capped at Write under an Admin key", async () => {
    await testDb.db.update(agents).set({ accessLevel: "admin" }).where(eq(agents.id, ws.scout.agentId));
    const admin = (await authenticateAgentToken(testDb.db, ws.scout.token))!;
    expect((await resolveNamedSubagent(testDb.db, admin, "Helper"))?.agent.level).toBe("write");
  });

  it("a Read credential cannot start a named sub-agent, and acts as itself", async () => {
    await testDb.db.update(agents).set({ accessLevel: "read" }).where(eq(agents.id, ws.closer.agentId));
    const reader = (await authenticateAgentToken(testDb.db, ws.closer.token))!;
    expect(await resolveNamedSubagent(testDb.db, reader, "Helper")).toEqual(reader);
    expect(await testDb.db.select().from(agents).where(eq(agents.parentAgentId, ws.closer.agentId))).toEqual([]);
    expect(await eventsOf(ws.closer.agentId)).toEqual(["agent.created"]);

    const { agent } = await approveAgent(miaCtx, { name: "Reader", ...grant, level: "read" });
    const oauthReader = (await resolveOAuthAgent(testDb.db, agent.id))!;
    expect(await resolveNamedSubagent(testDb.db, oauthReader, "Helper")).toEqual(oauthReader);
    expect(await testDb.db.select().from(agents).where(eq(agents.parentAgentId, agent.id))).toEqual([]);
  });

  it("a named sub-agent that already exists keeps resolving at Read when its parent drops to Read", async () => {
    const writer = (await authenticateAgentToken(testDb.db, ws.closer.token))!;
    const helper = await resolveNamedSubagent(testDb.db, writer, "Helper");
    expect(helper?.agent.level).toBe("write");

    await testDb.db.update(agents).set({ accessLevel: "read" }).where(eq(agents.id, ws.closer.agentId));
    const reader = (await authenticateAgentToken(testDb.db, ws.closer.token))!;
    const again = await resolveNamedSubagent(testDb.db, reader, "Helper");
    expect(again?.agent).toEqual({ id: helper!.agent.id, name: "Helper", level: "read" });
  });
});

describe("revoking an agent", () => {
  it("a member revokes their own agent but not another's", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    const { agent: theirs } = await approveAgent(owner, { name: "Theirs", ...grant });
    await expect(revokeAgent(miaCtx, { agentId: theirs.id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(revokeAgent(miaCtx, { agentId: ws.scout.agentId })).rejects.toMatchObject({ code: "forbidden" });
    expect((await rowOf(theirs.id)).revokedAt).toBeNull();

    await expect(revokeAgent(miaCtx, { agentId: agent.id })).resolves.toMatchObject({ id: agent.id });
    expect((await rowOf(agent.id)).revokedAt).toBeInstanceOf(Date);
  });

  it("a member revokes one sub-agent of an agent they approved, but not another member's", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    const { agent: worker } = await createSubagent(await signedIn(agent.id), { name: "Worker" });
    const { agent: other } = await createSubagent(await signedIn(agent.id), { name: "Other" });
    expect((await rowOf(worker.id)).createdByUserId).toBeNull();

    const { ctx: theo } = await joinWorkspace("Theo", "member");
    await expect(revokeAgent(theo, { agentId: worker.id })).rejects.toMatchObject({ code: "forbidden" });

    await expect(revokeAgent(miaCtx, { agentId: worker.id })).resolves.toMatchObject({ id: worker.id });
    expect((await rowOf(worker.id)).revokedAt).toBeInstanceOf(Date);
    expect((await rowOf(other.id)).revokedAt).toBeNull();
    expect((await rowOf(agent.id)).revokedAt).toBeNull();

    // The Agents page offers Revoke by the same rule.
    expect(canRevoke(miaCtx.actor, await rowOf(other.id), await rowOf(agent.id))).toBe(true);
    expect(canRevoke(theo.actor, await rowOf(other.id), await rowOf(agent.id))).toBe(false);
    expect(canRevoke(theo.actor, await rowOf(other.id), undefined)).toBe(false);
  });

  it("an owner revokes anyone's agent", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    await expect(revokeAgent(owner, { agentId: agent.id })).resolves.toMatchObject({ id: agent.id });
  });

  it("an admin agent revokes another agent but not itself", async () => {
    const { agent } = await approveAgent(owner, { name: "Lead", ...grant, level: "admin" });
    const lead = await signedIn(agent.id);
    await expect(revokeAgent(lead, { agentId: ws.scout.agentId })).resolves.toMatchObject({ id: ws.scout.agentId });
    await expect(revokeAgent(lead, { agentId: agent.id })).rejects.toMatchObject({ code: "forbidden" });
    expect((await rowOf(agent.id)).revokedAt).toBeNull();
  });

  it("a write agent revokes only its own sub-agents, and a read agent none", async () => {
    const { agent: worker } = await createSubagent(ws.scout.ctx, { name: "Worker" });
    await expect(revokeAgent(ws.closer.ctx, { agentId: worker.id })).rejects.toMatchObject({ code: "forbidden" });
    await expect(revokeAgent(ws.scout.ctx, { agentId: ws.closer.agentId })).rejects.toMatchObject({ code: "forbidden" });
    await expect(revokeAgent(ws.scout.ctx, { agentId: ws.scout.agentId })).rejects.toMatchObject({ code: "forbidden" });
    await expect(revokeAgent(ws.scout.ctx, { agentId: worker.id })).resolves.toMatchObject({ id: worker.id });

    const { agent: reader } = await approveAgent(miaCtx, { name: "Reader", ...grant, level: "read" });
    const { agent: child } = await createAgent(owner, { name: "Child", parentAgentId: reader.id });
    await expect(revokeAgent(await signedIn(reader.id), { agentId: child.id })).rejects.toMatchObject({ code: "forbidden" });
  });

  it("cuts off the agent's tokens and each sub-agent's, in the same transaction", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    const { agent: worker, token } = await createSubagent(await signedIn(agent.id), { name: "Worker" });
    const { agent: bystander } = await approveAgent(miaCtx, { name: "Desktop", ...grant });
    await Promise.all([seedRefreshToken(agent.id, mia), seedRefreshToken(worker.id, mia), seedRefreshToken(bystander.id, mia)]);

    await whileTokensCannotBeDeleted(agent.id, () => expect(revokeAgent(miaCtx, { agentId: agent.id })).rejects.toThrow());
    expect((await rowOf(agent.id)).revokedAt).toBeNull();
    expect(await refreshTokensOf(worker.id)).toBe(1);
    expect(await authenticateAgentToken(testDb.db, token)).not.toBeNull();

    await revokeAgent(miaCtx, { agentId: agent.id });
    expect(await refreshTokensOf(agent.id)).toBe(0);
    expect(await refreshTokensOf(worker.id)).toBe(0);
    expect(await refreshTokensOf(bystander.id)).toBe(1);
    expect((await rowOf(worker.id)).revokedAt).toBeInstanceOf(Date);
    expect(await authenticateAgentToken(testDb.db, token)).toBeNull();
  });
});

describe("listing an agent's standing", () => {
  const listed = async (id: string) => (await listAgents(owner, {})).find((agent) => agent.id === id)!;
  const statusOf = async (id: string) => {
    const agent = await listed(id);
    return agentStatus({ ...agent, accessExpiresAt: agent.accessEndsAt });
  };

  it("shows an agent whose approver left as not live, with its own status, until they return", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Laptop", ...grant });
    expect(await listed(agent.id)).toMatchObject({ live: true, level: "write" });
    await leave(miaCtx, mia);
    expect(await resolveOAuthAgent(testDb.db, agent.id)).toBeNull();
    expect(await listed(agent.id)).toMatchObject({ live: false });
    expect(await statusOf(agent.id)).toBe("approver_left");
    await addMember(testDb.db, ws.tenant, mia, "member");
    expect(await listed(agent.id)).toMatchObject({ live: true });
    expect(await statusOf(agent.id)).not.toBe("approver_left");
  });

  it("lists the level a demoted approver's agent acts at, not the stored grant", async () => {
    const { person, ctx } = await joinWorkspace("Ada", "admin");
    const { agent } = await approveAgent(ctx, { name: "Laptop", ...grant, level: "admin" });
    expect((await listed(agent.id)).level).toBe("admin");
    await setRole(ctx, person, "member");
    const row = await listed(agent.id);
    expect(row).toMatchObject({ accessLevel: "admin", level: "write", live: true });
    expect(row.level).toBe((await resolveOAuthAgent(testDb.db, agent.id))?.agent.level);
  });

  it("ends a sub-agent with its parent, in the list and in the overview's workload", async () => {
    const { agent: parent } = await approveAgent(miaCtx, { name: "Lead", ...grant });
    const { agent: sub } = await createSubagent(await signedIn(parent.id), { name: "Worker" });
    expect((await listed(sub.id)).accessEndsAt).toEqual(parent.accessExpiresAt);
    await expire(parent.id);
    expect(await statusOf(sub.id)).toBe("expired");
    const load = (await getAgentWorkload(owner, {})).find((entry) => entry.agent.id === sub.id)!;
    expect(agentStatus({ ...load.agent, accessExpiresAt: load.agent.accessEndsAt })).toBe("expired");
  });

  it("shows a sub-agent as not live when its parent's approver leaves, and caps it at its parent's level", async () => {
    const { agent: parent } = await approveAgent(miaCtx, { name: "Lead", ...grant });
    const { agent: sub } = await createSubagent(await signedIn(parent.id), { name: "Worker" });
    await testDb.db.update(agents).set({ accessLevel: "read" }).where(eq(agents.id, parent.id));
    expect(await listed(sub.id)).toMatchObject({ accessLevel: "write", level: "read" });
    await leave(miaCtx, mia);
    expect(await statusOf(sub.id)).toBe("approver_left");
    // A fixed key has no approver to lose.
    expect(await statusOf(ws.scout.agentId)).not.toBe("approver_left");
  });
});

describe("the agent last approved for a client", () => {
  it("is this person's most recent approval or renewal for that client in this workspace, if not revoked", async () => {
    // Each approval a second after the last, as a person's would be, so the order never rests on clock resolution.
    vi.useFakeTimers({ toFake: ["Date"] });
    const approve = (input: Parameters<typeof approveAgent>[1]) => {
      vi.setSystemTime(Date.now() + 1000);
      return approveAgent(miaCtx, input);
    };
    expect(await findLastApprovedAgent(miaCtx, "client_1")).toBeNull();
    const { agent: first } = await approve({ name: "Renamed", ...grant });
    await approve({ name: "Elsewhere", ...grant, oauthClientId: "client_2" });
    expect((await findLastApprovedAgent(miaCtx, "client_1"))?.name).toBe("Renamed");

    const { agent: second } = await approve({ name: "Second", ...grant });
    expect((await findLastApprovedAgent(miaCtx, "client_1"))?.id).toBe(second.id);
    // Renewing makes it the last approved again.
    await approve({ name: "Renamed", ...grant });
    expect((await findLastApprovedAgent(miaCtx, "client_1"))?.id).toBe(first.id);
    vi.useRealTimers();

    // Not someone else's, and not a revoked one.
    expect(await findLastApprovedAgent(owner, "client_1")).toBeNull();
    await revokeAgent(miaCtx, { agentId: first.id });
    expect((await findLastApprovedAgent(miaCtx, "client_1"))?.id).toBe(second.id);
  });

  it("is never found from another workspace", async () => {
    await approveAgent(miaCtx, { name: "Renamed", ...grant });
    const other = await seedWorkspace(testDb.db);
    await addMember(testDb.db, other.tenant, mia, "member");
    expect(await findLastApprovedAgent(asUser(testDb.db, other.tenant, mia, "member"), "client_1")).toBeNull();
  });
});

describe("reconnecting an agent chosen by id", () => {
  const reconnect = (ctx: Ctx, agentId: string, issue = vi.fn(async (id: string) => id)) =>
    approveAgentThen(ctx, { agentId, level: "write", lifetimeDays: 90, oauthClientId: "client_2" }, issue);

  it("renews that row, whatever name the client gives, and keeps its sub-agents and claims", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Claude", ...grant });
    const parent = await signedIn(agent.id);
    const { agent: worker } = await createSubagent(parent, { name: "Deck writer" });
    const [task] = (await captureTasks(owner, { tasks: [{ title: "Build Q3 2026 board deck", source: "manual", sourceRef: "deck" }] })).created;
    await claimTask(parent, { taskId: task!.id });
    await seedRefreshToken(agent.id, mia);

    const issue = vi.fn(async (id: string) => `code for ${id}`);
    const { agent: renewed, renewed: wasRenewed, issued } = await reconnect(miaCtx, agent.id, issue);
    expect(issue).toHaveBeenCalledWith(agent.id);
    expect(issued).toBe(`code for ${agent.id}`);
    expect(wasRenewed).toBe(true);
    expect(renewed).toMatchObject({ id: agent.id, name: "Claude", oauthClientId: "client_2", accessLevel: "write" });
    expect(renewed.tokensNotBefore).not.toBeNull();
    expect(await refreshTokensOf(agent.id)).toBe(0);
    expect(await eventsOf(agent.id)).toEqual(["agent.created", "agent.renewed"]);
    expect((await rowOf(worker.id)).parentAgentId).toBe(agent.id);
    const [held] = await testDb.db.select({ claimedBy: tasks.claimedByAgentId }).from(tasks).where(eq(tasks.id, task!.id));
    expect(held!.claimedBy).toBe(agent.id);
  });

  it("renews an expired agent", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Claude", ...grant });
    await expire(agent.id);
    expect(await findReconnectableAgent(miaCtx, agent.id)).toMatchObject({ id: agent.id });
    const { agent: renewed } = await reconnect(miaCtx, agent.id);
    expect(renewed.accessExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it("refuses another person's agent, another workspace's, a revoked one, a sub-agent and a fixed key, and issues nothing", async () => {
    const { agent: owners } = await approveAgent(owner, { name: "Owner's Claude", ...grant });
    const { agent: revoked } = await approveAgent(miaCtx, { name: "Gone", ...grant });
    await revokeAgent(miaCtx, { agentId: revoked.id });
    const { agent: mine } = await approveAgent(miaCtx, { name: "Mine", ...grant });
    const { agent: sub } = await createSubagent(await signedIn(mine.id), { name: "Worker" });
    const { agent: ownersSub } = await createAgent(owner, { name: "Owner's worker", parentAgentId: owners.id });
    const other = await seedWorkspace(testDb.db);
    await addMember(testDb.db, other.tenant, mia, "member");
    const { agent: elsewhere } = await approveAgent(asUser(testDb.db, other.tenant, mia, "member"), { name: "Elsewhere", ...grant });

    const cases: [Ctx, string][] = [
      [miaCtx, owners.id],
      [miaCtx, elsewhere.id],
      [miaCtx, revoked.id],
      [miaCtx, sub.id],
      [owner, ownersSub.id],
      [owner, ws.scout.agentId],
      [miaCtx, "ag_unknown"],
    ];
    for (const [ctx, agentId] of cases) {
      const issue = vi.fn(async () => "code");
      await expect(reconnect(ctx, agentId, issue), agentId).rejects.toMatchObject({ code: "not_found" });
      expect(issue).not.toHaveBeenCalled();
      expect(await findReconnectableAgent(ctx, agentId)).toBeNull();
    }
    expect((await rowOf(owners.id)).oauthClientId).toBe("client_1");
    expect((await rowOf(elsewhere.id)).tokensNotBefore).toBeNull();
  });

  it("still holds the level to what the person may grant", async () => {
    const { agent } = await approveAgent(miaCtx, { name: "Claude", ...grant });
    const issue = vi.fn(async () => "code");
    await expect(approveAgentThen(miaCtx, { agentId: agent.id, level: "admin", lifetimeDays: 30, oauthClientId: "client_1" }, issue)).rejects.toMatchObject({ code: "forbidden" });
    expect(issue).not.toHaveBeenCalled();
  });

  it("lists the person's own agents there, with their sub-agents and open claims", async () => {
    const { agent: claude } = await approveAgent(miaCtx, { name: "Claude", ...grant });
    const { agent: content } = await approveAgent(miaCtx, { name: "Claude Content Agent", ...grant, oauthClientId: "client_2" });
    const { agent: gone } = await approveAgent(miaCtx, { name: "Gone", ...grant });
    await revokeAgent(miaCtx, { agentId: gone.id });
    await approveAgent(owner, { name: "Owner's", ...grant });
    await expire(content.id);
    const parent = await signedIn(claude.id);
    await createSubagent(parent, { name: "Deck writer" });
    const [task] = (await captureTasks(owner, { tasks: [{ title: "Deck", source: "manual", sourceRef: "deck" }] })).created;
    await claimTask(parent, { taskId: task!.id });

    expect(await listOwnAgents(miaCtx)).toEqual([
      { id: claude.id, name: "Claude", oauthClientId: "client_1", expired: false, subagents: ["Deck writer"], openClaims: 1 },
      { id: content.id, name: "Claude Content Agent", oauthClientId: "client_2", expired: true, subagents: [], openClaims: 0 },
    ]);
    expect(await listOwnAgents(ws.scout.ctx)).toEqual([]);
  });
});
