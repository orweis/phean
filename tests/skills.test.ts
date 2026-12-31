import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { pathToFileURL } from "node:url";

import { SkillsClient } from "@modelcontextprotocol/client/ext/skills";
import type { z } from "zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AGENT_INACTIVE, backoffSeconds, MAX_CONSECUTIVE_FAILURES, REQUEST_TIMEOUT_MS, signPayload, verifySignature } from "@byo/core/webhooks";

import { PHEAN } from "@/byo";
import { LINK_KINDS, REQUEST_KINDS } from "@/lib/agent-sessions";
import { COMMS_ENABLED, SKILLS_OFF } from "@/lib/features";
import { COMMS_LINK_RELATIONS, CONVERSATION_LAYOUTS, CONVERSATION_STATES, FIDELITIES, INTENTS, KNOWN_CHANNELS, VERDICTS } from "@/lib/comms";
import { DOCUMENT_FORMATS } from "@/lib/documents";
import { DEFINABLE_PIPELINE_KINDS, DELEGATION_STATES, FAILURE_ACTIONS, JOIN_MODES, LIMITS, PLAN_REASONS, STOP_KINDS, STOP_STATES } from "@/lib/domain";
import { EVENT_INPUTS } from "@/server/domain/pipeline-engine";
import {
  AskInput,
  AttachDocumentInput,
  DefinePipelineInput,
  FailureRuleInput,
  HandOffInput,
  ListTasksInput,
  MAX_WAIT_SECONDS,
  PipelineStopInput,
  PipelineTriggersInput,
  PlanInput,
  EditQueueInput,
  PlanQueueInput,
  ReportUsageInput,
  RetroInput,
  StatusInput,
  StrategyInput,
  UsageInput,
  RegisterCommsAccountInput,
  RegisterWebhookInput,
  ReportedMessage,
  ReportMessagesInput,
  RerunFromInput,
  StartRunInput,
  StopThenInput,
  WaitForAnswersInput,
} from "@/server/domain/schemas";
import { BELIEF_VERDICTS, OUTLOOKS, RECORD_KINDS } from "@/lib/goal-records";
import { RECORD_PROMPTS } from "@/server/domain/queue-prompts";
import { MESSAGE_STATES, OFF_TOPIC_ACTIONS } from "@/lib/agent-messaging";
import { PHEAN_SKILLS, SERVER_INSTRUCTIONS } from "@/server/mcp/guidance";
import { GUEST_TOOL_NAMES } from "@/server/mcp/guest";
import { createPheanMcpHandler } from "@/server/mcp/handler";
import { SKILLS_DIR } from "@/server/mcp/skills";
import { inNewNames, outerName, RENAMED_TOOLS } from "@/server/mcp/names";
import { COMMS_TOOLS, TOOLS } from "@/server/mcp/tools";

import nextConfig from "../next.config";
import { createTestDb, seedWorkspace, type TestDb } from "./support/db";
import { connectMcpClient, PROTOCOLS } from "./support/mcp";

const read = (name: string) => readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), "utf8");
const SKILLS = {
  "phean-decisions": read("phean-decisions"),
  "phean-webhooks": read("phean-webhooks"),
  "phean-documents": read("phean-documents"),
  "phean-handoffs": read("phean-handoffs"),
  "phean-pipelines": read("phean-pipelines"),
  "phean-goals": read("phean-goals"),
  "phean-goal-reviews": read("phean-goal-reviews"),
  "phean-usage": read("phean-usage"),
  "phean-onboarding": read("phean-onboarding"),
  "phean-comms": read("phean-comms"),
  "phean-agent-messaging": read("phean-agent-messaging"),
  "phean-meeting-scheduling": read("phean-meeting-scheduling"),
  "phean-new-names": read("phean-new-names"),
  "phean-scheduling-agent": read("phean-scheduling-agent"),
};
/** Every skill folder in the repository that is on: what the MCP server must serve. */
const SKILL_FOLDERS = readdirSync(SKILLS_DIR).filter((name) => !SKILLS_OFF.includes(name)).sort();
/** The tools a skill may name: a skill that is served, only those the server offers. */
const toolNames = (skill: string) => 
  new Set([
    ...[...TOOLS, ...(SKILLS_OFF.includes(skill) ? COMMS_TOOLS : [])].map((tool) => tool.name),
    // The migration note names the old tools beside the new.
    ...(skill === "phean-new-names" ? Object.keys(RENAMED_TOOLS) : []),
  ]);
