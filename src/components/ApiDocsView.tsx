import { useState } from 'react';
import { ArrowLeft, Check, Copy, Play } from 'lucide-react';
import { DEFAULT_DEMO_STATIC_QRIS } from '../lib/qris';

interface ParamSpec {
  name: string;
  type: string;
  required: boolean;
  description: string;
}

interface EndpointSpec {
  id: string;
  group: 'QRIS Dinamis' | 'Qrista Webhook' | 'API Key & Callback' | 'Sistem';
  method: 'GET' | 'POST';
  path: string;
  title: string;
  summary: string;
  headers: ParamSpec[];
  bodyParams: ParamSpec[];
  sampleBody?: Record<string, unknown>;
  sampleResponse: Record<string, unknown>;
  sampleTestToken?: string;
}

const ENDPOINTS: EndpointSpec[] = [
  {
    id: 'qris-generate',
    group: 'QRIS Dinamis',
    method: 'POST',
    path: '/api/v1/qris/generate',
    title: 'Buat QRIS Dinamis',
    summary:
      'Mengubah payload QRIS statis (EMVCo) menjadi QRIS dinamis dengan nominal Rupiah terkunci, checksum CRC16-CCITT valid, dan gambar PNG base64 siap scan.',
    headers: [
      { name: 'Content-Type', type: 'string', required: true, description: 'application/json' },
    ],
    bodyParams: [
      {
        name: 'amount',
        type: 'integer',
        required: true,
        description: 'Nominal total dalam IDR (1.000 s.d. 50.000.000), termasuk kode unik bila aktif.',
      },
      {
        name: 'staticPayload',
        type: 'string',
        required: false,
        description: 'String QRIS statis merchant (maks 1024 karakter). Bila kosong, menggunakan template demo.',
      },
      {
        name: 'referenceId',
        type: 'string',
        required: false,
        description: 'Nomor invoice / referensi tagihan (disisipkan ke EMVCo Tag 62 subtag 05).',
      },
    ],
    sampleBody: {
      amount: 50127,
      referenceId: 'ARP-20261227-A1B2C3',
      staticPayload: DEFAULT_DEMO_STATIC_QRIS,
    },
    sampleResponse: {
      ok: true,
      data: {
        dynamicPayload: '00020101021226...',
        qrDataUrl: 'data:image/png;base64,...',
        amount: 50127,
        merchantName: 'ARUSPAY DEMO STORE',
        merchantCity: 'JAKARTA SELATAN',
        nmid: 'ID1026000000001',
        crc: '9AF9',
        pointOfInitiation: 'dynamic',
        isDemoTemplate: true,
      },
    },
  },
  {
    id: 'qris-parse',
    group: 'QRIS Dinamis',
    method: 'POST',
    path: '/api/v1/qris/parse',
    title: 'Inspeksi & Validasi QRIS',
    summary:
      'Mengurai seluruh struktur TLV EMVCo dari string QRIS statis atau dinamis serta memverifikasi kecocokan checksum CRC16-CCITT.',
    headers: [
      { name: 'Content-Type', type: 'string', required: true, description: 'application/json' },
    ],
    bodyParams: [
      {
        name: 'payload',
        type: 'string',
        required: true,
        description: 'String QRIS mentah (maks 1024 karakter).',
      },
    ],
    sampleBody: {
      payload: DEFAULT_DEMO_STATIC_QRIS,
    },
    sampleResponse: {
      ok: true,
      data: {
        valid: true,
        crcValid: true,
        pointOfInitiation: 'static',
        merchantName: 'ARUSPAY DEMO STORE',
        merchantCity: 'JAKARTA SELATAN',
        countryCode: 'ID',
        currency: '360',
        nmid: 'ID1026000000001',
      },
    },
  },
  {
    id: 'qrista-webhook',
    group: 'Qrista Webhook',
    method: 'POST',
    path: '/api/webhook/qris-paid',
    title: 'Terima Notifikasi Qrista',
    summary:
      'Endpoint penerima HTTP POST untuk aplikasi Android Qrista (juga tersedia pada alias /api/v1/qrista/webhook). Mendukung teks notifikasi mentah maupun payload JSON standar.',
    headers: [
      { name: 'Content-Type', type: 'string', required: true, description: 'application/json' },
      {
        name: 'X-Qrista-Token',
        type: 'string',
        required: true,
        description:
          'Token rahasia merchant (qrs_live_..., min 16 karakter). Juga mendukung Authorization: Bearer, X-API-Key, X-Webhook-Token, atau query ?token=...',
      },
      {
        name: 'X-Qrista-Expected-Hash',
        type: 'string',
        required: false,
        description: 'Opsional: hash SHA-256 token untuk verifikasi timing-safe tambahan.',
      },
    ],
    bodyParams: [
      {
        name: 'packageName',
        type: 'string',
        required: false,
        description: 'Nama paket Android (misal: com.bca.merchant, com.gojek.partner, id.dana).',
      },
      {
        name: 'title',
        type: 'string',
        required: false,
        description: 'Judul notifikasi status bar Android.',
      },
      {
        name: 'text',
        type: 'string',
        required: false,
        description: 'Isi teks notifikasi (alias: message atau body).',
      },
      {
        name: 'merchant',
        type: 'string',
        required: false,
        description: 'Nama merchant eksplisit bila sudah diparsing Qrista.',
      },
      {
        name: 'amount',
        type: 'integer',
        required: false,
        description: 'Nominal IDR eksplisit (bila kosong, diekstrak otomatis dari teks).',
      },
      {
        name: 'customer',
        type: 'string',
        required: false,
        description: 'Nama pelanggan/pengirim (alias: sender).',
      },
    ],
    sampleBody: {
      packageName: 'com.bca.merchant',
      title: 'BCA Merchant: QRIS Berhasil',
      text: 'Pembayaran QRIS Rp 75.000 dari Budi Santoso diterima.',
    },
    sampleResponse: {
      ok: true,
      message: 'Pembayaran QRIS diterima dan diparsing otomatis.',
      payload: {
        event: 'qris.payment_received',
        merchant: 'BCA Merchant QRIS',
        amount: 75000,
        customer: 'Budi Santoso',
        status: 'SETTLED',
      },
    },
    sampleTestToken: 'qrs_live_docs_demo_token_1234',
  },
  {
    id: 'qrista-parse',
    group: 'Qrista Webhook',
    method: 'POST',
    path: '/api/v1/qrista/parse-notif',
    title: 'Uji Parsing Notifikasi',
    summary:
      'Menguji ekstraksi kanal aplikasi, nominal Rupiah, dan nama pelanggan dari teks notifikasi merchant tanpa menyimpannya ke kotak masuk.',
    headers: [
      { name: 'Content-Type', type: 'string', required: true, description: 'application/json' },
    ],
    bodyParams: [
      { name: 'packageName', type: 'string', required: false, description: 'Nama paket Android.' },
      { name: 'title', type: 'string', required: false, description: 'Judul notifikasi.' },
      { name: 'text', type: 'string', required: true, description: 'Teks notifikasi pembayaran.' },
    ],
    sampleBody: {
      packageName: 'com.gojek.partner',
      title: 'GoBiz: Pembayaran QRIS Masuk',
      text: 'Pembayaran QRIS GoPay Rp 35.000 dari Siti Rahma berhasil.',
    },
    sampleResponse: {
      ok: true,
      data: {
        source: 'QRIS',
        appLabel: 'GoBiz',
        amount: 35000,
        sender: 'Siti Rahma',
        confidence: 'high',
        standardPayload: {
          event: 'qris.payment_received',
          merchant: 'GoBiz QRIS',
          amount: 35000,
          customer: 'Siti Rahma',
          status: 'SETTLED',
        },
      },
    },
  },
  {
    id: 'qrista-inbox',
    group: 'Qrista Webhook',
    method: 'GET',
    path: '/api/v1/qrista/inbox',
    title: 'Ambil Kotak Masuk Qrista',
    summary:
      'Mengambil daftar event pembayaran QRIS terbaru yang dikirim aplikasi Qrista Android untuk bucket token yang terautentikasi (maks 50 event terbaru).',
    headers: [
      {
        name: 'X-Qrista-Token',
        type: 'string',
        required: true,
        description: 'Token rahasia merchant yang sama dengan saat pengiriman webhook.',
      },
    ],
    bodyParams: [],
    sampleResponse: {
      ok: true,
      count: 1,
      data: [
        {
          id: 'qevt_1766836800_ab12cd34',
          event: 'qris.payment_received',
          merchant: 'BCA Merchant QRIS',
          amount: 75000,
          sender: 'Budi Santoso',
          status: 'SETTLED',
        },
      ],
    },
    sampleTestToken: 'qrs_live_docs_demo_token_1234',
  },
  {
    id: 'qrista-token',
    group: 'Qrista Webhook',
    method: 'POST',
    path: '/api/v1/qrista/token',
    title: 'Buat Token Rahasia Qrista',
    summary:
      'Menghasilkan token rahasia acak kriptografis (qrs_live_...) beserta preview dan hash SHA-256 untuk disimpan di database.',
    headers: [],
    bodyParams: [],
    sampleResponse: {
      ok: true,
      data: {
        token: 'qrs_live_••••••••',
        tokenPrefix: 'qrs_live_ab12cd••••xy9z',
        tokenHash: 'sha256_hex_digest...',
      },
    },
  },
  {
    id: 'qrista-monitor',
    group: 'Qrista Webhook',
    method: 'GET',
    path: '/api/v1/qrista/monitor',
    title: 'Monitor Kiriman Webhook',
    summary:
      'Mengambil riwayat 100 request HTTP terbaru yang menembak /api/webhook/qris-paid (termasuk 200 OK, 4xx, dan GET probe) dengan token dan IP tersamar. Gunakan DELETE /api/v1/qrista/monitor untuk membersihkan log.',
    headers: [],
    bodyParams: [],
    sampleResponse: {
      ok: true,
      summary: {
        total: 1,
        accepted: 1,
        failed: 0,
        probes: 0,
        lastHitAt: '2026-12-27T07:20:00.000Z',
        serverTime: '2026-12-27T07:20:02.000Z',
      },
      data: [
        {
          id: 'req_1766848800_a1b2c3',
          method: 'POST',
          path: '/api/webhook/qris-paid',
          httpStatus: 200,
          outcome: 'accepted',
          hasToken: true,
          tokenPreview: 'qrs_live_••••1234',
          sourceIp: '36.73.•••.•••',
          message: 'Pembayaran QRIS diterima dan diparsing otomatis.',
        },
      ],
    },
  },
  {
    id: 'keys-generate',
    group: 'API Key & Callback',
    method: 'POST',
    path: '/api/v1/keys/generate',
    title: 'Buat API Key & Webhook Secret',
    summary:
      'Menghasilkan pasangan API Key merchant (ap_live_...) dan Webhook Signing Secret (whsec_...) lengkap dengan hash SHA-256.',
    headers: [],
    bodyParams: [],
    sampleResponse: {
      ok: true,
      data: {
        apiKey: 'ap_live_••••••••',
        apiKeyPrefix: 'ap_live_ab12c••••9xyz',
        apiKeyHash: 'sha256_hex_digest...',
        webhookSecret: 'whsec_••••••••',
        webhookSecretPreview: 'whsec_ab12c••••9xyz',
      },
    },
  },
  {
    id: 'webhook-test',
    group: 'API Key & Callback',
    method: 'POST',
    path: '/api/v1/webhook/test',
    title: 'Uji Kirim Callback Webhook',
    summary:
      'Menandatangani payload event dengan HMAC-SHA256 (X-ArusPay-Signature) dan mengirim HTTP POST ke URL tujuan dengan proteksi anti-SSRF.',
    headers: [
      { name: 'Content-Type', type: 'string', required: true, description: 'application/json' },
    ],
    bodyParams: [
      {
        name: 'targetUrl',
        type: 'string',
        required: false,
        description: 'URL tujuan HTTPS/HTTP publik (kosongkan untuk simulasi dry-run).',
      },
      {
        name: 'event',
        type: 'string',
        required: false,
        description: 'Salah satu dari: deposit.paid, deposit.expired, atau webhook.test.',
      },
      {
        name: 'invoiceId',
        type: 'string',
        required: false,
        description: 'ID invoice contoh (maks 64 karakter).',
      },
      {
        name: 'amount',
        type: 'integer',
        required: false,
        description: 'Nominal transaksi simulasi dalam IDR.',
      },
    ],
    sampleBody: {
      targetUrl: '',
      event: 'deposit.paid',
      invoiceId: 'ARP-20261227-DOC01',
      amount: 50127,
    },
    sampleResponse: {
      ok: true,
      delivered: false,
      httpStatus: 200,
      signature: 'hmac_sha256_hex...',
      responseSummary: 'Simulasi dry-run berhasil (URL webhook belum diisi).',
    },
  },
  {
    id: 'health',
    group: 'Sistem',
    method: 'GET',
    path: '/api/health',
    title: 'Cek Kesehatan Server',
    summary: 'Endpoint ringan untuk memastikan layanan gateway sedang aktif, dilengkapi info uptime dan waktu heartbeat cron terakhir.',
    headers: [],
    bodyParams: [],
    sampleResponse: {
      status: 'ok',
      service: 'aruspay-gateway',
      uptimeSeconds: 3600,
      lastCronAt: '2026-12-27T07:35:00.000Z',
      timestamp: '2026-12-27T07:40:00.000Z',
    },
  },
  {
    id: 'cron-heartbeat',
    group: 'Sistem',
    method: 'POST',
    path: '/api/v1/cron/heartbeat',
    title: 'Cronjob Keep-Alive Heartbeat',
    summary:
      'Dipanggil otomatis setiap 5 menit oleh GitHub Actions (.github/workflows/keepalive-cron.yml) atau layanan cron eksternal (cron-job.org / UptimeRobot) untuk menjaga server hangat dan membersihkan cache memori lama (>24 jam).',
    headers: [
      {
        name: 'X-Cron-Secret',
        type: 'string',
        required: false,
        description: 'Wajib hanya jika env CRON_SECRET diaktifkan di server.',
      },
      {
        name: 'X-Cron-Source',
        type: 'string',
        required: false,
        description: 'Label sumber cron (contoh: github-actions, cron-job.org).',
      },
    ],
    bodyParams: [
      {
        name: 'source',
        type: 'string',
        required: false,
        description: 'Alternatif nama sumber cronjob.',
      },
    ],
    sampleBody: {
      source: 'github-actions',
    },
    sampleResponse: {
      ok: true,
      message: 'Heartbeat diterima. Server aktif dan pembersihan memori selesai.',
      uptimeSeconds: 3600,
      prunedBuckets: 0,
    },
  },
  {
    id: 'cron-status',
    group: 'Sistem',
    method: 'GET',
    path: '/api/v1/cron/status',
    title: 'Status Uptime & Riwayat Cron',
    summary: 'Mengambil uptime server, jumlah heartbeat yang diterima, status proteksi CRON_SECRET, dan 20 ping terbaru.',
    headers: [],
    bodyParams: [],
    sampleResponse: {
      ok: true,
      uptimeSeconds: 3600,
      totalPings: 12,
      lastPingSource: 'github-actions',
      secretProtected: false,
      recentPings: [],
    },
  },
];

