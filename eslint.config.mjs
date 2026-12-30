import { byoBoundaries } from "@byo/core/eslint";
import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

export default defineConfig([
  ...nextVitals,
  ...nextTs,
  // Pages, components and lib never touch the database, and lib never imports server code (AGENTS.md).
  ...byoBoundaries(),
  globalIgnores(["public/sw.js", ".next/**", "out/**", ".data/**", "drizzle/**", "next-env.d.ts", ".claude/**"]),
]);