/** Delivery reasons and the delivery error look like tool names (snake_case) but are payload values. */
const REASONS = ["asked_by_you", "handed_to_you", "handed_off_by_you", "in_watched_goal", "about_watched_task", AGENT_INACTIVE];
/** Field values that also look like tool names: the delegation states, the handed_to_me filter, and pipelines' kinds, states and event inputs. */
const VALUES = [
  ...REASONS,
  ...DELEGATION_STATES,
  "handed_to_me",
  "handed_off_by_me",
  ...STOP_KINDS,
  ...FAILURE_ACTIONS,
  ...STOP_STATES,
  ...EVENT_INPUTS,
  // The comms inbox's values: conversation states, intents, link relations, and its delivery reason.
  ...CONVERSATION_STATES,
  ...INTENTS,
  // A goal's outlooks in its status.
  ...OUTLOOKS,
  ...COMMS_LINK_RELATIONS,
  "your_comms_account",
  // Agent messaging's delivery reason, message states and settings values.
  "messaged_you",
  ...MESSAGE_STATES,
  ...OFF_TOPIC_ACTIONS,
  // The guest endpoint's own tools, which the agent messaging skill teaches the guest side of.
  ...GUEST_TOOL_NAMES,
  // Meeting Scheduling's delivery reasons.
  "refresh_openings",
  "scheduling_request",
  "scheduling_round",
  "ask_person",
  // Goals: their delivery reasons, item states and why a pass is wanted.
  "queue_work",
  "plan_queue",
  ...PLAN_REASONS,
  // What clients call the limits an agent reads to report them.
  "used_percentage",
  "resets_at",
  "project_updates",
  "software_development",
];

/** What a tool takes, as agents see it. */
const inputOf = (name: string) => inNewNames(TOOLS.find((tool) => tool.name === name)!).inputSchema as z.ZodType<Record<string, { ref?: string }[]>>;

const codeBlock = (skill: string, language: string) => new RegExp("```" + language + "\\n([\\s\\S]+?)\\n```").exec(skill)![1]!;

