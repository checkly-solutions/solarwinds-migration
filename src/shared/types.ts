/**
 * SolarWinds Observability SaaS API shapes, pared down to what the
 * migrator actually reads. Field names come straight from the SWO public
 * REST API; unlisted fields are intentionally left as `unknown`.
 */

/** DEM entity types the migrator has generators for. */
export type SupportedEntityType =
  | 'Website'
  | 'Uri'
  | 'SyntheticTransaction'
  | 'ApiMonitor';

/* ---------- raw SWO shapes (minimal subset) ---------- */

export interface SwoWebsite {
  id: string;
  name: string;
  url?: string | null;
  availabilityCheckSettings?: {
    checkForString?: { enabled?: boolean; value?: string | null };
    /** Interval in minutes, per SWO docs. */
    testIntervalInMinutes?: number | null;
    testFromLocationOptions?: { testFromSpecificLocationIds?: string[] };
  } | null;
  snmpTraps?: unknown;
  tags?: Array<{ name?: string; value?: string }>;
  /** Thresholds in ms (often expressed as "performance budget"). */
  loadTimeThresholdMs?: number | null;
  [extraKey: string]: unknown;
}

export interface SwoUri {
  id: string;
  name: string;
  url?: string | null;
  httpMethod?: string | null;
  requestHeaders?: Array<{ name: string; value: string }> | null;
  requestBody?: string | null;
  authentication?: { kind?: string; userName?: string | null; password?: string | null } | null;
  intervalInMinutes?: number | null;
  expectedResponseCode?: number | string | null;
  loadTimeThresholdMs?: number | null;
  checkForString?: { enabled?: boolean; value?: string | null } | null;
  tags?: Array<{ name?: string; value?: string }>;
  [extraKey: string]: unknown;
}

export interface SwoSyntheticTransactionStep {
  id?: string;
  name?: string;
  type?: string;
  /** SWO command verb: e.g. click, type, navigate, validate. */
  command?: string;
  target?: string | null;
  value?: string | null;
  url?: string | null;
  [extraKey: string]: unknown;
}

export interface SwoSyntheticTransaction {
  id: string;
  name: string;
  intervalInMinutes?: number | null;
  steps?: SwoSyntheticTransactionStep[] | null;
  startUrl?: string | null;
  loadTimeThresholdMs?: number | null;
  tags?: Array<{ name?: string; value?: string }>;
  [extraKey: string]: unknown;
}

export interface SwoApiMonitor {
  id: string;
  name: string;
  url?: string | null;
  httpMethod?: string | null;
  intervalInMinutes?: number | null;
  requestHeaders?: Array<{ name: string; value: string }> | null;
  requestBody?: string | null;
  expectedResponseCode?: number | string | null;
  loadTimeThresholdMs?: number | null;
  checkForString?: { enabled?: boolean; value?: string | null } | null;
  authentication?: { kind?: string; userName?: string | null; password?: string | null; bearerToken?: string | null } | null;
  tags?: Array<{ name?: string; value?: string }>;
  [extraKey: string]: unknown;
}

/* ---------- raw notification shapes ---------- */

export interface SwoNotificationService {
  id: string;
  name?: string;
  /** e.g. "Email", "Slack", "PagerDuty", "OpsGenie", "MicrosoftTeams", "Webhook". */
  type?: string;
  configuration?: {
    emailAddress?: string;
    url?: string;
    integrationKey?: string;
    serviceKey?: string;
    apiKey?: string;
    region?: string;
    channel?: string;
    [extraKey: string]: unknown;
  };
  [extraKey: string]: unknown;
}

export interface SwoNotificationPolicy {
  id: string;
  name?: string;
  notificationServiceIds?: string[];
  /** Entity ids that are subscribed to this policy. */
  subscribedEntityIds?: string[];
  [extraKey: string]: unknown;
}

/* ---------- normalized shapes written by step 02 ---------- */

