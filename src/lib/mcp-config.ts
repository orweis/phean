export interface McpClientSetup {
  id: string;
  label: string;
  /** Where the snippet goes. */
  where: string;
  code: string;
}

/**
 * The words to paste into any agent's chat: it adds the workspace's server itself where its client
 * lets it, and follows the onboarding guide (`/connect.md`) for the rest. Sign-in setup only: a fixed
 * key never goes into a chat.
 */
export function agentPrompt(url: string, workspace: string): string {
  const guide = `${new URL(url).origin}/connect.md`;
  return [
    `Connect to the Phean workspace "${workspace}". Its MCP server is ${url}`,
    `(remote Streamable HTTP, OAuth sign-in). Add it to your own MCP client as`,
    `"phean-${workspace}" if you can, or tell me the steps if you can't, then`,
    `follow ${guide} to finish setting up.`,
  ].join("\n");
}

/**
 * Copy-paste setup for common MCP clients, led by a prompt for any agent when there is no key. The server is named after the workspace so one
 * client can hold several Phean workspaces side by side. Without a token the snippet is just the
 * URL: the client signs in through the browser (OAuth). With one, it sends the fixed key.
 */
export function mcpClientSetups({ url, token, workspace }: { url: string; token?: string; workspace: string }): McpClientSetup[] {
  const name = `phean-${workspace}`;
  const headers = token ? { headers: { Authorization: `Bearer ${token}` } } : {};
  const json = (value: unknown) => JSON.stringify(value, null, 2);

  const anyAgent: McpClientSetup[] = token ? [] : [{ id: "agent", label: "Any agent", where: "Paste into your agent's chat", code: agentPrompt(url, workspace) }];

  return [
    ...anyAgent,
    {
      id: "cursor",
      label: "Cursor",
      where: "~/.cursor/mcp.json (or .cursor/mcp.json in a project)",
      code: json({ mcpServers: { [name]: { url, ...headers } } }),
    },
    {
      id: "claude-code",
      label: "Claude Code",
      where: "Run in a terminal",
      code: `claude mcp add --transport http ${name} ${url}${token ? ` --header "Authorization: Bearer ${token}"` : ""}`,
    },
    {
      id: "vscode",
      label: "VS Code",
      where: ".vscode/mcp.json",
      code: json({ servers: { [name]: { type: "http", url, ...headers } } }),
    },
  ];
}
