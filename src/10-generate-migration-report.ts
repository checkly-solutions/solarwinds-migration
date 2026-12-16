/**
 * Step 10 — write the migration report and CSV mapping.
 */

import 'dotenv/config';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getExportsDir, getOutputRoot } from './shared/output-config.ts';
import { sanitizeFilename, uniqueLogicalId } from './shared/utils.ts';
import { shouldBeUrlMonitor } from './shared/http-routing.ts';
import type {
  NormalizedApiMonitor,
  NormalizedEntity,
  NormalizedExportFile,
  NormalizedUri,
} from './shared/types.ts';

type ChecklyTypeKey = 'UrlMonitor' | 'ApiCheck' | 'BrowserCheck';

const TYPES = [
  { key: 'UrlMonitor' as const, label: 'URL Monitors', dir: 'url' },
  { key: 'ApiCheck' as const, label: 'API Checks', dir: 'api' },
  { key: 'BrowserCheck' as const, label: 'Browser Checks (from Synthetic Transactions)', dir: 'browser' },
];

interface MappingRow {
  swo_id: string;
  swo_name: string;
  swo_type: string;
  checkly_logical_id: string;
  checkly_uuid: string;
  checkly_check_type: string;
  checkly_locations: string;
  filename: string;
  status: 'migrated' | 'scaffold' | 'skipped';
  reason: string;
}

