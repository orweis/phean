/** What the sample goal's orchestrator wrote over its last days: statuses, retros and strategies, the lessons in use, and a short exchange with its owner. */
import { isoDate } from "../src/lib/dates";
import type { Outlook, RecordContent } from "../src/lib/goal-records";
import type { Db } from "../src/server/db/client";
import { newId } from "../src/server/db/ids";
import { queueLessons, queueMessages, queueRecords } from "../src/server/db/schema";
import type { Ctx } from "../src/server/domain/context";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

interface SampleGoal {
  queueId: string;
  orchestrator: { id: string; name: string };
  clerk: string;
  sweeper: string;
}

export async function seedSampleReviews(db: Db, owner: Ctx, { queueId, orchestrator, clerk, sweeper }: SampleGoal): Promise<void> {
  const now = Date.now();
  const ago = (hours: number) => new Date(now - hours * HOUR);
  const inDays = (days: number) => isoDate(new Date(now + days * DAY));
  const base = { tenantId: owner.tenant.id, queueId };
  const record = (hoursAgo: number, headline: string, content: RecordContent) => ({ ...base, id: newId("qr"), headline, ...content, agentId: orchestrator.id, agentName: orchestrator.name, createdAt: ago(hoursAgo) });
  const earlier = (hoursAgo: number, progress: number, outlook: Outlook, headline: string) =>
    record(hoursAgo, headline, { kind: "status", body: { outlook, progress, done: [], next: [], milestones: [], estimate: null, predictions: [], swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] } } });

  const lesson = {
    check: { lessonId: newId("ql"), audience: "orchestrator" as const, name: null, text: "End every task with how to check that it is done.", because: "Both tasks that came back this week had no check." },
    invoices: { lessonId: newId("ql"), audience: "worker" as const, name: "Finance clerk", text: "Name the invoice numbers in the completion note.", because: "Dana had to open three invoices to see which ones were chased." },
    sources: { lessonId: newId("ql"), audience: "team" as const, name: null, text: "Link the source of every figure you report.", because: "The tier prices were asked for twice, because nobody could tell where they came from." },
  };
  const statuses = [
    record(0.6, "Partners can sign up; getting paid waits for the tier prices and legal", {
      kind: "status",
      body: {
        outlook: "at_risk",
        progress: 62,
        done: ["The invoice webhooks passed their test", "The API quickstart is written and linked from the portal", "Twelve of twenty applicants are screened"],
        next: ["Map the Stripe products to the partner tiers", "Send the partner agreement to legal", "Draft the revenue share terms once the prices are in"],
        milestones: [
          { title: "A partner can sign up without help", by: inDays(-6), done: true },
          { title: "The tier prices are in Stripe", by: inDays(2), done: false },
          { title: "Legal signs off on the agreement", by: inDays(9), done: false },
          { title: "The first payout goes out", by: inDays(16), done: false },
        ],
        estimate: { earliest: inDays(13), likely: inDays(18), latest: inDays(32), confidence: "medium", basis: "Two tasks a day this week, eight are left, and legal takes about a week." },
        predictions: ["Legal answers within seven days. If not, the launch moves with it.", "The tier mapping is done tomorrow, since the clerk has nothing else ahead of it."],
        swot: {
          strengths: ["Sign-up has not failed since it was fixed", "Both agents finish what they take"],
          weaknesses: ["One agent does all the accounting"],
          opportunities: ["Three applicants offered to test payouts early"],
          threats: ["A second round with legal costs another week"],
        },
      },
    }),
    earlier(5, 60, "at_risk", "The webhook test passed; the board deck moved behind payroll"),
    earlier(28, 57, "at_risk", "Legal has not seen the agreement yet, and it needs a week"),
    earlier(52, 51, "on_track", "The quickstart is out, and applications keep coming"),
    earlier(76, 45, "on_track", "Sign-up works; the first eight applicants are screened"),
    earlier(6 * 24, 41, "on_track", "A partner can sign up without help"),
    earlier(8 * 24, 34, "at_risk", "The sign-up form still loses one applicant in five"),
    earlier(10 * 24, 33, "at_risk", "Two days went into the books; the launch stood still"),
    earlier(13 * 24, 26, "on_track", "The portal is up, and the first applicants are in"),
    earlier(16 * 24, 14, "on_track", "The invoice webhooks are half wired"),
    earlier(19 * 24, 6, "unclear", "The first tasks are out"),
  ];
  const retros = [
    record(9, "Good pace, but two tasks came back because I left out how to check them", {
      kind: "retro",
      body: {
        scores: {
          orchestrator: { score: 6, why: "Two of nine tasks came back for want of a check, and Dana moved the legal review up, which I should have seen." },
          team: { score: 7, why: "Nine tasks done in three days, and one question open for more than a day." },
          workers: [
            { agentId: clerk, name: "Finance clerk", score: 7, why: "Four done, one let go. The notes leave out which invoices were chased." },
            { agentId: sweeper, name: "Inbox sweeper", score: 8, why: "Five done, none let go, at a third of the clerk's tokens." },
          ],
        },
        wentWell: ["Splitting the Stripe work let both agents run side by side", "Screening applicants in batches of four"],
        wentBadly: ["The tier mapping was handed out twice before anyone said where the prices live"],
        added: [lesson.check, lesson.invoices],
        dropped: [{ lessonId: newId("ql"), text: "Check the old CRM before writing to a partner.", reason: "The old CRM is gone." }],
      },
    }),
    record(34, "Research is quick; handovers between the two agents are not", {
      kind: "retro",
      body: {
        scores: {
          orchestrator: { score: 5, why: "The order changed four times in a day, twice for nothing." },
          team: { score: 7, why: "Six done, but the clerk waited three hours for a figure the sweeper had." },
          workers: [
            { agentId: clerk, name: "Finance clerk", score: 7, why: "Three done, and it asked early when the prices were missing." },
            { agentId: sweeper, name: "Inbox sweeper", score: 7, why: "Three done. Its summary left out the sources." },
          ],
        },
        wentWell: ["Questions came early rather than after a wrong turn"],
        wentBadly: ["The same figure was looked up twice"],
        added: [lesson.sources],
        dropped: [],
      },
    }),
  ];
  // Older retros, for how the scores moved: orchestrator, team, clerk, sweeper.
  const olderRetro = (hoursAgo: number, headline: string, [orchestratorScore, team, clerkScore, sweeperScore]: readonly [number, number, number, number]) =>
    record(hoursAgo, headline, {
      kind: "retro",
      body: {
        scores: {
          orchestrator: { score: orchestratorScore, why: "" },
          team: { score: team, why: "" },
          workers: [
            { agentId: clerk, name: "Finance clerk", score: clerkScore, why: "" },
            { agentId: sweeper, name: "Inbox sweeper", score: sweeperScore, why: "" },
          ],
        },
        wentWell: [],
        wentBadly: [],
        added: [],
        dropped: [],
      },
    });
  retros.push(
    olderRetro(58, "The clerk was given two jobs at once", [6, 6, 5, 7]),
    olderRetro(82, "Applicants move; the books hold everything else up", [5, 6, 6, 6]),
    olderRetro(130, "Too many tasks out at once, and half came back", [3, 4, 5, 5]),
    olderRetro(154, "The first week went into finding out who does what", [4, 4, 4, 6]),
  );
  const strategies = [
    record(8, "Pay the first ten partners by hand while the rest is being built", {
      kind: "strategy",
      body: {
        vision: "A partner signs up in the morning and sees the date of the first payout the same day. Finance looks at exceptions only, and most new partners come because a current one sent them.",
        ahead: [
          { when: "This week", what: "Tier prices in Stripe, and the agreement with legal" },
          { when: "Next two weeks", what: "Ten partners signed up and paid, whatever the route" },
          { when: "By spring", what: "Payouts run without anyone from finance" },
        ],
        directions: [
          { title: "Manual payouts for the first ten", why: "It takes Stripe and the revenue share terms off the critical path, and shows what partners ask.", firstStep: "Ask finance whether ten bank transfers a week are fine." },
          { title: "Let the three early applicants test it", why: "They offered, and a real partner finds what our own test does not.", firstStep: "Send the three the quickstart and watch where they stop." },
        ],
        opposite: [
          { belief: "Partners wait for automatic payouts", opposite: "They only care that the first payment comes on time", evidence: "Three of twelve asked when they get paid. None asked how.", verdict: "shaken" },
          { belief: "Legal has to finish before anyone is paid", opposite: "The current reseller terms cover ten partners", evidence: "Dana used them for two resellers in the summer. Legal has not said otherwise, or been asked.", verdict: "shaken" },
          { belief: "The books can run beside the launch", opposite: "They compete for the same agent", evidence: "The clerk worked on the books for six hours this week, and no launch task waited for it.", verdict: "holds" },
        ],
      },
    }),
    record(33, "More partners is not the bottleneck; paying them is", { kind: "strategy", body: { vision: "Partners sign up and are paid without anyone at our end touching it.", ahead: [], directions: [], opposite: [] } }),
  ];
  await db.insert(queueRecords).values([...statuses, ...retros, ...strategies]);
  const applies = ({ lessonId, audience, text, because }: (typeof lesson)[keyof typeof lesson], from: { id: string; createdAt: Date }, agentId: string | null = null) => ({ ...base, id: lessonId, recordId: from.id, audience, agentId, text, because, createdAt: from.createdAt });
  await db.insert(queueLessons).values([applies(lesson.sources, retros[1]!), applies(lesson.check, retros[0]!), applies(lesson.invoices, retros[0]!, clerk)]);
  const person = { createdByType: "user" as const, createdById: owner.actor.id, createdByName: owner.actor.name, mayChange: true };
  const agent = { createdByType: "agent" as const, createdById: orchestrator.id, createdByName: orchestrator.name, mayChange: false };
  await db.insert(queueMessages).values([
    { ...base, id: newId("qm"), ...person, text: "Why does the board deck wait? It is due in five days.", createdAt: ago(4) },
    { ...base, id: newId("qm"), ...agent, text: "It needs the payroll accrual, which lands tomorrow. That leaves three days for an afternoon of work. I can start on the slides that do not need it today, if you want them sooner.", createdAt: ago(3.9) },
    { ...base, id: newId("qm"), ...person, text: "No, that is fine. Do put the legal review first, though.", createdAt: ago(1) },
    { ...base, id: newId("qm"), ...agent, text: "Done. It is on top, and the revenue share terms follow the tier prices they need.", createdAt: ago(0.6) },
  ]);
}
