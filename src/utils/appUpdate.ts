/** Small, dependency-free update policy. No DOM, network or simulation effects. */
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/;

function parseVersion(value: unknown) {
  if (typeof value !== 'string' || value.length > 128) return null;
  const match = SEMVER.exec(value);
  if (!match || match[0] !== value) return null;
  const pre = match[4]?.split('.') ?? [];
  if (pre.some((part) => /^0\d+$/.test(part))) return null;
  return { core: [match[1]!, match[2]!, match[3]!], pre };
}

export function readReleaseVersion(payload: unknown): string | null {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return null;
  const version = (payload as Record<string, unknown>).version;
  return typeof version === 'string' && parseVersion(version) ? version : null;
}

function compareNumeric(a: string, b: string): number {
  return a.length !== b.length ? Math.sign(a.length - b.length) : a < b ? -1 : a > b ? 1 : 0;
}

/** Semantic version precedence, ignoring build metadata; null means invalid input. */
export function compareReleaseVersions(a: string, b: string): number | null {
  const left = parseVersion(a);
  const right = parseVersion(b);
  if (!left || !right) return null;
  for (let i = 0; i < 3; i++) {
    const comparison = compareNumeric(left.core[i]!, right.core[i]!);
    if (comparison !== 0) return comparison;
  }
  if (!left.pre.length || !right.pre.length) return Math.sign(right.pre.length - left.pre.length);
  for (let i = 0; i < Math.min(left.pre.length, right.pre.length); i++) {
    const x = left.pre[i]!;
    const y = right.pre[i]!;
    if (x === y) continue;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) return compareNumeric(x, y);
    if (xn !== yn) return xn ? -1 : 1;
    return x < y ? -1 : 1;
  }
  return Math.sign(left.pre.length - right.pre.length);
}

export interface UpdateActivationContext {
  atMenu: boolean;
  hasGame: boolean;
  spectating: boolean;
  hasFragment: boolean;
  blockingDialog: boolean;
}

export function canActivateUpdate(context: UpdateActivationContext): boolean {
  return context.atMenu && !context.hasGame && !context.spectating && !context.hasFragment && !context.blockingDialog;
}

/** Detect a navigation which returned an older executable than requested. */
export function updateAttemptFailed(current: string, latest: string, attempted: string | null): boolean {
  return attempted !== null && compareReleaseVersions(latest, current) === 1 &&
    compareReleaseVersions(attempted, latest) === 0;
}

/** Each explicit activation has a fresh HTML cache key; preserve existing parameters. */
export function buildUpdateUrl(href: string, latest: string, nonce: string): URL {
  const url = new URL(href);
  url.searchParams.set('update', latest);
  url.searchParams.set('_osd_reload', nonce);
  return url;
}
