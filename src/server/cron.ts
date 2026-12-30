/** Who may run a cron route (`/api/pipelines/tick`, `/api/webhooks/dispatch`, `/api/digest`, `/api/admin/rollup`): the framework's rule on `CRON_SECRET`. */
export { cronAuthorizedWith, cronUnauthorized, isAuthorizedCron as cronAuthorized } from "@byo/core/next";
