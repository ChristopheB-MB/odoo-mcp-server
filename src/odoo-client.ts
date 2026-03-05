import xmlrpc from "xmlrpc";

type XmlRpcClient = xmlrpc.Client;

function methodCall(
  client: XmlRpcClient,
  method: string,
  params: unknown[]
): Promise<unknown> {
  return new Promise((resolve, reject) => {
    client.methodCall(method, params as any[], (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
}

export interface OdooConfig {
  url: string;
  db: string;
  username: string;
  apiKey: string;
}

export class OdooClient {
  private config: OdooConfig;
  private uid: number | null = null;
  private commonClient: XmlRpcClient;
  private objectClient: XmlRpcClient;

  constructor(config: OdooConfig) {
    this.config = config;

    const createClient = config.url.startsWith("https")
      ? xmlrpc.createSecureClient
      : xmlrpc.createClient;

    this.commonClient = createClient(`${config.url}/xmlrpc/2/common`);
    this.objectClient = createClient(`${config.url}/xmlrpc/2/object`);
  }

  async authenticate(): Promise<number> {
    const uid = (await methodCall(this.commonClient, "authenticate", [
      this.config.db,
      this.config.username,
      this.config.apiKey,
      {},
    ])) as number | false;

    if (!uid) {
      throw new Error(
        "Odoo authentication failed. Check URL, database, username, and API key."
      );
    }

    this.uid = uid;
    return uid;
  }

  async version(): Promise<Record<string, unknown>> {
    return (await methodCall(
      this.commonClient,
      "version",
      []
    )) as Record<string, unknown>;
  }

  private ensureAuthenticated(): void {
    if (!this.uid) {
      throw new Error("Not authenticated. Call authenticate() first.");
    }
  }

  async executeKw(
    model: string,
    method: string,
    args: unknown[] = [],
    kwargs: Record<string, unknown> = {}
  ): Promise<unknown> {
    this.ensureAuthenticated();
    return methodCall(this.objectClient, "execute_kw", [
      this.config.db,
      this.uid!,
      this.config.apiKey,
      model,
      method,
      args,
      kwargs,
    ]);
  }

  async searchRead(
    model: string,
    domain: unknown[][] = [],
    fields: string[] = [],
    limit = 80,
    offset = 0,
    order?: string
  ): Promise<Record<string, unknown>[]> {
    const kwargs: Record<string, unknown> = { fields, limit, offset };
    if (order) kwargs.order = order;
    return (await this.executeKw(
      model,
      "search_read",
      [domain],
      kwargs
    )) as Record<string, unknown>[];
  }

  async read(
    model: string,
    ids: number[],
    fields: string[] = []
  ): Promise<Record<string, unknown>[]> {
    return (await this.executeKw(model, "read", [ids], {
      fields,
    })) as Record<string, unknown>[];
  }

  async searchCount(
    model: string,
    domain: unknown[][] = []
  ): Promise<number> {
    return (await this.executeKw(
      model,
      "search_count",
      [domain]
    )) as number;
  }

  async create(
    model: string,
    values: Record<string, unknown>
  ): Promise<number> {
    return (await this.executeKw(model, "create", [values])) as number;
  }

  async write(
    model: string,
    ids: number[],
    values: Record<string, unknown>
  ): Promise<boolean> {
    return (await this.executeKw(model, "write", [
      ids,
      values,
    ])) as boolean;
  }

  async callMethod(
    model: string,
    method: string,
    ids: number[],
    kwargs: Record<string, unknown> = {}
  ): Promise<unknown> {
    return this.executeKw(model, method, [ids], kwargs);
  }

  getConfig(): OdooConfig {
    return { ...this.config };
  }

  getUid(): number | null {
    return this.uid;
  }
}
