import { agentEmailBounce } from "@/server/entry";

/** Bounces, passed on from the sending mailbox with `EMAIL_BOUNCE_SECRET` (Self-hosting, Email). */
export const POST = (request: Request): Promise<Response> => agentEmailBounce(request);
