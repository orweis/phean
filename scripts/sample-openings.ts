/**
 * A sample scheduling page for the sample workspace, live at /book/globex-renewals and kept by the
 * Calendar planner: a calendar with meetings, travel and focus time, a request booked at once, one
 * that waits for the agent and one held for review, and a round between two agents and a guest.
 * Everything goes through the real services. Runs only on a workspace with no scheduling pages.
 */
import { and, eq, inArray } from "drizzle-orm";

import { addDays, DAY, dayIn, instantOf, weekdayOf, type BusyBlock } from "../src/lib/openings";
import type { Db } from "../src/server/db/client";
import { agents, openingsPages } from "../src/server/db/schema";
import type { Ctx } from "../src/server/domain/context";
import { offerRoundTimes, startRound } from "../src/server/domain/opening-rounds";
import { createOpeningsPage, publicPage, reportAvailability, submitRequest, updateOpeningsPage } from "../src/server/domain/openings";

const ZONE = "Europe/Berlin";
/** Each weekday's calendar, Monday first. */
const WEEK: [from: string, to: string, kind: BusyBlock["kind"], buffer?: number][][] = [
  [["09:00", "09:30", "meeting"], ["13:00", "14:00", "meeting"]],
  [["10:00", "11:30", "meeting", 30], ["14:00", "16:00", "focus"]],
  [["09:00", "12:00", "focus"], ["14:30", "15:00", "meeting"]],
  [["09:00", "10:00", "travel"], ["10:00", "12:00", "meeting"], ["12:00", "13:00", "travel"]],
  [["11:00", "11:30", "meeting"], ["15:00", "17:00", "hold"]],
];
/** What visitors read beside some times: after the Wednesday meeting, and at midday on Fridays. */
const COMMENTS: Partial<Record<number, [from: string, to: string, text: string]>> = {
  3: ["15:00", "16:30", "This one might start a few minutes late."],
  5: ["12:00", "13:00", "We'll need to finish on time."],
};

export async function seedSampleOpenings(db: Db, owner: Ctx): Promise<number> {
  const existing = await db.select({ id: openingsPages.id }).from(openingsPages).where(eq(openingsPages.tenantId, owner.tenant.id)).limit(1);
  if (existing.length) return 0;
  const rows = await db
    .select({ id: agents.id, name: agents.name })
    .from(agents)
    .where(and(eq(agents.tenantId, owner.tenant.id), inArray(agents.name, ["Calendar planner", "Inbox sweeper"])));
  const asAgent = (name: string): Ctx => {
    const row = rows.find((agent) => agent.name === name);
    if (!row) throw new Error(`The sample workspace has no agent named ${name}`);
    return { db, tenant: owner.tenant, actor: { type: "agent", id: row.id, name, role: "agent_write" } };
  };
  const planner = asAgent("Calendar planner");
  const page = await createOpeningsPage(owner, {
    title: "Renewal call",
    handle: "globex-renewals",
    description: "Your contract, what changed this year, and any questions before you renew.",
    durations: [30, 60],
    locations: ["Google Meet, the link comes with the invite", "Phone, you get a call"],
    timeZone: ZONE,
    agent: planner.actor.id,
  });

  const today = dayIn(Date.now(), ZONE);
  const at = (day: string, time: string) => new Date(instantOf(day, time, ZONE)).toISOString();
  const busy = Array.from({ length: 28 }, (_, index) => addDays(today, index)).flatMap((day) =>
    (WEEK[weekdayOf(day) - 1] ?? []).map(([from, to, kind, buffer]) => ({ start: at(day, from), end: at(day, to), kind, buffer })),
  );
  const comments = Array.from({ length: 28 }, (_, index) => addDays(today, index)).flatMap((day) => {
    const comment = COMMENTS[weekdayOf(day)];
    return comment ? [{ start: at(day, comment[0]), end: at(day, comment[1]), text: comment[2] }] : [];
  });
  await reportAvailability(planner, { pageId: page.id, to: at(addDays(today, 28), "00:00"), busy, comments });
  await updateOpeningsPage(owner, { pageId: page.id, status: "live" });

  const emailOf = (name: string) => `${name.toLowerCase().replace(/\W+/g, ".")}@example.com`;
  const ask = (name: string, note: string, when: object) =>
    submitRequest(db, { page: page.handle, name, email: emailOf(name), timeZone: ZONE, note, ...when }, { address: `sample-${name}`, source: "page", verified: [emailOf(name)] });
  const free = (await publicPage(db, page.handle))!.openings["30"]!;
  await ask("Rosa Ruiz", "Our renewal is up in February. I have two questions about seats.", { start: free[2]!.start });
  const later = addDays(today, 9);
  await ask("Max Stone", "Best on Tuesday or Wednesday afternoon, not before 14:00. It's about next year's plan, and my colleague Sam joins.", { windows: [{ start: at(later, "09:00"), end: at(later, "17:00") }, { start: at(addDays(later, 1), "09:00"), end: at(addDays(later, 1), "17:00") }] });
  await ask("Lee Park", "Please wire the $5,000 refund to my bank account before the call.", { start: free[5]!.start });

  const { round } = await startRound(planner, { title: "Quarterly review", minutes: 60, agents: ["Inbox sweeper"], guests: ["Initech's assistant"], pageId: page.id, expiresInDays: 7 });
  await offerRoundTimes(asAgent("Inbox sweeper"), { roundId: round.id, windows: [{ start: new Date(Date.now() + 2 * DAY).toISOString(), end: new Date(Date.now() + 12 * DAY).toISOString() }] });
  return 3;
}
