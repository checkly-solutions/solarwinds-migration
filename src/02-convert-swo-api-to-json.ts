/**
 * Step 02: Normalize the raw SolarWinds Observability payload into the
 * shape downstream generators consume.
 *
 * Writes:
 *   exports/normalized-entities.json  every supported entity normalized
 *   exports/skipped-entities.json     entities with no Checkly mapping
 */

import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getExportsDir } from './shared/output-config.ts';
import type {
  NormalizedApiMonitor,
  NormalizedEntity,
  NormalizedExportFile,
  NormalizedSyntheticTransaction,
  NormalizedUri,
  NormalizedWebsite,
  SwoApiMonitor,
  SwoExportFile,
  SwoNotificationPolicy,
  SwoSyntheticTransaction,
  SwoUri,
  SwoWebsite,
} from './shared/types.ts';

const DEFAULT_LOCATIONS = ['us-east-1'];

function tagsOf(raw: { tags?: Array<{ name?: string; value?: string }> | null } | null | undefined): string[] {
  if (!raw?.tags) return [];
  const out: string[] = [];
  for (const t of raw.tags) {
    if (!t?.name) continue;
    out.push(t.value ? `${t.name}:${t.value}` : t.name);
  }
  return out;
}

function expectedStatus(value: number | string | null | undefined): number | undefined {
  if (typeof value === 'number' && value >= 100 && value < 600) return value;
  if (typeof value === 'string') {
    const n = Number(value);
    if (Number.isInteger(n) && n >= 100 && n < 600) return n;
  }
  return undefined;
}

function normalizeMethod(value: string | null | undefined): NormalizedUri['request']['method'] {
  const upper = (value ?? 'GET').toString().toUpperCase().trim();
  if (upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE' || upper === 'HEAD') {
    return upper;
  }
  return 'GET';
}

function buildPolicyIndex(
  policies: SwoNotificationPolicy[],
): Map<string, string[]> {
  const index = new Map<string, string[]>();
  for (const policy of policies) {
    for (const entityId of policy.subscribedEntityIds ?? []) {
      if (!index.has(entityId)) index.set(entityId, []);
      index.get(entityId)!.push(policy.id);
    }
  }
  return index;
}

function headersFromRaw(
  raw: Array<{ name: string; value: string }> | null | undefined,
): Array<{ key: string; value: string }> {
  return (raw ?? []).filter((h) => h?.name).map((h) => ({ key: h.name, value: h.value ?? '' }));
}

function normalizeUri(raw: SwoUri, policies: Map<string, string[]>): NormalizedUri {
  const warnings: string[] = [];
  const url = (raw.url ?? '').trim();
  if (!url) warnings.push('URI has no url set; generator will fail until this is fixed.');
  const auth = raw.authentication ?? null;
  const basicAuth =
    auth && (auth.kind ?? '').toLowerCase() === 'basic' && auth.userName
      ? { username: auth.userName, password: auth.password ?? '' }
      : undefined;
  const bearerToken =
    auth && (auth.kind ?? '').toLowerCase() === 'bearer'
      ? (auth as unknown as { bearerToken?: string }).bearerToken
      : undefined;
  return {
    id: raw.id,
    name: raw.name,
    type: 'Uri',
    rawType: 'Uri',
    intervalMinutes: raw.intervalInMinutes ?? 5,
    isActive: true,
    tags: tagsOf(raw),
    notificationPolicyIds: policies.get(raw.id) ?? [],
    loadTimeThresholdMs: raw.loadTimeThresholdMs ?? undefined,
    locations: [...DEFAULT_LOCATIONS],
    privateLocations: [],
    warnings,
    request: {
      url,
      method: normalizeMethod(raw.httpMethod),
      headers: headersFromRaw(raw.requestHeaders),
      body: raw.requestBody ?? undefined,
      basicAuth,
      bearerToken,
    },
    expectedStatusCode: expectedStatus(raw.expectedResponseCode),
    contentAssertion: raw.checkForString?.enabled && raw.checkForString.value
      ? raw.checkForString.value
      : undefined,
    raw,
  };
}

function normalizeWebsite(raw: SwoWebsite, policies: Map<string, string[]>): NormalizedWebsite {
  const warnings: string[] = [];
  const url = (raw.url ?? '').trim();
  if (!url) warnings.push('Website has no url set; generator will fail until this is fixed.');
  const check = raw.availabilityCheckSettings ?? null;
  const assertion = check?.checkForString?.enabled && check.checkForString.value
    ? check.checkForString.value
    : undefined;
  return {
    id: raw.id,
    name: raw.name,
    type: 'Website',
    rawType: 'Website',
    intervalMinutes: check?.testIntervalInMinutes ?? 5,
    isActive: true,
    tags: tagsOf(raw),
    notificationPolicyIds: policies.get(raw.id) ?? [],
    loadTimeThresholdMs: raw.loadTimeThresholdMs ?? undefined,
    locations: [...DEFAULT_LOCATIONS],
    privateLocations: [],
    warnings,
    url,
    contentAssertion: assertion,
    raw,
  };
}

