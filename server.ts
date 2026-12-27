import crypto from 'crypto';
import dns from 'dns/promises';
import express, { type Request, type Response } from 'express';
import net from 'net';
import path from 'path';
import QRCode from 'qrcode';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import {
  DEFAULT_DEMO_STATIC_QRIS,
  convertStaticToDynamicQris,
  parseQrisPayload,
} from './src/lib/qris.ts';
import { parseQristaNotification } from './src/lib/qrista.ts';

interface StoredQristaEvent {
  id: string;
  event?: 'qris.payment_received';
  merchant?: string;
  status?: 'SETTLED';
  source: string;
  appLabel: string;
  packageName: string;
  amount: number | null;
  sender: string;
  title: string;
  text: string;
  confidence: 'high' | 'medium' | 'low';
  receivedAt: string;
}

interface MonitorLogEntry {
  id: string;
  method: string;
  path: string;
  httpStatus: number;
  outcome: 'accepted' | 'unauthorized' | 'forbidden' | 'bad_request' | 'probe';
  sourceKind: 'external' | 'internal';
  receivedAt: string;
  durationMs: number;
  sourceIp: string;
  userAgent: string;
  contentType: string;
  hasToken: boolean;
  tokenHeaderName: string;
  tokenPreview: string;
  headerNames: string[];
  message: string;
  rawBodyPreview: string;
  parsedSummary: {
    event?: string;
    merchant?: string;
    amount: number | null;
    customer?: string;
    status?: string;
  } | null;
}

interface CronHeartbeatEntry {
  id: string;
  receivedAt: string;
  method: string;
  source: string;
  sourceIp: string;
  userAgent: string;
  uptimeSeconds: number;
  prunedBuckets: number;
}

const MAX_QRISTA_BUCKETS = 200;
const MAX_QRISTA_EVENTS_PER_BUCKET = 50;
const MAX_MONITOR_LOGS = 100;
const MAX_CRON_LOGS = 50;
const QRISTA_EVENT_TTL_MS = 24 * 60 * 60 * 1000;
const serverStartedAtMs = Date.now();
const serverStartedAtIso = new Date(serverStartedAtMs).toISOString();
const qristaInboxByTokenHash = new Map<string, StoredQristaEvent[]>();
const qristaMonitorLogs: MonitorLogEntry[] = [];
const cronHeartbeatLogs: CronHeartbeatEntry[] = [];

const SENSITIVE_BODY_KEYS = new Set([
  'token',
  'secret',
  'password',
  'authorization',
  'apikey',
  'api_key',
  'access_token',
  'qristatoken',
  'qrista_token',
]);

