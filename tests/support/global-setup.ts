import { createHash } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { PGlite } from "@electric-sql/pglite";
import { DEFAULT_MIGRATIONS_FOLDER, migratePgliteClient } from "@byo/core/db";
import type { TestProject } from "vitest/node";

declare module "vitest" {
  export interface ProvidedContext {
    /** A data directory (tar) of an empty Postgres with every migration applied, which `createTestDb` starts from. */
    migratedDb: string;
  }
}

async function migrationsHash(): Promise<string> {
  const hash = createHash("sha256");
  const files = (await readdir(DEFAULT_MIGRATIONS_FOLDER, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile());
  for (const file of files.map((entry) => path.join(entry.parentPath, entry.name)).sort()) hash.update(file).update(await readFile(file));
  return hash.digest("hex");
}

/**
 * Creating a Postgres and running the migrations takes about two seconds, and some suites want a new
 * database for every test. So it happens once per run, here, and each test database is a copy.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const folder = await mkdtemp(path.join(tmpdir(), "phean-test-db-"));
  const file = path.join(folder, "migrated.tar");
  let built = "";

  async function build() {
    const hash = await migrationsHash();
    if (hash === built) return;
    const client = new PGlite();
    try {
      await migratePgliteClient(client);
      const dump = await client.dumpDataDir("none");
      await writeFile(file, Buffer.from(await dump.arrayBuffer()));
    } finally {
      await client.close();
    }
    built = hash;
  }

  await build();
  project.provide("migratedDb", file);
  // In watch mode a migration may change between runs.
  project.onTestsRerun(build);
  return () => rm(folder, { recursive: true, force: true });
}
