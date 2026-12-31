import { AsyncLocalStorage } from "node:async_hooks";

import type { z } from "zod";

import { routes } from "@/lib/routes";

import { type PheanTool, toolResult } from "./tool";

/**
 * The names agents and people use, over the names the code and the database keep.
 *
 * On 2026-12-31 goals became projects and Smart Queues became goals (content/docs/new-names.md).
 * Tables, ids (`g_` a project, `sq_` a goal), events (`goal.*`, `queue.*`), services and their schemas
 * kept their names, so this module is the one place the two vocabularies meet: `inNewNames` renames a
 * tool's inputs and results, and `modernized` accepts calls agents still make in the old names.
 * Write tool names, descriptions and errors in the new names; write services in the old ones.
 */
export const RENAMED_ON = "2026-12-31";

type Words = readonly (readonly [inner: string, outer: string])[];
const WORDS: Words = [
  ["goal", "project"],
  ["queue", "goal"],
];
const OUTER = new Map(WORDS);

/** A whole word of a camelCase or snake_case name, with its plural: `goalId`, `parentGoalId`, `goal_tree`, but not `notQueued` or `requeue`. */
const WORD = /(?:(?<=^|_)(?=[gqp])|(?<=[a-z])(?=[GQP]))(goal|queue|project|Goal|Queue|Project)(s?)(?=[A-Z_]|$)/g;

function rename(name: string, words: ReadonlyMap<string, string>): string {
  return name.replace(WORD, (whole, word: string, plural: string) => {
    const to = words.get(word.toLowerCase());
    if (!to) return whole;
    return (word[0] === word[0]!.toUpperCase() ? to[0]!.toUpperCase() + to.slice(1) : to) + plural;
  });
}

/** `goalId` as agents see it: `projectId`; `queueId`: `goalId`. A project's last status, `achieved`, reads `completed`. */
export const outerName = (name: string) => (name === "achieved" ? "completed" : rename(name, OUTER));

type Schema = z.ZodType;
interface Def {
  type: string;
  shape?: Record<string, Schema>;
  element?: Schema;
  innerType?: Schema;
  options?: Schema[];
  in?: Schema;
  entries?: Record<string, string | number>;
}
const defOf = (schema: Schema) => schema._zod.def as unknown as Def;
/** The same schema (its description kept) with parts of its definition replaced. */
const rebuilt = <S extends Schema>(schema: S, change: object): S => schema.clone({ ...schema._zod.def, ...change } as never, { parent: true }) as S;

/** The schema agents fill in: every key and enum value in the new names, the rest untouched. */
function outerSchema<S extends Schema>(schema: S): S {
  const def = defOf(schema);
  if (def.shape) {
    const shape = Object.fromEntries(Object.entries(def.shape).map(([key, value]) => [outerName(key), outerSchema(value)]));
    const same = Object.entries(def.shape).every(([key, value]) => shape[key] === value);
    // A check on the whole object reads the inner names; the service parses its own input again and runs it there.
    return same ? schema : rebuilt(schema, { shape, checks: [] });
  }
  if (def.entries) {
    const values = Object.values(def.entries).map((value) => (typeof value === "string" ? outerName(value) : value));
    return values.every((value, index) => value === Object.values(def.entries!)[index]) ? schema : rebuilt(schema, { entries: Object.fromEntries(values.map((value) => [value, value])) });
  }
  if (def.options) {
    const options = def.options.map(outerSchema);
    return options.every((option, index) => option === def.options![index]) ? schema : rebuilt(schema, { options });
  }
  for (const part of ["element", "innerType", "in"] as const) {
    const inner = def[part];
    if (!inner) continue;
    const outer = outerSchema(inner);
    return outer === inner ? schema : rebuilt(schema, { [part]: outer });
  }
  return schema;
}

/** What an agent sent, read back into the names `schema` was written in. */
function toInner(schema: Schema, value: unknown): unknown {
  const def = defOf(schema);
  if (def.shape && value && typeof value === "object" && !Array.isArray(value)) {
    const given = value as Record<string, unknown>;
    const out: Record<string, unknown> = { ...given };
    for (const key of Object.keys(def.shape)) delete out[outerName(key)];
    for (const [key, part] of Object.entries(def.shape)) if (outerName(key) in given) out[key] = toInner(part, given[outerName(key)]);
    return out;
  }
  // A default is filled in with its inner value, which is no outer one, so it passes as it is.
  if (def.entries && typeof value === "string") return Object.values(def.entries).find((entry) => typeof entry === "string" && outerName(entry) === value) ?? value;
  if (def.element && Array.isArray(value)) return value.map((item) => toInner(def.element!, item));
  if (def.options) return def.options.reduce((read, option) => toInner(option, read), value);
  const next = def.innerType ?? def.in;
  return next ? toInner(next, value) : value;
}

