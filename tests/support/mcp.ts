import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export const TEST_ORIGIN = "http://phean.test";
export const MCP_URL = `${TEST_ORIGIN}/mcp`;

/**
 * The protocol revisions the endpoint must keep serving: the current one (stateless, no handshake) and
 * the 2025 revisions installed clients still speak (the `initialize` handshake). Suites that exercise
 * the real handler run against each of them.
 */
export const PROTOCOLS = ["2026-07-28", "2025-11-25", "2025-06-18"] as const;
export type Protocol = (typeof PROTOCOLS)[number];
/** The revision a client speaks unless a test asks for another. */
export const CURRENT_PROTOCOL: Protocol = "2026-07-28";

/** A client of one revision: pinned to 2026-07-28 (no fallback), or a 2025 client offering only that revision. */
export function clientFor(protocol: Protocol = CURRENT_PROTOCOL): Client {
  const info = { name: "phean-test-agent", version: "1.0.0" };
  return protocol === CURRENT_PROTOCOL ? new Client(info, { versionNegotiation: { mode: { pin: protocol } } }) : new Client(info, { supportedProtocolVersions: [protocol] });
}

type Handler = (request: Request) => Promise<Response>;

/** Routes the client's HTTP traffic straight into the route handler, with no server or sockets. */
export function inProcessFetch(handler: Handler) {
  return (input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init));
}

/**
 * Connects as the token's agent, or, given `options`, as a sub-agent sharing its key under a name of its
 * own, speaking `options.protocol` (the current revision by default). It fails if the client ends up on
 * any other revision, so a test never passes on a silent fallback.
 */
export async function connectMcpClient(handler: Handler, token: string, options: { agentName?: string; url?: string; protocol?: Protocol } = {}): Promise<Client> {
  const protocol = options.protocol ?? CURRENT_PROTOCOL;
  const client = clientFor(protocol);
  const transport = new StreamableHTTPClientTransport(new URL(options.url ?? MCP_URL), {
    fetch: inProcessFetch(handler),
    requestInit: { headers: { Authorization: `Bearer ${token}`, ...(options.agentName && { "Phean-Agent-Name": options.agentName }) } },
  });
  await client.connect(transport);
  if (client.getNegotiatedProtocolVersion() !== protocol) throw new Error(`connected on ${client.getNegotiatedProtocolVersion()}, not ${protocol}`);
  return client;
}

interface ToolResultLike {
  isError?: boolean;
  content?: unknown;
  structuredContent?: unknown;
}

export function textOf(result: ToolResultLike): string {
  const content = (result.content ?? []) as { type: string; text?: string }[];
  return content.map((block) => block.text ?? "").join("\n");
}

/** Structured output of a successful tool call; fails loudly with the tool's message otherwise. */
export function dataOf<T = Record<string, unknown>>(result: ToolResultLike): T {
  if (result.isError) throw new Error(`tool returned an error: ${textOf(result)}`);
  return result.structuredContent as T;
}

/**
 * The first request a client of `protocol` sends, built by hand for tests that read the raw response:
 * `server/discover` on 2026-07-28 (headers and `_meta` as the spec requires), `initialize` before it.
 */
export function openingRequest(protocol: Protocol, headers: Record<string, string> = {}, url = MCP_URL): Request {
  const clientInfo = { name: "curl", version: "0" };
  const modern = protocol === CURRENT_PROTOCOL;
  const body = modern
    ? {
        jsonrpc: "2.0",
        id: 1,
        method: "server/discover",
        params: { _meta: { "io.modelcontextprotocol/protocolVersion": protocol, "io.modelcontextprotocol/clientInfo": clientInfo, "io.modelcontextprotocol/clientCapabilities": {} } },
      }
    : { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: protocol, capabilities: {}, clientInfo } };
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(modern && { "mcp-protocol-version": protocol, "mcp-method": "server/discover" }),
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

/**
 * One JSON-RPC request as a client of `protocol` would send it after connecting, built by hand for
 * tests that read the raw response (a refusal's status, say): on 2026-07-28 with the routing headers
 * and `_meta` the spec requires; on 2025 revisions as a stateless follow-up request.
 */
export function mcpRequest(protocol: Protocol, method: string, params: Record<string, unknown>, headers: Record<string, string> = {}, url = MCP_URL): Request {
  const modern = protocol === CURRENT_PROTOCOL;
  const name = typeof params.uri === "string" ? params.uri : typeof params.name === "string" ? params.name : undefined;
  const meta = { "io.modelcontextprotocol/protocolVersion": protocol, "io.modelcontextprotocol/clientInfo": { name: "curl", version: "0" }, "io.modelcontextprotocol/clientCapabilities": {} };
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": protocol,
      ...(modern && { "mcp-method": method, ...(name && { "mcp-name": name }) }),
      ...headers,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params: modern ? { ...params, _meta: meta } : params }),
  });
}
