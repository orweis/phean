import "./env";

import { migrateDatabase, resolveDatabaseUrl } from "@byo/core/db";

import { directDatabaseUrl } from "../src/server/db/direct-url";

const url = directDatabaseUrl(resolveDatabaseUrl());
const target = url.startsWith("pglite:") ? url : url.replace(/\/\/[^@]*@/, "//***@");

console.log(`Applying migrations to ${target}`);
await migrateDatabase(url);
console.log("Migrations applied");
