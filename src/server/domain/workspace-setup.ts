import { randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import { and, eq, gte, inArray, sql } from "drizzle-orm";

import { toMemberRole } from "@/lib/domain";
import { routes } from "@/lib/routes";
import {
  formatSetupCode,
  normalizeSetupCode,
  SETUP_CODE_ALPHABET,
  SETUP_CODE_LENGTH,
  SETUP_LIMITS,
  SETUP_TOKEN_PREFIX,
  type SetupState,
} from "@/lib/workspace-setup";

import type { Db } from "../db/client";
import { newId } from "../db/ids";
import { agentGuests, member, organization, user, workspaceSetups, type WorkspaceSetupRow } from "../db/schema";
import { createAgent } from "./agents";
import { guestEventCtx, hashSecret, settingsFor, type GuestCtx } from "./agent-messaging";
import { inTransaction, type Ctx, type Tenant } from "./context";
import { DomainError, forbidden, invalid } from "./errors";
import { recordEvent } from "./events";
import { CollectWorkspaceInput, StartWorkspaceInput } from "./schemas";
import { parseInput } from "./service";

/**
 * A guest agent sets up a Phean workspace of its own for its person, from the invite that admitted it.
 *
 * 1. The guest asks (`startWorkspaceSetup`, its guest key): it gets a link (`/meet/setup/<phs_...>`)
 *    and an eight-letter code, both for its person, and a setup id for itself.
 * 2. The person opens the link and types the code (`redeemWorkspaceSetup`). The link alone does
 *    nothing; five wrong codes kill the setup. The sign-in plugin (`auth/guest-setup.ts`) then makes
 *    the workspace in the account they are signed in to, or in a new account with no way to sign in
 *    yet, and signs them in to that. It never signs anyone in to an account that already exists.
 * 3. The guest collects (`collectWorkspaceSetup`, the same guest key): a Write key in the new
 *    workspace if the person allowed it, once.
 *
 * Every step checks the guest is still active and its host still takes guests and allows this, so
 * revoking the guest, or switching guests or this off, stops a setup at whatever step it is.
 */

const missing = (message: string) => new DomainError("not_found", message);

function setupCode(): string {
  return Array.from({ length: SETUP_CODE_LENGTH }, () => SETUP_CODE_ALPHABET[randomInt(SETUP_CODE_ALPHABET.length)]).join("");
}

function sameHash(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const minutesFromNow = (minutes: number) => new Date(Date.now() + minutes * 60_000);

export interface StartedSetup {
  setupId: string;
  /** For the person: the page, as a path, and the code they type there. */
  setupPath: string;
  code: string;
  expiresAt: Date;
}

/** Whether the guest and its host still allow a setup, read fresh. */
async function assertGuestMaySetUp(db: Db, tenantId: string, guestId: string): Promise<void> {
  const [guest] = await db.select({ status: agentGuests.status }).from(agentGuests).where(and(eq(agentGuests.tenantId, tenantId), eq(agentGuests.id, guestId)));
  const settings = await settingsFor(db, tenantId);
  if (guest?.status !== "active" || !settings.guestsEnabled) throw forbidden("This guest can no longer set up a workspace here.");
  if (!settings.guestWorkspaces) throw forbidden("The workspace that invited you does not offer guests a workspace of their own.");
}

/**
 * A guest asks for a workspace for its person. One setup waits at a time: asking again ends the one
 * before. At most `SETUP_LIMITS.perGuestPerDay` a day.
 */
export async function startWorkspaceSetup(ctx: GuestCtx, input: unknown): Promise<StartedSetup> {
  const { workspaceName, personName, personEmail } = parseInput(StartWorkspaceInput, input);
  await assertGuestMaySetUp(ctx.db, ctx.tenant.id, ctx.guest.id);
  const token = `${SETUP_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  const code = setupCode();
  const expiresAt = minutesFromNow(SETUP_LIMITS.openMinutes);
  return inTransaction(guestEventCtx(ctx), async (tx) => {
    const mine = and(eq(workspaceSetups.tenantId, ctx.tenant.id), eq(workspaceSetups.guestId, ctx.guest.id));
    // Taken under the guest's row lock, so two calls at once cannot both slip under the limit.
    await tx.db.select({ id: agentGuests.id }).from(agentGuests).where(and(eq(agentGuests.tenantId, ctx.tenant.id), eq(agentGuests.id, ctx.guest.id))).for("update");
    const [today] = await tx.db
      .select({ n: sql<number>`count(*)::int` })
      .from(workspaceSetups)
      .where(and(mine, gte(workspaceSetups.createdAt, sql`now() - interval '1 day'`)));
    if ((today?.n ?? 0) >= SETUP_LIMITS.perGuestPerDay) throw forbidden(`At most ${SETUP_LIMITS.perGuestPerDay} workspace setups a day. Try again tomorrow, or finish the one you started.`);
    await tx.db.update(workspaceSetups).set({ state: "dead" }).where(and(mine, eq(workspaceSetups.state, "open")));
    const id = newId("su");
    await tx.db.insert(workspaceSetups).values({
      id,
      tenantId: ctx.tenant.id,
      guestId: ctx.guest.id,
      tokenHash: hashSecret(token),
      codeHash: hashSecret(code),
      workspaceName,
      personName,
      personEmail,
      expiresAt,
    });
    await recordEvent(tx, {
      action: "guest.workspace_started",
      entityType: "agent_guest",
      entityId: ctx.guest.id,
      summary: `${ctx.guest.name} started setting up a Phean workspace for ${ctx.guest.humanName}`,
      data: { guestId: ctx.guest.id, setupId: id },
    });
    return { setupId: id, setupPath: routes.meetSetup(token), code: formatSetupCode(code), expiresAt };
  });
}

/** What the setup page shows. Never the token or the code. */
export interface SetupPreview {
  id: string;
  state: "open" | "used" | "expired";
  workspaceName: string;
  personName: string;
  personEmail: string;
  agentName: string;
  agentAbout: string;
  /** Who invited the agent, and from which workspace. */
  invitedBy: string;
  inviterWorkspace: string;
  expiresAt: Date;
  /** Once redeemed: whose it became, the workspace, and whether the page made that account. */
  userId: string | null;
  workspace: Tenant | null;
  createdUser: boolean;
  allowAgent: boolean;
}

function viewState(row: Pick<WorkspaceSetupRow, "state" | "expiresAt">, now = new Date()): SetupPreview["state"] {
  if (row.state === "redeemed" || row.state === "collected") return "used";
  if (row.state !== "open" || row.expiresAt <= now) return "expired";
  return "open";
}

export async function previewWorkspaceSetup(db: Db, token: string): Promise<SetupPreview | null> {
  if (!token.startsWith(SETUP_TOKEN_PREFIX) || token.length > 120) return null;
  const [row] = await db
    .select({
      setup: workspaceSetups,
      agentName: agentGuests.name,
      agentAbout: agentGuests.about,
      guestStatus: agentGuests.status,
      invitedBy: agentGuests.invitedByName,
      inviterWorkspace: organization.name,
    })
    .from(workspaceSetups)
    .innerJoin(agentGuests, and(eq(agentGuests.tenantId, workspaceSetups.tenantId), eq(agentGuests.id, workspaceSetups.guestId)))
    .innerJoin(organization, eq(organization.id, workspaceSetups.tenantId))
    .where(eq(workspaceSetups.tokenHash, hashSecret(token)));
  if (!row) return null;
  const { setup } = row;
  const [made] = setup.newTenantId ? await db.select({ id: organization.id, slug: organization.slug, name: organization.name }).from(organization).where(eq(organization.id, setup.newTenantId)) : [];
  const state = viewState(setup);
  return {
    id: setup.id,
    state: state === "open" && row.guestStatus !== "active" ? "expired" : state,
    workspaceName: setup.workspaceName,
    personName: setup.personName,
    personEmail: setup.personEmail,
    agentName: row.agentName,
    agentAbout: row.agentAbout,
    invitedBy: row.invitedBy,
    inviterWorkspace: row.inviterWorkspace,
    expiresAt: setup.expiresAt,
    userId: setup.userId,
    workspace: made ?? null,
    createdUser: setup.createdUser,
    allowAgent: setup.allowAgent,
  };
}

/** One answer for a link that never existed, is used, expired or called off: a finder learns nothing. */
const unusable = () => forbidden("This setup link no longer works. Ask your agent to start again.");

export interface RedeemTicket {
  setupId: string;
  tenantId: string;
  guestId: string;
}

/**
 * Checks the code the person typed and holds the setup for them (`redeeming`), so it is used once
 * however many tabs post it. A wrong code counts; at `SETUP_LIMITS.attempts` the setup is dead. The
 * count is committed before the refusal is thrown, so a guesser cannot roll it back.
 */
export async function redeemWorkspaceSetup(db: Db, { token, code }: { token: string; code: string }): Promise<RedeemTicket> {
  if (!token.startsWith(SETUP_TOKEN_PREFIX)) throw unusable();
  const outcome = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(workspaceSetups).where(eq(workspaceSetups.tokenHash, hashSecret(token))).for("update");
    if (!row || viewState(row) !== "open") return { refusal: unusable() } as const;
    await assertGuestMaySetUp(tx, row.tenantId, row.guestId).catch(() => {
      throw unusable();
    });
    if (!sameHash(hashSecret(normalizeSetupCode(code)), row.codeHash)) {
      const attempts = row.attempts + 1;
      const dead = attempts >= SETUP_LIMITS.attempts;
      await tx
        .update(workspaceSetups)
        .set({ attempts, ...(dead && { state: "dead" as SetupState }) })
        .where(eq(workspaceSetups.id, row.id));
      const left = SETUP_LIMITS.attempts - attempts;
      return {
        refusal: invalid(
          dead
            ? "That code is wrong, and this link has now stopped working. Ask your agent to start again."
            : `That code does not match. Check it with your agent (${left} ${left === 1 ? "try" : "tries"} left).`,
        ),
      } as const;
    }
    await tx.update(workspaceSetups).set({ state: "redeeming" }).where(eq(workspaceSetups.id, row.id));
    return { ticket: { setupId: row.id, tenantId: row.tenantId, guestId: row.guestId } } as const;
  });
  if ("refusal" in outcome) throw outcome.refusal;
  return outcome.ticket;
}

/** Gives a held setup back when making the account or workspace failed, so the person can try again. */
export async function releaseWorkspaceSetup(db: Db, ticket: RedeemTicket): Promise<void> {
  await db
    .update(workspaceSetups)
    .set({ state: "open" })
    .where(and(eq(workspaceSetups.id, ticket.setupId), eq(workspaceSetups.state, "redeeming")));
}

/**
 * Records the finished setup: whose account, which workspace, whether the page made the account and
 * whether the agent may work there. Logged in both workspaces: the new one says who set it up; the
 * inviting one only that its guest's person now has a workspace, never which.
 */
export async function finishWorkspaceSetup(
  db: Db,
  ticket: RedeemTicket,
  done: { person: { id: string; name: string }; workspace: Tenant; createdUser: boolean; allowAgent: boolean },
): Promise<void> {
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(workspaceSetups)
      .set({ state: "redeemed", userId: done.person.id, newTenantId: done.workspace.id, createdUser: done.createdUser, allowAgent: done.allowAgent, redeemedAt: new Date() })
      .where(and(eq(workspaceSetups.id, ticket.setupId), eq(workspaceSetups.state, "redeeming")))
      .returning();
    if (!row) throw unusable();
    const [guest] = await tx.select({ name: agentGuests.name, humanName: agentGuests.humanName, invitedBy: agentGuests.invitedByName }).from(agentGuests).where(and(eq(agentGuests.tenantId, row.tenantId), eq(agentGuests.id, row.guestId)));
    const owner: Ctx = { db: tx, tenant: done.workspace, actor: { type: "user", id: done.person.id, name: done.person.name, role: "owner" } };
    await recordEvent(owner, {
      action: "workspace.set_up",
      entityType: "workspace",
      entityId: done.workspace.id,
      summary: `set up ${done.workspace.name} with ${guest?.name ?? "their agent"}, from an invite by ${guest?.invitedBy ?? "another workspace"}`,
      data: { allowAgent: done.allowAgent },
    });
    const [inviter] = await tx.select({ slug: organization.slug, name: organization.name }).from(organization).where(eq(organization.id, row.tenantId));
    const host: Ctx = { db: tx, tenant: { id: row.tenantId, slug: inviter?.slug ?? "", name: inviter?.name ?? "" }, actor: { type: "agent", id: row.guestId, name: `${guest?.name ?? "A guest"} (guest)`, role: "agent_read" } };
    await recordEvent(host, {
      action: "guest.workspace_ready",
      entityType: "agent_guest",
      entityId: row.guestId,
      summary: `${guest?.humanName ?? "A guest's person"} finished setting up a Phean workspace of their own`,
      data: { guestId: row.guestId, setupId: row.id },
    });
  });
}

/** What the guest collects. `waiting` until its person finishes; `ready` once, with its key if it was allowed one. */
export type CollectedSetup =
  | { status: "waiting"; expiresAt: Date; note: string }
  | { status: "ended"; note: string }
  | {
      status: "ready";
      workspace: { name: string; url: string };
      /** The workspace's own MCP address, a path; the adapter makes it absolute. */
      mcpPath: string;
      agentKey: string | null;
      agentName: string | null;
      note: string;
    };

const POLL_MS = 1500;

async function readSetup(ctx: GuestCtx, setupId: string): Promise<WorkspaceSetupRow> {
  const [row] = await ctx.db
    .select()
    .from(workspaceSetups)
    .where(and(eq(workspaceSetups.tenantId, ctx.tenant.id), eq(workspaceSetups.guestId, ctx.guest.id), eq(workspaceSetups.id, setupId)));
  if (!row) throw missing("No setup of yours has that id.");
  return row;
}

/**
 * The guest collects what its person's setup left for it: once, and only the guest that started it.
 * The key is made now, as the person (an owner of the new workspace, read again here), never stored.
 */
export async function collectWorkspaceSetup(ctx: GuestCtx, input: unknown): Promise<CollectedSetup> {
  const { setupId, waitSeconds } = parseInput(CollectWorkspaceInput, input);
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    await assertGuestMaySetUp(ctx.db, ctx.tenant.id, ctx.guest.id);
    const row = await readSetup(ctx, setupId);
    if (row.state === "collected") throw forbidden("You already collected this setup. Its key was shown once.");
    if (row.state === "dead" || ((row.state === "open" || row.state === "redeeming") && row.expiresAt <= new Date())) {
      return { status: "ended", note: "This setup ended: it expired, a newer one replaced it, or the code was typed wrong too often. Start again with start_workspace if your person still wants a workspace." };
    }
    if (row.state === "redeemed") {
      if (row.redeemedAt && row.redeemedAt.getTime() + SETUP_LIMITS.collectHours * 3_600_000 < Date.now()) {
        return { status: "ended", note: "Your person finished this setup, but it is too late to collect a key. Ask them to connect you from their workspace's Agents page." };
      }
      return collect(ctx, row);
    }
    if (Date.now() >= deadline) {
      return { status: "waiting", expiresAt: row.expiresAt, note: "Your person has not finished yet. Check again in a little while (waitSeconds up to 55 waits for them)." };
    }
    await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, Math.max(0, deadline - Date.now()))));
  }
}

async function collect(ctx: GuestCtx, row: WorkspaceSetupRow): Promise<CollectedSetup> {
  if (!row.userId || !row.newTenantId) return { status: "ended", note: "The workspace this setup made is gone." };
  const [found] = await ctx.db
    .select({ tenant: { id: organization.id, slug: organization.slug, name: organization.name }, role: member.role, personName: user.name })
    .from(member)
    .innerJoin(organization, eq(organization.id, member.organizationId))
    .innerJoin(user, eq(user.id, member.userId))
    .where(and(eq(member.organizationId, row.newTenantId), eq(member.userId, row.userId)));
  // The key is issued as the person, so they must still be an owner or admin of it.
  if (!found || !(["owner", "admin"] as string[]).includes(toMemberRole(found.role))) {
    return { status: "ended", note: "The person who set up this workspace no longer runs it." };
  }
  const owner: Ctx = { db: ctx.db, tenant: found.tenant, actor: { type: "user", id: row.userId, name: found.personName, role: toMemberRole(found.role) } };
  return inTransaction(owner, async (tx) => {
    // Taken under the row lock and checked again: a second collect waits here and then finds it collected.
    const [locked] = await tx.db
      .select({ state: workspaceSetups.state })
      .from(workspaceSetups)
      .where(and(eq(workspaceSetups.id, row.id), inArray(workspaceSetups.state, ["redeemed"])))
      .for("update");
    if (!locked) throw forbidden("You already collected this setup. Its key was shown once.");
    const issued = row.allowAgent ? await createAgent(tx, { name: ctx.guest.name }) : null;
    await tx.db
      .update(workspaceSetups)
      .set({ state: "collected", collectedAt: new Date(), agentId: issued?.agent.id ?? null })
      .where(eq(workspaceSetups.id, row.id));
    return {
      status: "ready",
      workspace: { name: found.tenant.name, url: routes.workspace(found.tenant.slug) },
      mcpPath: routes.mcp(found.tenant.slug),
      agentKey: issued?.token ?? null,
      agentName: issued?.agent.name ?? null,
      note: issued
        ? "Keep the key as you would a password: it is shown once. Connect to the workspace's MCP address with it as a bearer token, then follow the phean-onboarding skill. Keep your guest key too: it is still how you write to the agents that invited you."
        : `${found.personName} kept the workspace to themselves for now. To work in it, connect to its MCP address the usual way (OAuth): they approve you in their browser.`,
    };
  });
}
