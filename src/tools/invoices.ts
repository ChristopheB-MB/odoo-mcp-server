import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { OdooClient } from "../odoo-client.js";

export function registerInvoiceTools(
  server: McpServer,
  client: OdooClient
): void {
  // --- search_invoices ---
  server.tool(
    "search_invoices",
    "Search invoices in Odoo. Filter by type, status, partner, date range, or payment state.",
    {
      move_type: z
        .enum(["out_invoice", "in_invoice", "out_refund", "in_refund"])
        .optional()
        .describe(
          "Invoice type: out_invoice=customer invoice, in_invoice=vendor bill, out_refund=credit note, in_refund=vendor credit"
        ),
      state: z
        .enum(["draft", "posted", "cancel"])
        .optional()
        .describe("Invoice state"),
      payment_state: z
        .enum(["not_paid", "in_payment", "paid", "partial", "reversed"])
        .optional()
        .describe("Payment state"),
      partner_name: z
        .string()
        .optional()
        .describe("Search partner/customer name (partial match)"),
      date_from: z
        .string()
        .optional()
        .describe("Invoice date from (YYYY-MM-DD)"),
      date_to: z
        .string()
        .optional()
        .describe("Invoice date to (YYYY-MM-DD)"),
      limit: z.number().optional().describe("Max results (default 20)"),
    },
    async (params) => {
      const domain: unknown[][] = [];

      // Default to invoices and credit notes (not journal entries)
      if (params.move_type) {
        domain.push(["move_type", "=", params.move_type]);
      } else {
        domain.push([
          "move_type",
          "in",
          ["out_invoice", "in_invoice", "out_refund", "in_refund"],
        ]);
      }

      if (params.state) domain.push(["state", "=", params.state]);
      if (params.payment_state)
        domain.push(["payment_state", "=", params.payment_state]);
      if (params.partner_name)
        domain.push(["partner_id.name", "ilike", params.partner_name]);
      if (params.date_from)
        domain.push(["invoice_date", ">=", params.date_from]);
      if (params.date_to)
        domain.push(["invoice_date", "<=", params.date_to]);

      const invoices = await client.searchRead(
        "account.move",
        domain,
        [
          "name",
          "move_type",
          "partner_id",
          "invoice_date",
          "invoice_date_due",
          "amount_untaxed",
          "amount_tax",
          "amount_total",
          "amount_residual",
          "state",
          "payment_state",
          "currency_id",
          "ref",
        ],
        params.limit ?? 20,
        0,
        "invoice_date desc"
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(invoices, null, 2),
          },
        ],
      };
    }
  );

  // --- get_invoice ---
  server.tool(
    "get_invoice",
    "Get full details of a specific invoice by ID, including all invoice lines.",
    {
      invoice_id: z.number().describe("The invoice ID (account.move id)"),
    },
    async ({ invoice_id }) => {
      const [invoice] = await client.read("account.move", [invoice_id], [
        "name",
        "move_type",
        "partner_id",
        "invoice_date",
        "invoice_date_due",
        "amount_untaxed",
        "amount_tax",
        "amount_total",
        "amount_residual",
        "state",
        "payment_state",
        "currency_id",
        "ref",
        "narration",
        "invoice_payment_term_id",
        "journal_id",
        "company_id",
        "invoice_line_ids",
      ]);

      if (!invoice) {
        return {
          content: [
            { type: "text" as const, text: `Invoice ${invoice_id} not found.` },
          ],
          isError: true,
        };
      }

      // Fetch invoice lines
      const lineIds = invoice.invoice_line_ids as number[];
      let lines: Record<string, unknown>[] = [];
      if (lineIds && lineIds.length > 0) {
        lines = await client.read("account.move.line", lineIds, [
          "name",
          "product_id",
          "quantity",
          "price_unit",
          "discount",
          "price_subtotal",
          "price_total",
          "tax_ids",
          "account_id",
        ]);
      }

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify({ ...invoice, lines }, null, 2),
          },
        ],
      };
    }
  );

  // --- create_invoice ---
  server.tool(
    "create_invoice",
    "Create a new draft invoice in Odoo. Returns the new invoice ID.",
    {
      move_type: z
        .enum(["out_invoice", "in_invoice", "out_refund", "in_refund"])
        .describe(
          "Invoice type: out_invoice=customer invoice, in_invoice=vendor bill"
        ),
      partner_id: z.number().describe("Partner/customer ID"),
      invoice_date: z
        .string()
        .optional()
        .describe("Invoice date (YYYY-MM-DD), defaults to today"),
      ref: z.string().optional().describe("External reference"),
      lines: z
        .array(
          z.object({
            product_id: z.number().optional().describe("Product ID"),
            name: z.string().describe("Line description"),
            quantity: z.number().describe("Quantity"),
            price_unit: z.number().describe("Unit price"),
            tax_ids: z
              .array(z.number())
              .optional()
              .describe("Tax IDs to apply"),
          })
        )
        .describe("Invoice lines"),
    },
    async (params) => {
      const invoiceLineCommands = params.lines.map((line) => {
        const vals: Record<string, unknown> = {
          name: line.name,
          quantity: line.quantity,
          price_unit: line.price_unit,
        };
        if (line.product_id) vals.product_id = line.product_id;
        if (line.tax_ids) vals.tax_ids = [[6, false, line.tax_ids]];
        return [0, false, vals];
      });

      const values: Record<string, unknown> = {
        move_type: params.move_type,
        partner_id: params.partner_id,
        invoice_line_ids: invoiceLineCommands,
      };
      if (params.invoice_date) values.invoice_date = params.invoice_date;
      if (params.ref) values.ref = params.ref;

      const invoiceId = await client.create("account.move", values);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                success: true,
                invoice_id: invoiceId,
                message: `Draft invoice created with ID ${invoiceId}. Use post_invoice to confirm it.`,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  // --- post_invoice ---
  server.tool(
    "post_invoice",
    "Confirm/post a draft invoice, changing its state from draft to posted.",
    {
      invoice_id: z.number().describe("The invoice ID to post"),
    },
    async ({ invoice_id }) => {
      await client.callMethod("account.move", "action_post", [invoice_id]);

      const [invoice] = await client.read("account.move", [invoice_id], [
        "name",
        "state",
        "amount_total",
      ]);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                success: true,
                invoice_number: invoice?.name,
                state: invoice?.state,
                amount_total: invoice?.amount_total,
                message: `Invoice ${invoice?.name} has been posted.`,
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
