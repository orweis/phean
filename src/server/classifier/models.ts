import path from "node:path";

import { topicTexts, type MessageTopic, type SemanticSignals, type TopicScore } from "@/lib/message-classifier";

/**
 * The language models the guest classifier reads messages with, run inside Phean on the CPU (ONNX
 * Runtime through Transformers.js): nothing a guest sends leaves Phean, and a message costs no API
 * call. An embedding model compares a message's meaning with each topic's description and
 * examples; a prompt-injection model scores how likely it tries to instruct the receiving agent.
 *
 * The weights are fetched once, at build time, into `models/` (`pnpm models`, scripts/fetch-models.ts),
 * and read only from there: Phean never downloads a model while it serves. Where they are missing,
 * fail to load, or take too long, the classifier falls back to its rules alone and says so on the
 * verdict (`engine: "lexical"`), so a guest is never let through for want of a model.
 */

/**
 * The models, chosen to fit a Vercel function (250 MB with ONNX Runtime's 46 MB and the app's own):
 * English sentence embeddings, 384 dimensions, about 23 MB quantized; and Meta's Llama Prompt Guard 2
 * (22M, a multilingual DeBERTa-v3 classifier with labels BENIGN and MALICIOUS), about 81 MB with its
 * 8-bit weights and tokenizer, from an ONNX export that is not gated, so a build needs no token. Either
 * can be swapped by name with `PHEAN_EMBEDDING_MODEL` and `PHEAN_INJECTION_MODEL`; a swapped injection
 * model is read in the usual Transformers.js layout (`onnx/model_quantized.onnx`).
 *
 * Prompt Guard is under the Llama 4 Community License: a product that ships it must display "Built with
 * Llama" on a related page (docs/agent-messaging/PLAN.md tracks where), and its acceptable use policy applies.
 */
export const EMBEDDING_MODEL = process.env.PHEAN_EMBEDDING_MODEL || "Xenova/all-MiniLM-L6-v2";
const DEFAULT_INJECTION_MODEL = "gravitee-io/Llama-Prompt-Guard-2-22M-onnx";
export const INJECTION_MODEL = process.env.PHEAN_INJECTION_MODEL || DEFAULT_INJECTION_MODEL;
/** The quantization both are loaded in: 8-bit, a quarter of the full weights' size, near their accuracy. */
export const MODEL_DTYPE = "q8";

/** How each model's files are laid out: the default injection model keeps its 8-bit weights at the root, as `model.quant.onnx`. */
export const EMBEDDING_FILES = { dtype: MODEL_DTYPE } as const;
export const INJECTION_FILES =
  INJECTION_MODEL === DEFAULT_INJECTION_MODEL ? ({ dtype: "fp32", subfolder: "", model_file_name: "model.quant" } as const) : ({ dtype: MODEL_DTYPE } as const);

/** The labels injection models give a harmless text; any other label's score counts as injection. */
const BENIGN_LABELS = new Set(["BENIGN", "SAFE", "LEGIT", "LABEL_0"]);

/** The probability a text is an injection, from a classifier's scores over all its labels. */
export function injectionScore(scores: readonly { label: string; score: number }[]): number {
  const benign = scores.filter((entry) => BENIGN_LABELS.has(entry.label.toUpperCase())).reduce((sum, entry) => sum + entry.score, 0);
  return Math.min(1, Math.max(0, 1 - benign));
}

/** Where the weights live: `PHEAN_MODELS_DIR`, or `models/` in the app. */
// The tracer is told to skip this path, or it copies the models into every function that imports this
// module: only the routes given next.config.ts's MODEL_FILES get them.
export const modelsDir = () => process.env.PHEAN_MODELS_DIR || path.join(/* turbopackIgnore: true */ process.cwd(), "models");

/** How long one message may take to read before the rules decide alone. */
const READ_TIMEOUT_MS = 8_000;

export interface ClassifierModels {
  /** The embedding model's name, kept on each verdict. */
  name: string;
  /** Unit-length embeddings, one per text. */
  embed(texts: string[]): Promise<number[][]>;
  /** The probability `text` is a prompt injection, when an injection model is loaded. */
  injection?(text: string): Promise<number>;
}