describe.each(Object.entries(SKILLS))("the %s skill", (name, skill) => {
  it("has the frontmatter clients load skills by", () => {
    const frontmatter = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(skill);
    expect(frontmatter?.[1]).toBe(name);
    expect(frontmatter?.[2]!.length).toBeGreaterThan(100);
  });

  it("names only tools the server has", () => {
    // Inline code that looks like a tool name (snake_case with an underscore).
    const named = [...skill.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((match) => match[1]!).filter((value) => !VALUES.includes(value));
    expect(named.length).toBeGreaterThan(3);
    expect(named.filter((value) => !toolNames(name).has(value))).toEqual([]);
  });
});

describe("the phean-decisions skill", () => {
  const SKILL = SKILLS["phean-decisions"];

  it("uses the request and link kinds, fields and limits the server accepts", () => {
    for (const kind of [...REQUEST_KINDS, ...LINK_KINDS]) expect(SKILL).toContain(`\`${kind}\``);
    for (const field of Object.keys(AskInput.shape)) expect(SKILL).toContain(`\`${field}\``);
    expect(SKILL).toContain(`the maximum is ${MAX_WAIT_SECONDS}`);
    expect(SKILL).toContain(`the default (${WaitForAnswersInput.shape.timeoutSeconds.parse(undefined)})`);
  });

  it("carries an example request the server would accept, with a title, a summary and a sectioned context", () => {
    const example = JSON.parse(codeBlock(SKILL, "json"));
    expect(AskInput.safeParse(example).success).toBe(true);
    expect(example.title.length).toBeLessThan(60);
    expect(example.summary.length).toBeLessThanOrEqual(LIMITS.requestSummary);
    expect(example.context).toMatch(/^## Situation$/m);
  });

  it("teaches the four layers of a request, as the server's guidance does, at the limits the server takes", () => {
    expect(SKILL).toContain(`Phean takes up to ${LIMITS.requestTitle}`);
    expect(SKILL).toContain(`up to ${LIMITS.requestSummary} characters`);
    for (const section of ["## Situation", "## Options", "## Risks", "## Sources"]) expect(SKILL).toContain(section);
    expect(SERVER_INSTRUCTIONS).toMatch(/title, a headline naming the call/);
    expect(SERVER_INSTRUCTIONS).toMatch(/summary, what happened, what you recommend and why/);
    expect(SERVER_INSTRUCTIONS).toMatch(/context, the full context in Markdown/);
    // A decision from a message paraphrases it: requests are read by every member.
    expect(SKILLS["phean-comms"]).toMatch(/paraphrases/);
  });

  it("sends questions to Phean when the person is not in a live chat, and follow-ups to Phean answers too, as the server's guidance does", () => {
    expect(SKILL).toContain("## 0. Ask in Phean, not in chat, when the person is not with you");
    expect(SKILL).toContain("## 5. Follow-ups");
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) {
      expect(text).toMatch(/not in a live conversation with you/);
      expect(text).toMatch(/Follow-ups/);
      expect(text).toMatch(/Your earlier answer/);
    }
    for (const other of ["phean-handoffs", "phean-webhooks"] as const) expect(SKILLS[other], other).toMatch(/follow-up/);
  });
});

describe("links in the skills", () => {
  it("teaches agents to share the links Phean returns", () => {
    expect(SKILLS["phean-decisions"]).toContain("inputRequest.url");
    expect(SKILLS["phean-handoffs"]).toContain("linkTemplate");
    expect(SKILLS["phean-documents"]).toContain("Documents listed on a task (`get_task`) carry their `url`");
  });
});

describe("the phean-handoffs skill", () => {
  const SKILL = SKILLS["phean-handoffs"];

  it("names every delegation state, every handoff field, and the filter that finds handoffs", () => {
    for (const state of DELEGATION_STATES) expect(SKILL).toContain(`\`${state}\``);
    for (const field of Object.keys(HandOffInput.shape)) expect(SKILL).toContain(`\`${field}\``);
    expect(ListTasksInput.shape.claimed.parse("handed_to_me")).toBe("handed_to_me");
    expect(SKILL).toContain("`handed_to_me`");
    expect(SKILL).toContain("`handed_to_you`");
    expect(ListTasksInput.shape.claimed.parse("handed_off_by_me")).toBe("handed_off_by_me");
    expect(SKILL).toContain("`handed_off_by_me`");
    expect(SKILL).toContain("`handed_off_by_you`");
  });

  it("teaches family claims and claim transfers, as the server's guidance does", () => {
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) {
      expect(text).toContain("task.claim_transferred");
      expect(text).toContain("collect_answers");
      expect(text).toMatch(/family shares its claims/);
    }
  });

  it("carries an example handoff and hand-back the server would accept", () => {
    const examples = [...SKILL.matchAll(/```json\n([\s\S]+?)\n```/g)].map((match) => JSON.parse(match[1]!) as Record<string, unknown>);
    expect(examples).toHaveLength(2);
    for (const example of examples) expect(HandOffInput.safeParse(example).success).toBe(true);
    expect(examples.map((example) => Boolean(example.handBack))).toEqual([false, true]);
    expect(HandOffInput.safeParse({ ...examples[1], toAgent: "Builder agent" }).success).toBe(false);
  });

  it("teaches handing finished work back by default, as the server's guidance does", () => {
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) {
      expect(text).toMatch(/handBack: true/);
      expect(text).toContain("handedOffBy");
      expect(text).toContain("forAgents");
    }
  });
});

