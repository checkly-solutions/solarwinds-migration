/**
 * Step 04c: Emit Checkly ApiCheck (or UrlMonitor when bare GET) constructs
 * for SolarWinds Observability API Monitor entities. Reuses the URI
 * generator's shape helpers since the request model is the same.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getOutputRoot, getExportsDir } from './shared/output-config.ts';
import { sanitizeFilename } from './shared/utils.ts';
import { shouldBeUrlMonitor } from './shared/http-routing.ts';
import {
  generateApiCheckCode,
  generateUrlMonitorCode,
} from './04-generate-uri-check-constructs.ts';
import type { NormalizedApiMonitor, NormalizedExportFile } from './shared/types.ts';

async function main(): Promise<void> {
  const destRoot = await getOutputRoot();
  const exportsDir = await getExportsDir();
  const inputFile = path.join(exportsDir, 'normalized-entities.json');
  if (!existsSync(inputFile)) {
    console.error(`Missing ${inputFile} — run "npm run convert:api" first.`);
    process.exit(1);
  }
  const data = JSON.parse(await readFile(inputFile, 'utf-8')) as NormalizedExportFile;
  const monitors = data.entities.filter((e) => e.type === 'ApiMonitor') as NormalizedApiMonitor[];

  console.log('='.repeat(60));
  console.log('Checkly API Monitor Generator');
  console.log('='.repeat(60));
  console.log(`API Monitors: ${monitors.length}`);
  if (monitors.length === 0) return;

  for (const target of ['url', 'api'] as const) {
    for (const lt of ['public', 'private'] as const) {
      await mkdir(path.join(destRoot, '__checks__', target, lt), { recursive: true });
    }
  }

  const counts: Record<'url' | 'api', number> = { url: 0, api: 0 };
  const seen = new Set<string>();
  for (const entity of monitors) {
    const target: 'url' | 'api' = shouldBeUrlMonitor(entity) ? 'url' : 'api';
    const lt: 'public' | 'private' = entity.privateLocations.length > 0 ? 'private' : 'public';
    let slug = sanitizeFilename(entity.name, entity.id);
    if (seen.has(`${target}/${slug}`)) slug = `${slug}-${entity.id.slice(-8)}`;
    seen.add(`${target}/${slug}`);
    const code = target === 'url' ? generateUrlMonitorCode(entity) : generateApiCheckCode(entity);
    await writeFile(path.join(destRoot, '__checks__', target, lt, `${slug}.check.ts`), code, 'utf-8');
    counts[target]++;
  }
  console.log(`UrlMonitor: ${counts.url}, ApiCheck: ${counts.api}`);
}

const __filename = fileURLToPath(import.meta.url);
if (typeof process.argv[1] === 'string' && path.resolve(__filename) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('API Monitor generator failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
