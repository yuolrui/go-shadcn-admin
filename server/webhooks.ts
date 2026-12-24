import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { decryptWebhookSecret, maskSensitive, signWebhookPayload } from './crypto.ts';
import { getDb, persistDb } from './store.ts';
import type {
  WebhookDeliveryRecord,
  WebhookRecord,
  WebhookTriggerType,
} from './types.ts';

export interface WebhookEventOption {
  key: string;
  label: string;
  description: string;
}

export const WEBHOOK_EVENTS: WebhookEventOption[] = [
  { key: 'webhook.ping', label: '测试连通性', description: '管理员手动发送测试探测请求' },
  { key: 'user.created', label: '新增用户', description: '后台创建新用户账号时触发' },
  { key: 'user.status_changed', label: '用户启停变更', description: '启用或禁用用户账号时触发' },
  { key: 'role.updated', label: '角色与权限变更', description: '更新角色信息、菜单权限或数据权限时触发' },
  { key: 'notice.published', label: '公告发布', description: '发布或撤回通知公告时触发' },
  { key: 'ip_rule.created', label: '新增 IP 规则', description: '添加 IP 白/黑名单规则时触发' },
  { key: 'api_key.created', label: '创建 API 密钥', description: '新建开放接口 API 密钥时触发' },
  { key: 'api_key.rotated', label: '轮换 API 密钥', description: '轮换开放接口 API 密钥时触发' },
];

export const WEBHOOK_EVENT_SET = new Set(WEBHOOK_EVENTS.map((e) => e.key));

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata.google.internal',
  'metadata.goog',
  'kubernetes.default',
  'kubernetes.default.svc',
]);

const DELIVERY_LOG_CAP = 500;
const REQUEST_TIMEOUT_MS = 5000;
const MAX_RESPONSE_BYTES = 2048;

function ipv4ToInt(ip: string): number | null {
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

function inCidr4(ipInt: number, netIp: string, bits: number): boolean {
  const netInt = ipv4ToInt(netIp);
  if (netInt === null) return false;
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return ((ipInt & mask) >>> 0) === ((netInt & mask) >>> 0);
}

export function isBlockedIpAddress(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;

  // Handle IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1)
  if (ip.startsWith('::ffff:')) {
    const v4 = ip.slice(7);
    if (net.isIPv4(v4)) {
      return isBlockedIpAddress(v4);
    }
    return true;
  }

  if (net.isIPv4(ip)) {
    const num = ipv4ToInt(ip);
    if (num === null) return true;
    return (
      inCidr4(num, '0.0.0.0', 8) ||
      inCidr4(num, '10.0.0.0', 8) ||
      inCidr4(num, '100.64.0.0', 10) ||
      inCidr4(num, '127.0.0.0', 8) ||
      inCidr4(num, '169.254.0.0', 16) ||
      inCidr4(num, '172.16.0.0', 12) ||
      inCidr4(num, '192.0.0.0', 24) ||
      inCidr4(num, '192.0.2.0', 24) ||
      inCidr4(num, '192.168.0.0', 16) ||
      inCidr4(num, '198.18.0.0', 15) ||
      inCidr4(num, '198.51.100.0', 24) ||
      inCidr4(num, '203.0.113.0', 24) ||
      inCidr4(num, '224.0.0.0', 4) ||
      inCidr4(num, '240.0.0.0', 4)
    );
  }

  if (net.isIPv6(ip)) {
    if (ip === '::' || ip === '::1') return true;
    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    const first = ip.split(':')[0] || '0';
    const firstVal = Number.parseInt(first, 16);
    if (Number.isNaN(firstVal)) return true;
    if ((firstVal & 0xfe00) === 0xfc00) return true;
    if ((firstVal & 0xffc0) === 0xfe80) return true;
    if ((firstVal & 0xff00) === 0xff00) return true;
    return false;
  }

  return true;
}

export interface ValidatedWebhookTarget {
  parsed: URL;
  resolvedAddress: string;
  family: 4 | 6;
}

export function validateWebhookUrlSyntax(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed || trimmed.length > 512) {
    return { ok: false, error: 'Webhook URL 长度需在 1-512 字符之间' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Webhook URL 格式不合法' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: '仅支持 http:// 或 https:// 协议' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: 'URL 中不允许包含认证凭据' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) {
    return { ok: false, error: 'Webhook 主机名不能为空' };
  }
  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, error: '禁止指向本地回环或内网元数据地址' };
  }
  if (net.isIP(host) && isBlockedIpAddress(host)) {
    return { ok: false, error: '禁止指向私有、回环、链路本地或保留 IP 地址' };
  }
  return { ok: true, url: parsed };
}