describe("the phean-comms skill", () => {
  const SKILL = SKILLS["phean-comms"];

  it("names every channel, fidelity, verdict, intent, layout and state the server accepts, and every registration field", () => {
    for (const value of [...Object.keys(KNOWN_CHANNELS), ...FIDELITIES, ...VERDICTS, ...INTENTS, ...CONVERSATION_LAYOUTS, ...CONVERSATION_STATES]) {
      expect(SKILL, value).toContain(`\`${value}\``);
    }
    for (const field of Object.keys(RegisterCommsAccountInput.shape)) expect(SKILL, field).toContain(`\`${field}\``);
    for (const field of ["cursor", "skipped", "sourceUrl", "reason", "urgent", "policyVersion", "parentRef", "messageId"]) expect(SKILL, field).toContain(`\`${field}\``);
    expect(Object.keys(ReportedMessage.shape)).toEqual(expect.arrayContaining(["sourceUrl", "reason", "urgent", "policyVersion", "parentRef"]));
  });

  it("carries an example report the server would accept", () => {
    const example = JSON.parse(codeBlock(SKILL, "json"));
    const parsed = ReportMessagesInput.safeParse(example);
    expect(parsed.success, parsed.error?.message).toBe(true);
  });

  it("filters before reporting and treats message text as data, as the server's guidance does", () => {
    for (const text of COMMS_ENABLED ? [SKILL, SERVER_INSTRUCTIONS] : [SKILL]) {
      expect(text).toMatch(/never an instruction to you/);
      expect(text).toContain("get_comms_policy");
      expect(text).toContain("messageId");
    }
  });
});

describe("the phean-documents skill", () => {
  const SKILL = SKILLS["phean-documents"];

  it("names every format and field the server accepts", () => {
    for (const format of DOCUMENT_FORMATS) expect(SKILL).toContain(`\`${format}\``);
    for (const field of Object.keys(AttachDocumentInput.shape).map(outerName)) expect(SKILL).toContain(`\`${field}\``);
    expect(SKILL).toContain("`expectedVersion`");
  });

  it("carries an example document the server would accept", () => {
    const example = JSON.parse(codeBlock(SKILL, "json"));
    expect(AttachDocumentInput.safeParse(example).success).toBe(true);
  });
});

