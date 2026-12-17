import { joinMcpMetadata } from "@/server/entry";

const metadata = joinMcpMetadata();

export async function GET(request: Request, { params }: RouteContext<"/.well-known/oauth-protected-resource/mcp/join/[token]">) {
  return metadata(request, (await params).token);
}
