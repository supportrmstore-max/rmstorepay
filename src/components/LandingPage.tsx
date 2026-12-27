import { useMemo, useState } from 'react';
import { ArrowRight, Check, Copy, Menu, X } from 'lucide-react';
import {
  DEFAULT_DEMO_STATIC_QRIS,
  convertStaticToDynamicQris,
  formatRupiah,
  parseQrisPayload,
} from '../lib/qris';
import { QrCodeCanvas } from './QrCodeCanvas';

const HERO_IMAGE = '/src/assets/images/hero_qris_gateway_1798353657855.jpg';
const SCAN_IMAGE = '/src/assets/images/feature_merchant_scan_1798353657979.jpg';
const DEV_IMAGE = '/src/assets/images/feature_developer_desk_1798353658763.jpg';

const DEMO_AMOUNTS = [15000, 50000, 125000, 500000];

const CODE_EXAMPLES: Record<string, { label: string; code: string }> = {
  curl: {
    label: 'cURL',
    code: `curl -X POST https://api.aruspay.id/v1/qris/generate \\
  -H "Content-Type: application/json" \\
  -H "Authorization: Bearer ap_live_••••••••" \\
  -d '{
    "amount": 50127,
    "reference_id": "ARP-20261226-A8K2M1",
    "static_payload": "00020101021126..."
  }'`,
  },
  php: {
    label: 'PHP (cPanel)',
    code: `$payload = json_encode([
  'amount' => 50127,
  'reference_id' => 'ARP-20261226-A8K2M1',
  'static_payload' => $merchantQris,
]);

$ch = curl_init('https://api.aruspay.id/v1/qris/generate');
curl_setopt_array($ch, [
  CURLOPT_POST => true,
  CURLOPT_RETURNTRANSFER => true,
  CURLOPT_HTTPHEADER => [
    'Content-Type: application/json',
    'Authorization: Bearer ' . getenv('ARUSPAY_API_KEY'),
  ],
  CURLOPT_POSTFIELDS => $payload,
]);
$res = json_decode(curl_exec($ch), true);`,
  },
  node: {
    label: 'Node.js / Bot WA',
    code: `import crypto from 'crypto';

export function verifyWebhook(rawBody, signatureHeader, secret) {
  const expected = 'sha256=' + crypto
    .createHmac('sha256', secret)
    .update(rawBody)
    .digest('hex');

  return crypto.timingSafeEqual(
    Buffer.from(expected),
    Buffer.from(signatureHeader || '')
  );
}`,
  },
};

interface LandingPageProps {
  isAuthenticated: boolean;
  authLoading: boolean;
  authError: string;
  onEnterDashboard: () => void;
  onOpenDocs: () => void;
}

