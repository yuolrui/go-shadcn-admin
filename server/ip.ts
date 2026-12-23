import type { IpRuleRecord } from './types.ts';

export function normalizeIp(raw: string): string {
  const trimmed = String(raw || '').trim();
  if (trimmed.toLowerCase().startsWith('::ffff:')) {
    return trimmed.slice(7);
  }
  return trimmed;
}

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    value = ((value << 8) | n) >>> 0;
  }
  return value;
}

export function isValidIpv6Basic(ip: string): boolean {
  if (!ip.includes(':')) return false;
  if (!/^[0-9a-fA-F:]+$/.test(ip)) return false;
  return ip.length >= 2 && ip.length <= 39;
}

export function isValidIpOrCidr(input: string): boolean {
  const val = normalizeIp(input);
  if (!val) return false;
  if (val.includes('/')) {
    const [ipPart, maskPart, ...rest] = val.split('/');
    if (rest.length > 0 || !/^\d{1,2}$/.test(maskPart)) return false;
    const mask = Number(maskPart);
    if (parseIpv4ToInt(ipPart) === null) return false;
    return mask >= 0 && mask <= 32;
  }
  return parseIpv4ToInt(val) !== null || isValidIpv6Basic(val);
}

export function matchIpRule(clientIpRaw: string, ruleCidrRaw: string): boolean {
  const clientIp = normalizeIp(clientIpRaw);
  const ruleCidr = normalizeIp(ruleCidrRaw);
  if (!clientIp || !ruleCidr) return false;

  if (ruleCidr.includes('/')) {
    const [netIp, maskStr] = ruleCidr.split('/');
    const maskBits = Number(maskStr);
    if (!Number.isInteger(maskBits) || maskBits < 0 || maskBits > 32) return false;
    const clientNum = parseIpv4ToInt(clientIp);
    const netNum = parseIpv4ToInt(netIp);
    if (clientNum === null || netNum === null) return false;
    if (maskBits === 0) return true;
    const mask = (0xffffffff << (32 - maskBits)) >>> 0;
    return ((clientNum & mask) >>> 0) === ((netNum & mask) >>> 0);
  }

  return clientIp.toLowerCase() === ruleCidr.toLowerCase();
}

export interface IpEvalResult {
  allowed: boolean;
  reason: string;
  matchedRule: IpRuleRecord | null;
}

export function isIpRuleActive(rule: IpRuleRecord, nowMs = Date.now()): boolean {
  if (rule.status !== 1) return false;
  if (rule.expiresAt) {
    const expMs = new Date(rule.expiresAt).getTime();
    if (Number.isFinite(expMs) && expMs <= nowMs) return false;
  }
  return true;
}

export function evaluateIpRules(
  clientIpRaw: string,
  rules: IpRuleRecord[],
  nowMs = Date.now(),
): IpEvalResult {
  const clientIp = normalizeIp(clientIpRaw);
  const active = rules.filter((r) => isIpRuleActive(r, nowMs));

  // Whitelist (allow) takes precedence over blacklist (deny)
  for (const rule of active) {
    if (rule.ruleType === 'allow' && matchIpRule(clientIp, rule.ipCidr)) {
      return {
        allowed: true,
        reason: `命中白名单规则 ${rule.ipCidr}`,
        matchedRule: rule,
      };
    }
  }
  for (const rule of active) {
    if (rule.ruleType === 'deny' && matchIpRule(clientIp, rule.ipCidr)) {
      return {
        allowed: false,
        reason: `命中黑名单规则 ${rule.ipCidr}`,
        matchedRule: rule,
      };
    }
  }
  return {
    allowed: true,
    reason: '未命中任何限制规则，默认放行',
    matchedRule: null,
  };
}