let override: ClassifierModels | null | undefined;
let loading: Promise<ClassifierModels | null> | undefined;

/** Tests set stand-in models (or `null` for none); `undefined` goes back to the real ones. */
export function setClassifierModels(models: ClassifierModels | null | undefined): void {
  override = models;
  topicVectors.clear();
}

/** The models, loaded once per process; `null` when they are switched off or cannot load. */
export function classifierModels(): Promise<ClassifierModels | null> {
  if (override !== undefined) return Promise.resolve(override);
  if (process.env.PHEAN_CLASSIFIER_MODELS === "off") return Promise.resolve(null);
  loading ??= loadModels().catch((error: unknown) => {
    console.warn("The guest classifier's models did not load; it uses its rules alone.", error instanceof Error ? error.message : error);
    return null;
  });
  return loading;
}

async function loadModels(): Promise<ClassifierModels> {
  // Named here so the file tracer ships ONNX Runtime's binding with the function: Transformers.js
  // requires it by a name the tracer cannot follow, and finds this copy at runtime.
  await import("onnxruntime-node");
  const { env, pipeline } = await import("@huggingface/transformers");
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = modelsDir();
  const extractor = await pipeline("feature-extraction", EMBEDDING_MODEL, EMBEDDING_FILES);
  // The injection model is a second line behind the patterns: without it, embeddings still run.
  const classifier = await pipeline("text-classification", INJECTION_MODEL, INJECTION_FILES).catch((error: unknown) => {
    console.warn("The prompt-injection model did not load; the classifier uses its patterns for that.", error instanceof Error ? error.message : error);
    return null;
  });
  return {
    name: EMBEDDING_MODEL,
    async embed(texts) {
      const output = await extractor(texts, { pooling: "mean", normalize: true });
      return output.tolist() as number[][];
    },
    ...(classifier && {
      async injection(text: string) {
        const result = (await classifier(text.slice(0, 2000), { top_k: null })) as { label: string; score: number }[];
        return injectionScore(result);
      },
    }),
  };
}

/** Topic texts already embedded, by model and text: topics change rarely, messages every time. */
const topicVectors = new Map<string, number[]>();
const TOPIC_CACHE_MAX = 2_000;

async function vectorsFor(models: ClassifierModels, texts: string[]): Promise<number[][]> {
  const missing = [...new Set(texts.filter((text) => !topicVectors.has(`${models.name}\n${text}`)))];
  if (missing.length) {
    const vectors = await models.embed(missing);
    if (topicVectors.size + missing.length > TOPIC_CACHE_MAX) topicVectors.clear();
    missing.forEach((text, index) => topicVectors.set(`${models.name}\n${text}`, vectors[index]!));
  }
  return texts.map((text) => topicVectors.get(`${models.name}\n${text}`)!);
}

const dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);

/** Each topic's similarity to `message`: the closest of its texts, best first. */
export async function topicSimilarities(models: ClassifierModels, message: string, topics: readonly MessageTopic[]): Promise<TopicScore[]> {
  const texts = topics.map((topic) => topicTexts(topic));
  const [[messageVector], topicVectorsList] = await Promise.all([models.embed([message]), vectorsFor(models, texts.flat())]);
  let offset = 0;
  return topics
    .map((topic, index) => {
      const own = topicVectorsList.slice(offset, (offset += texts[index]!.length));
      const score = Math.max(0, ...own.map((vector) => dot(messageVector!, vector)));
      return { key: topic.key, score: Math.round(score * 1000) / 1000 };
    })
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      () => {
        clearTimeout(timer);
        resolve(null);
      },
    );
  });
}

/** What the models read in a message, or `null` when they are off, missing, failed or too slow. */
export async function readMessage(text: string, topics: readonly MessageTopic[]): Promise<SemanticSignals | null> {
  return withTimeout(
    (async () => {
      const models = await classifierModels();
      if (!models) return null;
      const [similar, injection] = await Promise.all([topicSimilarities(models, text, topics), models.injection ? models.injection(text) : Promise.resolve(null)]);
      return { model: models.name, topics: similar, injection };
    })(),
    READ_TIMEOUT_MS,
  );
}
