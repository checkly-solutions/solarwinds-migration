/**
 * Step 04d: Emit Checkly BrowserCheck constructs for SolarWinds Observability
 * Synthetic Transaction entities.
 *
 * Reads:
 *   exports/normalized-entities.json  (filters type === 'SyntheticTransaction')
 *
 * Writes:
 *   __checks__/browser/{public,private}/<slug>.check.ts      the construct
 *   __checks__/browser/{public,private}/<slug>.spec.ts       the Playwright spec scaffold
 *
 * SWO Synthetic Transactions carry a step list in a proprietary DSL
 * (navigate, click, type, validate, iframe switch, etc.). Common steps
 * translate cleanly to Playwright; the uncommon ones get rendered as TODO
 * comments. Each generated BrowserCheck starts with `activated: false` and
 * a `manual-review` tag until the operator confirms the spec.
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
import type {
  NormalizedExportFile,
  NormalizedSyntheticTransaction,
  SwoSyntheticTransactionStep,
} from './shared/types.ts';

interface GenerateOptions {
  withAlertChannels?: boolean;
}

function selectorFor(step: SwoSyntheticTransactionStep): string | null {
  if (!step.target) return null;
  // Rough SWO target normalization: #id, .class, xpath=//..., or raw CSS.
  const target = step.target.trim();
  if (target.startsWith('xpath=')) return `xpath=${target.slice('xpath='.length)}`;
  return target;
}

export function renderStep(step: SwoSyntheticTransactionStep, index: number): string {
  const n = index + 1;
  const name = step.name ? ` — ${step.name}` : '';
  const header = `  // Step ${n}${name}`;
  const command = (step.command ?? step.type ?? '').toString().toLowerCase();
  const selector = selectorFor(step);

  switch (command) {
    case 'navigate':
    case 'goto':
      return `${header}\n  await page.goto("${escapeString(step.url ?? step.target ?? '')}");\n`;
    case 'click':
      return selector
        ? `${header}\n  await page.click("${escapeString(selector)}");\n`
        : `${header}\n  // TODO: click target missing on source step\n`;
    case 'type':
    case 'enter-text':
    case 'entertext':
      return selector
        ? `${header}\n  await page.fill("${escapeString(selector)}", "${escapeString(step.value ?? '')}");\n`
        : `${header}\n  // TODO: type target missing on source step\n`;
    case 'select':
    case 'select-option':
      return selector
        ? `${header}\n  await page.selectOption("${escapeString(selector)}", "${escapeString(step.value ?? '')}");\n`
        : `${header}\n  // TODO: select target missing on source step\n`;
    case 'validate':
    case 'validate-text':
    case 'assert-text':
      return selector
        ? `${header}\n  await expect(page.locator("${escapeString(selector)}")).toContainText("${escapeString(step.value ?? '')}");\n`
        : `${header}\n  // TODO: validate target missing on source step\n`;
    case 'validate-title':
      return `${header}\n  await expect(page).toHaveTitle(/${escapeString(step.value ?? '')}/);\n`;
    case 'wait':
    case 'sleep':
      return `${header}\n  await page.waitForTimeout(${Number(step.value ?? 1000) || 1000});\n`;
    case 'wait-for-element':
      return selector
        ? `${header}\n  await page.waitForSelector("${escapeString(selector)}");\n`
        : `${header}\n  // TODO: wait-for-element target missing\n`;
    case 'iframe':
    case 'switch-to-iframe':
      return `${header}\n  // TODO: SWO iframe context switch — port to page.frameLocator("${escapeString(step.target ?? '')}")\n`;
    default:
      return `${header}\n  // TODO: unmapped SWO command "${escapeString(command || 'unknown')}" — target: ${escapeString(step.target ?? '')} value: ${escapeString(step.value ?? '')}\n`;
  }
}

export function generateTransactionSpec(entity: NormalizedSyntheticTransaction): string {
  const stepLines = (entity.steps ?? []).map((s, i) => renderStep(s, i)).join('\n');
  const startUrl = entity.startUrl ?? entity.steps?.find((s) => s.command === 'navigate' || s.command === 'goto')?.url ?? '';
  const startLine = startUrl
    ? `  await page.goto("${escapeString(startUrl)}");\n`
    : `  // TODO: no start URL in the SWO transaction — set one here before the first interaction\n`;

  return `/**
 * Playwright spec generated from SolarWinds Observability Synthetic Transaction: ${entity.id}
 *
 * !! MANUAL REVIEW REQUIRED !!
 *   SWO's synthetic transaction DSL is translated step by step below. Common
 *   commands (navigate, click, type, select, validate, wait, iframe) are mapped
 *   to Playwright; unmapped commands become TODO comments. Walk the spec once
 *   and tighten selectors / assertions before activating the check.
 */
