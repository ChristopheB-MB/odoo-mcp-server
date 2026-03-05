import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { OdooClient } from "../odoo-client.js";

export function registerPaymentTools(
  server: McpServer,
  client: OdooClient
): void {
  // --- search_payments ---
  server.tool(
    "search_payments",
    "Search payments in Odoo. Filter by type, partner, date range, or state.",
    {
      payment_type: z
        .enum(["inbound", "outbound"])
        .optional()
        .describe("inbound=received money, outbound=sent money"),
      partner_name: z
        .string()
        .optional()
        .describe("Partner name (partial match)"),
      state: z
        .enum(["draft", "posted", "sent", "reconciled", "cancelled"])
        .optional()
        .describe("Payment state"),
      date_from: z.string().optional().describe("Date from (YYYY-MM-DD)"),
      date_to: z.string().optional().describe("Date to (YYYY-MM-DD)"),
      limit: z.number().optional().describe("Max results (default 20)"),
    },
    async (params) => {
      const domain: unknown[][] = [];

      if (params.payment_type)
        domain.push(["payment_type", "=", params.payment_type]);
      if (params.partner_name)
        domain.push(["partner_id.name", "ilike", params.partner_name]);
      if (params.state) domain.push(["state", "=", params.state]);
      if (params.date_from) domain.push(["date", ">=", params.date_from]);
      if (params.date_to) domain.push(["date", "<=", params.date_to]);

      const payments = await client.searchRead(
        "account.payment",
        domain,
        [
          "name",
          "payment_type",
          "partner_type",
          "partner_id",
          "amount",
          "currency_id",
          "journal_id",
          "date",
          "ref",
          "state",
        ],
        params.limit ?? 20,
        0,
        "date desc"
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(payments, null, 2),
          },
        ],
      };
    }
  );

  // --- register_payment ---
  server.tool(
    "register_payment",
    "Register a payment for one or more invoices. Creates and posts a payment.",
    {
      invoice_ids: z
        .array(z.number())
        .describe("Invoice IDs (account.move) to pay"),
      journal_id: z
        .number()
        .describe("Bank/cash journal ID for the payment"),
      amount: z
        .number()
        .optional()
        .describe(
          "Payment amount. If omitted, pays the full remaining amount."
        ),
      payment_date: z
        .string()
        .optional()
        .describe("Payment date (YYYY-MM-DD), defaults to today"),
      ref: z.string().optional().describe("Payment reference/memo"),
    },
    async (params) => {
      // Use account.payment.register wizard
      const context: Record<string, unknown> = {
        active_model: "account.move",
        active_ids: params.invoice_ids,
      };

      const wizardValues: Record<string, unknown> = {
        journal_id: params.journal_id,
      };
      if (params.amount !== undefined) wizardValues.amount = params.amount;
      if (params.payment_date) wizardValues.payment_date = params.payment_date;
      if (params.ref) wizardValues.communication = params.ref;

      // Create the wizard
      const wizardId = (await client.executeKw(
        "account.payment.register",
        "create",
        [wizardValues],
        { context }
      )) as number;

      // Execute the payment
      await client.executeKw(
        "account.payment.register",
        "action_create_payments",
        [[wizardId]],
        { context }
      );

      // Check the invoice payment state
      const invoices = await client.read(
        "account.move",
        params.invoice_ids,
        ["name", "payment_state", "amount_residual", "amount_total"]
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                success: true,
                message: "Payment registered successfully.",
                invoices,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );
}
