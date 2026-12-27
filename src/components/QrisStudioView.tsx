import { useMemo, useState } from 'react';
import { Check, Copy, Save } from 'lucide-react';
import {
  DEFAULT_DEMO_STATIC_QRIS,
  convertStaticToDynamicQris,
  formatRupiah,
  parseQrisPayload,
} from '../lib/qris';
import type { MerchantProfile } from '../types';
import { QrCodeCanvas } from './QrCodeCanvas';

interface QrisStudioViewProps {
  merchant: MerchantProfile;
  onSaveQrisConfig: (data: {
    businessName: string;
    phone: string;
    staticQrisPayload: string;
    qrisMerchantName: string;
    qrisMerchantCity: string;
    qrisNmid: string;
    uniqueCodeEnabled: boolean;
    defaultExpiryMinutes: number;
  }) => Promise<void>;
}

export function QrisStudioView({ merchant, onSaveQrisConfig }: QrisStudioViewProps) {
  const [businessName, setBusinessName] = useState(merchant.businessName);
  const [phone, setPhone] = useState(merchant.phone || '');
  const [staticPayload, setStaticPayload] = useState(
    merchant.staticQrisPayload || DEFAULT_DEMO_STATIC_QRIS
  );
  const [uniqueCodeEnabled, setUniqueCodeEnabled] = useState(merchant.uniqueCodeEnabled);
  const [expiryMinutes, setExpiryMinutes] = useState(merchant.defaultExpiryMinutes);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Standalone converter
  const [testAmount, setTestAmount] = useState('75000');
  const [testRef, setTestRef] = useState('ARP-TEST-01');
  const [copied, setCopied] = useState(false);

  const parsedStatic = useMemo(() => parseQrisPayload(staticPayload), [staticPayload]);

  const dynamicPreview = useMemo(() => {
    const num = Number.parseInt(testAmount.replace(/\D/g, ''), 10);
    if (!parsedStatic.crcValid || !Number.isFinite(num) || num < 1000) {
      return { ok: false as const, payload: '', amount: 0, error: '' };
    }
    try {
      const res = convertStaticToDynamicQris(staticPayload, num, testRef);
      return { ok: true as const, payload: res.dynamicPayload, amount: num, error: '' };
    } catch (err) {
      return {
        ok: false as const,
        payload: '',
        amount: num,
        error: err instanceof Error ? err.message : 'Gagal membuat QRIS dinamis.',
      };
    }
  }, [staticPayload, parsedStatic.crcValid, testAmount, testRef]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!parsedStatic.valid) {
      setFeedback({
        type: 'err',
        text: parsedStatic.error || 'Payload QRIS statis belum valid. Pastikan checksum CRC16 cocok.',
      });
      return;
    }
    if (businessName.trim().length < 2) {
      setFeedback({ type: 'err', text: 'Nama bisnis minimal 2 karakter.' });
      return;
    }

    setSaving(true);
    try {
      await onSaveQrisConfig({
        businessName: businessName.trim().slice(0, 100),
        phone: phone.trim().slice(0, 24),
        staticQrisPayload: staticPayload.trim(),
        qrisMerchantName: parsedStatic.merchantName.slice(0, 80),
        qrisMerchantCity: parsedStatic.merchantCity.slice(0, 60),
        qrisNmid: parsedStatic.nmid.slice(0, 64),
        uniqueCodeEnabled,
        defaultExpiryMinutes: Math.min(120, Math.max(5, Number(expiryMinutes) || 15)),
      });
      setFeedback({
        type: 'ok',
        text: 'Konfigurasi QRIS statis dan profil merchant berhasil disimpan.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan konfigurasi.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          QRIS Dinamis & Pengaturan Toko
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Pasang string QRIS statis milik usaha Anda (GoBiz, DANA Bisnis, ShopeePay, BCA, atau Mandiri) untuk dikonversi otomatis ke QRIS dinamis setiap kali invoice dibuat.
        </p>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="qs-biz" className="block text-sm font-medium text-slate-700">
                Nama Bisnis
              </label>
              <input
                id="qs-biz"
                type="text"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                maxLength={100}
                required
                className="mt-1.5 w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            <div>
              <label htmlFor="qs-phone" className="block text-sm font-medium text-slate-700">
                No. WhatsApp Bisnis
              </label>
              <input
                id="qs-phone"
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812xxxxxxxx"
                maxLength={24}
                className="mt-1.5 w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between gap-4">
              <label htmlFor="qs-payload" className="block text-sm font-medium text-slate-700">
                String Payload QRIS Statis (EMVCo)
              </label>
              <button
                type="button"
                onClick={() => setStaticPayload(DEFAULT_DEMO_STATIC_QRIS)}
                className="text-xs font-medium text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
              >
                Gunakan template demo
              </button>
            </div>
            <textarea
              id="qs-payload"
              rows={4}
              value={staticPayload}
              onChange={(e) => setStaticPayload(e.target.value)}
              maxLength={1024}
              spellCheck={false}
              className="mt-1.5 w-full px-3.5 py-2.5 text-xs font-mono text-slate-700 bg-slate-50 focus:bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              placeholder="00020101021126..."
            />
          </div>

          {/* Real-time TLV Inspector */}
          <div className="border-t border-slate-200 pt-5">
            <div className="flex items-center justify-between gap-4 mb-3">
              <p className="text-xs font-semibold text-slate-800">Hasil Inspeksi EMVCo</p>
              <p className={`text-xs font-semibold ${parsedStatic.valid ? 'text-emerald-700' : 'text-red-700'}`}>
                {parsedStatic.valid ? 'Valid · CRC16 cocok' : 'Belum valid'}
              </p>
            </div>
            {parsedStatic.error && (
              <p className="text-xs text-red-700 mb-3">{parsedStatic.error}</p>
            )}
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-4 text-xs">
              <div>
                <dt className="text-slate-500">Nama Merchant</dt>
                <dd className="mt-0.5 font-medium text-slate-900 truncate">{parsedStatic.merchantName || '-'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Kota</dt>
                <dd className="mt-0.5 font-medium text-slate-900 truncate">{parsedStatic.merchantCity || '-'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">NMID</dt>
                <dd className="mt-0.5 font-mono text-slate-900 truncate">{parsedStatic.nmid || '-'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Acquirer</dt>
                <dd className="mt-0.5 font-mono text-slate-900 truncate">{parsedStatic.acquirerDomain || '-'}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Mata Uang / Negara</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {parsedStatic.currency || '-'} / {parsedStatic.countryCode || '-'}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Checksum CRC16</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {parsedStatic.crcActual || '-'}
                </dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-slate-200 pt-5">
            <div>
              <label htmlFor="qs-expiry" className="block text-sm font-medium text-slate-700">
                Masa Berlaku Invoice (Menit)
              </label>
              <input
                id="qs-expiry"
                type="number"
                min={5}
                max={120}
                value={expiryMinutes}
                onChange={(e) => setExpiryMinutes(Number(e.target.value))}
                className="mt-1.5 w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700 tabular-nums"
              />
            </div>
            <div className="flex items-end pb-1">
              <button
                type="button"
                role="switch"
                aria-checked={uniqueCodeEnabled}
                onClick={() => setUniqueCodeEnabled((v) => !v)}
                className="w-full flex items-center justify-between px-3.5 py-2 text-sm border border-slate-300 rounded-lg bg-slate-50 cursor-pointer"
              >
                <span className="text-slate-700">Kode unik default</span>
                <span className={`text-xs font-semibold ${uniqueCodeEnabled ? 'text-blue-800' : 'text-slate-500'}`}>
                  {uniqueCodeEnabled ? 'Aktif' : 'Nonaktif'}
                </span>
              </button>
            </div>
          </div>

          {feedback && (
            <p
              className={`text-xs rounded-lg px-3.5 py-2.5 border ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              <span>{saving ? 'Menyimpan...' : 'Simpan Konfigurasi QRIS'}</span>
            </button>
          </div>
        </form>

        {/* Live Standee Preview */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Generator QRIS Cepat
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Uji dan unduh poster QRIS dinamis langsung dari konfigurasi Anda.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="qs-test-amt" className="block text-xs font-medium text-slate-600">
                Nominal (IDR)
              </label>
              <input
                id="qs-test-amt"
                type="text"
                inputMode="numeric"
                value={testAmount}
                onChange={(e) => setTestAmount(e.target.value.replace(/\D/g, '').slice(0, 8))}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            <div>
              <label htmlFor="qs-test-ref" className="block text-xs font-medium text-slate-600">
                Referensi
              </label>
              <input
                id="qs-test-ref"
                type="text"
                value={testRef}
                onChange={(e) => setTestRef(e.target.value.slice(0, 24))}
                className="mt-1 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
          </div>

          <div className="pt-2 flex flex-col items-center">
            {dynamicPreview.ok ? (
              <>
                <p className="text-xs text-slate-500">
                  {parsedStatic.merchantName} · {parsedStatic.merchantCity}
                </p>
                <p className="mt-1 mb-4 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                  {formatRupiah(dynamicPreview.amount)}
                </p>
                <QrCodeCanvas
                  payload={dynamicPreview.payload}
                  size={210}
                  merchantName={parsedStatic.merchantName || businessName}
                  amount={dynamicPreview.amount}
                  invoiceId={testRef || 'QRIS-DYNAMIC'}
                  showDownload
                  downloadLabel="Unduh Standee PNG"
                />
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(dynamicPreview.payload);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-blue-800 hover:underline cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Payload disalin' : 'Salin string QRIS dinamis'}</span>
                </button>
              </>
            ) : (
              <div className="w-full py-12 text-center text-xs text-slate-500 border border-dashed border-slate-300 rounded-xl bg-slate-50 px-4">
                {dynamicPreview.error || 'Lengkapi payload QRIS statis yang valid dan nominal minimal Rp 1.000.'}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
