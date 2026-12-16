# AGENTS.md

Operating manual for AI coding assistants working in this repo. Read this first, then defer to `README.md` for depth.

## What this is

A one-way ETL pipeline that converts SolarWinds Observability SaaS Digital Experience entities (Websites, URIs, Synthetic Transactions, API Monitors) into Checkly CLI TypeScript constructs. Modeled on the [Uptrends migrator](https://github.com/checkly-solutions/uptrends-migration) — when extending a step, read the corresponding step there first.

## What this is NOT

- NOT the Pingdom migrator. Pingdom is a SolarWinds brand but sits on its own REST API; use `checkly-solutions/pingdom-migration` for those accounts.
- NOT the SolarWinds Observability Self-Hosted (Orion) migrator.

## Running scripts

TypeScript runs directly via `jiti` — there is no build step.

```bash
npm install
cp .env.example .env
npm run migrate:all
```

Individual stages (see `package.json`):

```bash
npm run export             # 01  SWO REST API → exports/*.json
npm run convert:api        # 02  normalize entities
npm run filter             # 03  partition by type
npm run generate:uri       # 04  URIs → UrlMonitor / ApiCheck
npm run generate:website   # 04b Websites → UrlMonitor (or ApiCheck when checkForString is set)
npm run generate:api-monitor # 04c API Monitors → ApiCheck / UrlMonitor
npm run generate:synthetic # 04d Synthetic Transactions → BrowserCheck scaffold
npm run generate:alerts    # 09  Notification Services → default_resources/alertChannels.ts
npm run generate:report    # 10  migration-report.md + .json + migration-mapping.csv
```

## Conventions that bite if missed

- **ESM + `.ts` import specifiers.** `package.json` has `"type": "module"` and `tsconfig` uses `NodeNext`. Relative imports must include the `.ts` extension.
- **Public/private split is structural.** An entity whose `privateLocations` array is non-empty is routed to `private/` folders; everything else goes to `public/`.
- **Shared helpers only.** Frequency conversion, logical-id derivation, filename sanitization, response-time derivation, and string escaping all live in `src/shared/utils.ts`. Don't reimplement them in a numbered step.
- **Keep the raw entity around.** Every `NormalizedEntity` carries its raw SWO payload. Generators read it when they need a field the normalizer hasn't surfaced yet.
- **The routing predicate is one file.** `src/shared/http-routing.ts shouldBeUrlMonitor` decides UrlMonitor vs ApiCheck for URIs and API Monitors. The migration report (step 10) calls the same predicate so the CSV mapping and the generated code never drift.
- **Synthetic Transactions are scaffolds.** They come in `activated: false` with a `manual-review` tag. Don't flip them to true in the generator — that's an operator step after the spec is reviewed.

## Checkly capability claims — verify, don't guess

Verify against live Checkly docs (checklyhq.com) rather than this repo's comments. The Checkly CLI version in use is pinned in `package.json` (`^8.15.0`).

## SWO API notes

- Regional host. `.env.example` defaults to `api.na-01.cloud.solarwinds.com`. Other regions: na-02, eu-01, eu-02, ap-01. Check the browser URL when signed in.
- Auth is `Authorization: Bearer <token>` with a full-access API token.
- The `/api-monitors`, `/notification-services`, and `/notification-policies` endpoints are not available on every tier; the client swallows 403/404 for those so the pipeline keeps going.
