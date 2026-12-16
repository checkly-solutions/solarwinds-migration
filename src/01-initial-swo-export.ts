/**
 * Step 01: Export SolarWinds Observability DEM entities and notification
 * config into JSON files under <output>/exports/.
 *
 * Writes:
 *   exports/swo-export.json            (websites + uris + synthetic transactions + api monitors)
 *   exports/notification-services.json
 *   exports/notification-policies.json
 *   exports/export-summary.json
 *
 * Reads credentials from .env (SWO_API_TOKEN, SWO_API_HOST).
 */

import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SwoClient, SwoAPIError } from './shared/swo-client.ts';
import { getExportsDir } from './shared/output-config.ts';
import { auditChecklyTypes, logAuditResult } from './shared/checkly-types-check.ts';
import type {
  SwoApiMonitor,
  SwoExportFile,
  SwoNotificationPolicy,
  SwoNotificationService,
  SwoSyntheticTransaction,
  SwoUri,
  SwoWebsite,
} from './shared/types.ts';

async function main(): Promise<void> {
  const token = process.env.SWO_API_TOKEN?.trim();
  if (!token) {
    console.error('Missing SWO_API_TOKEN. Copy .env.example to .env and fill it in.');
    process.exit(1);
  }
  const host = process.env.SWO_API_HOST?.trim() || 'api.na-01.cloud.solarwinds.com';
  const client = new SwoClient({ token, host });
  const exportsDir = await getExportsDir();

  console.log('='.repeat(60));
  console.log('SolarWinds Observability Export');
  console.log('='.repeat(60));
  console.log(`Host:   https://${host}/v1`);
  console.log(`Output: ${exportsDir}`);

  const audit = await auditChecklyTypes();
  logAuditResult(audit);

  async function safeList<T>(label: string, fn: () => Promise<unknown[]>): Promise<T[]> {
    console.log(`\nFetching ${label}...`);
    try {
      const data = (await fn()) as T[];
      console.log(`  wrote ${data.length} ${label}`);
      return data;
    } catch (err) {
      if (err instanceof SwoAPIError) {
        console.error(`  ${label} fetch failed (${err.statusCode}): ${err.message}`);
      } else {
        console.error(`  ${label} fetch failed: ${err instanceof Error ? err.message : err}`);
      }
      return [];
    }
  }

  const websites = await safeList<SwoWebsite>('Websites', () => client.listWebsites());
  const uris = await safeList<SwoUri>('URIs', () => client.listUris());
  const syntheticTransactions = await safeList<SwoSyntheticTransaction>(
    'Synthetic Transactions',
    () => client.listSyntheticTransactions(),
  );
  const apiMonitors = await safeList<SwoApiMonitor>('API Monitors', () => client.listApiMonitors());
  const notificationServices = await safeList<SwoNotificationService>(
    'Notification Services',
    () => client.listNotificationServices(),
  );
  const notificationPolicies = await safeList<SwoNotificationPolicy>(
    'Notification Policies',
    () => client.listNotificationPolicies(),
  );

  const exportFile: SwoExportFile = {
    exportedAt: new Date().toISOString(),
    host,
    counts: {
      websites: websites.length,
      uris: uris.length,
      syntheticTransactions: syntheticTransactions.length,
      apiMonitors: apiMonitors.length,
      notificationServices: notificationServices.length,
      notificationPolicies: notificationPolicies.length,
    },
    websites,
    uris,
    syntheticTransactions,
    apiMonitors,
    notificationServices,
    notificationPolicies,
  };

  await writeFile(path.join(exportsDir, 'swo-export.json'), JSON.stringify(exportFile, null, 2) + '\n');
  await writeFile(
    path.join(exportsDir, 'notification-services.json'),
    JSON.stringify(notificationServices, null, 2) + '\n',
  );
  await writeFile(
    path.join(exportsDir, 'notification-policies.json'),
    JSON.stringify(notificationPolicies, null, 2) + '\n',
  );
  await writeFile(
    path.join(exportsDir, 'export-summary.json'),
    JSON.stringify({ exportedAt: exportFile.exportedAt, host, counts: exportFile.counts }, null, 2) + '\n',
  );

  console.log('\nExport complete.');
  console.log(`Next: npm run convert:api`);
}

const __filename = fileURLToPath(import.meta.url);
if (typeof process.argv[1] === 'string' && path.resolve(__filename) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('Export failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
