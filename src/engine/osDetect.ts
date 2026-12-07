import type { ResolvedOsMode } from '../contracts';

export function detectOs(): ResolvedOsMode {
  const nav = globalThis.navigator as (Navigator & { userAgentData?: { platform?: string } }) | undefined;
  const signal = nav?.userAgentData?.platform || nav?.platform || nav?.userAgent || '';
  return /mac|iphone|ipad|ipod/i.test(signal) ? 'mac' : 'win';
}