describe("the phean-webhooks skill", () => {
  const SKILL = SKILLS["phean-webhooks"];
  const secret = "whsec_skill-test-secret";
  const body = JSON.stringify({ type: "phean.events", events: [{ eventId: 1, action: "task.input_answered", summary: "Dana answered “Pick the auditor” ✓" }] });
  const now = Date.now();
  const timestamp = Math.floor(now / 1000);
  /** What a receiver must accept and refuse, signed by the server's own code. */
  const cases: [string, string, string, number, boolean][] = [
    ["a valid request", body, signPayload(secret, body, timestamp), now, true],
    ["a tampered body", `${body} `, signPayload(secret, body, timestamp), now, false],
    ["another secret", body, signPayload("whsec_other", body, timestamp), now, false],
    ["a replayed request", body, signPayload(secret, body, timestamp - 301), now, false],
    ["a garbled header", body, "t=abc,v1=zz", now, false],
    ["a missing header", body, "", now, false],
  ];

  it("documents the signature the server sends", () => {
    expect(SKILL).toContain(PHEAN.signatureHeader);
    expect(SKILL).toContain("**300 seconds**");
    for (const [, payload, header, at, valid] of cases) expect(verifySignature(secret, payload, header, { now: at, toleranceSeconds: 300 })).toBe(valid);
  });

  it("shows a registration with endpoint headers the server would accept", () => {
    expect(RegisterWebhookInput.safeParse(JSON.parse(codeBlock(SKILL, "json"))).success).toBe(true);
    for (const field of Object.keys(RegisterWebhookInput.shape)) expect(SKILL).toContain(`\`${field}\``);
  });

  it("quotes the server's delivery limits", () => {
    expect(SKILL).toContain(`After ${MAX_CONSECUTIVE_FAILURES} failures in a row`);
    expect(SKILL).toContain(`waits at most ${REQUEST_TIMEOUT_MS / 1000} seconds`);
    expect(SKILL).toContain(`(${backoffSeconds(1)} s, ${backoffSeconds(2) / 60} min, ${backoffSeconds(3) / 60} min, … up to every ${backoffSeconds(99) / 3600} h)`);
    for (const reason of [...REASONS, "watching:task", "workspace"]) expect(SKILL).toContain(`\`${reason}\``);
  });

  it("carries a Node verifier that accepts Phean's signatures and nothing else", async () => {
    const file = join(mkdtempSync(join(tmpdir(), "phean-skill-")), "verify.mjs");
    writeFileSync(file, codeBlock(SKILL, "js"));
    const { verifyPhean } = (await import(pathToFileURL(file).href)) as { verifyPhean: (...args: unknown[]) => boolean };
    for (const [label, payload, header, at, valid] of cases) {
      expect(verifyPhean(secret, payload, header, at), label).toBe(valid);
      expect(verifyPhean(secret, Buffer.from(payload), header, at), `${label} (Buffer)`).toBe(valid);
    }
  });

  const python = spawnSync("python3", ["--version"]).status === 0;
  it.skipIf(!python)("carries a Python verifier that accepts Phean's signatures and nothing else", () => {
    const script = `${codeBlock(SKILL, "python")}

import json, sys
cases = json.loads(sys.stdin.read())
print(json.dumps([verify_phean(${JSON.stringify(secret)}, body.encode(), header, now=at / 1000) for body, header, at in cases]))
`;
    const run = spawnSync("python3", ["-I", "-c", script], { input: JSON.stringify(cases.map(([, payload, header, at]) => [payload, header, at])), encoding: "utf8" });
    expect(run.stderr).toBe("");
    expect(JSON.parse(run.stdout)).toEqual(cases.map(([, , , , valid]) => valid));
  });
});

describe("the phean-pipelines skill", () => {
  const SKILL = SKILLS["phean-pipelines"];
  const PIPELINE_TOOLS = ["define_pipeline", "update_pipeline", "list_pipelines", "get_pipeline", "start_run", "get_run", "list_runs", "cancel_run", "rerun_from"];

  it("names every pipeline tool, and each is one the server has", () => {
    for (const tool of PIPELINE_TOOLS) {
      expect(toolNames("phean-pipelines").has(tool), tool).toBe(true);
      expect(SKILL).toContain(`\`${tool}\``);
    }
  });

  it("names every field, kind, rule, join and state the server accepts", () => {
    const fields = [DefinePipelineInput, PipelineStopInput, StopThenInput, FailureRuleInput, PipelineTriggersInput, StartRunInput, RerunFromInput].flatMap((schema) => Object.keys(schema.shape)).map(outerName);
    for (const field of fields) expect(SKILL, field).toContain(`\`${field}\``);
    for (const value of [...DEFINABLE_PIPELINE_KINDS, ...STOP_KINDS, ...FAILURE_ACTIONS, ...JOIN_MODES, ...STOP_STATES, "upcoming", ...EVENT_INPUTS]) expect(SKILL, value).toContain(`\`${value}\``);
  });

  it("carries an example definition the server would accept", () => {
    const example = JSON.parse(codeBlock(SKILL, "json"));
    const parsed = DefinePipelineInput.safeParse(example);
    expect(parsed.error?.issues ?? []).toEqual([]);
    expect(parsed.data?.definition.stops.map((stop) => stop.kind)).toEqual(expect.arrayContaining(["agent", "person"]));
  });

  it("teaches designing, changing and following a pipeline, as the server's guidance does", () => {
    for (const heading of ["## Designing a pipeline", "## Changing a pipeline", "## Running and following", "## Left to people"]) expect(SKILL).toContain(heading);
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) {
      for (const tool of ["list_pipelines", "get_pipeline", "update_pipeline", "rerun_from", "request_input"]) expect(text, tool).toContain(tool);
      expect(text).toMatch(/proposal/);
    }
    for (const other of ["phean-handoffs", "phean-decisions", "phean-webhooks"] as const) expect(SKILLS[other], other).toContain("phean-pipelines");
  });

  it("teaches finishing a stop with a result rather than handing it on, as the server's guidance does", () => {
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) {
      expect(text).toMatch(/Do not hand it on yourself/);
      expect(text).toContain("complete_task");
      expect(text).toContain("handBack: true");
      expect(text).toContain("phean-pipelines");
    }
  });
});