function normalizeSynthetic(
  raw: SwoSyntheticTransaction,
  policies: Map<string, string[]>,
): NormalizedSyntheticTransaction {
  return {
    id: raw.id,
    name: raw.name,
    type: 'SyntheticTransaction',
    rawType: 'SyntheticTransaction',
    intervalMinutes: raw.intervalInMinutes ?? 15,
    isActive: true,
    tags: tagsOf(raw),
    notificationPolicyIds: policies.get(raw.id) ?? [],
    loadTimeThresholdMs: raw.loadTimeThresholdMs ?? undefined,
    locations: [...DEFAULT_LOCATIONS],
    privateLocations: [],
    warnings: [],
    startUrl: raw.startUrl ?? undefined,
    steps: raw.steps ?? [],
    raw,
  };
}

function normalizeApiMonitor(
  raw: SwoApiMonitor,
  policies: Map<string, string[]>,
): NormalizedApiMonitor {
  const warnings: string[] = [];
  const url = (raw.url ?? '').trim();
  if (!url) warnings.push('API Monitor has no url set; generator will fail until this is fixed.');
  const auth = raw.authentication ?? null;
  const authKind = (auth?.kind ?? '').toLowerCase();
  const basicAuth =
    authKind === 'basic' && auth?.userName
      ? { username: auth.userName, password: auth.password ?? '' }
      : undefined;
  const bearerToken = authKind === 'bearer' ? auth?.bearerToken ?? undefined : undefined;
  return {
    id: raw.id,
    name: raw.name,
    type: 'ApiMonitor',
    rawType: 'ApiMonitor',
    intervalMinutes: raw.intervalInMinutes ?? 5,
    isActive: true,
    tags: tagsOf(raw),
    notificationPolicyIds: policies.get(raw.id) ?? [],
    loadTimeThresholdMs: raw.loadTimeThresholdMs ?? undefined,
    locations: [...DEFAULT_LOCATIONS],
    privateLocations: [],
    warnings,
    request: {
      url,
      method: normalizeMethod(raw.httpMethod),
      headers: headersFromRaw(raw.requestHeaders),
      body: raw.requestBody ?? undefined,
      basicAuth,
      bearerToken,
    },
    expectedStatusCode: expectedStatus(raw.expectedResponseCode),
    contentAssertion: raw.checkForString?.enabled && raw.checkForString.value
      ? raw.checkForString.value
      : undefined,
    raw,
  };
}

async function main(): Promise<void> {
  const exportsDir = await getExportsDir();
  const inputPath = path.join(exportsDir, 'swo-export.json');
  const data: SwoExportFile = JSON.parse(await readFile(inputPath, 'utf-8'));
  const policies = buildPolicyIndex(data.notificationPolicies ?? []);

  const normalized: NormalizedEntity[] = [];
  const skipped: NormalizedExportFile['skipped'] = [];

  for (const w of data.websites ?? []) normalized.push(normalizeWebsite(w, policies));
  for (const u of data.uris ?? []) normalized.push(normalizeUri(u, policies));
  for (const t of data.syntheticTransactions ?? []) normalized.push(normalizeSynthetic(t, policies));
  for (const a of data.apiMonitors ?? []) normalized.push(normalizeApiMonitor(a, policies));

  const out: NormalizedExportFile = {
    convertedAt: new Date().toISOString(),
    count: normalized.length,
    entities: normalized,
    skipped,
  };

  await writeFile(path.join(exportsDir, 'normalized-entities.json'), JSON.stringify(out, null, 2) + '\n');
  await writeFile(path.join(exportsDir, 'skipped-entities.json'), JSON.stringify(skipped, null, 2) + '\n');

  console.log('='.repeat(60));
  console.log('SolarWinds Observability → Checkly Normalization');
  console.log('='.repeat(60));
  const byType: Record<string, number> = {};
  for (const n of normalized) byType[n.type] = (byType[n.type] ?? 0) + 1;
  console.log(`  normalized: ${normalized.length}`);
  for (const [type, count] of Object.entries(byType)) console.log(`    ${type}: ${count}`);
  console.log(`  skipped:    ${skipped.length}`);
}

const __filename = fileURLToPath(import.meta.url);
if (typeof process.argv[1] === 'string' && path.resolve(__filename) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('Normalization failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
