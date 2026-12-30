import "../../byo";

/** An agent's webhook and what it follows: the framework's, configured in `src/byo.ts`. */
export {
  type ConfiguredWebhook,
  configureWebhook,
  deleteWebhook,
  disableWebhooksOf,
  getWebhook,
  listWatches,
  listWebhooks,
  pingWebhook,
  pingWith,
  readHeaders,
  type RegisteredWebhook,
  registerWebhook,
  testWebhook,
  unwatch,
  watch,
  type WatchView,
  type Webhook,
  webhookAgent,
  type WebhookStatus,
} from "@byo/core/domain";
