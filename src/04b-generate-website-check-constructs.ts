/**
 * Step 04b: Emit Checkly UrlMonitor constructs for SolarWinds Observability
 * Website entities.
 *
 * Reads:
 *   exports/normalized-entities.json  (filters type === 'Website')
 *
 * Writes:
 *   __checks__/url/{public,private}/<slug>.check.ts
 *
 * Websites that carry a `checkForString` content assertion fall through to
 * an ApiCheck so the assertion can actually run (UrlMonitor only has status
 * + SSL). Everything else lands on UrlMonitor.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOutputRoot, getExportsDir } from './shared/output-config.ts';
import {
  convertFrequency,
  deriveResponseTimes,
  escapeString,
  sanitizeFilename,
  tsStringArray,
  uniqueLogicalId,
} from './shared/utils.ts';
import type { NormalizedExportFile, NormalizedWebsite } from './shared/types.ts';

interface GenerateOptions {
  withAlertChannels?: boolean;
}

function tags(entity: NormalizedWebsite): string[] {
  return [
    `migration_check_id:${entity.id}`,
    'source:solarwinds-observability',
    'swo:website',
    ...(entity.tags ?? []),
  ];
}

function privateLine(entity: NormalizedWebsite): string {
  return entity.privateLocations.length > 0
    ? `\n  privateLocations: ${tsStringArray(entity.privateLocations)},`
    : '';
}

export function generateWebsiteUrlMonitorCode(
  entity: NormalizedWebsite,
  opts: GenerateOptions = {},
): string {
  if (!entity.url) throw new Error(`Website ${entity.id} has no url`);
  const logicalId = uniqueLogicalId('url', entity.name, entity.id);
  const { max, degraded } = deriveResponseTimes({ hardMs: entity.loadTimeThresholdMs ?? null });
  const alertChannelsImport = opts.withAlertChannels
    ? '\nimport { alertChannels } from "../../../default_resources/alertChannels";\n'
    : '';
  const alertChannelsProp = opts.withAlertChannels ? '  alertChannels,\n' : '';
  return `/**
 * Migrated from SolarWinds Observability Website: ${entity.id}
 */
import {
  UrlMonitor,
  UrlAssertionBuilder,
  Frequency,
} from "checkly/constructs";${alertChannelsImport}

new UrlMonitor("${logicalId}", {
  name: "${escapeString(entity.name)}",
  tags: ${tsStringArray(tags(entity))},
  request: {
    url: "${escapeString(entity.url)}",
    followRedirects: true,
    assertions: [
      UrlAssertionBuilder.statusCode().lessThan(400),
    ],
  },
  frequency: Frequency.${convertFrequency(entity.intervalMinutes)},
  locations: ${tsStringArray(entity.locations)},${privateLine(entity)}
  degradedResponseTime: ${degraded},
  maxResponseTime: ${max},
  activated: ${entity.isActive},
  muted: false,
${alertChannelsProp}});
`;
}

export function generateWebsiteApiCheckCode(
  entity: NormalizedWebsite,
  opts: GenerateOptions = {},
): string {
  if (!entity.url) throw new Error(`Website ${entity.id} has no url`);
  const logicalId = uniqueLogicalId('api', entity.name, entity.id);
  const { max, degraded } = deriveResponseTimes({ hardMs: entity.loadTimeThresholdMs ?? null });
  const alertChannelsImport = opts.withAlertChannels
    ? '\nimport { alertChannels } from "../../../default_resources/alertChannels";\n'
    : '';
  const alertChannelsProp = opts.withAlertChannels ? '  alertChannels,\n' : '';
  const assertionLine = entity.contentAssertion
    ? `      AssertionBuilder.textBody().contains("${escapeString(entity.contentAssertion)}"),`
    : '';
  return `/**
 * Migrated from SolarWinds Observability Website: ${entity.id}
 * Routed to ApiCheck because the source monitor had a 'checkForString' content assertion
 * that UrlMonitor cannot run.
 */
import {
  ApiCheck,
  AssertionBuilder,
  Frequency,
} from "checkly/constructs";${alertChannelsImport}

new ApiCheck("${logicalId}", {
  name: "${escapeString(entity.name)}",
  tags: ${tsStringArray(tags(entity))},
  request: {
    url: "${escapeString(entity.url)}",
    method: "GET",
    assertions: [
      AssertionBuilder.statusCode().lessThan(400),
${assertionLine}
    ],
  },
  frequency: Frequency.${convertFrequency(entity.intervalMinutes)},
  locations: ${tsStringArray(entity.locations)},${privateLine(entity)}
  degradedResponseTime: ${degraded},
  maxResponseTime: ${max},
  activated: ${entity.isActive},
  muted: false,
${alertChannelsProp}});
`;
}

async function main(): Promise<void> {
  const destRoot = await getOutputRoot();
  const exportsDir = await getExportsDir();
  const inputFile = path.join(exportsDir, 'normalized-entities.json');
  if (!existsSync(inputFile)) {
    console.error(`Missing ${inputFile} — run "npm run convert:api" first.`);
    process.exit(1);
  }
  const data = JSON.parse(await readFile(inputFile, 'utf-8')) as NormalizedExportFile;
  const websites = data.entities.filter((e) => e.type === 'Website') as NormalizedWebsite[];

  console.log('='.repeat(60));
  console.log('Checkly Website Generator');
  console.log('='.repeat(60));
  console.log(`Websites: ${websites.length}`);
  if (websites.length === 0) return;

  for (const target of ['url', 'api'] as const) {
    for (const lt of ['public', 'private'] as const) {
      await mkdir(path.join(destRoot, '__checks__', target, lt), { recursive: true });
    }
  }

  let urlCount = 0;
  let apiCount = 0;
  const seen = new Set<string>();
  for (const entity of websites) {
    const hasContentAssertion = Boolean(entity.contentAssertion && entity.contentAssertion.length > 0);
    const target: 'url' | 'api' = hasContentAssertion ? 'api' : 'url';
    const lt: 'public' | 'private' = entity.privateLocations.length > 0 ? 'private' : 'public';
    let slug = sanitizeFilename(entity.name, entity.id);
    if (seen.has(`${target}/${slug}`)) slug = `${slug}-${entity.id.slice(-8)}`;
    seen.add(`${target}/${slug}`);
    const code =
      target === 'url'
        ? generateWebsiteUrlMonitorCode(entity)
        : generateWebsiteApiCheckCode(entity);
    await writeFile(path.join(destRoot, '__checks__', target, lt, `${slug}.check.ts`), code, 'utf-8');
    if (target === 'url') urlCount++;
    else apiCount++;
  }
  console.log(`UrlMonitor: ${urlCount}, ApiCheck (content assertion): ${apiCount}`);
}

const __filename = fileURLToPath(import.meta.url);
if (typeof process.argv[1] === 'string' && path.resolve(__filename) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('Website generator failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