/** Fields that say what kind of thing something is, or a project's status, whose values are renamed too. An event's `action` keeps its name, as webhooks send it. */
const KIND_FIELDS = new Set(["status", "entityType", "targetType", "kind", "kinds", "type", "topics"]);

function toOuter(value: unknown, key = ""): unknown {
  if (Array.isArray(value)) return value.map((item) => toOuter(item, key));
  if (typeof value === "string") return KIND_FIELDS.has(key) ? outerName(value) : value;
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [outerName(name), toOuter(item, name)]));
}

/** Set while a call made in the old names runs: what to tell the agent. */
const oldCall = new AsyncLocalStorage<string>();

/** Says which id names the other kind of thing, for an agent still sorting projects (`g_`) from goals (`sq_`). */
function wrongKind(input: unknown): string | null {
  for (const [key, value] of Object.entries((input ?? {}) as Args)) {
    const ids = [value].flat().filter((id): id is string => typeof id === "string");
    const goal = /^(p|parentP)rojectIds?$/.test(key) && ids.find((id) => id.startsWith("sq_"));
    if (goal) return `${goal} is a goal, not a project. Pass it as goalId, to the goal tools (get_goal, add_to_goal); projects have g_... ids.`;
    const project = /^goalIds?$/.test(key) && ids.find((id) => id.startsWith("g_"));
    if (project) return `${project} is a project, not a goal. Pass it as projectId, to the project tools (get_project, update_project); goals have sq_... ids, and list_goals lists them.`;
  }
  return null;
}

/** The tool as agents see it: inputs and results in the new names, and a word to an agent that called it in the old ones. */
export function inNewNames(tool: PheanTool): PheanTool {
  return {
    ...tool,
    inputSchema: outerSchema(tool.inputSchema),
    execute: async (ctx, input) => {
      const mistaken = wrongKind(input);
      if (mistaken) return { isError: true, content: [{ type: "text", text: `invalid: ${mistaken}` }] };
      const result = await tool.execute(ctx, toInner(tool.inputSchema, input));
      const note = oldCall.getStore();
      const asJson = result.structuredContent && JSON.stringify(result.structuredContent);
      const [first] = result.content;
      const text = first?.type === "text" ? first.text : "";
      if (!result.structuredContent) return note ? { ...result, content: [...result.content, { type: "text", text: note }] } : result;
      const output = { ...(toOuter(result.structuredContent) as Record<string, unknown>), ...(note && { renamed: note }) };
      return { ...result, ...toolResult(output, text === asJson ? undefined : note ? `${text}\n\n${note}` : text) };
    },
  };
}

/** Tools whose old name is gone, and the one that took over. */
export const RENAMED_TOOLS: Readonly<Record<string, string>> = {
  create_goal: "create_project",
  assign_tasks_to_goal: "assign_tasks_to_project",
  list_queues: "list_goals",
  get_queue: "get_goal",
  define_queue: "define_goal",
  update_queue: "update_goal",
  add_to_queue: "add_to_goal",
  next_from_queue: "next_from_goal",
  plan_queue: "plan_goal",
  list_openings: "list_scheduling_pages",
  set_up_openings: "set_up_scheduling_page",
  update_openings: "update_scheduling_page",
};

/** Names that now mean another thing: called with a project's id (`g_`), they meant what the project tool does. */
export const REUSED_TOOLS: Readonly<Record<string, string>> = { get_goal: "get_project", update_goal: "update_project", plan_goal: "plan_project" };

/** Arguments whose value "goal" (or "goals", "goal_tree") can only be the old word: goals are not among their choices now. */
const KIND_ARGUMENTS: Readonly<Record<string, string>> = { visualize: "kind", search: "kinds", watch: "entityType", unwatch: "entityType", list_watches: "entityType", link_message: "targetType", register_webhook: "topics" };

