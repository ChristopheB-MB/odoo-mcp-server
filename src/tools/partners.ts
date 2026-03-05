import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { OdooClient } from "../odoo-client.js";

export function registerPartnerTools(
  server: McpServer,
  client: OdooClient
): void {
  // --- search_partners ---
  server.tool(
    "search_partners",
    "Search partners (customers/vendors) in Odoo by name, email, VAT number, or type.",
    {
      name: z.string().optional().describe("Partner name (partial match)"),
      email: z.string().optional().describe("Email (partial match)"),
      vat: z.string().optional().describe("VAT/tax number (partial match)"),
      is_customer: z
        .boolean()
        .optional()
        .describe("Filter only customers"),
      is_supplier: z
        .boolean()
        .optional()
        .describe("Filter only suppliers/vendors"),
      is_company: z
        .boolean()
        .optional()
        .describe("true=companies only, false=individuals only"),
      limit: z.number().optional().describe("Max results (default 20)"),
    },
    async (params) => {
      const domain: unknown[][] = [];

      if (params.name) domain.push(["name", "ilike", params.name]);
      if (params.email) domain.push(["email", "ilike", params.email]);
      if (params.vat) domain.push(["vat", "ilike", params.vat]);
      if (params.is_customer) domain.push(["customer_rank", ">", 0]);
      if (params.is_supplier) domain.push(["supplier_rank", ">", 0]);
      if (params.is_company !== undefined)
        domain.push(["is_company", "=", params.is_company]);

      const partners = await client.searchRead(
        "res.partner",
        domain,
        [
          "name",
          "email",
          "phone",
          "mobile",
          "vat",
          "street",
          "city",
          "zip",
          "country_id",
          "is_company",
          "customer_rank",
          "supplier_rank",
          "parent_id",
        ],
        params.limit ?? 20,
        0,
        "name asc"
      );

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(partners, null, 2),
          },
        ],
      };
    }
  );

  // --- create_partner ---
  server.tool(
    "create_partner",
    "Create a new partner (customer or vendor) in Odoo.",
    {
      name: z.string().describe("Partner/company name"),
      is_company: z
        .boolean()
        .optional()
        .describe("true=company, false=individual (default true)"),
      email: z.string().optional().describe("Email address"),
      phone: z.string().optional().describe("Phone number"),
      mobile: z.string().optional().describe("Mobile number"),
      vat: z.string().optional().describe("VAT/tax number"),
      street: z.string().optional().describe("Street address"),
      city: z.string().optional().describe("City"),
      zip: z.string().optional().describe("ZIP/postal code"),
      country_id: z.number().optional().describe("Country ID"),
      is_customer: z
        .boolean()
        .optional()
        .describe("Mark as customer (default true)"),
      is_supplier: z
        .boolean()
        .optional()
        .describe("Mark as supplier/vendor"),
    },
    async (params) => {
      const values: Record<string, unknown> = {
        name: params.name,
        is_company: params.is_company ?? true,
        customer_rank: params.is_customer !== false ? 1 : 0,
      };

      if (params.email) values.email = params.email;
      if (params.phone) values.phone = params.phone;
      if (params.mobile) values.mobile = params.mobile;
      if (params.vat) values.vat = params.vat;
      if (params.street) values.street = params.street;
      if (params.city) values.city = params.city;
      if (params.zip) values.zip = params.zip;
      if (params.country_id) values.country_id = params.country_id;
      if (params.is_supplier) values.supplier_rank = 1;

      const partnerId = await client.create("res.partner", values);

      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                success: true,
                partner_id: partnerId,
                message: `Partner "${params.name}" created with ID ${partnerId}.`,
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