export async function resolveAndValidateWebhookTarget(
  rawUrl: string,
): Promise<{ ok: true; target: ValidatedWebhookTarget } | { ok: false; error: string }> {
  const syntax = validateWebhookUrlSyntax(rawUrl);
  if (!syntax.ok) return syntax;

  const parsed = syntax.url;
  const host = parsed.hostname.replace(/^\[|\]$/g, '');

  if (net.isIP(host)) {
    if (isBlockedIpAddress(host)) {
      return { ok: false, error: '目标 IP 属于内网或受限网段，已拒绝请求' };
    }
    return {
      ok: true,
      target: {
        parsed,
        resolvedAddress: host,
        family: net.isIPv6(host) ? 6 : 4,
      },
    };
  }

  let records: Array<{ address: string; family: number }>;
  try {
    records = await dns.lookup(host, { all: true, verbatim: true });
  } catch {
    return { ok: false, error: '目标域名 DNS 解析失败' };
  }
  if (!records || records.length === 0) {
    return { ok: false, error: '目标域名未解析到有效地址' };
  }
  for (const rec of records) {
    if (isBlockedIpAddress(rec.address)) {
      return { ok: false, error: '目标域名解析到了受限或内网 IP，已拒绝请求' };
    }
  }
  const chosen = records[0];
  return {
    ok: true,
    target: {
      parsed,
      resolvedAddress: chosen.address,
      family: chosen.family === 6 ? 6 : 4,
    },
  };
}

function sendPinnedPost(
  target: ValidatedWebhookTarget,
  headers: Record<string, string>,
  body: string,
): Promise<{ statusCode: number; responseSnippet: string }> {
  return new Promise((resolve, reject) => {
    const isHttps = target.parsed.protocol === 'https:';
    const port = target.parsed.port
      ? Number(target.parsed.port)
      : isHttps
        ? 443
        : 80;
    const reqPath = `${target.parsed.pathname || '/'}${target.parsed.search || ''}`;
    const originalHost = target.parsed.hostname.replace(/^\[|\]$/g, '');

    const options: https.RequestOptions = {
      protocol: target.parsed.protocol,
      hostname: target.resolvedAddress,
      family: target.family,
      port,
      path: reqPath,
      method: 'POST',
      timeout: REQUEST_TIMEOUT_MS,
      headers: {
        ...headers,
        Host: target.parsed.host,
        'Content-Length': String(Buffer.byteLength(body, 'utf8')),
      },
      ...(isHttps ? { servername: originalHost } : {}),
    };

    const transport = isHttps ? https : http;
    const req = transport.request(options, (res) => {
      const chunks: Buffer[] = [];
      let totalBytes = 0;
      res.on('data', (chunk: Buffer) => {
        if (totalBytes < MAX_RESPONSE_BYTES) {
          const slice = chunk.subarray(0, MAX_RESPONSE_BYTES - totalBytes);
          chunks.push(slice);
          totalBytes += slice.length;
        }
      });
      res.on('end', () => {
        const snippet = Buffer.concat(chunks)
          .toString('utf8')
          .replace(/[\r\n]+/g, ' ')
          .trim()
          .slice(0, 500);
        resolve({
          statusCode: res.statusCode ?? 0,
          responseSnippet: snippet,
        });
      });
    });

    req.on('timeout', () => {
      req.destroy(new Error(`请求超时（超过 ${REQUEST_TIMEOUT_MS}ms）`));
    });
    req.on('error', (err) => {
      reject(err);
    });
    req.write(body);
    req.end();
  });
}

function recordDelivery(
  webhook: WebhookRecord,
  entry: Omit<WebhookDeliveryRecord, 'id'>,
): WebhookDeliveryRecord {
  const db = getDb();
  const id = ++db.seq.webhookDeliveries;
  const saved: WebhookDeliveryRecord = { id, ...entry };
  db.webhookDeliveries.unshift(saved);
  if (db.webhookDeliveries.length > DELIVERY_LOG_CAP) {
    db.webhookDeliveries.length = DELIVERY_LOG_CAP;
  }

  webhook.deliveryCount += 1;
  if (saved.status === 'failed') {
    webhook.failCount += 1;
  }
  webhook.lastDeliveryAt = saved.deliveredAt;
  webhook.lastDeliveryStatus = saved.status;
  webhook.lastStatusCode = saved.statusCode;
  webhook.updatedAt = saved.deliveredAt;
  persistDb(db);
  return saved;
}