type Args = Record<string, unknown>;
const isProjectId = (value: unknown): boolean => (Array.isArray(value) ? value.length > 0 && value.every(isProjectId) : typeof value === "string" && value.startsWith("g_"));
/** Tools that never had an old meaning under their name, so a project's id in `goalId` there is a mix-up, not an old call. */
const NEW_NAMES = new Set(Object.values(RENAMED_TOOLS));
const GOAL_KEYS = new Set(["goalId", "goalIds", "parentGoalId"]);

/** Old field names to new ones. With `all`, the whole call was in the old names; otherwise only what an id or a retired name gives away. */
function modernArgs(value: unknown, all: boolean, keepsGoalId: boolean): unknown {
  if (Array.isArray(value)) return value.map((item) => modernArgs(item, all, keepsGoalId));
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => {
      if (key === "status" && item === "achieved") return [key, "completed"];
      const old = key === "queueId" || (GOAL_KEYS.has(key) && (all || isProjectId(item) || !keepsGoalId));
      return [old ? outerName(key) : key, modernArgs(item, all, keepsGoalId)];
    }),
  );
}

const usesKey = (schema: Schema, key: string): boolean => {
  const { shape, element, innerType, options, in: input } = defOf(schema);
  if (shape) return key in shape || Object.values(shape).some((part) => usesKey(part, key));
  return [element, innerType, input, ...(options ?? [])].some((part) => part !== undefined && usesKey(part, key));
};

/** A call in the new names, and, when it was made in the old ones, what to tell the agent. `tools` are the ones agents see. */
export function modernCall(name: string, args: Args, tools: readonly PheanTool[], origin = ""): { name: string; args: Args; note: string | null } {
  const reused = REUSED_TOOLS[name] && isProjectId(args.goalId) ? REUSED_TOOLS[name] : undefined;
  // The old list_goals could be asked for one status; the list of goals never could.
  const listed = name === "list_goals" && "status" in args ? "list_projects" : undefined;
  const to = RENAMED_TOOLS[name] ?? reused ?? listed ?? name;
  const tool = tools.find((candidate) => candidate.name === to);
  if (!tool) return { name, args, note: null };
  if (to === name && NEW_NAMES.has(name) && !("queueId" in args)) return { name, args, note: null };
  const next = modernArgs(args, to !== name, usesKey(tool.inputSchema, "goalId")) as Args;
  const kind = KIND_ARGUMENTS[to];
  if (kind && next[kind] !== undefined) next[kind] = toOuter(next[kind], kind);
  if (to === name && JSON.stringify(next) === JSON.stringify(args)) return { name, args, note: null };
  const note = `Names changed on ${RENAMED_ON}: goals are now projects (projectId, g_...), and Smart Queues are now goals (goalId, sq_...). ${to === name ? "This call used old field names" : `You called ${name}; use ${to}`}. The old names still work for now. Reload your tools and Phean's skills, and see ${origin}${routes.docs("new-names")}.`;
  return { name: to, args: next, note };
}

interface RpcCall {
  method?: unknown;
  params?: { name?: unknown; arguments?: Args };
}

/** Runs `handle` on the request with any tool call in it put in the new names, headers included. */
export async function modernized(request: Request, tools: readonly PheanTool[], handle: (request: Request) => Promise<Response>): Promise<Response> {
  if (request.method !== "POST") return handle(request);
  const body = await request.clone().text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return handle(request);
  }
  let note: string | null = null;
  let renamedTo: string | null = null;
  const visit = (message: unknown): unknown => {
    const call = message as RpcCall | null;
    if (call?.method !== "tools/call" || typeof call.params?.name !== "string") return message;
    const args = call.params.arguments;
    const modern = modernCall(call.params.name, args && typeof args === "object" ? args : {}, tools, new URL(request.url).origin);
    if (!modern.note) return message;
    note ??= modern.note;
    renamedTo = modern.name;
    return { ...call, params: { ...call.params, name: modern.name, arguments: modern.args } };
  };
  const next = Array.isArray(parsed) ? parsed.map(visit) : visit(parsed);
  if (note === null) return handle(request);
  const headers = new Headers(request.headers);
  headers.delete("content-length");
  // The 2026-07-28 revision repeats the tool's name in a header, which must match the body.
  if (headers.has("mcp-name") && renamedTo) headers.set("mcp-name", renamedTo);
  return oldCall.run(note, () => handle(new Request(request.url, { method: "POST", headers, body: JSON.stringify(next), signal: request.signal })));
}