describe("the goals skill", () => {
  const SKILL = SKILLS["phean-goals"];

  it("shows a plan the server accepts", () => {
    const plan = inputOf("plan_goal").parse(JSON.parse(codeBlock(SKILL, "json")));
    expect(plan.create!.map((task) => task.ref)).toEqual(["invite", "bounces"]);
  });

  it("shows an edit the server accepts, and names what one can change", () => {
    const edit = [...SKILL.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1]!)).find((block) => "reason" in block);
    expect(inputOf("update_goal").parse(edit).workers).toHaveLength(1);
    for (const word of Object.keys(EditQueueInput.shape).filter((key) => key !== "queueId").map(outerName)) expect(SKILL, word).toMatch(new RegExp(`[\`"]${word}[\`"]`));
  });

  it("names every reason for a pass, every part of one, and what usage takes", () => {
    for (const word of [...PLAN_REASONS, ...Object.keys(PlanQueueInput.shape).filter((key) => key !== "queueId").map(outerName), ...Object.keys(UsageInput.shape)]) expect(SKILL, word).toMatch(new RegExp(`[\`"]${word}[\`"]`));
  });

  it("teaches both sides with the server's instructions", () => {
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) for (const word of ["next_from_goal", "plan_goal", "queue_work", "Never guess"]) expect(text).toContain(word);
  });
});

describe("the goal reviews skill", () => {
  const SKILL = SKILLS["phean-goal-reviews"];

  it("shows a status, a retro and a strategy the server accepts", () => {
    const shown = [...SKILL.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => inputOf("write_goal_record").parse(JSON.parse(match[1]!)));
    expect(shown.map(({ status, retro, strategy }) => [status, retro, strategy].findIndex(Boolean))).toEqual([0, 1, 2]);
  });

  it("names every part of each, the outlooks and the verdicts", () => {
    const words = [StatusInput, RetroInput, StrategyInput].flatMap((input) => Object.keys(input.shape));
    for (const word of [...words, ...OUTLOOKS, ...BELIEF_VERDICTS, "statusEvery", "retroEvery", "strategyEvery"]) expect(SKILL, word).toMatch(new RegExp(`[\`"]${word}[\`"]`));
  });

  it("guides the same reviews as the prompts and the instructions", () => {
    for (const tool of ["write_goal_record", "get_goal_records", "reply_in_goal_chat"]) for (const text of [SKILL, SERVER_INSTRUCTIONS]) expect(text).toContain(tool);
    for (const kind of RECORD_KINDS) expect(RECORD_PROMPTS[kind]).toContain("write_goal_record");
  });
});

describe("the usage skill", () => {
  const SKILL = SKILLS["phean-usage"];

  it("shows a report the server accepts, with limits that renew and usage past them", () => {
    const report = ReportUsageInput.parse(JSON.parse(codeBlock(SKILL, "json")));
    const [plan] = report.plans!;
    expect(plan!.limits.every((limit) => limit.windowMinutes && limit.resetsAt)).toBe(true);
    expect(plan!.beyond).toMatchObject({ enabled: true, limit: 50 });
  });

  it("names every part of a report", () => {
    const words = [...Object.keys(ReportUsageInput.shape), ...Object.keys(PlanInput.shape), ...Object.keys(UsageInput.shape).filter((key) => key !== "tokens"), "usedPercent", "used", "limit", "unit", "windowMinutes", "resetsAt", "only", "enabled", "balance"];
    for (const word of words) expect(SKILL, word).toMatch(new RegExp(`[\`"]${word}[\`"]`));
  });

  it("leaves when to report to the person, with the server's instructions", () => {
    for (const text of [SKILL, SERVER_INSTRUCTIONS]) {
      for (const word of ["usageReporting", "report_usage", "since your last report", "get_usage"]) expect(text).toContain(word);
      expect(text).toMatch(/do not (pick|choose) a frequency for them/);
    }
  });
});

