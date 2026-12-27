import { useState } from 'react';
import { Check, Copy, KeyRound, Send } from 'lucide-react';
import type { MerchantProfile, WebhookLogRecord } from '../types';
import { CronStatusPanel } from './CronStatusPanel';

interface ApiWebhookViewProps {
  merchant: MerchantProfile;
  webhookLogs: WebhookLogRecord[];
  onSaveWebhookUrl: (url: string) => Promise<void>;
  onRotateKeys: () => Promise<{
    apiKey: string;
    apiKeyPrefix: string;
    webhookSecret: string;
    webhookSecretPreview: string;
  }>;
  onTestWebhook: (targetUrl: string, secretHint?: string) => Promise<{
    delivered: boolean;
    httpStatus: number;
    signature: string;
    responseSummary: string;
  }>;
}

const SNIPPETS: Record<'curl' | 'php' | 'node' | 'wa' | 'tg', { label: string; code: string }> = {
  curl: {
    label: 'cURL',
    code: `curl -X POST https://api.aruspay.id/v1/qris/generate \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -d '{
    "amount": 50127,
    "reference_id": "ARP-20261226-ORDER1",
    "static_payload": "00020101021126..."
  }'`,
  },
  php: {
    label: 'PHP (cPanel)',
    code: `<?php
// Verifikasi callback webhook ArusPay di sisi server PHP
$rawBody = file_get_contents('php://input');
$sigHeader = $_SERVER['HTTP_X_ARUSPAY_SIGNATURE'] ?? '';
$expected = 'sha256=' . hash_hmac('sha256', $rawBody, getenv('ARUSPAY_WEBHOOK_SECRET'));

if (!hash_equals($expected, $sigHeader)) {
  http_response_code(401);
  exit('Invalid signature');
}

$event = json_decode($rawBody, true);
if (($event['event'] ?? '') === 'deposit.paid') {
  // Tandai order $event['invoice_id'] sebagai LUNAS di database Anda
}
http_response_code(200);
echo 'OK';`,
  },
  node: {
    label: 'Node.js',
    code: `import crypto from 'crypto';

app.post('/webhook/aruspay', express.raw({ type: 'application/json' }), (req, res) => {
  const sig = req.get('X-ArusPay-Signature') || '';
  const expected = 'sha256=' + crypto
    .createHmac('sha256', process.env.ARUSPAY_WEBHOOK_SECRET)
    .update(req.body)
    .digest('hex');

  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return res.status(401).send('Invalid signature');
  }

  const event = JSON.parse(req.body.toString('utf8'));
  if (event.event === 'deposit.paid') {
    // Proses pengiriman produk / top-up saldo
  }
  return res.status(200).json({ ok: true });
});`,
  },
  wa: {
    label: 'Bot WA (Baileys)',
    code: `// Contoh pembuatan QRIS dinamis di bot WhatsApp
const res = await fetch('/api/v1/qris/generate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    amount: totalWithUniqueCode,
    referenceId: invoiceId,
    staticPayload: process.env.MERCHANT_STATIC_QRIS,
  }),
});
const { data } = await res.json();
const base64 = data.qrDataUrl.replace(/^data:image\\/png;base64,/, '');
await sock.sendMessage(jid, {
  image: Buffer.from(base64, 'base64'),
  caption: \`Silakan scan QRIS sebesar Rp \${totalWithUniqueCode.toLocaleString('id-ID')}\`,
});`,
  },
  tg: {
    label: 'Bot Telegram',
    code: `// Kirim invoice QRIS dinamis ke pengguna Telegram
const { data } = await fetch('/api/v1/qris/generate', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    amount: 25148,
    referenceId: 'ARP-20261226-TG01',
    staticPayload: process.env.MERCHANT_STATIC_QRIS,
  }),
}).then((r) => r.json());

await bot.sendPhoto(chatId, Buffer.from(data.qrDataUrl.split(',')[1], 'base64'), {
  caption: 'Nominal terkunci: Rp 25.148\\nInvoice: ARP-20261226-TG01',
});`,
  },
};

