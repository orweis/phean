import { createTestDb as frameworkTestDb, type SeededTenant, type TestDb } from "@byo/core/testing";

import "@/byo";
import * as schema from "@/server/db/schema";
import { setPushScheduler } from "@/server/push/trigger";
import { setQueueScheduler } from "@/server/queues/trigger";

/** The framework's test helpers, on Phean's schema and migrations. */
export { addMember, asUser, connectAgent, seedTenant, seedUser, seedWorkspace, type ConnectedAgent, type TestDb, type TestUser } from "@byo/core/testing";
export type Workspace = SeededTenant;

/** A fresh in-memory Postgres with the real migrations applied. */
export function createTestDb(): Promise<TestDb> {
  // Tests dispatch webhooks (the framework sees to those) and pushes themselves, with fakes; nothing may call out on its own, and queues look only when told to.
  setPushScheduler(() => undefined);
  setQueueScheduler(() => undefined);
  return frameworkTestDb({ schema });
}