function hashSecret(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function maskTokenPreview(rawToken: string): string {
  if (!rawToken) return '-';
  if (rawToken.length <= 8) return '••••';
  return `${rawToken.slice(0, 6)}••••${rawToken.slice(-3)}`;
}

function maskSourceIp(rawIp: string): string {
  const ip = rawIp.trim();
  if (!ip) return '-';
  if (ip.includes('.') && !ip.includes(':')) {
    const parts = ip.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  if (ip.startsWith('::ffff:')) {
    const ipv4 = ip.slice(7);
    const parts = ipv4.split('.');
    if (parts.length === 4) return `${parts[0]}.${parts[1]}.${parts[2]}.x`;
  }
  return ip.slice(0, 24);
}

function redactBodyValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => redactBodyValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 40)) {
      if (SENSITIVE_BODY_KEYS.has(k.toLowerCase())) {
        out[k] = typeof v === 'string' && v ? maskTokenPreview(v) : '[disamarkan]';
      } else {
        out[k] = redactBodyValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

function sanitizeBodyPreview(body: unknown): string {
  try {
    const redacted = redactBodyValue(body ?? {});
    const serialized = JSON.stringify(redacted, null, 2);
    return serialized.length > 1000 ? `${serialized.slice(0, 1000)}\n... (dipotong)` : serialized;
  } catch {
    return '[unserializable body]';
  }
}

function pushMonitorLog(entry: MonitorLogEntry) {
  qristaMonitorLogs.unshift(entry);
  if (qristaMonitorLogs.length > MAX_MONITOR_LOGS) {
    qristaMonitorLogs.length = MAX_MONITOR_LOGS;
  }
}

function extractRequestTokenInfo(req: Request): { token: string; headerName: string } {
  const candidates: Array<[string, string | undefined]> = [
    ['X-Qrista-Token', req.get('X-Qrista-Token')],
    ['X-API-Key', req.get('X-API-Key')],
    ['X-Webhook-Token', req.get('X-Webhook-Token')],
    ['X-Webhook-Secret', req.get('X-Webhook-Secret')],
  ];
  for (const [label, value] of candidates) {
    const trimmed = value?.trim();
    if (trimmed) return { token: trimmed, headerName: label };
  }
  const authHeader = req.get('Authorization')?.trim() || '';
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return { token: bearer, headerName: 'Authorization Bearer' };
  }
  const queryToken = typeof req.query.token === 'string' ? req.query.token.trim() : '';
  if (queryToken) return { token: queryToken, headerName: 'Query ?token=' };
  return { token: '', headerName: '-' };
}

function extractRequestToken(req: Request): string {
  return extractRequestTokenInfo(req).token;
}

function classifySourceKind(req: Request): 'external' | 'internal' {
  const sourceHeader = (req.get('X-ArusPay-Source') || '').trim().toLowerCase();
  if (
    sourceHeader === 'simulator' ||
    sourceHeader === 'dashboard-probe' ||
    sourceHeader === 'api-docs'
  ) {
    return 'internal';
  }
  const secFetchSite = (req.get('Sec-Fetch-Site') || '').trim().toLowerCase();
  if (secFetchSite === 'same-origin') {
    return 'internal';
  }
  return 'external';
}

function collectHeaderNames(req: Request): string[] {
  return Object.keys(req.headers)
    .filter((name) => name.toLowerCase() !== 'cookie')
    .slice(0, 25)
    .map((name) => name.toLowerCase().slice(0, 40));
}

function normalizeWebhookBody(rawBody: unknown): Record<string, unknown> {
  if (rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
    return rawBody as Record<string, unknown>;
  }
  if (typeof rawBody === 'string') {
    const trimmed = rawBody.trim();
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return { rawText: trimmed.slice(0, 500) };
      }
    }
    if (trimmed) return { text: trimmed.slice(0, 500) };
  }
  return {};
}

function pushQristaEvent(tokenHash: string, event: StoredQristaEvent) {
  if (!qristaInboxByTokenHash.has(tokenHash) && qristaInboxByTokenHash.size >= MAX_QRISTA_BUCKETS) {
    const oldestKey = qristaInboxByTokenHash.keys().next().value;
    if (oldestKey) qristaInboxByTokenHash.delete(oldestKey);
  }
  const bucket = qristaInboxByTokenHash.get(tokenHash) || [];
  bucket.unshift(event);
  if (bucket.length > MAX_QRISTA_EVENTS_PER_BUCKET) {
    bucket.length = MAX_QRISTA_EVENTS_PER_BUCKET;
  }
  qristaInboxByTokenHash.set(tokenHash, bucket);
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === 'production';

function isPrivateIpAddress(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true;
    if (normalized.startsWith('fe80:')) return true;
    if (normalized.startsWith('::ffff:')) {
      return isPrivateIpAddress(normalized.slice(7));
    }
    return false;
  }
  return true;
}