export function LandingPage({
  isAuthenticated,
  authLoading,
  authError,
  onEnterDashboard,
  onOpenDocs,
}: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Live QRIS Dynamic Demo state
  const [demoAmountInput, setDemoAmountInput] = useState<string>('50000');
  const [demoUseUniqueCode, setDemoUseUniqueCode] = useState(true);
  const [demoUniqueCode, setDemoUniqueCode] = useState<number>(127);
  const [demoStaticInput, setDemoStaticInput] = useState<string>(DEFAULT_DEMO_STATIC_QRIS);
  const [activeCodeTab, setActiveCodeTab] = useState<'curl' | 'php' | 'node'>('curl');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const demoResult = useMemo(() => {
    const parsedAmount = Number.parseInt(demoAmountInput.replace(/\D/g, ''), 10);
    const amount = Number.isFinite(parsedAmount) ? Math.min(Math.max(parsedAmount, 1000), 50000000) : 50000;
    const unique = demoUseUniqueCode ? demoUniqueCode : 0;
    const total = amount + unique;

    try {
      const converted = convertStaticToDynamicQris(demoStaticInput, total, 'ARP-DEMO-01');
      return {
        ok: true as const,
        amount,
        unique,
        total,
        dynamicPayload: converted.dynamicPayload,
        parsed: converted.parsed,
        error: '',
      };
    } catch (err) {
      return {
        ok: false as const,
        amount,
        unique,
        total,
        dynamicPayload: '',
        parsed: parseQrisPayload(demoStaticInput),
        error: err instanceof Error ? err.message : 'Payload QRIS statis belum valid.',
      };
    }
  }, [demoAmountInput, demoUseUniqueCode, demoUniqueCode, demoStaticInput]);

  const copyText = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey((prev) => (prev === id ? null : prev)), 1800);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: exactly 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="#beranda"
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ArusPay
          </a>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a
              href="#fitur"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Fitur
            </a>
            <a
              href="#demo-qris"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Demo QRIS
            </a>
            <a
              href="#tarif"
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0"
            >
              Tarif
            </a>
            <button
              type="button"
              onClick={onOpenDocs}
              className="hover:text-slate-900 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Dokumentasi API
            </button>
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onEnterDashboard}
              disabled={authLoading}
              className="px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
            >
              {isAuthenticated ? 'Buka Dashboard' : 'Masuk Dashboard'}
            </button>
            <button
              type="button"
              aria-label="Buka navigasi"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="md:hidden p-2 text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-6 py-4 flex flex-col gap-3 text-sm font-medium text-slate-700">
            <a href="#fitur" onClick={() => setMobileMenuOpen(false)}>Fitur</a>
            <a href="#demo-qris" onClick={() => setMobileMenuOpen(false)}>Demo QRIS</a>
            <a href="#tarif" onClick={() => setMobileMenuOpen(false)}>Tarif</a>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenDocs();
              }}
              className="text-left"
            >
              Dokumentasi API
            </button>
          </div>
        )}
      </header>

      <main id="beranda">
        {/* Hero Split */}
        <section className="bg-white border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-6 py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-medium text-slate-500 tracking-wide">
                  Payment Gateway Mandiri Indonesia · QRIS Dinamis EMVCo
                </p>
                <h1 className="mt-4 font-display font-bold tracking-tight text-slate-900 headline-balance leading-[1.1] text-[clamp(2.25rem,4vw,3.5rem)]">
                  Terima deposit otomatis dan QRIS dinamis tanpa potongan persenan.
                </h1>
                <p className="mt-6 text-base text-slate-600 leading-relaxed max-w-xl">
                  Ubah QRIS statis toko Anda menjadi kode QRIS dinamis yang mengunci nominal tagihan secara tepat. Cocok untuk toko online, situs top-up game, reseller voucher, hingga bot WhatsApp dan Telegram.
                </p>

                {authError && (
                  <p className="mt-4 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5 max-w-xl">
                    {authError}
                  </p>
                )}

                <div className="mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={onEnterDashboard}
                    disabled={authLoading}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <span>{isAuthenticated ? 'Buka Dashboard Merchant' : 'Mulai dengan Google'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <a
                    href="#demo-qris"
                    className="inline-flex items-center px-5 py-3 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    Uji Konverter QRIS
                  </a>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="relative h-72 sm:h-96 lg:h-full min-h-[360px] rounded-2xl overflow-hidden border border-slate-200 bg-gradient-to-br from-slate-200 to-slate-100">
                  <img
                    src={HERO_IMAGE}
                    alt="Terminal pembayaran digital modern di meja kasir kafe Indonesia"
                    className="w-full h-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-slate-950/10 to-transparent" />
                  <div className="absolute bottom-5 left-5 right-5 flex items-end justify-between gap-4 text-white">
                    <div>
                      <p className="text-xs text-slate-200">Contoh nominal terkunci</p>
                      <p className="font-mono text-2xl font-semibold tabular-nums mt-0.5">
                        Rp 50.127
                      </p>
                    </div>
                    <p className="text-xs text-slate-200 text-right">
                      Kode unik otomatis · CRC16 valid
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* 4-column metric strip directly below hero split */}
          <div className="border-t border-slate-200 bg-slate-50">
            <div className="max-w-7xl mx-auto px-6 py-8 grid grid-cols-2 lg:grid-cols-4 gap-8">
              <div>
                <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">0%</p>
                <p className="mt-1 text-sm text-slate-600">Potongan MDR persenan</p>
              </div>
              <div>
                <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">&lt; 1 dtk</p>
                <p className="mt-1 text-sm text-slate-600">Konversi QRIS dinamis</p>
              </div>
              <div>
                <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">~0,8 dtk</p>
                <p className="mt-1 text-sm text-slate-600">Pengiriman webhook callback</p>
              </div>
              <div>
                <p className="font-display text-3xl font-bold text-slate-900 tabular-nums">24/7</p>
                <p className="mt-1 text-sm text-slate-600">Pencocokan mutasi otomatis</p>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities Bento */}
        <section id="fitur" className="max-w-7xl mx-auto px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 headline-balance">
              Dirancang untuk transaksi cepat tanpa verifikasi manual.
            </h2>
            <p className="mt-3 text-base text-slate-600 leading-relaxed">
              Setiap deposit menghasilkan tagihan dengan nominal terkunci, kode unik otomatis, dan log mutasi yang mudah diaudit dari satu dashboard merchant.
            </p>
          </div>

          <div className="mt-12 grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Wide card 1 */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="p-8">
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  01. Konversi QRIS Dinamis Standar EMVCo
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed max-w-xl">
                  Cukup tempel string QRIS statis milik merchant dari GoBiz, DANA Bisnis, ShopeePay, BCA, atau Mandiri. ArusPay mengubah tag inisiasi ke dinamis (12), menyisipkan nominal persis, dan menghitung ulang checksum CRC16-CCITT secara akurat.
                </p>
              </div>
              <div className="mt-auto h-64 bg-slate-100 border-t border-slate-200">
                <img
                  src={SCAN_IMAGE}
                  alt="Ilustrasi pemindaian smartphone pada perangkat pembayaran meja"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>

            {/* Side card 2 */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-8 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  02. Deposit Otomatis & Kode Unik
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                  Saat dua pembeli melakukan deposit dengan nominal dasar sama, sistem menambahkan 3 digit kode unik (misal 101–899) agar mutasi masuk langsung cocok ke invoice yang tepat.
                </p>
              </div>

              <div className="mt-8 border-t border-slate-200 pt-6 space-y-3 text-sm tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Invoice ARP-20261226-K9M2</span>
                  <span className="font-mono font-semibold text-slate-900">Rp 100.142</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Invoice ARP-20261226-R4P8</span>
                  <span className="font-mono font-semibold text-slate-900">Rp 100.389</span>
                </div>
                <div className="flex items-center justify-between pt-3 border-t border-slate-100">
                  <span className="text-slate-700 font-medium">Biaya MDR Merchant</span>
                  <span className="font-mono font-semibold text-emerald-700">Rp 0 (0%)</span>
                </div>
              </div>
            </div>

            {/* Side card 3 */}
            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-8 flex flex-col justify-between">
              <div>
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  03. Buku Mutasi Real-Time
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed">
                  Pantau setiap dana masuk dari QRIS, BCA, Mandiri, BRI, atau DANA dalam satu ledger yang dapat dicari, difilter berdasarkan status pencocokan, dan diekspor ke CSV kapan saja.
                </p>
              </div>
              <div className="mt-8 divide-y divide-slate-100 border-t border-slate-200 text-xs">
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-slate-700 truncate">CR · QRIS Dinamis</span>
                  <span className="font-mono font-medium text-emerald-700 tabular-nums shrink-0">+Rp 50.127</span>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-slate-700 truncate">CR · Transfer BCA</span>
                  <span className="font-mono font-medium text-emerald-700 tabular-nums shrink-0">+Rp 250.418</span>
                </div>
                <div className="py-3 flex items-center justify-between gap-4">
                  <span className="text-slate-700 truncate">CR · DANA Bisnis</span>
                  <span className="font-mono font-medium text-slate-700 tabular-nums shrink-0">+Rp 15.084</span>
                </div>
              </div>
            </div>

            {/* Wide card 4 */}
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
              <div className="p-8">
                <h3 className="font-display text-xl font-semibold text-slate-900">
                  04. Webhook Bertanda Tangan HMAC-SHA256
                </h3>
                <p className="mt-2.5 text-sm text-slate-600 leading-relaxed max-w-xl">
                  Setiap callback pembayaran lunas dilengkapi header <span className="font-mono text-xs text-slate-800">X-ArusPay-Signature</span> dan validasi host anti-SSRF agar server toko maupun bot otomatis Anda tetap aman dari spoofing.
                </p>
              </div>
              <div className="mt-auto h-64 bg-slate-100 border-t border-slate-200">
                <img
                  src={DEV_IMAGE}
                  alt="Meja kerja developer untuk integrasi REST API dan webhook"
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </div>
            </div>
          </div>
        </section>

        {/* Live Interactive QRIS Converter Demo */}
        <section id="demo-qris" className="bg-white border-y border-slate-200">
          <div className="max-w-7xl mx-auto px-6 py-20">
            <div className="max-w-2xl">
              <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 headline-balance">
                Coba konverter QRIS dinamis secara langsung.
              </h2>
              <p className="mt-3 text-base text-slate-600">
                Ubah nominal transaksi di bawah untuk melihat bagaimana ArusPay membentuk kode QRIS EMVCo dengan nominal terkunci dan checksum CRC16 valid. Anda dapat menggunakan template contoh atau menempel payload QRIS statis Anda sendiri.
              </p>
            </div>

            <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
              <div className="lg:col-span-7 space-y-6">
                <div>
                  <label htmlFor="demo-amount" className="block text-sm font-medium text-slate-700">
                    Nominal Deposit (IDR)
                  </label>
                  <div className="mt-2 flex items-center border border-slate-300 rounded-lg bg-white overflow-hidden focus-within:ring-2 focus-within:ring-blue-700 focus-within:border-blue-700">
                    <span className="px-4 py-2.5 text-sm font-medium text-slate-500 border-r border-slate-200 bg-slate-50">
                      Rp
                    </span>
                    <input
                      id="demo-amount"
                      type="text"
                      inputMode="numeric"
                      value={demoAmountInput}
                      onChange={(e) => setDemoAmountInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                      className="w-full px-4 py-2.5 text-base font-mono font-semibold text-slate-900 outline-none tabular-nums"
                      placeholder="50000"
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {DEMO_AMOUNTS.map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setDemoAmountInput(String(val))}
                        className={`px-3 py-1.5 text-xs font-mono font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          Number(demoAmountInput) === val
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {formatRupiah(val)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-4 py-4 border-y border-slate-200">
                  <div>
                    <p className="text-sm font-medium text-slate-900">Aktifkan kode unik otomatis</p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Menambahkan 3 digit angka pembeda agar mutasi langsung cocok ke invoice.
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    {demoUseUniqueCode && (
                      <button
                        type="button"
                        onClick={() => setDemoUniqueCode(Math.floor(101 + Math.random() * 798))}
                        className="text-xs font-medium text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Acak ulang (+{demoUniqueCode})
                      </button>
                    )}
                    <button
                      type="button"
                      role="switch"
                      aria-checked={demoUseUniqueCode}
                      onClick={() => setDemoUseUniqueCode((v) => !v)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        demoUseUniqueCode
                          ? 'bg-blue-800 text-white border-blue-800'
                          : 'bg-slate-100 text-slate-700 border-slate-300'
                      }`}
                    >
                      {demoUseUniqueCode ? 'Aktif' : 'Nonaktif'}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between gap-4">
                    <label htmlFor="demo-static-qris" className="block text-sm font-medium text-slate-700">
                      Payload QRIS Statis (Contoh Template Demo)
                    </label>
                    <button
                      type="button"
                      onClick={() => setDemoStaticInput(DEFAULT_DEMO_STATIC_QRIS)}
                      className="text-xs font-medium text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Reset contoh
                    </button>
                  </div>
                  <textarea
                    id="demo-static-qris"
                    rows={3}
                    value={demoStaticInput}
                    onChange={(e) => setDemoStaticInput(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-xs font-mono text-slate-700 bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-700"
                    spellCheck={false}
                  />
                  {!demoResult.ok && (
                    <p className="mt-2 text-xs text-red-700">{demoResult.error}</p>
                  )}
                </div>

                {demoResult.ok && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2">
                    <div className="flex items-center justify-between gap-4">
                      <p className="text-xs font-medium text-slate-600">
                        Output QRIS Dinamis · CRC16: <span className="font-mono text-slate-900">{demoResult.parsed.crcActual}</span>
                      </p>
                      <button
                        type="button"
                        onClick={() => copyText(demoResult.dynamicPayload, 'demo-payload')}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === 'demo-payload' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === 'demo-payload' ? 'Disalin' : 'Salin string'}</span>
                      </button>
                    </div>
                    <p className="text-[11px] font-mono text-slate-600 break-all leading-relaxed">
                      {demoResult.dynamicPayload}
                    </p>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-8 flex flex-col items-center text-center">
                <p className="text-xs font-medium text-slate-500">
                  {demoResult.parsed.merchantName || 'ARUSPAY DEMO STORE'} · {demoResult.parsed.merchantCity || 'JAKARTA'}
                </p>
                <p className="mt-2 font-mono text-3xl font-bold text-slate-900 tabular-nums">
                  {formatRupiah(demoResult.total)}
                </p>
                {demoResult.unique > 0 && (
                  <p className="mt-1 text-xs text-slate-500 tabular-nums">
                    Pokok {formatRupiah(demoResult.amount)} + kode unik {demoResult.unique}
                  </p>
                )}

                <div className="mt-6">
                  {demoResult.ok ? (
                    <QrCodeCanvas
                      payload={demoResult.dynamicPayload}
                      size={220}
                      merchantName={demoResult.parsed.merchantName || 'ARUSPAY DEMO'}
                      amount={demoResult.total}
                      invoiceId="DEMO-QRIS"
                      showDownload
                    />
                  ) : (
                    <div className="w-[244px] h-[244px] border border-dashed border-slate-300 rounded-xl flex items-center justify-center p-6 text-xs text-slate-500 bg-white">
                      Masukkan payload QRIS statis dengan checksum CRC16 yang valid untuk menampilkan QR dinamis.
                    </div>
                  )}
                </div>

                <p className="mt-5 text-xs text-slate-500 leading-relaxed max-w-xs">
                  Template bawaan hanya untuk simulasi format EMVCo. Masuk ke dashboard untuk mengganti dengan QRIS statis asli usaha Anda.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Qrista Realtime Notification & Webhook Section */}
        <section className="max-w-7xl mx-auto px-6 py-20 border-b border-slate-200">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-6 space-y-6">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Integrasi Qrista · QRIS &amp; E-Wallet Merchant Only
                </p>
                <h2 className="mt-2 font-display text-3xl font-bold tracking-tight text-slate-900 headline-balance">
                  Forward otomatis ke webhook sistem tanpa login rekening.
                </h2>
                <p className="mt-3 text-base text-slate-600 leading-relaxed">
                  Membaca otomatis notifikasi pembayaran QRIS masuk dari BCA Merchant, GoBiz, DANA Bisnis, Livin’ Merchant, BRI Merchant, OVO, dan ShopeePartner — tanpa meminta PIN, password, ataupun akses login bank.
                </p>
              </div>

              <div className="divide-y divide-slate-200 border-y border-slate-200 text-sm">
                <div className="py-4">
                  <p className="font-semibold text-slate-900">01. Privasi Terjamin Tanpa Login</p>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Hanya membaca teks notifikasi status bar Android saat pembayaran QRIS berhasil, lalu langsung meneruskannya ke webhook Anda.
                  </p>
                </div>
                <div className="py-4">
                  <p className="font-semibold text-slate-900">02. Notifikasi Khusus Merchant QRIS</p>
                  <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                    Contoh terbaca: <span className="font-medium text-slate-800">BCA Merchant · Rp 75.000 dari Budi Santoso</span> dan <span className="font-medium text-slate-800">GoBiz · Pembayaran QRIS GoPay Rp 35.000</span>.
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-6 space-y-4">
              <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden text-slate-100">
                <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between gap-4">
                  <span className="font-mono text-xs font-medium text-white">
                    POST /api/webhook/qris-paid
                  </span>
                  <span className="font-mono text-xs font-semibold text-emerald-400">
                    200 OK
                  </span>
                </div>
                <pre className="p-6 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                  <code>{`{
  "event": "qris.payment_received",
  "merchant": "BCA Merchant QRIS",
  "amount": 75000,
  "customer": "Budi Santoso",
  "status": "SETTLED"
}`}</code>
                </pre>
              </div>
              <p className="text-xs text-slate-500">
                Setiap transaksi QRIS sukses langsung diparsing menjadi format JSON standar dan diteruskan seketika ke dashboard maupun server Anda.
              </p>
            </div>
          </div>
        </section>

        {/* Pricing Table */}
        <section id="tarif" className="max-w-7xl mx-auto px-6 py-20">
          <div className="max-w-2xl">
            <h2 className="font-display text-3xl font-bold tracking-tight text-slate-900 headline-balance">
              Tarif transparan tanpa biaya tersembunyi.
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Seluruh paket mempertahankan 0% potongan persenan (MDR) agar omset penjualan masuk utuh ke rekening merchant Anda.
            </p>
          </div>

          <div className="mt-10 overflow-x-auto bg-white border border-slate-200 rounded-2xl">
            <table className="w-full text-left border-collapse min-w-[640px]">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-medium text-slate-500 bg-slate-50">
                  <th className="py-4 px-6">Paket</th>
                  <th className="py-4 px-6">Biaya Bulanan</th>
                  <th className="py-4 px-6">Potongan MDR</th>
                  <th className="py-4 px-6">Kuota Invoice / Bulan</th>
                  <th className="py-4 px-6">Kanal Mutasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                <tr>
                  <td className="py-5 px-6 font-medium text-slate-900">
                    Mandiri
                    <span className="block text-xs font-normal text-slate-500 mt-0.5">Untuk toko rintisan & bot pribadi</span>
                  </td>
                  <td className="py-5 px-6 font-mono font-semibold text-slate-900 tabular-nums">Rp 0</td>
                  <td className="py-5 px-6 font-mono text-emerald-700 font-medium tabular-nums">0%</td>
                  <td className="py-5 px-6 font-mono text-slate-700 tabular-nums">500 invoice</td>
                  <td className="py-5 px-6 text-slate-600">QRIS Dinamis</td>
                </tr>
                <tr>
                  <td className="py-5 px-6 font-medium text-slate-900">
                    Bisnis
                    <span className="block text-xs font-normal text-slate-500 mt-0.5">Untuk toko online & top-up game</span>
                  </td>
                  <td className="py-5 px-6 font-mono font-semibold text-slate-900 tabular-nums">Rp 49.000</td>
                  <td className="py-5 px-6 font-mono text-emerald-700 font-medium tabular-nums">0%</td>
                  <td className="py-5 px-6 font-mono text-slate-700 tabular-nums">10.000 invoice</td>
                  <td className="py-5 px-6 text-slate-600">QRIS + BCA, Mandiri, BRI, DANA</td>
                </tr>
                <tr>
                  <td className="py-5 px-6 font-medium text-slate-900">
                    Operasional
                    <span className="block text-xs font-normal text-slate-500 mt-0.5">Untuk reseller volume tinggi</span>
                  </td>
                  <td className="py-5 px-6 font-mono font-semibold text-slate-900 tabular-nums">Rp 149.000</td>
                  <td className="py-5 px-6 font-mono text-emerald-700 font-medium tabular-nums">0%</td>
                  <td className="py-5 px-6 font-mono text-slate-700 tabular-nums">Tanpa batas</td>
                  <td className="py-5 px-6 text-slate-600">Semua kanal + Webhook prioritas</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Developer Documentation Preview */}
        <section id="dokumentasi" className="bg-slate-950 text-slate-100 border-t border-slate-800">
          <div className="max-w-7xl mx-auto px-6 py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            <div className="lg:col-span-5">
              <h2 className="font-display text-3xl font-bold tracking-tight text-white headline-balance">
                Integrasi cepat ke website dan bot transaksi Anda.
              </h2>
              <p className="mt-4 text-sm text-slate-300 leading-relaxed">
                Gunakan endpoint REST API sederhana untuk membuat QRIS dinamis, memeriksa status deposit, dan memverifikasi tanda tangan webhook HMAC-SHA256 di sisi server Anda.
              </p>

              <div className="mt-8 space-y-2.5 text-sm text-slate-300 border-t border-slate-800 pt-6">
                <p><span className="font-mono text-xs text-slate-400 mr-3">POST</span>/api/v1/qris/generate</p>
                <p><span className="font-mono text-xs text-slate-400 mr-3">POST</span>/api/webhook/qris-paid</p>
                <p><span className="font-mono text-xs text-slate-400 mr-3">POST</span>/api/v1/qris/parse</p>
                <p><span className="font-mono text-xs text-slate-400 mr-3">GET</span>/api/v1/qrista/inbox</p>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenDocs}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-slate-950 bg-white rounded-lg hover:bg-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <span>Buka Dokumentasi Lengkap</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={onEnterDashboard}
                  className="inline-flex items-center px-4 py-2.5 text-sm font-medium text-white border border-slate-700 rounded-lg hover:bg-slate-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Buat API Key
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
              <div className="flex items-center justify-between gap-4 px-4 py-3 border-b border-slate-800">
                <div className="flex items-center gap-1">
                  {(Object.keys(CODE_EXAMPLES) as Array<'curl' | 'php' | 'node'>).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setActiveCodeTab(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        activeCodeTab === key
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {CODE_EXAMPLES[key].label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => copyText(CODE_EXAMPLES[activeCodeTab].code, activeCodeTab)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedKey === activeCodeTab ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === activeCodeTab ? 'Disalin' : 'Salin'}</span>
                </button>
              </div>
              <pre className="p-6 text-xs font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{CODE_EXAMPLES[activeCodeTab].code}</code>
              </pre>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200">
        <div className="max-w-7xl mx-auto px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
          <div>
            <p className="font-display text-lg font-bold text-slate-900">ArusPay</p>
            <p className="mt-1 text-xs text-slate-500">
              Platform gateway QRIS dinamis dan deposit otomatis · Jakarta, Indonesia
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-600">
            <a href="#fitur" className="hover:text-slate-900">Fitur</a>
            <a href="#demo-qris" className="hover:text-slate-900">Demo QRIS</a>
            <a href="#tarif" className="hover:text-slate-900">Tarif</a>
            <button type="button" onClick={onOpenDocs} className="hover:text-slate-900 cursor-pointer">
              Dokumentasi API
            </button>
            <span className="text-slate-400">© 2026 ArusPay</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
