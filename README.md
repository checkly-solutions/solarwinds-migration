# SolarWinds Observability → Checkly migration

Automated migration of SolarWinds Observability SaaS Digital Experience entities (Websites, URIs, Synthetic Transactions, API Monitors) and notification configuration into deployment-ready Checkly CLI TypeScript constructs.

> **Status:** `0.1` scaffold. Every supported SWO entity type has a generator. Synthetic Transaction is a scaffolded BrowserCheck — the DSL translates common commands (navigate, click, type, select, validate, wait, iframe) to Playwright and marks unmapped commands as TODO. Alert channel plan + migration report are in place.

## What this migrator does NOT handle

- "Classic" Pingdom accounts (sold under the SolarWinds brand but on the Pingdom REST API). Use the [Pingdom → Checkly migrator](https://github.com/checkly-solutions/pingdom-migration) for those.
- SolarWinds Observability Self-Hosted (the on-prem Orion stack): different product, different API surface.

## Prerequisites

- Node 18+
- A SolarWinds Observability SaaS full-access API token (SWO → Settings → API Tokens)
- Your SWO region's API host, e.g. `api.na-01.cloud.solarwinds.com` (check the browser URL when signed in)

```bash
npm install
cp .env.example .env            # fill in SWO_API_TOKEN, SWO_API_HOST, CHECKLY_ACCOUNT_NAME
npm run migrate:all
```

## Pipeline

```
01 export               SWO REST API → exports/swo-export.json + notification-services.json + notification-policies.json
02 convert:api          raw SWO payloads → exports/normalized-entities.json
03 filter               split normalized entities by type into exports/{websites,uris,...}.json
04  generate:uri        URIs → __checks__/url/{public,private}/*.check.ts (bare GET) or api/ (headers/body/auth/content)
04b generate:website    Websites → __checks__/url/ (or __checks__/api/ when a checkForString assertion is set)
04c generate:api-monitor API Monitors → __checks__/url/ or __checks__/api/
04d generate:synthetic  Synthetic Transactions → __checks__/browser/{public,private}/*.check.ts + spec.ts (scaffold)
09  generate:alerts     Notification Services + Policies → default_resources/alertChannels.ts + alert-channel-mapping.json
10  generate:report     normalized + skipped entities → migration-report.md + .json + migration-mapping.csv
```

## Source entity → Checkly construct

| SWO entity | Checkly target | Status | Notes |
|---|---|---|---|
| `Uri` | **UrlMonitor** (bare GET, no headers/body/auth/content assertion) or **ApiCheck** (everything else) | ✅ Implemented | Routing rule shared with the Uptrends migrator: anything UrlMonitor cannot carry forces ApiCheck. |
| `Website` | **UrlMonitor**; routed to **ApiCheck** when `checkForString` is enabled | ✅ Implemented | UrlMonitor asserts `statusCode().lessThan(400)`; ApiCheck adds the `textBody().contains(...)` assertion. |
| `ApiMonitor` | **ApiCheck** (or **UrlMonitor** when bare GET) | ✅ Implemented | Same request shape as Uri. Bearer tokens become `Authorization: Bearer ...` headers since ApiCheck has no dedicated bearer field. |
| `SyntheticTransaction` | **BrowserCheck** + Playwright spec scaffold | ⚠️ Scaffold | Step DSL is translated to Playwright (navigate, click, type, select, validate, wait, iframe). Unmapped commands become TODO comments. Checks come in `activated: false` with a `manual-review` tag. |

## Notification Services → Checkly alert channels

| SWO service type | Checkly channel |
|---|---|
| Email | `EmailAlertChannel` |
| Slack | `SlackAlertChannel` |
| PagerDuty | `PagerdutyAlertChannel` (serviceKey pulled from SWO config) |
| OpsGenie | `OpsgenieAlertChannel` (apiKey + region; priority defaults to `P3`) |
| MS Teams | `MSTeamsAlertChannel` |
| Incident.io | `IncidentioAlertChannel` |
| Generic Webhook | `WebhookAlertChannel` |

Services that are missing a required field in SWO (service key for PagerDuty, API key for Opsgenie / Incident.io, webhook URL for Slack / MS Teams / Incident.io / generic webhook) are emitted with a `TODO_*` placeholder value and a comment so the generated project typechecks on first run. Every placeholder is flagged in the migration report.

## Runtime audit against Checkly's live construct list

Step 01 hits `/docs/llms.txt` on startup and warns if Checkly ships a construct this migrator doesn't know about. Non-fatal; update `src/shared/checkly-types-check.ts` when a new construct appears.

## Repo layout

```
src/
├── 01-initial-swo-export.ts
├── 02-convert-swo-api-to-json.ts
├── 03-filter-from-api-json.ts
├── 04-generate-uri-check-constructs.ts
├── 04b-generate-website-check-constructs.ts
├── 04c-generate-api-monitor-check-constructs.ts
├── 04d-generate-synthetic-transaction-constructs.ts
├── 09-generate-alert-channels.ts
├── 10-generate-migration-report.ts
└── shared/
    ├── types.ts            # SWO + normalized shapes
    ├── output-config.ts    # account-name + output-root resolution
    ├── swo-client.ts       # fetch-based SWO v1 REST client
    ├── http-routing.ts     # shouldBeUrlMonitor predicate
    ├── utils.ts            # convertFrequency, uniqueLogicalId, escapeString, deriveResponseTimes
    └── checkly-types-check.ts
```

## Roadmap

- End-to-end validation against a real SWO account
- Per-entity channel wiring in the generators (step 09 writes `alert-channel-mapping.json` today; the generators subscribe the full `alertChannels` array in standalone-project mode and nothing in inline mode — refining per-entity is a follow-up)
- Per-entity probe location mapping (SWO's per-tier variation on which probe locations are exposed via public API means we default every check to one Checkly location today)
- Tool-test suite (mirroring the Uptrends migrator's `tool-tests/` layout)

## Related

- [Datadog → Checkly migrator](https://github.com/checkly-solutions/datadog-export-checkly-migration)
- [New Relic → Checkly migrator](https://github.com/checkly-solutions/newrelic-migrator)
- [Pingdom → Checkly migrator](https://github.com/checkly-solutions/pingdom-migration)
- [Uptrends → Checkly migrator](https://github.com/checkly-solutions/uptrends-migration)
