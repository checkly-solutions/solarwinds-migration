/**
 * Thin fetch-based client for the SolarWinds Observability SaaS public REST API.
 *
 * Endpoint: https://<host>/v1   (host is regional, e.g. api.na-01.cloud.solarwinds.com)
 * Auth:     Authorization: Bearer <token>
 *
 * SWO publishes the endpoint set in a per-region Swagger page at
 * `https://<host>/v1/#/`. The migrator only touches Digital Experience
 * Monitoring (Websites, URIs, Synthetic Transactions) and the notifications
 * surface it needs to migrate alerting.
 */

const DEFAULT_HOST = 'api.na-01.cloud.solarwinds.com';
const MIN_INTERVAL_MS = 200;

export class SwoAPIError extends Error {
  constructor(
    public statusCode: number,
    public endpoint: string,
    message: string,
  ) {
    super(`SolarWinds Observability API ${statusCode} on ${endpoint}: ${message}`);
  }
}

export interface SwoClientOptions {
  token: string;
  host?: string;
}

export class SwoClient {
  private readonly base: string;
  private readonly authHeader: string;
  private lastCallAt = 0;

  constructor(opts: SwoClientOptions) {
    if (!opts.token) {
      throw new Error('SwoClient requires an API token (set SWO_API_TOKEN).');
    }
    const host = (opts.host ?? DEFAULT_HOST).replace(/^https?:\/\//, '').replace(/\/+$/, '');
    this.base = `https://${host}/v1`;
    this.authHeader = `Bearer ${opts.token}`;
  }

  async get<T = unknown>(endpoint: string, query?: Record<string, string | number | boolean>): Promise<T> {
    const url = new URL(this.base + endpoint);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        url.searchParams.set(k, String(v));
      }
    }
    await this.throttle();
    const resp = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: this.authHeader,
        Accept: 'application/json',
        'User-Agent': 'swo-to-checkly-migrator/0.1',
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!resp.ok) {
      const bodyText = await resp.text().catch(() => '');
      throw new SwoAPIError(resp.status, endpoint, bodyText.slice(0, 500));
    }
    return (await resp.json()) as T;
  }

  /**
   * Paginated GET. SWO list endpoints return `{ results: [...], nextPage?: string }`
   * where `nextPage` is either a cursor string or a fully-qualified URL.
   */
  async listAll<T = unknown>(endpoint: string): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 200; page++) {
      const raw = (await this.get<unknown>(endpoint, cursor ? { pageToken: cursor } : undefined)) as
        | { results?: T[]; data?: T[]; nextPage?: string | null }
        | T[];
      if (Array.isArray(raw)) {
        out.push(...raw);
        return out;
      }
      const results = raw.results ?? raw.data ?? [];
      out.push(...results);
      const next = raw.nextPage;
      if (!next) return out;
      // next may be a bare cursor or a full URL
      if (/^https?:\/\//i.test(next)) {
        const parsed = new URL(next);
        cursor = parsed.searchParams.get('pageToken') ?? undefined;
        if (!cursor) return out;
      } else {
        cursor = next;
      }
    }
    return out;
  }

  // Digital experience endpoints — see the per-region Swagger for the exact shape.
  async listWebsites(): Promise<unknown[]> {
    return this.listAll('/dem/websites');
  }

  async listUris(): Promise<unknown[]> {
    return this.listAll('/dem/uris');
  }

  async listSyntheticTransactions(): Promise<unknown[]> {
    return this.listAll('/dem/synthetic-transactions');
  }

  async listApiMonitors(): Promise<unknown[]> {
    // SWO exposes API Monitors (API pollers) under the infrastructure surface.
    // Tenants without API Monitor access will see a 404 here; return [] so the
    // pipeline keeps going.
    try {
      return await this.listAll('/api-monitors');
    } catch (err) {
      if (err instanceof SwoAPIError && (err.statusCode === 404 || err.statusCode === 403)) {
        return [];
      }
      throw err;
    }
  }

  async listNotificationServices(): Promise<unknown[]> {
    try {
      return await this.listAll('/notification-services');
    } catch (err) {
      if (err instanceof SwoAPIError && (err.statusCode === 404 || err.statusCode === 403)) {
        return [];
      }
      throw err;
    }
  }

  async listNotificationPolicies(): Promise<unknown[]> {
    try {
      return await this.listAll('/notification-policies');
    } catch (err) {
      if (err instanceof SwoAPIError && (err.statusCode === 404 || err.statusCode === 403)) {
        return [];
      }
      throw err;
    }
  }

  private async throttle(): Promise<void> {
    const now = Date.now();
    const sinceLast = now - this.lastCallAt;
    if (sinceLast < MIN_INTERVAL_MS) {
      await new Promise((resolve) => setTimeout(resolve, MIN_INTERVAL_MS - sinceLast));
    }
    this.lastCallAt = Date.now();
  }
}