const GROUPS: Array<EndpointSpec['group']> = [
  'QRIS Dinamis',
  'Qrista Webhook',
  'API Key & Callback',
  'Sistem',
];

function buildCodeSnippet(lang: 'curl' | 'node' | 'php', ep: EndpointSpec, baseUrl: string): string {
  const fullUrl = `${baseUrl}${ep.path}`;
  const hasToken = ep.headers.some((h) => h.name === 'X-Qrista-Token');
  const bodyStr = ep.sampleBody ? JSON.stringify(ep.sampleBody, null, 2) : '';

  if (lang === 'curl') {
    const lines = [`curl -X ${ep.method} "${fullUrl}"`];
    if (ep.method === 'POST' && ep.sampleBody) {
      lines.push(`  -H "Content-Type: application/json"`);
    }
    if (hasToken) {
      lines.push(`  -H "X-Qrista-Token: qrs_live_TOKEN_ANDA"`);
    }
    if (bodyStr) {
      lines.push(`  -d '${bodyStr}'`);
    }
    return lines.join(' \\\n');
  }

  if (lang === 'node') {
    const headerEntries: string[] = [];
    if (ep.method === 'POST' && ep.sampleBody) {
      headerEntries.push(`    'Content-Type': 'application/json',`);
    }
    if (hasToken) {
      headerEntries.push(`    'X-Qrista-Token': process.env.QRISTA_TOKEN,`);
    }
    const headersBlock =
      headerEntries.length > 0 ? `  headers: {\n${headerEntries.join('\n')}\n  },\n` : '';
    const bodyBlock = bodyStr ? `  body: JSON.stringify(${bodyStr}),\n` : '';
    return `const res = await fetch('${fullUrl}', {\n  method: '${ep.method}',\n${headersBlock}${bodyBlock}});\nconst data = await res.json();\nconsole.log(data);`;
  }

  // PHP
  const phpHeaders: string[] = [];
  if (ep.method === 'POST' && ep.sampleBody) {
    phpHeaders.push(`    'Content-Type: application/json',`);
  }
  if (hasToken) {
    phpHeaders.push(`    'X-Qrista-Token: ' . getenv('QRISTA_TOKEN'),`);
  }
  const chLines = [
    `$ch = curl_init('${fullUrl}');`,
    `curl_setopt_array($ch, [`,
    `  CURLOPT_RETURNTRANSFER => true,`,
  ];
  if (ep.method === 'POST') {
    chLines.push(`  CURLOPT_POST => true,`);
  }
  if (phpHeaders.length > 0) {
    chLines.push(`  CURLOPT_HTTPHEADER => [\n${phpHeaders.join('\n')}\n  ],`);
  }
  if (bodyStr) {
    chLines.push(`  CURLOPT_POSTFIELDS => json_encode(json_decode('${bodyStr.replace(/'/g, "\\'")}', true)),`);
  }
  chLines.push(`]);`);
  chLines.push(`$response = curl_exec($ch);`);
  chLines.push(`print_r(json_decode($response, true));`);
  return chLines.join('\n');
}