export interface NormalizedBase {
  id: string;
  name: string;
  type: SupportedEntityType;
  rawType: string;
  intervalMinutes: number;
  /** true when the SWO entity is the active production configuration. SWO
   *  has no single global "paused" field, so we default to true. */
  isActive: boolean;
  tags: string[];
  /** SWO notification-policy ids that cover this entity, resolved in step 02. */
  notificationPolicyIds: string[];
  /** Thresholds in ms. */
  loadTimeThresholdMs?: number;
  /** Public Checkly locations (SWO doesn't yet expose per-entity probe choice
   *  via the public API on every tier — for now every check lands on a
   *  single default location and the operator can widen afterwards). */
  locations: string[];
  privateLocations: string[];
  warnings: string[];
}

export interface NormalizedUri extends NormalizedBase {
  type: 'Uri';
  request: {
    url: string;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
    headers: Array<{ key: string; value: string }>;
    body?: string;
    basicAuth?: { username: string; password: string };
    bearerToken?: string;
  };
  expectedStatusCode?: number;
  contentAssertion?: string;
  /** Carry the original raw object for generators that need fields the
   *  normalizer hasn't surfaced yet. */
  raw: SwoUri;
}

export interface NormalizedWebsite extends NormalizedBase {
  type: 'Website';
  url: string;
  contentAssertion?: string;
  raw: SwoWebsite;
}

export interface NormalizedSyntheticTransaction extends NormalizedBase {
  type: 'SyntheticTransaction';
  startUrl?: string;
  steps: SwoSyntheticTransactionStep[];
  raw: SwoSyntheticTransaction;
}

export interface NormalizedApiMonitor extends NormalizedBase {
  type: 'ApiMonitor';
  request: {
    url: string;
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD';
    headers: Array<{ key: string; value: string }>;
    body?: string;
    basicAuth?: { username: string; password: string };
    bearerToken?: string;
  };
  expectedStatusCode?: number;
  contentAssertion?: string;
  raw: SwoApiMonitor;
}

export type NormalizedEntity =
  | NormalizedUri
  | NormalizedWebsite
  | NormalizedSyntheticTransaction
  | NormalizedApiMonitor;

/* ---------- file shapes ---------- */

export interface SwoExportFile {
  exportedAt: string;
  host: string;
  counts: Record<string, number>;
  websites: SwoWebsite[];
  uris: SwoUri[];
  syntheticTransactions: SwoSyntheticTransaction[];
  apiMonitors: SwoApiMonitor[];
  notificationServices: SwoNotificationService[];
  notificationPolicies: SwoNotificationPolicy[];
}

export interface NormalizedExportFile {
  convertedAt: string;
  count: number;
  entities: NormalizedEntity[];
  skipped: Array<{ id: string; name: string; type: string; reason: string }>;
}

/* ---------- alerting shapes ---------- */

export interface AlertChannelSpec {
  varName: string;
  logicalId: string;
  kind: 'email' | 'sms' | 'slack' | 'pagerduty' | 'opsgenie' | 'msteams' | 'incidentio' | 'webhook';
  address?: string;
  phoneNumber?: string;
  url?: string;
  /** PagerDuty integration/service key. */
  serviceKey?: string;
  /** Opsgenie or Incident.io API key. */
  apiKey?: string;
  /** Opsgenie region: 'US' or 'EU'. Defaults to 'US' when unknown. */
  region?: 'US' | 'EU';
  /** Opsgenie priority: P1..P5. Defaults to 'P3' when unknown. */
  priority?: 'P1' | 'P2' | 'P3' | 'P4' | 'P5';
  sourceId: string;
  sourceName?: string;
  entityIds: string[];
  placeholder: boolean;
  warnings: string[];
}

export interface AlertPlan {
  generatedAt: string;
  channels: AlertChannelSpec[];
  entitySubscriptions: Array<{ id: string; name: string; channelVars: string[] }>;
  warnings: string[];
}
