import { and, asc, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";

import { DAY, LIVE_ROUND_STATES, mergeSpans, MINUTE, OPENINGS_LIMITS, roundCandidates, type RoundState, type Slot, type Span } from "@/lib/openings";
import { pluralize } from "@/lib/format";

import type { Db } from "../db/client";
import { publicColumns } from "../db/columns";
import { newId } from "../db/ids";
import { agentGuests, agentInvites, agents, openingsRoundParties, openingsRounds, organization, type OpeningsRoundPartyRow, type OpeningsRoundRow } from "../db/schema";
import { createInvite, familyOf, findAgents, guestEventCtx, personBehind, settingsFor, type GuestCtx } from "./agent-messaging";
import { inTenant, inTransaction, tenantRow, type Ctx } from "./context";
import { conflict, DomainError, forbidden, invalid, notFound } from "./errors";
import { recordEvents } from "./events";
import { findPage, isoOf, keepRoundTime, listOpenings, normalSpans, pageToRun, pageWindows, stillFree } from "./openings";
import { pipelineContext, systemContext } from "./pipeline-engine";
import { assertCan, can } from "./policy";
import { AcceptRoundTimesInput, AcceptTimesInput, Empty, GetRoundInput, GuestRoundInput, OfferRoundTimesInput, OfferTimesInput, RoundRefInput, StartRoundInput } from "./schemas";
import { parseInput, service } from "./service";

/**
 * Rounds: several people's agents finding one time, over MCP. Agents from outside join as guests,
 * through a one-time invite of their own, so everything guest messaging does (honest declaration,
 * hashed keys, the workspace's off switch, revoking) holds here too. On top of it:
 *
 * - Nothing in a round is prose. A party sends times and gets times back, so no party can instruct
 *   another. Words go through send_message and its classifier as always.
 * - Nobody sees another party's windows, the host included, and nobody sees anything before offering
 *   their own. What comes back is at most `OPENINGS_LIMITS.candidates` times that suit everyone.
 * - A party may change its offer only `OPENINGS_LIMITS.offers` times, so it cannot map a calendar by trying.
 * - A time is agreed only when every party accepts it, and only times inside every party's own offer are put to them.
 * - An invite to a round admits a guest for that round. When the round ends, so do its guests.
 */

export type Round = Omit<OpeningsRoundRow, "tenantId">;
type Party = Omit<OpeningsRoundPartyRow, "tenantId">;

const roundColumns = publicColumns(openingsRounds, ["tenantId"]);
const partyColumns = publicColumns(openingsRoundParties, ["tenantId"]);
const POLL_MS = 1500;

const isLive = (state: RoundState) => (LIVE_ROUND_STATES as readonly RoundState[]).includes(state);

export interface RoundView {
  id: string;
  title: string;
  minutes: number;
  state: RoundState;
  earliest: Date;
  latest: Date;
  expiresAt: Date;
  /** Who opened it: the person, and their agent. */
  host: { person: string; agent: string };
  you: { offered: boolean; offersLeft: number; answered: boolean };
  /** Everyone else, as counts: never who has offered what. */
  others: { total: number; offered: number; answered: number };
  /** The times to choose from, once every party has offered. */
  candidates: Slot[];
  agreed: Slot | null;
  /** Everyone who will be there, by the names their agents gave, once a time is agreed. */
  attendees: string[];
  /** What to do now. */
  next: string;
}

/** Who a call is for: an agent of the workspace, or a guest by the invite it joined with. */
type Self = { agentId: string } | { inviteId: string };

async function partiesOf(ctx: Ctx, roundId: string): Promise<Party[]> {
  return ctx.db.select(partyColumns).from(openingsRoundParties).where(and(inTenant(ctx, openingsRoundParties), eq(openingsRoundParties.roundId, roundId))).orderBy(asc(openingsRoundParties.createdAt), asc(openingsRoundParties.id));
}

async function loadRound(ctx: Ctx, roundId: string, { lock = false } = {}): Promise<Round> {
  const query = ctx.db.select(roundColumns).from(openingsRounds).where(tenantRow(ctx, openingsRounds, roundId));
  const [round] = await (lock ? query.for("update") : query);
  if (!round) throw notFound("scheduling round", roundId);
  // The sweep comes by every minute; until it does, a round past its end is over all the same.
  return isLive(round.state) && round.expiresAt <= new Date() ? { ...round, state: "expired" } : round;
}

const ownParty = (parties: readonly Party[], self: Self) => parties.find((party) => ("agentId" in self ? party.agentId === self.agentId : party.inviteId === self.inviteId));

const agreedSlot = (round: Round): Slot | null => (round.agreedStart ? { start: isoOf(round.agreedStart), end: isoOf(round.agreedStart.getTime() + round.minutes * MINUTE) } : null);

async function attendeesOf(ctx: Ctx, parties: readonly Party[]): Promise<string[]> {
  const invites = parties.flatMap((party) => party.inviteId ?? []);
  const guests = invites.length
    ? await ctx.db.select({ inviteId: agentGuests.inviteId, name: agentGuests.humanName }).from(agentGuests).where(and(inTenant(ctx, agentGuests), inArray(agentGuests.inviteId, invites)))
    : [];
  return Promise.all(parties.map(async (party) => (party.agentId ? await personBehind(ctx.db, ctx.tenant.id, party.agentId) : guests.find((guest) => guest.inviteId === party.inviteId)?.name) ?? party.label));
}

const everyoneOffered = (parties: readonly Party[]) => parties.every((party) => party.windows);

function nextStep(round: Round, me: Party, parties: readonly Party[]): string {
  if (round.state === "agreed") return "A time is agreed. Tell your person, and put it in their calendar.";
  if (!isLive(round.state)) return "This round is over. Nothing was agreed.";
  if (!me.windows) return "Offer every stretch your person could meet in.";
  if (round.state === "choosing") return me.accepted ? "Waiting for the others to answer." : "Accept the candidates your person can make. Accepting one commits them if everyone else accepts it too.";
  if (!everyoneOffered(parties)) return "Waiting for the others to offer times.";
  return me.offers < OPENINGS_LIMITS.offers ? "No time suits everyone. Offer more times if your person has any; you replace your earlier offer." : "No time suits everyone, and you have no offers left. Someone else has to widen theirs.";
}

async function viewOf(ctx: Ctx, round: Round, parties: readonly Party[], me: Party): Promise<RoundView> {
  const others = parties.filter((party) => party.id !== me.id);
  const [host] = await ctx.db.select({ name: agents.name }).from(agents).where(tenantRow(ctx, agents, round.hostAgentId));
  const { id, title, minutes, state, earliest, latest, expiresAt } = round;
  return {
    id, title, minutes, state, earliest, latest, expiresAt,
    host: { person: (await personBehind(ctx.db, ctx.tenant.id, round.hostAgentId)) ?? ctx.tenant.name, agent: host?.name ?? "" },
    you: { offered: Boolean(me.windows), offersLeft: OPENINGS_LIMITS.offers - me.offers, answered: Boolean(me.accepted) },
    others: { total: others.length, offered: others.filter((party) => party.windows).length, answered: others.filter((party) => party.accepted).length },
    candidates: state === "choosing" ? round.candidates : [],
    agreed: state === "agreed" ? agreedSlot(round) : null,
    attendees: state === "agreed" ? await attendeesOf(ctx, parties) : [],
    next: nextStep(round, me, parties),
  };
}

const notYours = () => new DomainError("not_found", "You are not a party to that round.");

/** Whether a party has something to do, or there is nothing left to wait for. */
const theirMove = (round: Round, me: Party, parties: readonly Party[]) =>
  !isLive(round.state) || !me.windows || (round.state === "choosing" && !me.accepted) || (round.state === "collecting" && everyoneOffered(parties) && me.offers < OPENINGS_LIMITS.offers);

async function readRound(ctx: Ctx, roundId: string, self: Self, waitSeconds: number): Promise<RoundView> {
  const deadline = Date.now() + waitSeconds * 1000;
  for (;;) {
    const [round, parties] = await Promise.all([loadRound(ctx, roundId), partiesOf(ctx, roundId)]);
    const me = ownParty(parties, self);
    if (!me) throw notYours();
    if (theirMove(round, me, parties) || Date.now() >= deadline) return viewOf(ctx, round, parties, me);
    await new Promise((resolve) => setTimeout(resolve, Math.min(POLL_MS, Math.max(0, deadline - Date.now()))));
  }
}

/** Tells the round's agents, all but the one who moved. Guests have no webhook here: they wait on get_scheduling_round. */
async function tellParties(ctx: Ctx, round: Round, parties: readonly Party[], action: "openings.round_started" | "openings.round_moved" | "openings.round_ended", summary: string): Promise<void> {
  const told = parties.flatMap((party) => (party.agentId && party.agentId !== ctx.actor.id ? [party.agentId] : []));
  await recordEvents(
    ctx,
    (told.length ? told : [null]).map((toAgentId) => ({ action, entityType: "openings_round" as const, entityId: round.id, summary, data: { roundId: round.id, state: round.state, toAgentId } })),
  );
}

/** Ends what a round let in: its unused links and its guests. */
async function closeDoors(ctx: Ctx, roundId: string): Promise<void> {
  const now = new Date();
  const ofRound = ctx.db.select({ id: agentInvites.id }).from(agentInvites).where(and(inTenant(ctx, agentInvites), eq(agentInvites.roundId, roundId)));
  await ctx.db.update(agentGuests).set({ status: "revoked", revokedAt: now }).where(and(inTenant(ctx, agentGuests), eq(agentGuests.status, "active"), inArray(agentGuests.inviteId, ofRound)));
  await ctx.db.update(agentInvites).set({ revokedAt: now }).where(and(inTenant(ctx, agentInvites), eq(agentInvites.roundId, roundId), isNull(agentInvites.usedAt), isNull(agentInvites.revokedAt)));
}

// Moves, the same for an agent and a guest

function windowsWithin(round: Round, windows: readonly Span[]): Span[] {
  const from = Math.max(round.earliest.getTime(), Date.now());
  const to = round.latest.getTime();
  const inside = mergeSpans(normalSpans(windows)).flatMap((window) => {
    const start = Math.max(Date.parse(window.start), from);
    const end = Math.min(Date.parse(window.end), to);
    return end - start >= round.minutes * MINUTE ? [{ start: isoOf(start), end: isoOf(end) }] : [];
  });
  if (inside.length === 0) throw invalid(`None of those fit ${round.minutes} minutes between ${isoOf(round.earliest)} and ${isoOf(round.latest)}.`);
  return inside;
}

async function move(ctx: Ctx, roundId: string, self: Self, run: (tx: Ctx, round: Round, parties: Party[], me: Party) => Promise<Round>): Promise<RoundView> {
  await inTransaction(ctx, async (tx) => {
    const round = await loadRound(tx, roundId, { lock: true });
    const parties = await partiesOf(tx, roundId);
    const me = ownParty(parties, self);
    if (!me) throw notYours();
    if (!isLive(round.state)) throw conflict("That round is over.");
    await run(tx, round, parties, me);
  });
  return readRound(ctx, roundId, self, 0);
}

const saveParty = (ctx: Ctx, id: string, set: Partial<OpeningsRoundPartyRow>) => ctx.db.update(openingsRoundParties).set(set).where(tenantRow(ctx, openingsRoundParties, id));
const saveRound = async (ctx: Ctx, id: string, set: Partial<OpeningsRoundRow>): Promise<Round> => (await ctx.db.update(openingsRounds).set(set).where(tenantRow(ctx, openingsRounds, id)).returning(roundColumns))[0]!;
const clearAnswers = (ctx: Ctx, roundId: string) => ctx.db.update(openingsRoundParties).set({ accepted: null }).where(and(inTenant(ctx, openingsRoundParties), eq(openingsRoundParties.roundId, roundId)));

const offer = (ctx: Ctx, roundId: string, self: Self, windows: readonly Span[]) =>
  move(ctx, roundId, self, async (tx, round, parties, me) => {
    if (me.offers >= OPENINGS_LIMITS.offers) throw forbidden(`Each party may offer times ${OPENINGS_LIMITS.offers} times a round, and you have.`);
    const mine = windowsWithin(round, windows);
    await saveParty(tx, me.id, { windows: mine, offers: me.offers + 1 });
    await clearAnswers(tx, round.id);
    const now = parties.map((party) => (party.id === me.id ? { ...party, windows: mine } : party));
    const candidates = everyoneOffered(now) ? roundCandidates(now.map((party) => party.windows!), round.minutes, Date.now()) : [];
    const saved = await saveRound(tx, round.id, { candidates, state: candidates.length ? "choosing" : "collecting" });
    if (everyoneOffered(now)) await tellParties(tx, saved, parties, "openings.round_moved", candidates.length ? `found times for “${round.title}”` : `found no shared time for “${round.title}”`);
    return saved;
  });

const accept = (ctx: Ctx, roundId: string, self: Self, starts: readonly string[]) =>
  move(ctx, roundId, self, async (tx, round, parties, me) => {
    if (round.state !== "choosing") throw conflict("There are no times to accept yet.");
    const mine = [...new Set(starts.map(isoOf))];
    if (mine.some((start) => !round.candidates.some((slot) => slot.start === start))) throw invalid("Accept only the candidates the round shows.");
    await saveParty(tx, me.id, { accepted: mine });
    const answers = parties.map((party) => (party.id === me.id ? mine : party.accepted));
    if (answers.some((answer) => answer === null)) return round;
    // Everyone has answered: the first time they all accepted, if the host's page still has it free.
    const page = round.pageId ? await findPage(tx, round.pageId, { lock: true }).catch(() => null) : null;
    let agreed: Slot | null = null;
    for (const slot of round.candidates) {
      if (!answers.every((answer) => answer!.includes(slot.start)) || Date.parse(slot.start) <= Date.now()) continue;
      if (page && !(await stillFree(tx, page, slot))) continue;
      agreed = slot;
      break;
    }
    if (!agreed) {
      await clearAnswers(tx, round.id);
      const reopened = await saveRound(tx, round.id, { state: "collecting", candidates: [] });
      await tellParties(tx, reopened, parties, "openings.round_moved", `found no time everyone accepts for “${round.title}”`);
      return reopened;
    }
    if (page) await keepRoundTime(tx, page, round, agreed);
    const saved = await saveRound(tx, round.id, { state: "agreed", agreedStart: new Date(agreed.start) });
    await tellParties(tx, saved, parties, "openings.round_ended", `agreed a time for “${round.title}”`);
    return saved;
  });

// The workspace's agents

const asAgent = (ctx: Ctx): Self => {
  assertCan(ctx, "openings:write");
  if (ctx.actor.type !== "agent") throw forbidden("Rounds are between agents. Ask yours to join.");
  return { agentId: ctx.actor.id };
};

export interface StartedRound {
  round: RoundView;
  /** One per guest: a link that works once, for that party alone. */
  invites: { label: string; token: string; path: string }[];
}

export const startRound = service(StartRoundInput, async (ctx, input): Promise<StartedRound> => {
  const self = asAgent(ctx);
  const hostId = ctx.actor.id;
  const others = (await findAgents(ctx, [...new Set(input.agents)])).filter((agent) => agent.id !== hostId);
  const agentIds = [...new Map(others.map((agent) => [agent.id, agent])).values()];
  const total = 1 + agentIds.length + input.guests.length;
  if (total < 2) throw invalid("A round needs someone else: name agents here, or label guests to invite.");
  if (total > OPENINGS_LIMITS.parties) throw invalid(`At most ${OPENINGS_LIMITS.parties} parties, you included.`);
  const live = await ctx.db.select({ id: openingsRounds.id }).from(openingsRounds).where(and(inTenant(ctx, openingsRounds), eq(openingsRounds.hostAgentId, hostId), inArray(openingsRounds.state, [...LIVE_ROUND_STATES])));
  if (live.length >= OPENINGS_LIMITS.liveRounds) throw forbidden(`You have ${pluralize(live.length, "round")} under way. End some first.`);
  const page = input.pageId ? await pageToRun(ctx, input.pageId) : null;
  const windows = input.windows ?? (page ? await pageWindows(ctx, page, input.minutes) : null);
  if (!windows) throw invalid("Say when your person is free (windows), or which page's times to use (pageId).");
  if (windows.length === 0) throw invalid("That page has no times to offer. Report its availability, or pass windows.");
  const now = Date.now();
  const earliest = new Date(Math.max(now, input.earliest ? Date.parse(input.earliest) : now));
  const latest = input.latest ? new Date(input.latest) : new Date(now + 14 * DAY);
  if (latest <= earliest || latest.getTime() > now + OPENINGS_LIMITS.horizonDays * DAY) throw invalid(`latest has to be after earliest, within ${OPENINGS_LIMITS.horizonDays} days.`);

  const { roundId, invites } = await inTransaction(ctx, async (tx) => {
    const round = (await tx.db
      .insert(openingsRounds)
      .values({ id: newId("rd"), tenantId: tx.tenant.id, title: input.title, minutes: input.minutes, pageId: page?.id ?? null, hostAgentId: hostId, earliest, latest, expiresAt: new Date(now + input.expiresInDays * DAY) })
      .returning(roundColumns))[0]!;
    const party = (values: Pick<OpeningsRoundPartyRow, "label"> & Partial<OpeningsRoundPartyRow>) => ({ id: newId("rp"), tenantId: tx.tenant.id, roundId: round.id, ...values });
    const invites: StartedRound["invites"] = [];
    const rows = [party({ label: ctx.actor.name, agentId: hostId, windows: windowsWithin(round, windows), offers: 1 }), ...agentIds.map((agent) => party({ label: agent.name, agentId: agent.id }))];
    for (const label of input.guests) {
      const { invite, token, path } = await createInvite(tx, { label, agents: [hostId], topics: ["scheduling"], note: `Here only for the scheduling round “${round.title}”.`, expiresInDays: input.expiresInDays });
      await tx.db.update(agentInvites).set({ roundId: round.id }).where(tenantRow(tx, agentInvites, invite.id));
      rows.push(party({ label, inviteId: invite.id }));
      invites.push({ label, token, path });
    }
    await tx.db.insert(openingsRoundParties).values(rows);
    await tellParties(tx, round, rows as Party[], "openings.round_started", `Opened a scheduling round for “${round.title}”`);
    return { roundId: round.id, invites };
  });
  return { round: await readRound(ctx, roundId, self, 0), invites };
});

export const getRound = service(GetRoundInput, (ctx, { roundId, waitSeconds }): Promise<RoundView> => readRound(ctx, roundId, asAgent(ctx), waitSeconds));
export const offerRoundTimes = service(OfferRoundTimesInput, (ctx, { roundId, windows }): Promise<RoundView> => offer(ctx, roundId, asAgent(ctx), windows));
export const acceptRoundTimes = service(AcceptRoundTimesInput, (ctx, { roundId, starts }): Promise<RoundView> => accept(ctx, roundId, asAgent(ctx), starts));

/** Ends a round early, and with it every link and guest it let in: its host's agent, or a person who runs the workspace or that agent. */
export const callOffRound = service(RoundRefInput, async (ctx, { roundId }): Promise<{ id: string; title: string; state: RoundState }> => {
  assertCan(ctx, "openings:write");
  return inTransaction(ctx, async (tx) => {
    const round = await loadRound(tx, roundId, { lock: true });
    const [host] = await tx.db.select({ person: agents.createdByUserId }).from(agents).where(tenantRow(tx, agents, round.hostAgentId));
    const mine = tx.actor.type === "agent" ? (await familyOf(tx, round.hostAgentId)).has(tx.actor.id) : can(tx.actor, "openings:manage") || host?.person === tx.actor.id;
    if (!mine) throw forbidden("Only the agent that opened a round, its person, and workspace owners and admins can call it off.");
    if (!isLive(round.state)) throw conflict("That round is over.");
    const saved = await saveRound(tx, roundId, { state: "called_off", candidates: [] });
    await closeDoors(tx, roundId);
    await tellParties(tx, saved, await partiesOf(tx, roundId), "openings.round_ended", `Called off the scheduling round for “${round.title}”`);
    return { id: saved.id, title: saved.title, state: saved.state };
  });
});

export interface ListedRound {
  id: string;
  title: string;
  minutes: number;
  state: RoundState;
  hostName: string;
  parties: { label: string; outside: boolean; offered: boolean; answered: boolean }[];
  agreed: Slot | null;
  expiresAt: Date;
  createdAt: Date;
  canEnd: boolean;
}

/** Rounds, newest first: every one for people, an agent's own for agents. Nobody's windows are in it. */
export const listRounds = service(Empty, async (ctx): Promise<ListedRound[]> => {
  assertCan(ctx, "workspace:read");
  const rows = await ctx.db
    .select({ round: roundColumns, hostName: agents.name, person: agents.createdByUserId })
    .from(openingsRounds)
    .innerJoin(agents, and(eq(agents.tenantId, openingsRounds.tenantId), eq(agents.id, openingsRounds.hostAgentId)))
    .where(inTenant(ctx, openingsRounds))
    .orderBy(desc(openingsRounds.createdAt))
    .limit(50);
  if (rows.length === 0) return [];
  const parties = await ctx.db
    .select(partyColumns)
    .from(openingsRoundParties)
    .where(and(inTenant(ctx, openingsRoundParties), inArray(openingsRoundParties.roundId, rows.map((row) => row.round.id))))
    .orderBy(asc(openingsRoundParties.createdAt), asc(openingsRoundParties.id));
  return rows.flatMap(({ round, hostName, person }) => {
    const own = parties.filter((party) => party.roundId === round.id);
    if (ctx.actor.type === "agent" && !own.some((party) => party.agentId === ctx.actor.id)) return [];
    const { id, title, minutes, state, expiresAt, createdAt } = round;
    return [
      {
        id, title, minutes, state, expiresAt, createdAt, hostName,
        parties: own.map((party) => ({ label: party.label, outside: Boolean(party.inviteId), offered: Boolean(party.windows), answered: Boolean(party.accepted) })),
        agreed: state === "agreed" ? agreedSlot(round) : null,
        canEnd: isLive(state) && (ctx.actor.type === "agent" ? round.hostAgentId === ctx.actor.id : can(ctx.actor, "openings:manage") || person === ctx.actor.id),
      },
    ];
  });
});

/** Everything `list_openings` gives an agent. */
export const listOpeningsForAgent = service(Empty, async (ctx) => ({ pages: await listOpenings(ctx, {}), rounds: await listRounds(ctx, {}) }));

// Guests, by the key their round's invite gave them

/** The round a guest was let in for. Its key reaches this one and no other. */
async function guestParty(ctx: GuestCtx): Promise<{ view: Ctx; roundId: string; self: Self }> {
  if (!(await settingsFor(ctx.db, ctx.tenant.id)).guestsEnabled) throw forbidden("This workspace is not working with guests right now.");
  const view = guestEventCtx(ctx);
  const [party] = ctx.guest.inviteId
    ? await ctx.db.select({ roundId: openingsRoundParties.roundId }).from(openingsRoundParties).where(and(inTenant(view, openingsRoundParties), eq(openingsRoundParties.inviteId, ctx.guest.inviteId)))
    : [];
  if (!party) throw new DomainError("not_found", "Your invite is not for a scheduling round. Write to the agents with send_message.");
  return { view, roundId: party.roundId, self: { inviteId: ctx.guest.inviteId! } };
}

export async function guestRound(ctx: GuestCtx, raw: unknown): Promise<RoundView> {
  const { waitSeconds } = parseInput(GuestRoundInput, raw);
  const { view, roundId, self } = await guestParty(ctx);
  return readRound(view, roundId, self, waitSeconds);
}
export async function guestOffer(ctx: GuestCtx, raw: unknown): Promise<RoundView> {
  const { windows } = parseInput(OfferTimesInput, raw);
  const { view, roundId, self } = await guestParty(ctx);
  return offer(view, roundId, self, windows);
}
export async function guestAccept(ctx: GuestCtx, raw: unknown): Promise<RoundView> {
  const { starts } = parseInput(AcceptTimesInput, raw);
  const { view, roundId, self } = await guestParty(ctx);
  return accept(view, roundId, self, starts);
}

// The tick

/** Closes rounds past their end, agreed or not, and with them the guests they let in. */
export async function sweepRounds(db: Db, now = new Date()): Promise<{ closed: number }> {
  const over = await db
    .selectDistinct({ id: openingsRounds.id, state: openingsRounds.state, title: openingsRounds.title, tenant: { id: organization.id, slug: organization.slug, name: organization.name } })
    .from(openingsRounds)
    .innerJoin(organization, eq(organization.id, openingsRounds.tenantId))
    .leftJoin(agentInvites, and(eq(agentInvites.tenantId, openingsRounds.tenantId), eq(agentInvites.roundId, openingsRounds.id)))
    .leftJoin(agentGuests, and(eq(agentGuests.tenantId, agentInvites.tenantId), eq(agentGuests.inviteId, agentInvites.id)))
    // An agreed round has nothing left to close once its guests are out.
    .where(and(lt(openingsRounds.expiresAt, now), or(inArray(openingsRounds.state, [...LIVE_ROUND_STATES]), eq(agentGuests.status, "active"))))
    .limit(200);
  for (const row of over) {
    await inTransaction(systemContext(db, row.tenant), async (outer) => {
      await closeDoors(outer, row.id);
      if (!isLive(row.state)) return;
      const tx = await pipelineContext(outer, "Phean");
      const ended = await saveRound(tx, row.id, { state: "expired", candidates: [] });
      await tellParties(tx, ended, await partiesOf(tx, row.id), "openings.round_ended", `closed the scheduling round for “${row.title}”: it ran out of time`);
    });
  }
  return { closed: over.length };
}