interface ApiDocsViewProps {
  embeddedInDashboard?: boolean;
  onBackHome?: () => void;
  onEnterDashboard?: () => void;
}

export function ApiDocsView({
  embeddedInDashboard = false,
  onBackHome,
  onEnterDashboard,
}: ApiDocsViewProps) {
  const [activeId, setActiveId] = useState<string>(ENDPOINTS[0].id);
  const [codeLang, setCodeLang] = useState<'curl' | 'node' | 'php'>('curl');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [liveResponse, setLiveResponse] = useState<{
    endpointId: string;
    status: number;
    body: string;
    durationMs: number;
  } | null>(null);

  const baseUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://aruspay.id';

  const activeEp = ENDPOINTS.find((e) => e.id === activeId) || ENDPOINTS[0];
  const snippet = buildCodeSnippet(codeLang, activeEp, baseUrl);

  const copyValue = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleTryLive = async (ep: EndpointSpec) => {
    setTesting(true);
    const start = performance.now();
    try {
      const headers: Record<string, string> = {
        'X-ArusPay-Source': 'api-docs',
      };
      if (ep.method === 'POST' && ep.sampleBody) {
        headers['Content-Type'] = 'application/json';
      }
      if (ep.sampleTestToken) {
        headers['X-Qrista-Token'] = ep.sampleTestToken;
      }

      const res = await fetch(ep.path, {
        method: ep.method,
        headers,
        body: ep.method === 'POST' && ep.sampleBody ? JSON.stringify(ep.sampleBody) : undefined,
      });

      const text = await res.text();
      let formatted = text;
      try {
        const parsed = JSON.parse(text) as Record<string, unknown>;
        // Truncate massive base64 QR data URL in display preview for readability
        if (
          parsed &&
          typeof parsed === 'object' &&
          parsed.data &&
          typeof parsed.data === 'object' &&
          'qrDataUrl' in parsed.data &&
          typeof (parsed.data as Record<string, unknown>).qrDataUrl === 'string'
        ) {
          const cloned = {
            ...parsed,
            data: {
              ...(parsed.data as Record<string, unknown>),
              qrDataUrl: `${String((parsed.data as Record<string, unknown>).qrDataUrl).slice(0, 64)}... (dipersingkat)`,
            },
          };
          formatted = JSON.stringify(cloned, null, 2);
        } else {
          formatted = JSON.stringify(parsed, null, 2);
        }
      } catch {
        formatted = text.slice(0, 1200);
      }

      setLiveResponse({
        endpointId: ep.id,
        status: res.status,
        body: formatted,
        durationMs: Math.round(performance.now() - start),
      });
    } catch (err) {
      setLiveResponse({
        endpointId: ep.id,
        status: 0,
        body: JSON.stringify(
          { ok: false, error: err instanceof Error ? err.message : 'Gagal menghubungi server.' },
          null,
          2
        ),
        durationMs: Math.round(performance.now() - start),
      });
    } finally {
      setTesting(false);
    }
  };

  const content = (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
            Dokumentasi REST API
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 max-w-2xl">
            Referensi lengkap seluruh endpoint ArusPay untuk konversi QRIS dinamis, penerimaan webhook notifikasi Qrista, dan pengujian callback HMAC-SHA256.
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg px-3.5 py-2 flex items-center gap-3 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Base URL</p>
            <p className="font-mono text-xs font-medium text-slate-900 truncate max-w-[260px]">
              {baseUrl}
            </p>
          </div>
          <button
            type="button"
            onClick={() => copyValue(baseUrl, 'base-url')}
            className="text-slate-600 hover:text-slate-900 cursor-pointer shrink-0"
            aria-label="Salin Base URL"
          >
            {copiedKey === 'base-url' ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Main Split: Endpoint Index + Detail Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Navigation */}
        <aside className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl p-4 space-y-5 lg:sticky lg:top-20">
          {GROUPS.map((group) => {
            const items = ENDPOINTS.filter((e) => e.group === group);
            return (
              <div key={group}>
                <p className="px-2.5 text-xs font-semibold text-slate-500 mb-1.5">
                  {group}
                </p>
                <div className="space-y-1">
                  {items.map((ep) => {
                    const isActive = ep.id === activeEp.id;
                    return (
                      <button
                        key={ep.id}
                        type="button"
                        onClick={() => setActiveId(ep.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-blue-50 text-blue-950'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span
                          className={`font-mono text-[10px] font-bold w-10 shrink-0 ${
                            ep.method === 'POST' ? 'text-blue-800' : 'text-emerald-700'
                          }`}
                        >
                          {ep.method}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium truncate">{ep.title}</span>
                          <span className="block font-mono text-[10px] text-slate-500 truncate">
                            {ep.path}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </aside>

        {/* Right Detail */}
        <div className="lg:col-span-8 space-y-6 min-w-0">
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 font-mono text-xs">
                  <span
                    className={`font-bold ${
                      activeEp.method === 'POST' ? 'text-blue-800' : 'text-emerald-700'
                    }`}
                  >
                    {activeEp.method}
                  </span>
                  <span className="text-slate-900 font-semibold break-all">{activeEp.path}</span>
                </div>
                <h2 className="mt-2 font-display text-xl font-bold text-slate-900">
                  {activeEp.title}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">
                  {activeEp.summary}
                </p>
              </div>
              <button
                type="button"
                disabled={testing}
                onClick={() => void handleTryLive(activeEp)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{testing ? 'Memanggil...' : 'Coba Langsung'}</span>
              </button>
            </div>

            {/* Headers Table */}
            {activeEp.headers.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-800 mb-2.5">Header</h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs min-w-[460px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                        <th className="py-2.5 px-4">Nama</th>
                        <th className="py-2.5 px-4">Wajib</th>
                        <th className="py-2.5 px-4">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeEp.headers.map((h) => (
                        <tr key={h.name}>
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {h.name}
                          </td>
                          <td className={`py-2.5 px-4 whitespace-nowrap font-medium ${h.required ? 'text-slate-900' : 'text-slate-500'}`}>
                            {h.required ? 'Ya' : 'Opsional'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{h.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Request Body Params */}
            {activeEp.bodyParams.length > 0 && (
              <div>
                <h3 className="text-xs font-semibold text-slate-800 mb-2.5">Parameter Body JSON</h3>
                <div className="overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs min-w-[480px]">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-medium">
                        <th className="py-2.5 px-4">Field</th>
                        <th className="py-2.5 px-4">Tipe</th>
                        <th className="py-2.5 px-4">Wajib</th>
                        <th className="py-2.5 px-4">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {activeEp.bodyParams.map((p) => (
                        <tr key={p.name}>
                          <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                            {p.name}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                            {p.type}
                          </td>
                          <td className={`py-2.5 px-4 whitespace-nowrap font-medium ${p.required ? 'text-slate-900' : 'text-slate-500'}`}>
                            {p.required ? 'Ya' : 'Opsional'}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{p.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Code Example */}
            <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden text-slate-100">
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-4">
                <div className="flex items-center gap-1">
                  {(['curl', 'node', 'php'] as const).map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      onClick={() => setCodeLang(lang)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer transition-colors ${
                        codeLang === lang
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {lang === 'curl' ? 'cURL' : lang === 'node' ? 'Node.js' : 'PHP'}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => copyValue(snippet, `snip-${activeEp.id}`)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedKey === `snip-${activeEp.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === `snip-${activeEp.id}` ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
              <pre className="p-5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{snippet}</code>
              </pre>
            </div>

            {/* Live Response OR Sample Response */}
            <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden text-slate-100">
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-4 text-xs">
                <span className="font-medium text-slate-300">
                  {liveResponse?.endpointId === activeEp.id
                    ? 'Respons Langsung Server'
                    : 'Contoh Respons JSON'}
                </span>
                <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                  {liveResponse?.endpointId === activeEp.id
                    ? `HTTP ${liveResponse.status} · ${liveResponse.durationMs} ms`
                    : '200 OK'}
                </span>
              </div>
              <pre className="p-5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed max-h-80">
                <code>
                  {liveResponse?.endpointId === activeEp.id
                    ? liveResponse.body
                    : JSON.stringify(activeEp.sampleResponse, null, 2)}
                </code>
              </pre>
            </div>
          </div>

          {/* HTTP Status & Signature Verification */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Kode Status HTTP
              </h3>
              <dl className="divide-y divide-slate-100 text-xs">
                <div className="py-2 flex justify-between gap-4">
                  <dt className="font-mono font-semibold text-emerald-700">200 OK</dt>
                  <dd className="text-slate-600 text-right">Permintaan berhasil diproses</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="font-mono font-semibold text-amber-700">400 Bad Request</dt>
                  <dd className="text-slate-600 text-right">Nominal, payload QRIS, atau URL tidak valid</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="font-mono font-semibold text-red-700">401 Unauthorized</dt>
                  <dd className="text-slate-600 text-right">Header X-Qrista-Token tidak dikirim</dd>
                </div>
                <div className="py-2 flex justify-between gap-4">
                  <dt className="font-mono font-semibold text-red-700">403 Forbidden</dt>
                  <dd className="text-slate-600 text-right">Token tidak cocok dengan hash merchant</dd>
                </div>
              </dl>
            </div>

            <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Verifikasi Signature Webhook
              </h3>
              <p className="text-xs text-slate-600 leading-relaxed">
                Setiap callback keluar membawa header{' '}
                <span className="font-mono text-slate-900">X-ArusPay-Signature</span> dengan format{' '}
                <span className="font-mono text-slate-900">sha256=&lt;hex&gt;</span>. Hitung ulang HMAC-SHA256 atas raw body JSON menggunakan Webhook Secret Anda dan bandingkan dengan <span className="font-mono text-slate-900">timingSafeEqual</span> / <span className="font-mono text-slate-900">hash_equals</span>.
              </p>
              <p className="text-xs text-slate-500">
                Pengiriman callback dilindungi validasi anti-SSRF (memblokir IP privat, loopback, dan host lokal).
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  if (embeddedInDashboard) {
    return content;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={onBackHome}
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
          >
            ArusPay
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Beranda</span>
            </button>
            <span className="text-slate-900 font-semibold whitespace-nowrap shrink-0">
              Dokumentasi API
            </span>
          </nav>

          <button
            type="button"
            onClick={onEnterDashboard}
            className="px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Masuk Dashboard
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-12">{content}</main>
    </div>
  );
}
