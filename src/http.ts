import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

const MCP_PATH = "/mcp";

/**
 * Serves MCP over Streamable HTTP on 127.0.0.1, so one process can be shared by every client on
 * the machine. Stateless: each POST gets a fresh server and transport, which keeps request IDs
 * from colliding between clients and lets the process restart without invalidating sessions.
 */
export function serveHttp(name: string, createServer: () => McpServer, port: number): void {
  const allowedHosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  Bun.serve({
    hostname: "127.0.0.1",
    port,
    // Bun drops connections idle for 10 s by default, which would cut off slow tool calls.
    idleTimeout: 0,
    async fetch(req) {
      if (!isLocalRequest(req, allowedHosts)) return new Response("Forbidden", { status: 403 });
      if (new URL(req.url).pathname !== MCP_PATH) return new Response("Not found", { status: 404 });
      // Stateless servers offer no standalone SSE stream and no sessions to delete.
      if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

      const server = createServer();
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      try {
        await server.connect(transport);
        return await transport.handleRequest(req);
      } finally {
        await server.close();
      }
    },
  });

  console.error(`[${name}] listening on http://127.0.0.1:${port}${MCP_PATH}`);
}

export function readPortFlag(argv: string[]): number | undefined {
  const index = argv.indexOf("--port");
  if (index === -1) return undefined;

  const port = Number(argv[index + 1]);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`--port needs a port number, got "${argv[index + 1]}"`);
  }
  return port;
}

// Host and Origin checks block DNS rebinding and cross-site requests from web pages.
function isLocalRequest(req: Request, allowedHosts: Set<string>): boolean {
  const host = req.headers.get("host")?.toLowerCase();
  if (!host || !allowedHosts.has(host)) return false;

  const origin = req.headers.get("origin");
  if (!origin) return true;
  const hostname = hostnameOf(origin);
  return hostname === "127.0.0.1" || hostname === "localhost";
}

function hostnameOf(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}
