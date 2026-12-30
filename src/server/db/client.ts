import { createDatabase, type Db } from "@byo/core/db";

// Every server entry point reaches the database, so this is where the framework learns it is Phean.
import "../../byo";
import * as schema from "./schema";

export type { Db };

export const { createDb, createPgliteDb, getDb, lazyDb } = createDatabase(schema, { cacheKey: "__pheanDb" });
