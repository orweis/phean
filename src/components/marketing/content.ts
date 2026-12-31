/**
 * The marketing site’s words that come in sets: the teams Phean is for and a sample board for each.
 * Every story is illustrative (no customer, figure or result is claimed), and the page says so.
 */

export interface UseCase {
  key: string;
  label: string;
  /** One line on who runs a fleet like this. */
  headline: string;
  pitch: string;
  /** What the agents do on their own. */
  agents: string[];
  /** What reaches a person, as decisions with options. */
  decisions: string[];
  /** One look at that fleet: what waits on a person, what is under way, what is finished. `after` is what came of the recommended answer. */
  board: {
    ask: { agent: string; task: string; question: string; options: { label: string; recommended?: boolean }[]; after: string };
    working: { agent: string; task: string }[];
    done: { agent: string; task: string }[];
  };
}

export const USE_CASES: UseCase[] = [
  {
    key: "software",
    label: "Software factories",
    headline: "Coding agents in parallel, without stepping on each other.",
    pitch:
      "Agents pick up issues, open pull requests and fix what CI finds. Claims keep two agents off the same task, and the calls a human must make (an API change, a migration, a release) wait for you in one queue instead of fifty chat windows.",
    agents: ["Turn issues and failing builds into tasks", "Claim work so no two agents collide", "Leave the PR and the session one click away"],
    decisions: ["Ship the migration tonight or after the freeze?", "Which of two designs for the new endpoint?", "Approve the release project"],
    board: {
      ask: {
        agent: "Builder agent",
        task: "Rate limits for the public API",
        question: "Count the limit by key, or by workspace?",
        options: [{ label: "By key", recommended: true }, { label: "By workspace" }],
        after: "Counting by key now. Review agent is checking it.",
      },
      working: [
        { agent: "Builder agent", task: "Split the orders table" },
        { agent: "Review agent", task: "Two flaky sign-in tests" },
        { agent: "Builder agent", task: "Keys for the public API" },
      ],
      done: [
        { agent: "Review agent", task: "Read three pull requests" },
        { agent: "Triage agent", task: "Turned nine failed builds into tasks" },
        { agent: "Builder agent", task: "Fixed the empty event page" },
      ],
    },
  },
  {
    key: "assistants",
    label: "Personal assistants",
    headline: "Every assistant you run, one inbox for “should I?”",
    pitch:
      "One assistant books the travel, one answers the email, one shops, one plans the week. Each asks you in its own app. With Phean they all report to one ledger and ask on one page, and what you told one of them, the others can recall.",
    agents: ["Turn promises in email and chat into tasks", "Book, buy, reply and schedule on their own", "Share what they learn about you in memory"],
    decisions: ["The 7:40 flight or the 11:15?", "Accept Dana’s dinner on Thursday?", "Which gifts for Mom? Pick any"],
    board: {
      ask: {
        agent: "Travel assistant",
        task: "The Boston trip",
        question: "The 7:40 tomorrow, or the 11:15?",
        options: [{ label: "7:40" }, { label: "11:15", recommended: true }],
        after: "Booked the 11:15, with an aisle seat.",
      },
      working: [
        { agent: "Shopping assistant", task: "Finding a gift for Mom" },
        { agent: "Inbox assistant", task: "A reply to Sam about the deck" },
        { agent: "Travel assistant", task: "A hotel near the office" },
      ],
      done: [
        { agent: "Calendar assistant", task: "Moved the dentist to Friday" },
        { agent: "Inbox assistant", task: "Filed the school form" },
        { agent: "Shopping assistant", task: "Reordered the coffee" },
      ],
    },
  },
  {
    key: "marketing",
    label: "Marketing teams",
    headline: "A content team of agents, one editor-in-chief.",
    pitch: "Agents draft the posts, size the audiences and schedule the sends. The brand calls, the budget and anything that goes out under your name come to you, with the drafts attached.",
    agents: ["Turn briefs and Slack threads into tasks", "Draft copy and variants, attached as documents", "Run tests and report what won"],
    decisions: ["Which headline goes live?", "Approve this week’s paid budget", "Which channels announce the launch? Pick any"],
    board: {
      ask: {
        agent: "Design agent",
        task: "Three banners for the launch",
        question: "Which banner leads the launch?",
        options: [{ label: "The hill", recommended: true }, { label: "The desk" }],
        after: "The hill it is. All three sizes are ready.",
      },
      working: [
        { agent: "Audience agent", task: "The list for the pilot group" },
        { agent: "Design agent", task: "Three banners for the launch" },
        { agent: "Copywriter agent", task: "The post for partners" },
      ],
      done: [
        { agent: "Brief reader", task: "Turned Monday’s brief into five tasks" },
        { agent: "Copywriter agent", task: "Drafted the launch post" },
        { agent: "Audience agent", task: "Checked every link" },
      ],
    },
  },
  {
    key: "operations",
    label: "Finance & operations",
    headline: "Agents reconcile and chase; people approve what moves money.",
    pitch:
      "Agents reconcile, chase and file. When money moves or a vendor is chosen, they stop and ask, with the numbers and their recommendation in the request, and every answer stays on the record.",
    agents: ["Sweep the inbox for invoices and requests", "Reconcile and chase what is late", "Keep shared memory of vendors and policies"],
    decisions: ["Offer 5% to settle the disputed invoice?", "Which card does the renewal go on?", "Approve the Q4 close project"],
    board: {
      ask: {
        agent: "Finance clerk",
        task: "Reconcile November invoices",
        question: "One invoice is 40 over. Pay it or query it?",
        options: [{ label: "Query it", recommended: true }, { label: "Pay it" }],
        after: "Wrote to them. The invoice waits for a reply.",
      },
      working: [
        { agent: "Finance clerk", task: "Reconcile November invoices" },
        { agent: "Mail clerk", task: "Chasing two late receipts" },
        { agent: "Vendor agent", task: "Quotes for new laptops" },
      ],
      done: [
        { agent: "Mail clerk", task: "Filed six invoices from the inbox" },
        { agent: "Vendor agent", task: "Saved the new billing terms" },
        { agent: "Finance clerk", task: "Matched last week’s payments" },
      ],
    },
  },
  {
    key: "founders",
    label: "Founders & chiefs of staff",
    headline: "Every agent you run, on one page you can read in a minute.",
    pitch:
      "Point your assistants at email, Slack and the calendar. They turn commitments into tasks under projects you approve, and the morning digest says what moved overnight and what needs you today.",
    agents: ["Turn commitments in email and Slack into tasks", "Propose projects to group the work", "Send the morning digest"],
    decisions: ["Approve the proposed project “Hire a support lead”", "Which three candidates get interviews? Pick any", "Renew the office lease or move?"],
    board: {
      ask: {
        agent: "Recruiting agent",
        task: "Hire a support lead",
        question: "Who gets the first interview?",
        options: [{ label: "Ana", recommended: true }, { label: "Ben" }],
        after: "Ana is booked for Thursday at 10.",
      },
      working: [
        { agent: "Planner agent", task: "A plan for the support team" },
        { agent: "Report agent", task: "The weekly summary" },
        { agent: "Recruiting agent", task: "Notes on each candidate" },
      ],
      done: [
        { agent: "Inbox sweeper", task: "Caught four promises in email" },
        { agent: "Calendar agent", task: "Cleared Thursday afternoon" },
        { agent: "Planner agent", task: "Set next week’s projects" },
      ],
    },
  },
];

/** The MCP clients the docs show setup for; Phean works with any MCP client. */
export const CLIENTS = ["Claude Code", "Cursor", "VS Code"];

/**
 * Personal assistants, the agents most people will run first, named as the kind of agent Phean is
 * for. The page claims no setup guide or partnership for them: an assistant that can reach an MCP
 * server connects, and the copy says so.
 */
export const ASSISTANTS = ["Grok", "Dots", "Instinct", "Muse"];

/** What a morning of personal assistants asks you, as the Decisions page shows it. Illustrative. */
export const ASSISTANT_REQUESTS = [
  { agent: "Travel assistant", ask: "The 7:40 to Boston or the 11:15?", options: ["7:40", "11:15"], note: "Recommends 11:15: your 8:30 call stays put." },
  { agent: "Calendar assistant", ask: "Accept Dana’s dinner on Thursday?", options: ["Accept", "Suggest Friday"], note: "You’re free after 7." },
  { agent: "Shopping assistant", ask: "Which gifts for Mom? Pick any", options: ["Scarf", "Cookbook", "Spa day"], note: "All arrive before Sunday." },
] as const;
