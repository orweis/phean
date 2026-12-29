import { resendEvent } from "@/server/entry";

/** Resend's own webhook: bounces and spam complaints, signed with `RESEND_WEBHOOK_SECRET`. */
export const POST = (request: Request): Promise<Response> => resendEvent(request);
