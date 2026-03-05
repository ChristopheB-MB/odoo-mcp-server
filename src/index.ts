#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { OdooClient } from "./odoo-client.js";
import { registerInvoiceTools } from "./tools/invoices.js";
import { registerPaymentTools } from "./tools/payments.js";
import { registerPartnerTools } from "./tools/partners.js";
import { registerAccountTools } from "./tools/accounts.js";
import { registerProductTools } from "./tools/products.js";

function getEnvOrThrow(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `Missing required environment variable: ${name}. ` +
        `Set it in your MCP configuration or shell environment.`
    );
  }
  return value;
}

async function main() {
  // Read configuration from environment
  const url = getEnvOrThrow("ODOO_URL");
  const db = getEnvOrThrow("ODOO_DB");
  const username = getEnvOrThrow("ODOO_USERNAME");
  const apiKey = getEnvOrThrow("ODOO_API_KEY");

  // Create Odoo client and authenticate
  const odoo = new OdooClient({ url, db, username, apiKey });

  // Important: log to stderr so it doesn't interfere with MCP stdio protocol
  console.error(`Connecting to Odoo at ${url} (db: ${db})...`);
  await odoo.authenticate();
  console.error(`Authenticated as uid ${odoo.getUid()}.`);

  // Create MCP server
  const server = new McpServer({
    name: "odoo-accounting",
    version: "1.0.0",
  });

  // Register odoo_info tool directly
  server.tool(
    "odoo_info",
    "Get Odoo connection info and server version.",
    {},
    async () => {
      const version = await odoo.version();
      const config = odoo.getConfig();
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                url: config.url,
                database: config.db,
                username: config.username,
                uid: odoo.getUid(),
                server_version: version.server_version,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // Register all tool modules
  registerInvoiceTools(server, odoo);
  registerPaymentTools(server, odoo);
  registerPartnerTools(server, odoo);
  registerAccountTools(server, odoo);
  registerProductTools(server, odoo);

  // Connect to stdio transport
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Odoo MCP server running on stdio.");
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
