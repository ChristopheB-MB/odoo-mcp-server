import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { OdooClient } from "../odoo-client.js";

export function registerAccountTools(
  server: McpServer,
  client: OdooClient
): void {
  // --- get_account_balances ---
  server.tool(
    "get_account_balances",
    "Get chart of accounts with current balances. Optionally filter by account type or code.",
    {
      account_type: z
        .string()
        .optional()
        .describe(
          "Filter by account type (e.g. asset_receivable, liability_payable, income, expense, asset_cash)"
        ),
      code_prefix: z
        .string()
        .optional()
        .describe("Filter by account code prefix (e.g. '4' for revenue accounts)"),
      limit: z.number().optional().describe("Max results (default 50)"),
    },
    async (params) => {
      const domain: unknown[][] = [["deprecated", "=", false]];

      if (params.account_type)
        domain.push(["account_type", "=", params.account_type]);
      if (params.code_prefix)
        domain.push(["code", "=like", `${params.code_prefix}%`]);

      const accounts = await client.searchRead(
        "account.account",
        domain,
        ["code", "name", "account_type", "balance", "currency_id"],
        params.limit ?? 50,
        0,
        "code asc"
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(accounts, null, 2),
          },
        ],
      };
    }
  );

  // --- search_journal_entries ---
  server.tool(
    "search_journal_entries",
    "Search journal entries / account moves. Filter by journal, date, partner, or state.",
    {
      journal_id: z.number().optional().describe("Journal ID to filter"),
      journal_type: z
        .enum(["sale", "purchase", "cash", "bank", "general"])
        .optional()
        .describe("Journal type"),
      partner_name: z
        .string()
        .optional()
        .describe("Partner name (partial match)"),
      date_from: z.string().optional().describe("Date from (YYYY-MM-DD)"),
      date_to: z.string().optional().describe("Date to (YYYY-MM-DD)"),
      state: z
        .enum(["draft", "posted"])
        .optional()
        .describe("Entry state"),
      min_amount: z
        .number()
        .optional()
        .describe("Minimum total amount"),
      limit: z.number().optional().describe("Max results (default 20)"),
    },
    async (params) => {
      const domain: unknown[][] = [];

      if (params.journal_id)
        domain.push(["journal_id", "=", params.journal_id]);
      if (params.journal_type)
        domain.push(["journal_id.type", "=", params.journal_type]);
      if (params.partner_name)
        domain.push(["partner_id.name", "ilike", params.partner_name]);
      if (params.date_from) domain.push(["date", ">=", params.date_from]);
      if (params.date_to) domain.push(["date", "<=", params.date_to]);
      if (params.state) domain.push(["state", "=", params.state]);
      if (params.min_amount)
        domain.push(["amount_total", ">=", params.min_amount]);

      const entries = await client.searchRead(
        "account.move",
        domain,
        [
          "name",
          "move_type",
          "date",
          "journal_id",
          "partner_id",
          "amount_total",
          "state",
          "ref",
        ],
        params.limit ?? 20,
        0,
        "date desc"
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(entries, null, 2),
          },
        ],
      };
    }
  );
}
