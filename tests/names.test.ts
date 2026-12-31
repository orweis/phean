import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { inTodaysNames } from "@/lib/activity";
import { createGoal, setGoalStatus } from "@/server/domain/goals";
import { defineQueue } from "@/server/domain/queues";
import { createPheanMcpHandler } from "@/server/mcp/handler";
import { inNewNames, modernCall, outerName, RENAMED_TOOLS, REUSED_TOOLS } from "@/server/mcp/names";
import { TOOLS } from "@/server/mcp/tools";

import { createTestDb, seedWorkspace, type TestDb, type Workspace } from "./support/db";
import { connectMcpClient, dataOf, PROTOCOLS, textOf } from "./support/mcp";

const tools = TOOLS.map(inNewNames);

describe("the names agents see", () => {
  it("turns goals into projects and queues into goals, whole words only", () => {
    expect(["goalId", "parentGoalId", "subGoals", "goal_tree", "queueId", "queues", "notQueued", "requeue", "project_updates"].map(outerName)).toEqual([
      "projectId", "parentProjectId", "subProjects", "project_tree", "goalId", "goals", "notQueued", "requeue", "project_updates",
    ]);
  });

  it("calls a finished project completed, in filters and results", () => {
    const filter = tools.find((tool) => tool.name === "list_projects")!.inputSchema;
    expect(filter.safeParse({ status: "completed" }).success).toBe(true);
    expect(modernCall("list_projects", { status: "achieved" }, tools)).toMatchObject({ name: "list_projects", args: { status: "completed" } });
  });

  it("never offers a queue, and names each tool once", () => {
    const names = tools.map((tool) => tool.name);
    expect(new Set(names).size).toBe(names.length);
    for (const old of Object.keys(RENAMED_TOOLS)) expect(names, old).not.toContain(old);
    for (const now of [...Object.values(RENAMED_TOOLS), ...Object.values(REUSED_TOOLS), ...Object.keys(REUSED_TOOLS)]) expect(names, now).toContain(now);
    for (const tool of tools) expect(JSON.stringify(Object.keys((tool.inputSchema as unknown as { shape: object }).shape)), tool.name).not.toMatch(/"queue|Queue/);
  });
});

describe("a call made in the old names", () => {
  it("goes to the tool that took over, with its fields renamed", () => {
    expect(modernCall("create_goal", { title: "A", parentGoalId: "g_1" }, tools)).toMatchObject({ name: "create_project", args: { title: "A", parentProjectId: "g_1" } });
    expect(modernCall("add_to_queue", { queueId: "sq_1", goalIds: ["g_1"] }, tools)).toMatchObject({ name: "add_to_goal", args: { goalId: "sq_1", projectIds: ["g_1"] } });
    expect(modernCall("update_task", { taskId: "t_1", goalId: null }, tools)).toMatchObject({ name: "update_task", args: { projectId: null } });
    expect(modernCall("visualize", { kind: "goal_tree" }, tools)).toMatchObject({ args: { kind: "project_tree" } });
  });

  it("is told apart by its id where the name now means another thing", () => {
    expect(modernCall("get_goal", { goalId: "g_1" }, tools).name).toBe("get_project");
    expect(modernCall("list_goals", { status: "active" }, tools).name).toBe("list_projects");
    for (const name of Object.keys(REUSED_TOOLS)) expect(modernCall(name, { goalId: "sq_1" }, tools)).toMatchObject({ name, note: null });
  });

  it("is left alone when it is already in the new names, mix-ups included", () => {
    for (const [name, args] of [["create_project", { title: "A" }], ["add_to_goal", { goalId: "sq_1", projectIds: ["g_1"] }], ["add_to_goal", { goalId: "g_1" }], ["nonsense", { goalId: "g_1" }]] as const) {
      expect(modernCall(name, args, tools), name).toEqual({ name, args, note: null });
    }
  });
});

describe.each(PROTOCOLS)("old names over MCP %s", (protocol) => {
  let testDb: TestDb;
  let ws: Workspace;
  let client: Awaited<ReturnType<typeof connectMcpClient>>;
  const call = (name: string, args: Record<string, unknown> = {}) => client.callTool({ name, arguments: args });

  beforeAll(async () => {
    testDb = await createTestDb();
    ws = await seedWorkspace(testDb.db);
    client = await connectMcpClient(createPheanMcpHandler({ getDb: () => testDb.db }), ws.scout.token, { protocol });
  });
  afterAll(async () => {
    await client.close();
    await testDb.close();
  });

  it("still work, and say what the names are now", async () => {
    const made = dataOf<{ project: { id: string }; renamed: string }>(await call("create_goal", { title: "Close the books" }));
    expect(made.renamed).toMatch(/You called create_goal; use create_project\..+\/docs\/new-names/);
    const read = dataOf<{ project: { title: string } }>(await call("get_goal", { goalId: made.project.id }));
    expect(read.project.title).toBe("Close the books");
    await setGoalStatus(ws.human, { goalId: made.project.id, status: "achieved" });
    const finished = dataOf<{ projects: { status: string }[] }>(await call("list_projects", { status: "completed" }));
    expect(finished.projects.map((project) => project.status)).toEqual(["completed"]);
    const now = await call("get_project", { projectId: made.project.id });
    expect(textOf(now)).not.toContain("Names changed");
  });

  it("answer an id of the other kind with the tool that takes it", async () => {
    const project = await createGoal(ws.human, { title: "Ship" });
    const goal = await defineQueue(ws.human, { name: "Keep the inbox at zero" });
    const asProject = await call("get_project", { projectId: goal.id });
    expect(asProject.isError).toBe(true);
    expect(textOf(asProject)).toContain("is a goal, not a project");
    const asGoal = await call("add_to_goal", { goalId: project.id, taskIds: ["t_1"] });
    expect(asGoal.isError).toBe(true);
    expect(textOf(asGoal)).toContain("is a project, not a goal");
    const goals = dataOf<{ goals: { goal: { name: string } }[]; note: string }>(await call("list_goals"));
    expect(goals.goals.map((one) => one.goal.name)).toEqual(["Keep the inbox at zero"]);
    expect(goals.note).toContain("list_projects");
  });
});

describe("entries logged before the names changed", () => {
  it("read in today's names, titles untouched", () => {
    expect(inTodaysNames("goal.proposed", 'proposed goal "Win the goal race"')).toBe('proposed project "Win the goal race"');
    expect(inTodaysNames("goal.achieved", 'marked achieved goal "Ship"')).toBe('completed project "Ship"');
    expect(inTodaysNames("queue.items_added", 'added goal "Ship" to the queue "Inbox queue"')).toBe('added project "Ship" to the goal "Inbox queue"');
    expect(inTodaysNames("queue.items_added", 'added project "Ship" to the goal "Inbox queue"')).toBe('added project "Ship" to the goal "Inbox queue"');
    expect(inTodaysNames("task.captured", 'captured "Set a goal"')).toBe('captured "Set a goal"');
  });
});
