import { readFile } from "node:fs/promises";

import { PGlite } from "@electric-sql/pglite";
import type { SeededTenant, TestDb } from "@byo/core/testing";
import { setDispatchScheduler } from "@byo/core/webhooks";
import { drizzle } from "drizzle-orm/pglite";
import { inject } from "vitest";

import "@/byo";
import type { Db } from "@/server/db/client";
import * as schema from "@/server/db/schema";
import { setPushScheduler } from "@/server/push/trigger";
import { setQueueScheduler } from "@/server/queues/trigger";

/** The framework's test helpers, on Phean's schema and migrations. */
export { addMember, asUser, connectAgent, seedTenant, seedUser, seedWorkspace, type ConnectedAgent, type TestDb, type TestUser } from "@byo/core/testing";
export type Workspace = SeededTenant;

let migrated: Promise<Blob> | undefined;

/** A fresh in-memory Postgres with the real migrations applied: a copy of the one `global-setup.ts` made for this run. */
export async function createTestDb(): Promise<TestDb> {
  // Tests dispatch webhooks and pushes themselves, with fakes; nothing may call out on its own, and queues look only when told to.
  setDispatchScheduler(() => undefined);
  setPushScheduler(() => undefined);
  setQueueScheduler(() => undefined);
  migrated ??= readFile(inject("migratedDb")).then((data) => new Blob([data]));
  const client = new PGlite({ loadDataDir: await migrated });
  await client.waitReady;
  return { db: drizzle(client, { schema }) as unknown as Db, close: () => client.close() };
}
