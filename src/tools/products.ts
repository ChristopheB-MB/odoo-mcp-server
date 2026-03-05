import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { OdooClient } from "../odoo-client.js";

export function registerProductTools(
  server: McpServer,
  client: OdooClient
): void {
  // --- search_products ---
  server.tool(
    "search_products",
    "Search products in Odoo. Useful for finding product IDs when creating invoices.",
    {
      name: z.string().optional().describe("Product name (partial match)"),
      default_code: z
        .string()
        .optional()
        .describe("Internal reference/SKU (partial match)"),
      type: z
        .enum(["consu", "service", "product"])
        .optional()
        .describe(
          "Product type: consu=consumable, service=service, product=storable"
        ),
      limit: z.number().optional().describe("Max results (default 20)"),
    },
    async (params) => {
      const domain: unknown[][] = [];

      if (params.name) domain.push(["name", "ilike", params.name]);
      if (params.default_code)
        domain.push(["default_code", "ilike", params.default_code]);
      if (params.type) domain.push(["type", "=", params.type]);

      const products = await client.searchRead(
        "product.product",
        domain,
        [
          "name",
          "default_code",
          "type",
          "list_price",
          "standard_price",
          "uom_id",
          "categ_id",
          "taxes_id",
          "active",
        ],
        params.limit ?? 20,
        0,
        "name asc"
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(products, null, 2),
          },
        ],
      };
    }
  );
}
