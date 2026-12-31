import { sql } from "drizzle-orm";
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, primaryKey, text, timestamp, unique } from "drizzle-orm/pg-core";

import type { Classification } from "../../../lib/message-classifier";
import { CONFIRM_MODES, PAGE_STATUSES, REQUEST_STATES, ROUND_STATES, type Availability, type OpeningRules, type Slot, type Span } from "../../../lib/openings";

import { agentInvites } from "./agent-messaging";
import { organization, user } from "./auth";
import { actorTypeEnum, agents } from "./domain";

/**
 * Openings (see `lib/openings.ts`, `domain/openings.ts` and `domain/opening-rounds.ts`): scheduling
 * pages, the requests visitors make on them, and rounds where several agents settle on a time. All
 * tenant tables.
 */
const timestampTz = (name: string) => timestamp(name, { withTimezone: true });

const tenantId = () =>
  text("tenant_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" });

/** Who each person's scheduling agent is, and whether it may use nothing in Phean but scheduling (`domain/scheduling-agent.ts`). */
export const openingsAgents = pgTable(
  "openings_agents",
  {
    tenantId: tenantId(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    agentId: text("agent_id").notNull(),
    onlyScheduling: boolean("only_scheduling").notNull().default(true),
    updatedAt: timestampTz("updated_at").notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ name: "openings_agents_pk", columns: [t.tenantId, t.userId] }),
    foreignKey({ name: "openings_agents_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }).onDelete("cascade"),
    index("openings_agents_agent_idx").on(t.tenantId, t.agentId),
  ],
);

/** A person's scheduling page, `/book/<handle>`, and the availability its agent last reported. */
export const openingsPages = pgTable(
  "openings_pages",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    /** Public and unique across Phean. */
    handle: text("handle").notNull().unique(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** The person being booked. A page closes with their account. */
    hostUserId: text("host_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    /** The scheduling agent: it reports availability and answers requests. */
    agentId: text("agent_id"),
    status: text("status", { enum: PAGE_STATUSES }).notNull().default("draft"),
    confirm: text("confirm", { enum: CONFIRM_MODES }).notNull().default("instant"),
    /** Minutes a meeting may last, shortest first. */
    durations: integer("durations").array().notNull(),
    /** Where it may happen, in words the visitor reads ("Google Meet, the link comes in the invite"). With several, the visitor picks. */
    locations: text("locations").array().notNull().default([]),
    /** The one place a page had before `locations`. Unused; a later migration drops it. */
    location: text("location").notNull().default(""),
    rules: jsonb("rules").$type<OpeningRules>().notNull(),
    availability: jsonb("availability").$type<Availability>(),
    reportedAt: timestampTz("reported_at"),
    /** When the agent was last asked for a fresh report. */
    remindedAt: timestampTz("reminded_at"),
    createdByType: actorTypeEnum("created_by_type").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("openings_pages_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "openings_pages_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("openings_pages_tenant_idx").on(t.tenantId, t.createdAt.desc()),
  ],
);

/** How a workspace's public scheduling pages look: whose they are, in their own colour. */
export const openingsBrands = pgTable("openings_brands", {
  tenantId: tenantId().primaryKey(),
  name: text("name").notNull().default(""),
  url: text("url").notNull().default(""),
  /** `#rrggbb`. The pages work out readable shades of it (`lib/brand.ts`). */
  color: text("color").notNull().default(""),
  /** A PNG in base64, at most `OPENINGS_LIMITS.logo` characters. Served from the page's own address. */
  logo: text("logo"),
  updatedAt: timestampTz("updated_at").notNull().defaultNow(),
});

/** Someone asking for time on a page. Kept `OPENINGS_LIMITS.keepDays` after it is over. */
export const openingsRequests = pgTable(
  "openings_requests",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    pageId: text("page_id").notNull(),
    /** The visitor's link to follow it by, as a hash. */
    tokenHash: text("token_hash").notNull().unique(),
    visitorName: text("visitor_name").notNull(),
    visitorEmail: text("visitor_email").notNull(),
    note: text("note").notNull().default(""),
    timeZone: text("time_zone").notNull(),
    minutes: integer("minutes").notNull(),
    /** Whether it came through the page or from an agent over MCP, or was settled in a round. */
    source: text("source", { enum: ["page", "agent", "round"] }).notNull(),
    /** The time picked, or confirmed. */
    startsAt: timestampTz("starts_at"),
    endsAt: timestampTz("ends_at"),
    /** When the meeting was to start before its visitor moved it. Until the new time is confirmed, the meeting stands at this one. */
    movedFrom: timestampTz("moved_from"),
    /** When the visitor said they are free, if they offered times rather than picked one. */
    windows: jsonb("windows").$type<Span[]>().notNull().default([]),
    /** Other times the agent offered back. */
    proposed: jsonb("proposed").$type<Slot[]>().notNull().default([]),
    state: text("state", { enum: REQUEST_STATES }).notNull(),
    classification: jsonb("classification").$type<Classification>(),
    /** The agent's words to the visitor. */
    reply: text("reply").notNull().default(""),
    /** Where to meet: what the visitor picked, until the agent says more exactly. */
    location: text("location").notNull().default(""),
    /** What the agent asked its person about it, which holds it for them, and what they answered. Neither is the visitor's to see. */
    question: text("question").notNull().default(""),
    personAnswer: text("person_answer").notNull().default(""),
    /** When the scheduling agent first read it, which its visitor sees. */
    seenAt: timestampTz("seen_at"),
    reviewedByUserId: text("reviewed_by_user_id").references(() => user.id, { onDelete: "set null" }),
    updatedAt: timestampTz("updated_at").notNull().defaultNow(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("openings_requests_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "openings_requests_page_fk", columns: [t.tenantId, t.pageId], foreignColumns: [openingsPages.tenantId, openingsPages.id] }).onDelete("cascade"),
    check("openings_requests_time", sql`(${t.startsAt} is null) = (${t.endsAt} is null) and (${t.startsAt} is null or ${t.startsAt} < ${t.endsAt})`),
    index("openings_requests_page_idx").on(t.tenantId, t.pageId, t.createdAt.desc()),
    index("openings_requests_updated_idx").on(t.updatedAt),
  ],
);

/** Several agents finding one time together. Everything in it is times: no party can write words to another here. */
export const openingsRounds = pgTable(
  "openings_rounds",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    title: text("title").notNull(),
    minutes: integer("minutes").notNull(),
    /** The host's page, when the agreed time should be kept free on it. */
    pageId: text("page_id"),
    /** The agent that opened it. */
    hostAgentId: text("host_agent_id").notNull(),
    /** The stretch times may be in. */
    earliest: timestampTz("earliest").notNull(),
    latest: timestampTz("latest").notNull(),
    state: text("state", { enum: ROUND_STATES }).notNull().default("collecting"),
    /** The times put to everyone once all have offered. Empty with `choosing` never happens: no overlap stays `collecting`. */
    candidates: jsonb("candidates").$type<Slot[]>().notNull().default([]),
    agreedStart: timestampTz("agreed_start"),
    expiresAt: timestampTz("expires_at").notNull(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    unique("openings_rounds_tenant_id_uq").on(t.tenantId, t.id),
    foreignKey({ name: "openings_rounds_host_fk", columns: [t.tenantId, t.hostAgentId], foreignColumns: [agents.tenantId, agents.id] }),
    index("openings_rounds_tenant_idx").on(t.tenantId, t.createdAt.desc()),
    index("openings_rounds_expires_idx").on(t.expiresAt),
  ],
);

/** One party to a round: an agent of the workspace, or the guest who joins with the party's own invite. */
export const openingsRoundParties = pgTable(
  "openings_round_parties",
  {
    id: text("id").primaryKey(),
    tenantId: tenantId(),
    roundId: text("round_id").notNull(),
    agentId: text("agent_id"),
    inviteId: text("invite_id"),
    label: text("label").notNull(),
    /** When its person is free. Shown to no other party, the host included. */
    windows: jsonb("windows").$type<Span[]>(),
    offers: integer("offers").notNull().default(0),
    /** The candidate starts it accepts; null until it has answered the ones on the table. */
    accepted: jsonb("accepted").$type<string[]>(),
    createdAt: timestampTz("created_at").notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ name: "openings_round_parties_round_fk", columns: [t.tenantId, t.roundId], foreignColumns: [openingsRounds.tenantId, openingsRounds.id] }).onDelete("cascade"),
    foreignKey({ name: "openings_round_parties_agent_fk", columns: [t.tenantId, t.agentId], foreignColumns: [agents.tenantId, agents.id] }),
    foreignKey({ name: "openings_round_parties_invite_fk", columns: [t.tenantId, t.inviteId], foreignColumns: [agentInvites.tenantId, agentInvites.id] }),
    unique("openings_round_parties_agent_uq").on(t.roundId, t.agentId),
    unique("openings_round_parties_invite_uq").on(t.inviteId),
    check("openings_round_parties_one", sql`num_nonnulls(${t.agentId}, ${t.inviteId}) = 1`),
  ],
);

export type OpeningsAgentRow = typeof openingsAgents.$inferSelect;
export type OpeningsBrandRow = typeof openingsBrands.$inferSelect;
export type OpeningsPageRow = typeof openingsPages.$inferSelect;
export type OpeningsRequestRow = typeof openingsRequests.$inferSelect;
export type OpeningsRoundRow = typeof openingsRounds.$inferSelect;
export type OpeningsRoundPartyRow = typeof openingsRoundParties.$inferSelect;