function md(text: string | undefined): string {
  return (text ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
}

function csvEscape(value: string | undefined): string {
  if (value == null) return '';
  const s = String(value);
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function checklyTypeFor(entity: NormalizedEntity): ChecklyTypeKey {
  switch (entity.type) {
    case 'Uri':
    case 'ApiMonitor':
      return shouldBeUrlMonitor(entity as NormalizedUri | NormalizedApiMonitor) ? 'UrlMonitor' : 'ApiCheck';
    case 'Website':
      return entity.contentAssertion ? 'ApiCheck' : 'UrlMonitor';
    case 'SyntheticTransaction':
      return 'BrowserCheck';
  }
}

function buildMappingRow(entity: NormalizedEntity): MappingRow {
  const checklyType = checklyTypeFor(entity);
  const lt: 'public' | 'private' = entity.privateLocations.length > 0 ? 'private' : 'public';
  const slug = sanitizeFilename(entity.name, entity.id);
  const dir = TYPES.find((t) => t.key === checklyType)!.dir;
  const isScaffold = entity.type === 'SyntheticTransaction';
  const prefix = checklyType === 'UrlMonitor' ? 'url' : checklyType === 'ApiCheck' ? 'api' : 'tx';
  return {
    swo_id: entity.id,
    swo_name: entity.name,
    swo_type: entity.rawType,
    checkly_logical_id: uniqueLogicalId(prefix, entity.name, entity.id),
    checkly_uuid: 'FILL_AFTER_DEPLOY',
    checkly_check_type: checklyType,
    checkly_locations: (lt === 'private' ? entity.privateLocations : entity.locations).join('|'),
    filename: `__checks__/${dir}/${lt}/${slug}.check.ts`,
    status: isScaffold ? 'scaffold' : 'migrated',
    reason: isScaffold ? 'Synthetic Transaction scaffold — review Playwright spec before activating.' : '',
  };
}

async function main(): Promise<void> {
  const outputRoot = await getOutputRoot();
  const exportsDir = await getExportsDir();
  const inPath = path.join(exportsDir, 'normalized-entities.json');
  if (!existsSync(inPath)) {
    console.error(`Missing ${inPath} — run "npm run convert:api" first.`);
    process.exit(1);
  }
  const data = JSON.parse(await readFile(inPath, 'utf-8')) as NormalizedExportFile;

  const byType: Record<ChecklyTypeKey, { public: number; private: number }> = {
    UrlMonitor: { public: 0, private: 0 },
    ApiCheck: { public: 0, private: 0 },
    BrowserCheck: { public: 0, private: 0 },
  };
  const rows = data.entities.map((e) => {
    const row = buildMappingRow(e);
    const lt: 'public' | 'private' = e.privateLocations.length > 0 ? 'private' : 'public';
    byType[row.checkly_check_type as ChecklyTypeKey][lt]++;
    return row;
  });
  for (const skip of data.skipped) {
    rows.push({
      swo_id: skip.id,
      swo_name: skip.name,
      swo_type: skip.type,
      checkly_logical_id: '',
      checkly_uuid: '',
      checkly_check_type: 'Unsupported',
      checkly_locations: '',
      filename: '',
      status: 'skipped',
      reason: skip.reason,
    });
  }

  const header = [
    'swo_id', 'swo_name', 'swo_type',
    'checkly_logical_id', 'checkly_uuid', 'checkly_check_type',
    'checkly_locations', 'filename', 'status', 'reason',
  ];
  const csv = [header.join(','), ...rows.map((r) => header.map((c) => csvEscape(r[c as keyof MappingRow] as string)).join(','))].join('\n') + '\n';
  await writeFile(path.join(outputRoot, 'migration-mapping.csv'), csv, 'utf-8');

  const lines: string[] = [];
  const p = (s = '') => lines.push(s);
  p('# SolarWinds Observability → Checkly Migration Report');
  p('');
  p(`- **Generated:** ${new Date().toISOString()}`);
  p(`- **Account:** \`${path.basename(outputRoot)}\``);
  p(`- **Source:** SolarWinds Observability SaaS public REST API`);
  p('');
  p('## Totals');
  p('');
  p(`- Entities normalized: **${data.entities.length}**`);
  p(`- Entities skipped:    **${data.skipped.length}**`);
  p('');
  p('## What Migrated, By Checkly Type');
  p('');
  p('| Checkly type | Public | Private | Total | Output path |');
  p('|---|---:|---:|---:|---|');
  for (const t of TYPES) {
    const v = byType[t.key];
    const total = v.public + v.private;
    if (total === 0) continue;
    p(`| ${t.label} | ${v.public} | ${v.private} | ${total} | \`__checks__/${t.dir}/{public,private}/\` |`);
  }
  p('');
  if (data.skipped.length > 0) {
    p('## Not Migrated');
    p('');
    p('| SWO ID | Name | Type | Reason |');
    p('|---|---|---|---|');
    for (const s of data.skipped) p(`| \`${s.id}\` | ${md(s.name)} | ${md(s.type)} | ${md(s.reason)} |`);
    p('');
  }
  const scaffolds = rows.filter((r) => r.status === 'scaffold');
  if (scaffolds.length > 0) {
    p('## Synthetic Transaction Scaffolds (Manual Review)');
    p('');
    p('Each scaffold BrowserCheck starts with `activated: false` and a `manual-review` tag. Review the spec file, tighten selectors, then flip `activated: true`.');
    p('');
    p('| SWO ID | Name |');
    p('|---|---|');
    for (const s of scaffolds) p(`| \`${s.swo_id}\` | ${md(s.swo_name)} |`);
    p('');
  }
  p('## Next Steps');
  p('');
  p('1. Review `migration-mapping.csv` for the per-entity mapping.');
  p('2. Fill in any placeholder webhooks in `default_resources/alertChannels.ts`.');
  p('3. Walk the Synthetic Transaction scaffolds and activate them.');
  p('4. `cd checkly-migrated/<account>/ && npx checkly test` then `npx checkly deploy`.');

  await writeFile(path.join(outputRoot, 'migration-report.md'), lines.join('\n') + '\n', 'utf-8');
  await writeFile(
    path.join(outputRoot, 'migration-report.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), totals: { byType, skipped: data.skipped.length }, rows }, null, 2) + '\n',
    'utf-8',
  );

  console.log('='.repeat(60));
  console.log('Migration Report');
  console.log('='.repeat(60));
  console.log(`  migration-report.md    ${data.entities.length} migrated, ${data.skipped.length} skipped`);
  console.log(`  migration-report.json  full structured report`);
  console.log(`  migration-mapping.csv  ${rows.length} rows`);
}

const __filename = fileURLToPath(import.meta.url);
if (typeof process.argv[1] === 'string' && path.resolve(__filename) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('Migration report failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
