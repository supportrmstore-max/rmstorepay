import { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { formatRupiah } from '../lib/qris';
import {
  QRISTA_SUPPORTED_APPS,
  parseQristaNotification,
} from '../lib/qrista';
import type {
  DepositRecord,
  MerchantProfile,
  PaymentChannel,
  QristaInboxEvent,
} from '../types';
import { QristaMonitorPanel } from './QristaMonitorPanel';

interface QristaViewProps {
  merchant: MerchantProfile;
  deposits: DepositRecord[];
  onSaveQristaConfig: (data: {
    qristaEnabled: boolean;
    qristaAutoMatch: boolean;
    qristaAllowedApps: string[];
  }) => Promise<void>;
  onRotateQristaToken: () => Promise<{
    token: string;
    tokenPrefix: string;
    tokenHash: string;
  }>;
  onProcessQristaPayment: (input: {
    source: PaymentChannel;
    amount: number;
    description: string;
  }) => Promise<{ matchedInvoiceId?: string }>;
}

const DEFAULT_SELECTED_APPS = [
  'bca_merchant',
  'gobiz',
  'dana_bisnis',
  'livin_merchant',
  'bri_merchant',
  'ovo',
  'shopeepartner',
];

const STANDARD_QRISTA_JSON_EXAMPLE = `{
  "event": "qris.payment_received",
  "merchant": "BCA Merchant QRIS",
  "amount": 75000,
  "customer": "Budi Santoso",
  "status": "SETTLED"
}`;

export function QristaView({
  merchant,
  deposits,
  onSaveQristaConfig,
  onRotateQristaToken,
  onProcessQristaPayment,
}: QristaViewProps) {
  const [enabled, setEnabled] = useState(merchant.qristaEnabled ?? true);
  const [autoMatch, setAutoMatch] = useState(merchant.qristaAutoMatch ?? true);
  const [selectedApps, setSelectedApps] = useState<string[]>(
    merchant.qristaAllowedApps && merchant.qristaAllowedApps.length > 0
      ? merchant.qristaAllowedApps
      : DEFAULT_SELECTED_APPS
  );

  const [freshToken, setFreshToken] = useState<string>('');
  const [manualInboxToken, setManualInboxToken] = useState<string>('');
  const [inboxEvents, setInboxEvents] = useState<QristaInboxEvent[]>([]);

  // Simulator state — defaulted to BCA Merchant example from Qrista spec
  const [selectedPresetId, setSelectedPresetId] = useState<string>('bca_merchant');
  const [simPackage, setSimPackage] = useState('com.bca.merchant');
  const [simTitle, setSimTitle] = useState('BCA Merchant: QRIS Berhasil');
  const [simText, setSimText] = useState(
    'Pembayaran QRIS Rp 75.000 dari Budi Santoso diterima.'
  );

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [busyToken, setBusyToken] = useState(false);
  const [busySim, setBusySim] = useState(false);
  const [busySync, setBusySync] = useState(false);
  const [monitorRefreshKey, setMonitorRefreshKey] = useState(0);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'info' | 'err'; text: string } | null>(null);

  const isDevPreview =
    typeof window !== 'undefined' &&
    window.location.hostname.startsWith('ais-dev-');

  const publicOrigin =
    typeof window !== 'undefined'
      ? isDevPreview
        ? window.location.origin.replace('://ais-dev-', '://ais-pre-')
        : window.location.origin
      : 'https://aruspay.id';

  const receiverUrl = `${publicOrigin}/api/webhook/qris-paid`;

  const pendingDeposits = useMemo(
    () => deposits.filter((d) => d.status === 'pending'),
    [deposits]
  );

  const liveParsed = useMemo(
    () =>
      parseQristaNotification({
        packageName: simPackage,
        title: simTitle,
        text: simText,
      }),
    [simPackage, simTitle, simText]
  );

  const liveStandardJson = useMemo(
    () =>
      liveParsed.standardPayload
        ? JSON.stringify(liveParsed.standardPayload, null, 2)
        : STANDARD_QRISTA_JSON_EXAMPLE,
    [liveParsed.standardPayload]
  );

  const activeToken = freshToken || manualInboxToken.trim();

  const copyValue = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  const toggleApp = (appId: string) => {
    setSelectedApps((prev) => {
      if (prev.includes(appId)) {
        return prev.filter((id) => id !== appId);
      }
      if (prev.length >= 10) return prev;
      return [...prev, appId];
    });
  };

  const applyPreset = (appId: string, amountOverride?: number, customerOverride?: string) => {
    const preset = QRISTA_SUPPORTED_APPS.find((a) => a.id === appId);
    if (!preset) return;
    setSelectedPresetId(appId);
    setSimPackage(preset.packageName);
    setSimTitle(preset.sampleTitle);
    const amount = amountOverride || (appId === 'bca_merchant' ? 75000 : appId === 'gobiz' ? 35000 : pendingDeposits[0]?.totalAmount || 50127);
    const formatted = amount.toLocaleString('id-ID');
    const customer = customerOverride || preset.sampleCustomer;
    setSimText(
      preset.sampleTemplate
        .replace('{AMOUNT}', formatted)
        .replace('{CUSTOMER}', customer)
    );
  };

  const handleSave = async () => {
    setFeedback(null);
    setSaving(true);
    try {
      await onSaveQristaConfig({
        qristaEnabled: enabled,
        qristaAutoMatch: autoMatch,
        qristaAllowedApps: selectedApps,
      });
      setFeedback({
        type: 'ok',
        text: 'Pengaturan listener Qrista berhasil disimpan.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan Qrista.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateToken = async () => {
    setFeedback(null);
    setBusyToken(true);
    try {
      const res = await onRotateQristaToken();
      setFreshToken(res.token);
      setManualInboxToken(res.token);
      setFeedback({
        type: 'ok',
        text: 'Token rahasia Qrista baru dibuat. Salin token ini ke aplikasi Qrista Android karena hanya tampil satu kali.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membuat token Qrista.',
      });
    } finally {
      setBusyToken(false);
    }
  };

  const handleSyncInbox = async () => {
    setFeedback(null);
    if (!activeToken || activeToken.length < 16) {
      setFeedback({
        type: 'err',
        text: 'Buat token Qrista baru atau tempel token aktif Anda terlebih dahulu untuk menarik notifikasi masuk.',
      });
      return;
    }

    setBusySync(true);
    try {
      const res = await fetch('/api/v1/qrista/inbox', {
        headers: { 'X-Qrista-Token': activeToken },
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: QristaInboxEvent[];
        error?: string;
      };
      if (!res.ok || !json.ok) {
        setFeedback({ type: 'err', text: json.error || 'Gagal menarik kotak masuk Qrista.' });
        return;
      }
      const events = json.data || [];
      setInboxEvents(events);
      setFeedback({
        type: 'info',
        text:
          events.length > 0
            ? `Berhasil memuat ${events.length} notifikasi QRIS terbaru dari endpoint /api/webhook/qris-paid.`
            : 'Belum ada notifikasi Qrista yang diterima server pada sesi ini.',
      });
    } catch {
      setFeedback({ type: 'err', text: 'Tidak dapat terhubung ke endpoint kotak masuk Qrista.' });
    } finally {
      setBusySync(false);
    }
  };

  const handleSimulateForward = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusySim(true);

    try {
      const testToken =
        activeToken || `qrs_test_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;

      const res = await fetch('/api/webhook/qris-paid', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Qrista-Token': testToken,
          'X-ArusPay-Source': 'simulator',
          ...(merchant.qristaTokenHash && activeToken
            ? { 'X-Qrista-Expected-Hash': merchant.qristaTokenHash }
            : {}),
        },
        body: JSON.stringify({
          packageName: simPackage.trim(),
          title: simTitle.trim(),
          text: simText.trim(),
          merchant: liveParsed.standardPayload?.merchant,
          customer: liveParsed.standardPayload?.customer,
          amount: liveParsed.amount ?? undefined,
          status: 'SETTLED',
          timestamp: Date.now(),
        }),
      });

      const json = (await res.json()) as {
        ok?: boolean;
        data?: QristaInboxEvent;
        error?: string;
      };

      if (!res.ok || !json.ok || !json.data) {
        setFeedback({ type: 'err', text: json.error || 'Endpoint Qrista menolak payload notifikasi.' });
        return;
      }

      const event = json.data;
      let matchedInvoiceId: string | undefined;

      if (autoMatch && event.amount !== null) {
        const result = await onProcessQristaPayment({
          source: event.source,
          amount: event.amount,
          description: `[Qrista · ${event.merchant || event.appLabel}] ${event.sender || event.text}`.slice(0, 200),
        });
        matchedInvoiceId = result.matchedInvoiceId;
      }

      setInboxEvents((prev) => [
        { ...event, processed: autoMatch && event.amount !== null, matchedInvoiceId },
        ...prev.slice(0, 29),
      ]);

      if (matchedInvoiceId) {
        setFeedback({
          type: 'ok',
          text: `Pembayaran ${event.merchant || event.appLabel} sebesar ${formatRupiah(event.amount || 0)} diterima dan otomatis melunasi invoice ${matchedInvoiceId}.`,
        });
      } else if (event.amount !== null && autoMatch) {
        setFeedback({
          type: 'info',
          text: `Event qris.payment_received (${formatRupiah(event.amount)}) diteruskan dan dicatat ke Mutasi Masuk sebagai Belum Cocok.`,
        });
      } else {
        setFeedback({
          type: 'info',
          text: 'Notifikasi diterima dan diurai, namun nominal Rupiah belum terdeteksi otomatis.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengirim simulasi Qrista.',
      });
    } finally {
      setBusySim(false);
      setMonitorRefreshKey((k) => k + 1);
    }
  };

  const handleProcessInboxItem = async (item: QristaInboxEvent) => {
    if (item.amount === null) return;
    setFeedback(null);
    try {
      const result = await onProcessQristaPayment({
        source: item.source,
        amount: item.amount,
        description: `[Qrista · ${item.merchant || item.appLabel}] ${item.sender || item.text}`.slice(0, 200),
      });
      setInboxEvents((prev) =>
        prev.map((ev) =>
          ev.id === item.id
            ? { ...ev, processed: true, matchedInvoiceId: result.matchedInvoiceId }
            : ev
        )
      );
      setFeedback({
        type: result.matchedInvoiceId ? 'ok' : 'info',
        text: result.matchedInvoiceId
          ? `Invoice ${result.matchedInvoiceId} berhasil dilunasi otomatis dari notifikasi Qrista.`
          : `Mutasi ${formatRupiah(item.amount)} dicatat sebagai Belum Cocok.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memproses notifikasi.',
      });
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Qrista · Forward Notifikasi QRIS
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Listener notifikasi khusus merchant QRIS yang meneruskan transaksi sukses secara otomatis ke webhook dalam format JSON standar tanpa meminta PIN atau login rekening.
          </p>
        </div>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
        </button>
      </div>

      {feedback && (
        <p
          className={`text-xs rounded-lg px-4 py-3 border ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : feedback.type === 'info'
              ? 'bg-slate-50 border-slate-200 text-slate-700'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </p>
      )}

      {/* Privacy Standard Strip (matching Qrista privacy architecture) */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-7 flex items-start gap-4">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5 text-emerald-700" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Privasi Terjamin &amp; Aman Tanpa Login Rekening
            </h2>
            <p className="mt-1 text-xs text-slate-600 leading-relaxed">
              Qrista bekerja otomatis di latar belakang tanpa meminta akses PIN, password, ataupun login rekening. Aplikasi hanya membaca teks notifikasi status bar Android saat pembayaran QRIS berhasil, lalu langsung meneruskannya ke webhook Anda.
            </p>
            <p className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
              <Lock className="w-3.5 h-3.5 text-slate-500" />
              <span>Tanpa PIN Rekening · Langsung ke Webhook · QRIS &amp; E-Wallet Merchant Only</span>
            </p>
          </div>
        </div>

        <div className="lg:col-span-5 lg:border-l lg:border-slate-200 lg:pl-6 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-slate-900">Listener Notifikasi Merchant</p>
            <p className={`text-xs mt-0.5 font-medium ${enabled ? 'text-emerald-700' : 'text-slate-500'}`}>
              {enabled ? 'Layanan aktif di perangkat' : 'Layanan dijeda sementara'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={() => setEnabled((v) => !v)}
            className={`px-3.5 py-2 text-xs font-medium rounded-lg border cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
              enabled
                ? 'bg-blue-800 text-white border-blue-800'
                : 'bg-slate-100 text-slate-700 border-slate-300'
            }`}
          >
            {enabled ? 'Aktif' : 'Nonaktif'}
          </button>
        </div>
      </div>

      {/* Endpoint & Token Config + Standard JSON Format */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Konfigurasi Endpoint Webhook
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Masukkan URL penerima berikut beserta token rahasia pada pengaturan Qrista Android.
            </p>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-600">URL Penerima (HTTP POST)</p>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 break-all">
                {receiverUrl}
              </code>
              <button
                type="button"
                onClick={() => copyValue(receiverUrl, 'q-url')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedId === 'q-url' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'q-url' ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          </div>

          <div className="space-y-3 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-slate-600">Token Rahasia (Header X-Qrista-Token)</p>
                <p className="font-mono text-xs text-slate-900 mt-1">
                  {merchant.qristaTokenPrefix || 'Belum dibuat'}
                </p>
              </div>
              <button
                type="button"
                disabled={busyToken}
                onClick={() => void handleGenerateToken()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>{merchant.qristaTokenPrefix ? 'Putar Token' : 'Buat Token Qrista'}</span>
              </button>
            </div>

            {freshToken && (
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-2">
                <p className="text-xs font-semibold text-amber-900">
                  Salin sekarang — token ini hanya tampil satu kali
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-[11px] font-mono bg-white border border-amber-200 rounded px-2.5 py-1.5 break-all text-slate-900">
                    {freshToken}
                  </code>
                  <button
                    type="button"
                    onClick={() => copyValue(freshToken, 'q-tok')}
                    className="p-2 bg-white border border-amber-200 rounded text-slate-700 hover:bg-amber-100 cursor-pointer"
                    aria-label="Salin token Qrista"
                  >
                    {copiedId === 'q-tok' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-4 border-t border-slate-200 pt-5">
            <div>
              <p className="text-sm font-medium text-slate-900">Auto-cocokkan ke invoice pending</p>
              <p className="text-xs text-slate-500 mt-0.5">
                Otomatis menandai invoice sebagai Lunas saat nominal transaksi QRIS masuk sama persis.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoMatch}
              onClick={() => setAutoMatch((v) => !v)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap shrink-0 ${
                autoMatch
                  ? 'bg-emerald-700 text-white border-emerald-700'
                  : 'bg-slate-100 text-slate-700 border-slate-300'
              }`}
            >
              {autoMatch ? 'Otomatis' : 'Manual'}
            </button>
          </div>

          {/* Exact 7 Supported Merchant Apps from Qrista */}
          <div className="border-t border-slate-200 pt-5">
            <p className="text-xs font-semibold text-slate-900">
              Listener Notifikasi Khusus Merchant QRIS
            </p>
            <p className="text-xs text-slate-500 mt-0.5 mb-3">
              Pilih aplikasi merchant yang diizinkan untuk diteruskan otomatis ke ArusPay.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {QRISTA_SUPPORTED_APPS.map((app) => {
                const active = selectedApps.includes(app.id);
                return (
                  <button
                    key={app.id}
                    type="button"
                    onClick={() => toggleApp(app.id)}
                    className={`flex items-center justify-between px-3.5 py-2.5 text-xs rounded-lg border text-left transition-colors cursor-pointer ${
                      active
                        ? 'bg-blue-50 border-blue-700 text-blue-950 font-medium'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    <span className="truncate">{app.label}</span>
                    <span className={`font-mono text-[11px] ml-2 shrink-0 ${active ? 'text-blue-800' : 'text-slate-400'}`}>
                      {active ? 'ON' : 'OFF'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Realtime Webhook Engine JSON Card (exact match to Screenshot 2) */}
        <div className="xl:col-span-5 space-y-6">
          <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden text-slate-100">
            <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <span className="font-mono text-xs font-medium text-white truncate">
                POST /api/webhook/qris-paid
              </span>
              <div className="flex items-center gap-3 shrink-0">
                <span className="font-mono text-[11px] font-semibold text-emerald-400">
                  200 OK
                </span>
                <button
                  type="button"
                  onClick={() => copyValue(liveStandardJson, 'q-tpl')}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                >
                  {copiedId === 'q-tpl' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedId === 'q-tpl' ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
            </div>
            <pre className="p-5 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
              <code>{liveStandardJson}</code>
            </pre>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Forward Otomatis ke Webhook Sistem
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              Setiap transaksi QRIS sukses langsung diparsing menjadi format JSON standar dan diteruskan seketika ke endpoint webhook atau sistem Anda.
            </p>
            <ol className="space-y-2.5 text-xs text-slate-600 border-t border-slate-200 pt-4 leading-relaxed">
              <li>
                <span className="font-semibold text-slate-900">01.</span> Aktifkan akses notifikasi pada aplikasi Qrista di HP Android merchant Anda.
              </li>
              <li>
                <span className="font-semibold text-slate-900">02.</span> Isi target URL dengan <span className="font-mono text-slate-800">/api/webhook/qris-paid</span>.
              </li>
              <li>
                <span className="font-semibold text-slate-900">03.</span> Sertakan header <span className="font-mono text-slate-800">X-Qrista-Token</span> berisi token rahasia Anda.
              </li>
              <li>
                <span className="font-semibold text-slate-900">04.</span> Setiap notifikasi masuk otomatis menghasilkan mutasi dan melunasi invoice dengan nominal sama.
              </li>
            </ol>
          </div>
        </div>
      </div>

      {/* Live Webhook Request Monitor */}
      <QristaMonitorPanel
        receiverUrl={receiverUrl}
        isDevPreview={isDevPreview}
        refreshSignal={monitorRefreshKey}
      />

      {/* Live Notification Forwarder Simulator */}
      <form
        onSubmit={(e) => void handleSimulateForward(e)}
        className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Simulasi Forward Notifikasi Merchant
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih contoh notifikasi (BCA Merchant, GoBiz, DANA Bisnis, Livin’ Merchant, BRI Merchant, OVO, atau ShopeePartner) lalu kirim ke <span className="font-mono">/api/webhook/qris-paid</span>.
            </p>
          </div>
          {pendingDeposits.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Isi dari invoice pending:</span>
              {pendingDeposits.slice(0, 3).map((dep) => (
                <button
                  key={dep.id}
                  type="button"
                  onClick={() => {
                    const matchApp =
                      QRISTA_SUPPORTED_APPS.find((a) => a.channel === dep.channel)?.id || 'bca_merchant';
                    applyPreset(matchApp, dep.totalAmount, dep.customerName);
                  }}
                  className="text-xs font-mono text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md px-2.5 py-1 cursor-pointer tabular-nums whitespace-nowrap shrink-0"
                >
                  {formatRupiah(dep.totalAmount)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {QRISTA_SUPPORTED_APPS.map((app) => (
            <button
              key={app.id}
              type="button"
              onClick={() => applyPreset(app.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                selectedPresetId === app.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {app.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="q-pkg" className="block text-xs font-medium text-slate-600">
                  Package Name Android
                </label>
                <input
                  id="q-pkg"
                  type="text"
                  value={simPackage}
                  onChange={(e) => setSimPackage(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
              <div>
                <label htmlFor="q-title" className="block text-xs font-medium text-slate-600">
                  Judul Notifikasi
                </label>
                <input
                  id="q-title"
                  type="text"
                  value={simTitle}
                  onChange={(e) => setSimTitle(e.target.value)}
                  className="mt-1.5 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
            </div>
            <div>
              <label htmlFor="q-text" className="block text-xs font-medium text-slate-600">
                Isi Teks Notifikasi Status Bar
              </label>
              <textarea
                id="q-text"
                rows={3}
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                className="mt-1.5 w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
            <p className="text-xs font-semibold text-slate-800">Hasil Parsing Otomatis</p>
            <dl className="space-y-2.5 text-xs">
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Merchant</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {liveParsed.standardPayload?.merchant || liveParsed.appLabel}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Pelanggan</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {liveParsed.sender || 'Pelanggan QRIS'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Nominal</dt>
                <dd className="font-mono font-bold text-slate-900 tabular-nums">
                  {liveParsed.amount !== null ? formatRupiah(liveParsed.amount) : 'Tidak terdeteksi'}
                </dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-slate-500">Status Event</dt>
                <dd className="font-mono font-semibold text-emerald-700">
                  {liveParsed.standardPayload ? 'SETTLED' : '-'}
                </dd>
              </div>
            </dl>

            <button
              type="submit"
              disabled={busySim}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Send className="w-4 h-4" />
              <span>{busySim ? 'Meneruskan...' : 'Kirim & Cocokkan Otomatis'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Live Inbox Sync */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Notifikasi Merchant QRIS Diterima
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Riwayat event <span className="font-mono">qris.payment_received</span> yang masuk ke server pada sesi aktif.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!freshToken && (
              <input
                type="password"
                value={manualInboxToken}
                onChange={(e) => setManualInboxToken(e.target.value)}
                placeholder="Tempel token qrs_live_..."
                className="px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg w-52 focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            )}
            <button
              type="button"
              disabled={busySync}
              onClick={() => void handleSyncInbox()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busySync ? 'animate-spin' : ''}`} />
              <span>Tarik Notifikasi</span>
            </button>
          </div>
        </div>

        {inboxEvents.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-slate-500">
            Belum ada notifikasi di kotak masuk sesi ini. Kirim simulasi di atas atau dorong notifikasi dari aplikasi Qrista Android Anda.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Merchant QRIS</th>
                  <th className="py-3 px-6">Pelanggan / Teks</th>
                  <th className="py-3 px-6 text-right">Nominal</th>
                  <th className="py-3 px-6">Status</th>
                  <th className="py-3 px-6 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {inboxEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-50">
                    <td className="py-3.5 px-6 font-medium text-slate-900 whitespace-nowrap">
                      {ev.merchant || ev.appLabel}
                      <span className="block font-mono text-[11px] font-normal text-slate-500">
                        {ev.event || 'qris.payment_received'} · {ev.status || 'SETTLED'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-slate-600 max-w-[300px] truncate">
                      {ev.sender ? `${ev.sender} · ` : ''}
                      {ev.text || ev.title}
                    </td>
                    <td className="py-3.5 px-6 font-mono font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                      {ev.amount !== null ? formatRupiah(ev.amount) : '-'}
                    </td>
                    <td className="py-3.5 px-6 whitespace-nowrap">
                      {ev.matchedInvoiceId ? (
                        <span className="font-semibold text-emerald-700">
                          Lunas · {ev.matchedInvoiceId}
                        </span>
                      ) : ev.processed ? (
                        <span className="text-amber-700 font-medium">Dicatat (Belum Cocok)</span>
                      ) : (
                        <span className="text-slate-500">Siap diproses</span>
                      )}
                    </td>
                    <td className="py-3.5 px-6 text-right whitespace-nowrap">
                      {!ev.processed && ev.amount !== null ? (
                        <button
                          type="button"
                          onClick={() => void handleProcessInboxItem(ev)}
                          className="text-xs font-medium text-blue-800 hover:underline cursor-pointer"
                        >
                          Cocokkan
                        </button>
                      ) : (
                        <span className="text-slate-400">Selesai</span>
                      )}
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
