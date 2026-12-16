/**
 * Fetches the guest classifier's language models into `models/` (or PHEAN_MODELS_DIR), once, at
 * build time, so Phean reads them from disk and never downloads a model while it serves. Runs in
 * `vercel-build`; run it locally with `pnpm models`. Without network access it says so and exits
 * cleanly: the classifier then uses its rules alone (src/server/classifier/models.ts). Behind a proxy,
 * run it with NODE_USE_ENV_PROXY=1, since Node's fetch ignores HTTPS_PROXY otherwise.
 */
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";

import { env, pipeline } from "@huggingface/transformers";

import { EMBEDDING_FILES, EMBEDDING_MODEL, INJECTION_FILES, INJECTION_MODEL, modelsDir } from "../src/server/classifier/models";

const dir = modelsDir();
env.allowRemoteModels = true;
env.allowLocalModels = true;
env.localModelPath = dir;
env.cacheDir = dir;

let failed = 0;
for (const [task, model, files] of [
  ["feature-extraction", EMBEDDING_MODEL, EMBEDDING_FILES],
  ["text-classification", INJECTION_MODEL, INJECTION_FILES],
] as const) {
  const started = Date.now();
  try {
    await pipeline(task, model, files);
    console.log(`${model}: ready in ${path.relative(process.cwd(), dir) || dir} (${Date.now() - started} ms)`);
  } catch (error) {
    failed++;
    console.warn(`${model}: not fetched (${error instanceof Error ? error.message : String(error)}). The classifier will run without it.`);
  }
}
// A Vercel function holds 250 MB, and the app with ONNX Runtime takes about 101: past this, the
// injection model goes (the embedding model is the smaller and does more), and the build says so.
const BUDGET_MB = 140;
const sizeOf = (target: string): number =>
  !existsSync(target) ? 0 : statSync(target).isDirectory() ? readdirSync(target).reduce((sum, name) => sum + sizeOf(path.join(target, name)), 0) : statSync(target).size;
const megabytes = (target: string) => Math.round(sizeOf(target) / 1e6);
const total = megabytes(dir);
if (total > BUDGET_MB) {
  const injection = path.join(dir, INJECTION_MODEL);
  console.warn(`The models take ${total} MB, past the ${BUDGET_MB} MB budget: leaving out ${INJECTION_MODEL} (${megabytes(injection)} MB). Choose a smaller one with PHEAN_INJECTION_MODEL.`);
  rmSync(injection, { recursive: true, force: true });
}
console.log(`Models: ${megabytes(dir)} MB in ${dir}`);
if (failed && !existsSync(path.join(dir, EMBEDDING_MODEL))) console.warn("No embedding model: guest messages are classified by the rules alone.");
process.exit(0);