async function validateWebhookTargetUrl(rawUrl: string): Promise<{ ok: true; url: URL } | { ok: false; reason: string }> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Format URL webhook tidak valid.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: 'URL webhook wajib menggunakan protokol http atau https.' };
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.internal')) {
    return { ok: false, reason: 'Alamat host lokal/internal tidak diizinkan untuk keamanan webhook.' };
  }

  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      return { ok: false, reason: 'IP privat atau loopback tidak diizinkan untuk webhook.' };
    }
    return { ok: true, url: parsed };
  }

  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      return { ok: false, reason: 'Domain webhook tidak dapat di-resolve.' };
    }
    for (const record of records) {
      if (isPrivateIpAddress(record.address)) {
        return { ok: false, reason: 'Domain webhook mengarah ke alamat IP privat yang diblokir.' };
      }
    }
  } catch {
    return { ok: false, reason: 'Gagal melakukan resolusi DNS untuk URL webhook.' };
  }

  return { ok: true, url: parsed };
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));
  app.use(express.urlencoded({ extended: true, limit: '256kb' }));
  app.use(express.text({ type: 'text/*', limit: '256kb' }));

  // Basic security headers without breaking iframe preview
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const pruneStaleQristaInbox = (): number => {
    const cutoff = Date.now() - QRISTA_EVENT_TTL_MS;
    let prunedBuckets = 0;
    for (const [key, events] of qristaInboxByTokenHash.entries()) {
      const fresh = events.filter((ev) => {
        const ts = Date.parse(ev.receivedAt);
        return Number.isFinite(ts) && ts >= cutoff;
      });
      if (fresh.length === 0) {
        qristaInboxByTokenHash.delete(key);
        prunedBuckets += 1;
      } else if (fresh.length !== events.length) {
        qristaInboxByTokenHash.set(key, fresh);
      }
    }
    return prunedBuckets;
  };

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'aruspay-gateway',
      startedAt: serverStartedAtIso,
      uptimeSeconds: Math.max(0, Math.floor((Date.now() - serverStartedAtMs) / 1000)),
      lastCronAt: cronHeartbeatLogs[0]?.receivedAt || null,
      timestamp: new Date().toISOString(),
    });
  });

  // Lightweight 24/7 cronjob heartbeat endpoint (GitHub Actions / cron-job.org / UptimeRobot)
  const handleCronHeartbeat = (req: Request, res: Response) => {
    const configuredSecret = (process.env.CRON_SECRET || '').trim();
    if (configuredSecret) {
      const headerSecret = (req.get('X-Cron-Secret') || '').trim();
      const authHeader = (req.get('Authorization') || '').trim();
      const bearer = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : '';
      const provided = headerSecret || bearer;
      if (!provided || !safeHexEqual(hashSecret(provided), hashSecret(configuredSecret))) {
        res.status(401).json({
          ok: false,
          error: 'Header X-Cron-Secret tidak valid atau tidak dikirim.',
        });
        return;
      }
    }

    const rawSource =
      (req.get('X-Cron-Source') || '').trim() ||
      (typeof req.body?.source === 'string' ? req.body.source.trim() : '') ||
      (typeof req.query.source === 'string' ? req.query.source.trim() : '');
    const userAgent = (req.get('User-Agent') || '-').slice(0, 120);
    const inferredSource = rawSource
      ? rawSource.slice(0, 40)
      : /github/i.test(userAgent)
      ? 'github-actions'
      : /cron-job/i.test(userAgent)
      ? 'cron-job.org'
      : /uptimerobot/i.test(userAgent)
      ? 'uptimerobot'
      : 'external';

    const prunedBuckets = pruneStaleQristaInbox();
    const uptimeSeconds = Math.max(0, Math.floor((Date.now() - serverStartedAtMs) / 1000));
    const entry: CronHeartbeatEntry = {
      id: `cron_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      receivedAt: new Date().toISOString(),
      method: req.method,
      source: inferredSource,
      sourceIp: maskSourceIp(req.ip || ''),
      userAgent,
      uptimeSeconds,
      prunedBuckets,
    };

    cronHeartbeatLogs.unshift(entry);
    if (cronHeartbeatLogs.length > MAX_CRON_LOGS) {
      cronHeartbeatLogs.length = MAX_CRON_LOGS;
    }

    res.status(200).json({
      ok: true,
      message: 'Heartbeat diterima. Server aktif dan pembersihan memori selesai.',
      uptimeSeconds,
      prunedBuckets,
      entry,
    });
  };

  app.get('/api/v1/cron/heartbeat', handleCronHeartbeat);
  app.post('/api/v1/cron/heartbeat', handleCronHeartbeat);

  app.get('/api/v1/cron/status', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      uptimeSeconds: Math.max(0, Math.floor((Date.now() - serverStartedAtMs) / 1000)),
      startedAt: serverStartedAtIso,
      totalPings: cronHeartbeatLogs.length,
      lastPingAt: cronHeartbeatLogs[0]?.receivedAt || null,
      lastPingSource: cronHeartbeatLogs[0]?.source || null,
      secretProtected: Boolean((process.env.CRON_SECRET || '').trim()),
      serverTime: new Date().toISOString(),
      recentPings: cronHeartbeatLogs.slice(0, 20),
    });
  });

  // Parse & inspect an EMVCo QRIS string
  app.post('/api/v1/qris/parse', (req: Request, res: Response) => {
    const rawPayload = typeof req.body?.payload === 'string' ? req.body.payload : '';
    if (!rawPayload || rawPayload.length > 1024) {
      res.status(400).json({ ok: false, error: 'Payload QRIS harus diisi dan maksimal 1024 karakter.' });
      return;
    }
    const parsed = parseQrisPayload(rawPayload);
    res.json({ ok: parsed.valid, data: parsed });
  });

  // Generate dynamic QRIS payload + scannable PNG data URL
  app.post('/api/v1/qris/generate', async (req: Request, res: Response) => {
    try {
      const staticPayloadInput =
        typeof req.body?.staticPayload === 'string' && req.body.staticPayload.trim().length > 0
          ? req.body.staticPayload.trim()
          : DEFAULT_DEMO_STATIC_QRIS;

      if (staticPayloadInput.length > 1024) {
        res.status(400).json({ ok: false, error: 'Payload QRIS statis terlalu panjang.' });
        return;
      }

      const amount = Number(req.body?.amount);
      if (!Number.isInteger(amount) || amount < 1000 || amount > 50000000) {
        res.status(400).json({
          ok: false,
          error: 'Nominal transaksi harus bilangan bulat antara Rp 1.000 hingga Rp 50.000.000.',
        });
        return;
      }

      const referenceId =
        typeof req.body?.referenceId === 'string' ? req.body.referenceId.trim().slice(0, 32) : undefined;

      const { dynamicPayload, parsed } = convertStaticToDynamicQris(
        staticPayloadInput,
        amount,
        referenceId
      );

      const qrDataUrl = await QRCode.toDataURL(dynamicPayload, {
        errorCorrectionLevel: 'M',
        margin: 2,
        width: 360,
        color: {
          dark: '#0f172a',
          light: '#ffffff',
        },
      });

      res.json({
        ok: true,
        data: {
          dynamicPayload,
          qrDataUrl,
          amount,
          merchantName: parsed.merchantName,
          merchantCity: parsed.merchantCity,
          nmid: parsed.nmid,
          crc: parsed.crcActual,
          pointOfInitiation: parsed.pointOfInitiation,
          isDemoTemplate: staticPayloadInput === DEFAULT_DEMO_STATIC_QRIS,
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Gagal membuat QRIS dinamis.';
      res.status(400).json({ ok: false, error: message });
    }
  });

  // Generate fresh merchant API key & webhook signing secret (hash returned for storage)
  app.post('/api/v1/keys/generate', (_req: Request, res: Response) => {
    const rawKey = `ap_live_${crypto.randomBytes(24).toString('base64url')}`;
    const apiKeyHash = crypto.createHash('sha256').update(rawKey).digest('hex');
    const apiKeyPrefix = `${rawKey.slice(0, 14)}••••${rawKey.slice(-4)}`;

    const rawWebhookSecret = `whsec_${crypto.randomBytes(20).toString('hex')}`;
    const webhookSecretPreview = `${rawWebhookSecret.slice(0, 12)}••••${rawWebhookSecret.slice(-4)}`;

    res.json({
      ok: true,
      data: {
        apiKey: rawKey,
        apiKeyPrefix,
        apiKeyHash,
        webhookSecret: rawWebhookSecret,
        webhookSecretPreview,
      },
    });
  });

  // Generate fresh Qrista Android Forwarder secret token (hash returned for Firestore)
  app.post('/api/v1/qrista/token', (_req: Request, res: Response) => {
    const rawToken = `qrs_live_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenHash = hashSecret(rawToken);
    const tokenPrefix = `${rawToken.slice(0, 15)}••••${rawToken.slice(-4)}`;

    res.json({
      ok: true,
      data: {
        token: rawToken,
        tokenPrefix,
        tokenHash,
      },
    });
  });

  // Parse/preview an incoming Qrista Android push notification
  app.post('/api/v1/qrista/parse-notif', (req: Request, res: Response) => {
    const body = (req.body || {}) as Record<string, unknown>;
    const parsed = parseQristaNotification({
      packageName: String(body.packageName || body.package || body.app || ''),
      merchant: typeof body.merchant === 'string' ? body.merchant : undefined,
      title: String(body.title || ''),
      text: String(body.text || body.message || body.body || ''),
      amount: body.amount,
      customer: body.customer,
      sender: body.sender,
    });
    res.json({ ok: true, data: parsed });
  });

  // GET/HEAD probe handler so external uptime/ping checks on /api/webhook/qris-paid show up in Monitor
  const handleQristaProbe = (req: Request, res: Response) => {
    const startMs = Date.now();
    const { token: rawToken, headerName } = extractRequestTokenInfo(req);
    pushMonitorLog({
      id: `req_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      method: req.method,
      path: req.path,
      httpStatus: 200,
      outcome: 'probe',
      sourceKind: classifySourceKind(req),
      receivedAt: new Date().toISOString(),
      durationMs: Math.max(1, Date.now() - startMs),
      sourceIp: maskSourceIp(req.ip || ''),
      userAgent: (req.get('User-Agent') || '-').slice(0, 120),
      contentType: (req.get('Content-Type') || '-').slice(0, 80),
      hasToken: Boolean(rawToken),
      tokenHeaderName: headerName,
      tokenPreview: maskTokenPreview(rawToken),
      headerNames: collectHeaderNames(req),
      message: `Pemeriksaan ${req.method} berhasil — gunakan metode POST untuk mengirim notifikasi Qrista.`,
      rawBodyPreview: '{}',
      parsedSummary: null,
    });
    res.status(200).json({
      ok: true,
      endpoint: 'POST /api/webhook/qris-paid',
      message: 'Endpoint Qrista aktif dan siap menerima HTTP POST dari aplikasi eksternal.',
    });
  };

  // Shared receiver handler for POST /api/webhook/qris-paid and POST /api/v1/qrista/webhook
  const handleQristaWebhook = (req: Request, res: Response) => {
    const startMs = Date.now();
    const { token: rawToken, headerName } = extractRequestTokenInfo(req);
    const expectedHashHeader = (req.get('X-Qrista-Expected-Hash') || '').trim().toLowerCase();
    const body = normalizeWebhookBody(req.body);
    const baseLog = {
      id: `req_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      method: req.method,
      path: req.path,
      sourceKind: classifySourceKind(req),
      receivedAt: new Date().toISOString(),
      sourceIp: maskSourceIp(req.ip || ''),
      userAgent: (req.get('User-Agent') || '-').slice(0, 120),
      contentType: (req.get('Content-Type') || '-').slice(0, 80),
      hasToken: Boolean(rawToken),
      tokenHeaderName: headerName,
      tokenPreview: maskTokenPreview(rawToken),
      headerNames: collectHeaderNames(req),
      rawBodyPreview: sanitizeBodyPreview(body),
    };

    if (!rawToken || rawToken.length < 16 || rawToken.length > 160) {
      const errorMsg = 'Token wajib dikirim via header X-Qrista-Token, X-API-Key, Authorization Bearer, atau ?token=... (min 16 karakter).';
      pushMonitorLog({
        ...baseLog,
        httpStatus: 401,
        outcome: 'unauthorized',
        durationMs: Math.max(1, Date.now() - startMs),
        message: errorMsg,
        parsedSummary: null,
      });
      res.status(401).json({ ok: false, error: errorMsg });
      return;
    }

    const tokenHash = hashSecret(rawToken);
    if (expectedHashHeader && !safeHexEqual(tokenHash, expectedHashHeader)) {
      const errorMsg = 'Token Qrista tidak cocok dengan konfigurasi merchant.';
      pushMonitorLog({
        ...baseLog,
        httpStatus: 403,
        outcome: 'forbidden',
        durationMs: Math.max(1, Date.now() - startMs),
        message: errorMsg,
        parsedSummary: null,
      });
      res.status(403).json({ ok: false, error: errorMsg });
      return;
    }

    const parsed = parseQristaNotification({
      packageName: String(body.packageName || body.package || body.app || ''),
      merchant: typeof body.merchant === 'string' ? body.merchant : undefined,
      title: String(body.title || ''),
      text: String(body.text || body.message || body.body || body.content || ''),
      amount: body.amount,
      customer: body.customer,
      sender: body.sender,
    });

    if (!parsed.title && !parsed.text && parsed.amount === null) {
      const errorMsg = 'Payload notifikasi kosong. Kirim minimal field title, text/message, atau amount.';
      pushMonitorLog({
        ...baseLog,
        httpStatus: 400,
        outcome: 'bad_request',
        durationMs: Math.max(1, Date.now() - startMs),
        message: errorMsg,
        parsedSummary: null,
      });
      res.status(400).json({ ok: false, error: errorMsg });
      return;
    }

    const event: StoredQristaEvent = {
      id: `qevt_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      event: parsed.standardPayload?.event,
      merchant: parsed.standardPayload?.merchant,
      status: parsed.standardPayload?.status,
      source: parsed.source,
      appLabel: parsed.appLabel,
      packageName: parsed.packageName,
      amount: parsed.amount,
      sender: parsed.standardPayload?.customer || parsed.sender,
      title: parsed.title,
      text: parsed.text,
      confidence: parsed.confidence,
      receivedAt: new Date().toISOString(),
    };

    pushQristaEvent(tokenHash, event);

    pushMonitorLog({
      ...baseLog,
      httpStatus: 200,
      outcome: 'accepted',
      durationMs: Math.max(1, Date.now() - startMs),
      message: 'Pembayaran QRIS diterima dan diparsing otomatis.',
      parsedSummary: {
        event: parsed.standardPayload?.event,
        merchant: parsed.standardPayload?.merchant || parsed.appLabel,
        amount: parsed.amount,
        customer: parsed.standardPayload?.customer || parsed.sender,
        status: parsed.standardPayload?.status,
      },
    });

    res.status(200).json({
      ok: true,
      message: 'Pembayaran QRIS diterima dan diparsing otomatis.',
      payload: parsed.standardPayload,
      data: event,
    });
  };

  // Fallback logger for unexpected HTTP methods (PUT, PATCH, OPTIONS, etc.) hitting the webhook URL
  const handleQristaUnexpectedMethod = (req: Request, res: Response) => {
    const startMs = Date.now();
    const { token: rawToken, headerName } = extractRequestTokenInfo(req);
    const errorMsg = `Metode ${req.method} tidak didukung. Gunakan HTTP POST untuk mengirim notifikasi Qrista.`;
    pushMonitorLog({
      id: `req_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      method: req.method,
      path: req.path,
      httpStatus: 405,
      outcome: 'bad_request',
      sourceKind: classifySourceKind(req),
      receivedAt: new Date().toISOString(),
      durationMs: Math.max(1, Date.now() - startMs),
      sourceIp: maskSourceIp(req.ip || ''),
      userAgent: (req.get('User-Agent') || '-').slice(0, 120),
      contentType: (req.get('Content-Type') || '-').slice(0, 80),
      hasToken: Boolean(rawToken),
      tokenHeaderName: headerName,
      tokenPreview: maskTokenPreview(rawToken),
      headerNames: collectHeaderNames(req),
      message: errorMsg,
      rawBodyPreview: sanitizeBodyPreview(normalizeWebhookBody(req.body)),
      parsedSummary: null,
    });
    res.setHeader('Allow', 'GET, POST');
    res.status(405).json({ ok: false, error: errorMsg });
  };

  app.get('/api/webhook/qris-paid', handleQristaProbe);
  app.head('/api/webhook/qris-paid', handleQristaProbe);
  app.post('/api/webhook/qris-paid', handleQristaWebhook);
  app.all('/api/webhook/qris-paid', handleQristaUnexpectedMethod);
  app.get('/api/v1/qrista/webhook', handleQristaProbe);
  app.head('/api/v1/qrista/webhook', handleQristaProbe);
  app.post('/api/v1/qrista/webhook', handleQristaWebhook);
  app.all('/api/v1/qrista/webhook', handleQristaUnexpectedMethod);

  // Live monitor endpoints inspecting every incoming request hitting /api/webhook/qris-paid
  app.get('/api/v1/qrista/monitor', (req: Request, res: Response) => {
    const rawLimit = Number(req.query.limit || 50);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(1, Math.round(rawLimit)), MAX_MONITOR_LOGS) : 50;
    const accepted = qristaMonitorLogs.filter((l) => l.outcome === 'accepted').length;
    const probes = qristaMonitorLogs.filter((l) => l.outcome === 'probe').length;
    const external = qristaMonitorLogs.filter((l) => l.sourceKind === 'external').length;
    const internal = qristaMonitorLogs.length - external;
    const failed = qristaMonitorLogs.length - accepted - probes;
    const lastExternal = qristaMonitorLogs.find((l) => l.sourceKind === 'external');

    res.json({
      ok: true,
      summary: {
        total: qristaMonitorLogs.length,
        external,
        internal,
        accepted,
        failed,
        probes,
        lastHitAt: qristaMonitorLogs[0]?.receivedAt || null,
        lastExternalHitAt: lastExternal?.receivedAt || null,
        serverTime: new Date().toISOString(),
      },
      data: qristaMonitorLogs.slice(0, limit),
    });
  });

  app.delete('/api/v1/qrista/monitor', (_req: Request, res: Response) => {
    qristaMonitorLogs.length = 0;
    res.json({ ok: true, message: 'Log monitor Qrista berhasil dibersihkan.' });
  });

  // Fetch recent forwarded Qrista notifications for the authenticated token bucket
  app.get('/api/v1/qrista/inbox', (req: Request, res: Response) => {
    const rawToken = extractRequestToken(req);
    if (!rawToken || rawToken.length < 16 || rawToken.length > 160) {
      res.status(401).json({
        ok: false,
        error: 'Header X-Qrista-Token diperlukan untuk menarik kotak masuk Qrista.',
      });
      return;
    }
    const tokenHash = hashSecret(rawToken);
    const events = qristaInboxByTokenHash.get(tokenHash) || [];
    res.json({
      ok: true,
      count: events.length,
      data: events,
    });
  });

  // Sign & dispatch a webhook callback test with SSRF protection
  app.post('/api/v1/webhook/test', async (req: Request, res: Response) => {
    const targetUrl = typeof req.body?.targetUrl === 'string' ? req.body.targetUrl.trim() : '';
    const event =
      req.body?.event === 'deposit.paid' ||
      req.body?.event === 'deposit.expired' ||
      req.body?.event === 'webhook.test'
        ? req.body.event
        : 'webhook.test';
    const invoiceId =
      typeof req.body?.invoiceId === 'string' && req.body.invoiceId.trim()
        ? req.body.invoiceId.trim().slice(0, 64)
        : `ARP-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-TEST01`;
    const amount = Number.isInteger(Number(req.body?.amount))
      ? Math.max(0, Math.min(50000000, Number(req.body.amount)))
      : 50123;

    const payloadBody = {
      event,
      invoice_id: invoiceId,
      status: event === 'deposit.expired' ? 'expired' : 'paid',
      channel: 'QRIS',
      amount,
      fee: 0,
      net_amount: amount,
      timestamp: new Date().toISOString(),
    };

    const rawJson = JSON.stringify(payloadBody);
    const signingKey =
      typeof req.body?.secretHint === 'string' && req.body.secretHint.length >= 8
        ? req.body.secretHint
        : crypto.randomBytes(16).toString('hex');
    const signature = crypto
      .createHmac('sha256', signingKey)
      .update(rawJson)
      .digest('hex');

    if (!targetUrl) {
      res.json({
        ok: true,
        delivered: false,
        httpStatus: 200,
        signature,
        payload: payloadBody,
        responseSummary: 'Simulasi dry-run berhasil (URL webhook belum diisi).',
      });
      return;
    }

    const validation = await validateWebhookTargetUrl(targetUrl);
    if (!validation.ok) {
      res.status(400).json({
        ok: false,
        delivered: false,
        httpStatus: 0,
        signature,
        payload: payloadBody,
        responseSummary: validation.reason,
      });
      return;
    }

    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5000);
      const upstream = await fetch(validation.url.toString(), {
        method: 'POST',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': 'ArusPay-Webhook/1.0',
          'X-ArusPay-Event': event,
          'X-ArusPay-Signature': `sha256=${signature}`,
        },
        body: rawJson,
      });
      clearTimeout(timeout);

      const delivered = upstream.status >= 200 && upstream.status < 300;
      const summary = delivered
        ? `Webhook diterima oleh server tujuan (HTTP ${upstream.status}).`
        : `Server tujuan merespons HTTP ${upstream.status}.`;

      res.json({
        ok: true,
        delivered,
        httpStatus: upstream.status,
        signature,
        payload: payloadBody,
        responseSummary: summary,
      });
    } catch (error) {
      const message =
        error instanceof Error && error.name === 'AbortError'
          ? 'Permintaan timeout setelah 5 detik.'
          : 'Tidak dapat terhubung ke endpoint webhook tujuan.';
      res.json({
        ok: false,
        delivered: false,
        httpStatus: 0,
        signature,
        payload: payloadBody,
        responseSummary: message,
      });
    }
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ArusPay server listening on http://localhost:${PORT}`);
  });
}

void startServer();