export async function deliverWebhook(
  webhook: WebhookRecord,
  event: string,
  payloadData: unknown,
  triggerType: WebhookTriggerType,
  triggeredBy: string,
): Promise<WebhookDeliveryRecord> {
  const started = Date.now();
  const deliveredAt = new Date().toISOString();
  const deliveryId = crypto.randomUUID();
  const sanitizedData = maskSensitive(payloadData);
  const envelope = {
    event,
    deliveryId,
    timestamp: deliveredAt,
    data: sanitizedData,
  };
  const body = JSON.stringify(envelope);

  const plainSecret = decryptWebhookSecret(webhook.secretEnc);
  if (!plainSecret) {
    return recordDelivery(webhook, {
      webhookId: webhook.id,
      webhookName: webhook.name,
      url: webhook.url,
      event,
      deliveryId,
      triggerType,
      status: 'failed',
      statusCode: null,
      durationMs: Math.max(1, Date.now() - started),
      requestPayload: body.slice(0, 2000),
      responseSnippet: '',
      errorMessage: '签名密钥不可用，请先轮换 Webhook 密钥',
      triggeredBy,
      deliveredAt,
    });
  }

  const targetResult = await resolveAndValidateWebhookTarget(webhook.url);
  if (!targetResult.ok) {
    return recordDelivery(webhook, {
      webhookId: webhook.id,
      webhookName: webhook.name,
      url: webhook.url,
      event,
      deliveryId,
      triggerType,
      status: 'failed',
      statusCode: null,
      durationMs: Math.max(1, Date.now() - started),
      requestPayload: body.slice(0, 2000),
      responseSnippet: '',
      errorMessage: targetResult.error,
      triggeredBy,
      deliveredAt,
    });
  }

  const signature = signWebhookPayload(plainSecret, deliveredAt, body);
  try {
    const result = await sendPinnedPost(
      targetResult.target,
      {
        'Content-Type': 'application/json; charset=utf-8',
        'User-Agent': 'go-shadcn-admin-webhook/1.0',
        'X-Webhook-Event': event,
        'X-Webhook-Delivery': deliveryId,
        'X-Webhook-Timestamp': deliveredAt,
        'X-Webhook-Signature': signature,
      },
      body,
    );
    const ok = result.statusCode >= 200 && result.statusCode < 300;
    const errorMessage = ok
      ? ''
      : result.statusCode >= 300 && result.statusCode < 400
        ? `目标返回重定向（HTTP ${result.statusCode}），出于安全策略未跟随跳转`
        : `目标返回非 2xx 状态码（HTTP ${result.statusCode}）`;

    return recordDelivery(webhook, {
      webhookId: webhook.id,
      webhookName: webhook.name,
      url: webhook.url,
      event,
      deliveryId,
      triggerType,
      status: ok ? 'success' : 'failed',
      statusCode: result.statusCode,
      durationMs: Math.max(1, Date.now() - started),
      requestPayload: body.slice(0, 2000),
      responseSnippet: result.responseSnippet,
      errorMessage,
      triggeredBy,
      deliveredAt,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '网络投递失败';
    return recordDelivery(webhook, {
      webhookId: webhook.id,
      webhookName: webhook.name,
      url: webhook.url,
      event,
      deliveryId,
      triggerType,
      status: 'failed',
      statusCode: null,
      durationMs: Math.max(1, Date.now() - started),
      requestPayload: body.slice(0, 2000),
      responseSnippet: '',
      errorMessage: message.slice(0, 300),
      triggeredBy,
      deliveredAt,
    });
  }
}

export function dispatchWebhookEvent(
  event: string,
  payloadData: unknown,
  triggeredBy = 'system',
): void {
  const db = getDb();
  const targets = db.webhooks.filter(
    (w) => w.status === 1 && w.secretEnc && w.events.includes(event),
  );
  if (targets.length === 0) return;

  for (const webhook of targets) {
    void deliverWebhook(webhook, event, payloadData, 'event', triggeredBy).catch(() => {
      // Errors are captured and logged inside deliverWebhook
    });
  }
}