import { test, expect } from "@playwright/test";

test("${escapeString(entity.name)}", async ({ page }) => {
${startLine}${stepLines}});
`;
}

export function generateBrowserCheckCode(
  entity: NormalizedSyntheticTransaction,
  specFileName: string,
  opts: GenerateOptions = {},
): string {
  const logicalId = uniqueLogicalId('tx', entity.name, entity.id);
  const { max, degraded } = deriveResponseTimes({ hardMs: entity.loadTimeThresholdMs ?? null });
  const alertChannelsImport = opts.withAlertChannels
    ? '\nimport { alertChannels } from "../../../default_resources/alertChannels";\n'
    : '';
  const alertChannelsProp = opts.withAlertChannels ? '  alertChannels,\n' : '';
  const tags = [
    `migration_check_id:${entity.id}`,
    'source:solarwinds-observability',
    'swo:synthetictransaction',
    'manual-review',
    ...(entity.tags ?? []),
  ];
  const privateLine = entity.privateLocations.length > 0
    ? `\n  privateLocations: ${tsStringArray(entity.privateLocations)},`
    : '';
  return `/**
 * Migrated from SolarWinds Observability Synthetic Transaction: ${entity.id}
 *
 * BrowserCheck scaffold — review the Playwright spec and flip activated: true
 * once each step is validated.
 */
import { BrowserCheck, Frequency } from "checkly/constructs";${alertChannelsImport}
import * as path from "node:path";

new BrowserCheck("${logicalId}", {
  name: "${escapeString(entity.name)}",
  tags: ${tsStringArray(tags)},
  frequency: Frequency.${convertFrequency(entity.intervalMinutes)},
  locations: ${tsStringArray(entity.locations)},${privateLine}
  degradedResponseTime: ${degraded},
  maxResponseTime: ${max},
  activated: false, // scaffold — flip to \`${entity.isActive}\` after reviewing the spec
  muted: false,
  code: {
    entrypoint: path.join(__dirname, "${specFileName}"),
  },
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
  const txs = data.entities.filter((e) => e.type === 'SyntheticTransaction') as NormalizedSyntheticTransaction[];

  console.log('='.repeat(60));
  console.log('Checkly Synthetic Transaction Generator (scaffold)');
  console.log('='.repeat(60));
  console.log(`Synthetic Transactions: ${txs.length}`);
  if (txs.length === 0) return;

  for (const lt of ['public', 'private'] as const) {
    await mkdir(path.join(destRoot, '__checks__', 'browser', lt), { recursive: true });
  }
  const seen = new Set<string>();
  let pub = 0;
  let priv = 0;
  for (const entity of txs) {
    const lt: 'public' | 'private' = entity.privateLocations.length > 0 ? 'private' : 'public';
    let slug = sanitizeFilename(entity.name, entity.id);
    if (seen.has(slug)) slug = `${slug}-${entity.id.slice(-8)}`;
    seen.add(slug);
    const specFileName = `${slug}.spec.ts`;
    await writeFile(path.join(destRoot, '__checks__', 'browser', lt, specFileName), generateTransactionSpec(entity), 'utf-8');
    await writeFile(
      path.join(destRoot, '__checks__', 'browser', lt, `${slug}.check.ts`),
      generateBrowserCheckCode(entity, specFileName),
      'utf-8',
    );
    if (lt === 'public') pub++;
    else priv++;
  }
  console.log(`BrowserCheck (scaffolds): ${pub + priv} (public ${pub}, private ${priv})`);
}

const __filename = fileURLToPath(import.meta.url);
if (typeof process.argv[1] === 'string' && path.resolve(__filename) === path.resolve(process.argv[1])) {
  main().catch((err) => {
    console.error('Synthetic Transaction generator failed:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