export function ApiWebhookView({
  merchant,
  webhookLogs,
  onSaveWebhookUrl,
  onRotateKeys,
  onTestWebhook,
}: ApiWebhookViewProps) {
  const [webhookUrl, setWebhookUrl] = useState(merchant.webhookUrl || '');
  const [freshSecrets, setFreshSecrets] = useState<{
    apiKey: string;
    webhookSecret: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'curl' | 'php' | 'node' | 'wa' | 'tg'>('curl');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState(false);
  const [busyWebhook, setBusyWebhook] = useState(false);
  const [busySave, setBusySave] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const copyValue = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const handleRotateKeys = async () => {
    setFeedback(null);
    setBusyKey(true);
    try {
      const res = await onRotateKeys();
      setFreshSecrets({ apiKey: res.apiKey, webhookSecret: res.webhookSecret });
      setFeedback({
        type: 'ok',
        text: 'API key dan webhook secret baru telah dibuat. Segera salin karena hanya ditampilkan sekali.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat API key.',
      });
    } finally {
      setBusyKey(false);
    }
  };

  const handleSaveUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const trimmed = webhookUrl.trim();
    if (trimmed && !/^https?:\/\/.+/i.test(trimmed)) {
      setFeedback({ type: 'err', text: 'URL webhook harus diawali http:// atau https://.' });
      return;
    }
    setBusySave(true);
    try {
      await onSaveWebhookUrl(trimmed);
      setFeedback({ type: 'ok', text: 'URL webhook callback berhasil disimpan.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan URL webhook.',
      });
    } finally {
      setBusySave(false);
    }
  };

  const handleSendTest = async () => {
    setFeedback(null);
    setBusyWebhook(true);
    try {
      const result = await onTestWebhook(webhookUrl.trim(), freshSecrets?.webhookSecret);
      setFeedback({
        type: result.delivered || !webhookUrl.trim() ? 'ok' : 'err',
        text: `${result.responseSummary} (Signature: sha256=${result.signature.slice(0, 16)}...)`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim webhook uji coba.',
      });
    } finally {
      setBusyWebhook(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          API & Webhook
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Kelola kredensial REST API, atur URL callback HTTPS dengan tanda tangan HMAC-SHA256, dan uji pengiriman event langsung.
        </p>
      </div>

      {feedback && (
        <p
          className={`text-xs rounded-lg px-4 py-3 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </p>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        {/* Credentials Card */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                Kredensial Integrasi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Database hanya menyimpan hash SHA-256 dan pratinjau kunci untuk keamanan merchant.
              </p>
            </div>
            <button
              type="button"
              disabled={busyKey}
              onClick={() => void handleRotateKeys()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>{merchant.apiKeyPrefix ? 'Putar Kunci' : 'Buat API Key'}</span>
            </button>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-4 text-xs">
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">API Key Aktif</span>
              <span className="font-mono text-slate-900">
                {merchant.apiKeyPrefix || 'Belum dibuat'}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="text-slate-500">Webhook Signing Secret</span>
              <span className="font-mono text-slate-900">
                {merchant.webhookSecretPreview || 'Belum dibuat'}
              </span>
            </div>
          </div>

          {freshSecrets && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
              <p className="text-xs font-semibold text-amber-900">
                Simpan sekarang — hanya tampil satu kali di sesi ini
              </p>
              <div className="space-y-2">
                <div>
                  <p className="text-[11px] text-amber-800">API Key Baru</p>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="flex-1 text-[11px] font-mono bg-white border border-amber-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                      {freshSecrets.apiKey}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyValue(freshSecrets.apiKey, 'fresh-api')}
                      className="p-2 bg-white border border-amber-200 rounded text-slate-700 hover:bg-amber-100 cursor-pointer"
                      aria-label="Salin API Key"
                    >
                      {copiedId === 'fresh-api' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-[11px] text-amber-800">Webhook Secret Baru</p>
                  <div className="mt-1 flex items-center gap-2">
                    <code className="flex-1 text-[11px] font-mono bg-white border border-amber-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                      {freshSecrets.webhookSecret}
                    </code>
                    <button
                      type="button"
                      onClick={() => copyValue(freshSecrets.webhookSecret, 'fresh-wh')}
                      className="p-2 bg-white border border-amber-200 rounded text-slate-700 hover:bg-amber-100 cursor-pointer"
                      aria-label="Salin Webhook Secret"
                    >
                      {copiedId === 'fresh-wh' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Webhook URL Config */}
        <form
          onSubmit={(e) => void handleSaveUrl(e)}
          className="xl:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
        >
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Endpoint Webhook Callback
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Server ArusPay memblokir alamat lokal/privat dan menandatangani setiap body JSON dengan HMAC-SHA256.
            </p>
          </div>

          <div>
            <label htmlFor="wh-url" className="block text-xs font-medium text-slate-600">
              URL Tujuan (HTTPS disarankan)
            </label>
            <input
              id="wh-url"
              type="url"
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://tokoanda.com/api/webhook/aruspay"
              maxLength={500}
              className="mt-1.5 w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={busySave}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              {busySave ? 'Menyimpan...' : 'Simpan URL'}
            </button>
            <button
              type="button"
              disabled={busyWebhook}
              onClick={() => void handleSendTest()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{busyWebhook ? 'Mengirim...' : 'Uji Callback Webhook'}</span>
            </button>
          </div>
        </form>
      </div>

      {/* Integration Code Snippets */}
      <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden text-slate-100">
        <div className="px-4 py-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-1 overflow-x-auto">
            {(Object.keys(SNIPPETS) as Array<keyof typeof SNIPPETS>).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === key
                    ? 'bg-slate-800 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {SNIPPETS[key].label}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => copyValue(SNIPPETS[activeTab].code, `snip-${activeTab}`)}
            className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
          >
            {copiedId === `snip-${activeTab}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedId === `snip-${activeTab}` ? 'Disalin' : 'Salin kode'}</span>
          </button>
        </div>
        <pre className="p-6 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
          <code>{SNIPPETS[activeTab].code}</code>
        </pre>
      </div>

      {/* 24/7 GitHub Actions + Firebase + Cronjob Panel */}
      <CronStatusPanel />

      {/* Webhook Delivery Log Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Riwayat Pengiriman Webhook
          </h2>
        </div>
        {webhookLogs.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            Belum ada log pengiriman webhook. Klik tombol Uji Callback Webhook untuk mencoba.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Event</th>
                  <th className="py-3 px-6">Invoice</th>
                  <th className="py-3 px-6">HTTP</th>
                  <th className="py-3 px-6">Ringkasan</th>
                  <th className="py-3 px-6">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {webhookLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-6 font-mono font-medium text-slate-900 whitespace-nowrap">
                      {log.event}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-slate-600 whitespace-nowrap">
                      {log.invoiceId || '-'}
                    </td>
                    <td
                      className={`py-3.5 px-6 font-mono font-semibold whitespace-nowrap ${
                        log.delivered ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {log.httpStatus > 0 ? log.httpStatus : 'Gagal'}
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 max-w-[300px] truncate">
                      {log.responseSummary}
                    </td>
                    <td className="py-3.5 px-6 text-slate-500 tabular-nums whitespace-nowrap">
                      {log.createdAt?.toDate
                        ? log.createdAt.toDate().toLocaleString('id-ID', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
