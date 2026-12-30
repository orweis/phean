import { agentEmailLink } from "@/server/entry";

/** The link in an agent's emails: confirms the address or stops the mail. Its token is the whole proof, so it needs no sign-in. */
async function handle(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  return agentEmailLink(request, (await params).token);
}

export { handle as GET, handle as POST };
