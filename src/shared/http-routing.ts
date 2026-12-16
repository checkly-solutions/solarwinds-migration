/**
 * Routing decision for SolarWinds Observability URI + API Monitor entities.
 *
 * Rule (same as the other Checkly migrators): route to UrlMonitor only when
 * the entity is a pure URL reachability check (GET, no custom headers, no
 * body, no auth, no content assertion). Anything else → ApiCheck.
 */

import type { NormalizedApiMonitor, NormalizedUri } from './types.ts';

export function shouldBeUrlMonitor(entity: NormalizedUri | NormalizedApiMonitor): boolean {
  const req = entity.request;
  if (req.method !== 'GET') return false;
  if (req.headers.length > 0) return false;
  if (req.body && req.body.length > 0) return false;
  if (req.basicAuth) return false;
  if (req.bearerToken) return false;
  if (entity.contentAssertion && entity.contentAssertion.length > 0) return false;
  return true;
}