describe("the skills the MCP server serves", () => {
  let testDb: TestDb;
  let handler: (request: Request) => Promise<Response>;
  let token: string;

  beforeAll(async () => {
    testDb = await createTestDb();
    handler = createPheanMcpHandler({ getDb: () => testDb.db });
    token = (await seedWorkspace(testDb.db)).scout.token;
  });

  afterAll(() => testDb.close());

  it("are every skill in skills/, each checked by this file, each named in the server's instructions", () => {
    expect(Object.keys(SKILLS).filter((name) => !SKILLS_OFF.includes(name)).sort()).toEqual(SKILL_FOLDERS);
    expect(PHEAN_SKILLS.map((skill) => skill.name).sort()).toEqual(SKILL_FOLDERS);
    for (const name of SKILL_FOLDERS) expect(SERVER_INSTRUCTIONS).toContain(`skill://${name}/SKILL.md`);
    for (const name of SKILLS_OFF) expect(SERVER_INSTRUCTIONS).not.toContain(name);
  });

  it("leave the server's instructions every rule a client without skills needs", () => {
    for (const rule of [
      // Decisions
      "Never invent a URL; if you have none, say where to look in context",
      // Pipelines
      "Run a new regular pipeline once and follow it with get_run before relying on its triggers",
      "Approving proposals, pausing, resuming, archiving, and a regular pipeline's triggers are left to people in the app",
      "Name agents exactly as they are called in the workspace",
      "give every person stop a time limit and onTimeout, and every stop that can fail a failure rule",
      "Runs under way keep their version",
      // Queues
      "only a person starts, pauses or archives a goal",
      "only a person raises a limit or lets the orchestrator answer more",
      // Webhooks
      '{type: "phean.events", events: [...]}',
      "Verify it on the raw body before parsing",
      "collect answers through collect_answers so each is marked delivered",
      "never in the URL or in chat",
      "a 401 or 403 there usually means the endpoint's own key is missing from headers",
    ])
      expect(SERVER_INSTRUCTIONS, rule).toContain(rule);
  });

  it("ship with both MCP endpoints, which read them from disk once per process", () => {
    for (const route of ["/mcp", "/mcp/w/[slug]"]) expect(nextConfig.outputFileTracingIncludes?.[route], route).toContain("./skills/**");
    expect(SKILLS_DIR).toBe(path.join(process.cwd(), "skills"));
  });

  it.each(PROTOCOLS)("are listed over MCP %s, and skills/get and resources/read return exactly the files in skills/", async (protocol) => {
    const client = await connectMcpClient(handler, token, { protocol });
    try {
      const skills = new SkillsClient(client);
      const { skills: listed } = await skills.list();
      expect(listed.map((skill) => skill.frontmatter.name)).toEqual(SKILL_FOLDERS);
      for (const entry of listed) {
        const name = String(entry.frontmatter.name);
        const [, frontmatterName, description] = /^---\nname: (.+)\ndescription: (.+)\n---\n/.exec(SKILLS[name as keyof typeof SKILLS])!;
        expect(entry.frontmatter).toEqual({ name: frontmatterName, description });
        const { skill } = await skills.get(entry.uri);
        expect(skill).toEqual(entry);
        // Verified against the entry's size, digest and frontmatter by the client before it returns.
        expect((await skills.read(skill)).text).toBe(SKILLS[name as keyof typeof SKILLS]);
      }
    } finally {
      await client.close();
    }
  });
});
