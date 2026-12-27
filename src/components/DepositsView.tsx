import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Download,
  Plus,
  Search,
  X,
} from 'lucide-react';
import {
  DEFAULT_DEMO_STATIC_QRIS,
  convertStaticToDynamicQris,
  formatRupiah,
} from '../lib/qris';
import { CHANNEL_META, type DepositRecord, type DepositStatus, type MerchantProfile, type PaymentChannel } from '../types';
import { QrCodeCanvas } from './QrCodeCanvas';

const PRESET_AMOUNTS = [10000, 25000, 50000, 100000, 250000, 500000];

const STATUS_META: Record<DepositStatus, { label: string; className: string }> = {
  pending: { label: 'Menunggu', className: 'text-amber-700' },
  paid: { label: 'Lunas', className: 'text-emerald-700' },
  expired: { label: 'Kedaluwarsa', className: 'text-red-700' },
  cancelled: { label: 'Dibatalkan', className: 'text-slate-500' },
};

export interface CreateDepositInput {
  amount: number;
  channel: PaymentChannel;
  customerName: string;
  customerEmail?: string;
  externalRef?: string;
  note?: string;
  useUniqueCode: boolean;
}

interface DepositsViewProps {
  merchant: MerchantProfile;
  deposits: DepositRecord[];
  showCreateModal: boolean;
  onToggleCreateModal: (open: boolean) => void;
  selectedDeposit: DepositRecord | null;
  onSelectDeposit: (deposit: DepositRecord | null) => void;
  onCreateDeposit: (input: CreateDepositInput) => Promise<DepositRecord>;
  onMarkPaid: (deposit: DepositRecord) => Promise<void>;
  onCancelDeposit: (deposit: DepositRecord) => Promise<void>;
  onExpireDeposit: (deposit: DepositRecord) => Promise<void>;
}

function formatCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return '00:00';
  const totalSec = Math.floor(msRemaining / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function DepositsView({
  merchant,
  deposits,
  showCreateModal,
  onToggleCreateModal,
  selectedDeposit,
  onSelectDeposit,
  onCreateDeposit,
  onMarkPaid,
  onCancelDeposit,
  onExpireDeposit,
}: DepositsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | DepositStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Create form state
  const [amountInput, setAmountInput] = useState('50000');
  const [channel, setChannel] = useState<PaymentChannel>('QRIS');
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [externalRef, setExternalRef] = useState('');
  const [note, setNote] = useState('');
  const [useUniqueCode, setUseUniqueCode] = useState(merchant.uniqueCodeEnabled);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Detail modal state
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [actionBusy, setActionBusy] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (!selectedDeposit || selectedDeposit.status !== 'pending') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [selectedDeposit]);

  useEffect(() => {
    setStatusMessage('');
  }, [selectedDeposit?.id]);

  const filteredDeposits = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return deposits.filter((dep) => {
      if (statusFilter !== 'all' && dep.status !== statusFilter) return false;
      if (!q) return true;
      return (
        dep.invoiceId.toLowerCase().includes(q) ||
        dep.customerName.toLowerCase().includes(q) ||
        (dep.externalRef || '').toLowerCase().includes(q) ||
        dep.channel.toLowerCase().includes(q)
      );
    });
  }, [deposits, statusFilter, searchQuery]);

  const handleCopy = (val: string, key: string) => {
    void navigator.clipboard.writeText(val);
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const parsedAmount = Number.parseInt(amountInput.replace(/\D/g, ''), 10);
    if (!Number.isFinite(parsedAmount) || parsedAmount < 1000 || parsedAmount > 50000000) {
      setFormError('Nominal deposit harus antara Rp 1.000 hingga Rp 50.000.000.');
      return;
    }
    const cleanName = customerName.trim();
    if (!cleanName) {
      setFormError('Nama pelanggan wajib diisi.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await onCreateDeposit({
        amount: parsedAmount,
        channel,
        customerName: cleanName.slice(0, 100),
        customerEmail: customerEmail.trim().slice(0, 160) || undefined,
        externalRef: externalRef.trim().slice(0, 80) || undefined,
        note: note.trim().slice(0, 200) || undefined,
        useUniqueCode,
      });
      setCustomerName('');
      setCustomerEmail('');
      setExternalRef('');
      setNote('');
      onToggleCreateModal(false);
      onSelectDeposit(created);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal membuat invoice deposit.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['Invoice ID', 'Pelanggan', 'Kanal', 'Nominal Pokok', 'Kode Unik', 'Total Tagihan', 'Biaya MDR', 'Status', 'Ref Eksternal', 'Dibuat'];
    const rows = filteredDeposits.map((d) => [
      d.invoiceId,
      `"${d.customerName.replace(/"/g, '""')}"`,
      d.channel,
      d.amount,
      d.uniqueCode,
      d.totalAmount,
      d.fee,
      STATUS_META[d.status].label,
      `"${(d.externalRef || '').replace(/"/g, '""')}"`,
      d.createdAt?.toDate ? d.createdAt.toDate().toISOString() : '',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aruspay-deposits-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const activeQrPayload = useMemo(() => {
    if (!selectedDeposit || selectedDeposit.channel !== 'QRIS') return '';
    if (selectedDeposit.qrisDynamicPayload) return selectedDeposit.qrisDynamicPayload;
    try {
      const base = merchant.staticQrisPayload || DEFAULT_DEMO_STATIC_QRIS;
      return convertStaticToDynamicQris(base, selectedDeposit.totalAmount, selectedDeposit.invoiceId).dynamicPayload;
    } catch {
      return '';
    }
  }, [selectedDeposit, merchant.staticQrisPayload]);

  const expiryMs = selectedDeposit?.expiresAt?.toMillis ? selectedDeposit.expiresAt.toMillis() : 0;
  const remainingMs = Math.max(0, expiryMs - nowMs);
  const isSelectedExpired = Boolean(selectedDeposit && selectedDeposit.status === 'pending' && expiryMs > 0 && remainingMs <= 0);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Deposit Otomatis
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Buat invoice deposit dengan QRIS dinamis atau transfer berkode unik dan pantau status pelunasan.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredDeposits.length === 0}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            <span>Ekspor CSV</span>
          </button>
          <button
            type="button"
            onClick={() => onToggleCreateModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Buat Deposit</span>
          </button>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'pending', label: 'Menunggu' },
              { id: 'paid', label: 'Lunas' },
              { id: 'expired', label: 'Kedaluwarsa' },
              { id: 'cancelled', label: 'Dibatalkan' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Cari invoice atau pelanggan..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {filteredDeposits.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900">
              {deposits.length === 0 ? 'Belum ada invoice deposit' : 'Tidak ada invoice sesuai filter'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {deposits.length === 0
                ? 'Klik tombol Buat Deposit untuk membuat tagihan QRIS dinamis pertama Anda.'
                : 'Ubah kata kunci pencarian atau pilih tab status lainnya.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[780px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Invoice</th>
                  <th className="py-3 px-6">Pelanggan</th>
                  <th className="py-3 px-6">Kanal</th>
                  <th className="py-3 px-6 text-right">Nominal Pokok</th>
                  <th className="py-3 px-6 text-right">Kode Unik</th>
                  <th className="py-3 px-6 text-right">Total Tagihan</th>
                  <th className="py-3 px-6">Status</th>
                  <th className="py-3 px-6">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDeposits.map((dep) => {
                  const createdLabel = dep.createdAt?.toDate
                    ? dep.createdAt.toDate().toLocaleString('id-ID', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })
                    : '-';
                  return (
                    <tr
                      key={dep.id}
                      onClick={() => onSelectDeposit(dep)}
                      className="hover:bg-slate-50 transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-6 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {dep.invoiceId}
                        {dep.externalRef && (
                          <span className="block font-sans text-[11px] font-normal text-slate-500 mt-0.5 truncate max-w-[140px]">
                            Ref: {dep.externalRef}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-slate-700 truncate max-w-[180px]">
                        {dep.customerName}
                      </td>
                      <td className="py-3.5 px-6 text-xs text-slate-600 whitespace-nowrap">
                        {CHANNEL_META[dep.channel].shortLabel}
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs text-slate-600 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(dep.amount)}
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs text-slate-600 text-right tabular-nums whitespace-nowrap">
                        +{dep.uniqueCode}
                      </td>
                      <td className="py-3.5 px-6 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                        {formatRupiah(dep.totalAmount)}
                      </td>
                      <td className={`py-3.5 px-6 text-xs font-semibold whitespace-nowrap ${STATUS_META[dep.status].className}`}>
                        {STATUS_META[dep.status].label}
                      </td>
                      <td className="py-3.5 px-6 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {createdLabel}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Deposit Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <h2 className="font-display text-lg font-semibold text-slate-900">
                Buat Invoice Deposit Baru
              </h2>
              <button
                type="button"
                aria-label="Tutup modal"
                onClick={() => onToggleCreateModal(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreateSubmit(e)} className="p-6 space-y-5">
              <div>
                <label htmlFor="dep-amount" className="block text-sm font-medium text-slate-700">
                  Nominal Deposit (IDR)
                </label>
                <div className="mt-1.5 flex items-center border border-slate-300 rounded-lg overflow-hidden focus-within:ring-2 focus-within:ring-blue-700">
                  <span className="px-3.5 py-2.5 text-sm font-medium text-slate-500 bg-slate-50 border-r border-slate-200">
                    Rp
                  </span>
                  <input
                    id="dep-amount"
                    type="text"
                    inputMode="numeric"
                    value={amountInput}
                    onChange={(e) => setAmountInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
                    className="w-full px-3.5 py-2.5 font-mono text-base font-semibold text-slate-900 outline-none tabular-nums"
                    required
                  />
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {PRESET_AMOUNTS.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setAmountInput(String(val))}
                      className={`px-2.5 py-1 text-xs font-mono rounded-md border cursor-pointer whitespace-nowrap shrink-0 ${
                        Number(amountInput) === val
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {formatRupiah(val)}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="text-sm font-medium text-slate-700">Kanal Pembayaran</p>
                <div className="mt-2 grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(Object.keys(CHANNEL_META) as PaymentChannel[]).map((ch) => (
                    <button
                      key={ch}
                      type="button"
                      onClick={() => setChannel(ch)}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer whitespace-nowrap ${
                        channel === ch
                          ? 'bg-blue-800 text-white border-blue-800'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {CHANNEL_META[ch].shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dep-name" className="block text-sm font-medium text-slate-700">
                    Nama Pelanggan
                  </label>
                  <input
                    id="dep-name"
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Contoh: Budi Santoso"
                    maxLength={100}
                    required
                    className="mt-1.5 w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                <div>
                  <label htmlFor="dep-email" className="block text-sm font-medium text-slate-700">
                    Email (Opsional)
                  </label>
                  <input
                    id="dep-email"
                    type="email"
                    value={customerEmail}
                    onChange={(e) => setCustomerEmail(e.target.value)}
                    placeholder="pelanggan@email.com"
                    maxLength={160}
                    className="mt-1.5 w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="dep-ref" className="block text-sm font-medium text-slate-700">
                    Ref Order Eksternal
                  </label>
                  <input
                    id="dep-ref"
                    type="text"
                    value={externalRef}
                    onChange={(e) => setExternalRef(e.target.value)}
                    placeholder="ORDER-1042"
                    maxLength={80}
                    className="mt-1.5 w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
                <div>
                  <label htmlFor="dep-note" className="block text-sm font-medium text-slate-700">
                    Catatan
                  </label>
                  <input
                    id="dep-note"
                    type="text"
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="Top-up saldo member"
                    maxLength={200}
                    className="mt-1.5 w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 py-3 border-y border-slate-200">
                <div>
                  <p className="text-sm font-medium text-slate-900">Tambahkan kode unik</p>
                  <p className="text-xs text-slate-500">Mempermudah pencocokan mutasi otomatis</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={useUniqueCode}
                  onClick={() => setUseUniqueCode((v) => !v)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap shrink-0 ${
                    useUniqueCode
                      ? 'bg-blue-800 text-white border-blue-800'
                      : 'bg-slate-100 text-slate-700 border-slate-300'
                  }`}
                >
                  {useUniqueCode ? 'Aktif' : 'Nonaktif'}
                </button>
              </div>

              {formError && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5">
                  {formError}
                </p>
              )}

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => onToggleCreateModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-5 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Membuat Invoice...' : 'Buat Tagihan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Invoice Detail & QRIS Modal */}
      {selectedDeposit && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-sm font-semibold text-slate-900">
                  {selectedDeposit.invoiceId}
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {CHANNEL_META[selectedDeposit.channel].label} ·{' '}
                  <span className={`font-semibold ${STATUS_META[selectedDeposit.status].className}`}>
                    {STATUS_META[selectedDeposit.status].label}
                  </span>
                </p>
              </div>
              <button
                type="button"
                aria-label="Tutup detail invoice"
                onClick={() => onSelectDeposit(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-12 gap-8">
              <div className="md:col-span-6 flex flex-col items-center justify-center">
                {selectedDeposit.channel === 'QRIS' && activeQrPayload ? (
                  <QrCodeCanvas
                    payload={activeQrPayload}
                    size={216}
                    merchantName={merchant.qrisMerchantName || merchant.businessName}
                    amount={selectedDeposit.totalAmount}
                    invoiceId={selectedDeposit.invoiceId}
                    showDownload
                  />
                ) : (
                  <div className="w-full bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-4">
                    <div>
                      <p className="text-xs text-slate-500">Nomor Rekening / Tujuan</p>
                      <div className="mt-1 flex items-center justify-between gap-2">
                        <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {CHANNEL_META[selectedDeposit.channel].accountNumber}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopy(
                              CHANNEL_META[selectedDeposit.channel].accountNumber.replace(/\s/g, ''),
                              'acct'
                            )
                          }
                          className="p-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                          aria-label="Salin nomor rekening"
                        >
                          {copiedId === 'acct' ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-4 h-4" />}
                        </button>
                      </div>
                      <p className="text-xs text-slate-600 mt-1">
                        a.n. {CHANNEL_META[selectedDeposit.channel].accountHolder}
                      </p>
                    </div>
                  </div>
                )}

                {selectedDeposit.status === 'pending' && (
                  <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-mono text-amber-700 tabular-nums">
                    <Clock className="w-3.5 h-3.5" />
                    <span>
                      {isSelectedExpired
                        ? 'Waktu pembayaran berakhir'
                        : `Kedaluwarsa dalam ${formatCountdown(remainingMs)}`}
                    </span>
                  </div>
                )}
              </div>

              <div className="md:col-span-6 space-y-4">
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                  <p className="text-xs text-slate-500">Total yang wajib dibayar</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {formatRupiah(selectedDeposit.totalAmount)}
                    </p>
                    <button
                      type="button"
                      onClick={() => handleCopy(String(selectedDeposit.totalAmount), 'amt')}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {copiedId === 'amt' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedId === 'amt' ? 'Disalin' : 'Salin'}</span>
                    </button>
                  </div>
                  <div className="mt-3 pt-3 border-t border-slate-200 space-y-1.5 text-xs tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Nominal pokok</span>
                      <span className="font-mono text-slate-800">{formatRupiah(selectedDeposit.amount)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Kode unik</span>
                      <span className="font-mono text-slate-800">+{selectedDeposit.uniqueCode}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-500">Potongan MDR</span>
                      <span className="font-mono text-emerald-700 font-medium">Rp 0 (0%)</span>
                    </div>
                  </div>
                </div>

                <div className="text-xs text-slate-600 leading-relaxed space-y-1">
                  <p className="font-medium text-slate-800">Pelanggan: {selectedDeposit.customerName}</p>
                  {selectedDeposit.externalRef && <p className="font-mono">Ref Eksternal: {selectedDeposit.externalRef}</p>}
                  <p className="pt-1">{CHANNEL_META[selectedDeposit.channel].instruction}</p>
                </div>

                {statusMessage && (
                  <p className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                    {statusMessage}
                  </p>
                )}

                {selectedDeposit.status === 'pending' && (
                  <div className="pt-2 space-y-2.5">
                    {!isSelectedExpired ? (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={async () => {
                          setActionBusy(true);
                          try {
                            await onMarkPaid(selectedDeposit);
                            setStatusMessage('Pembayaran tercatat lunas, mutasi cocok otomatis, dan log webhook dibuat.');
                          } finally {
                            setActionBusy(false);
                          }
                        }}
                        className="w-full py-2.5 px-4 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {actionBusy ? 'Memproses...' : 'Simulasikan Pembayaran Lunas'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={async () => {
                          setActionBusy(true);
                          try {
                            await onExpireDeposit(selectedDeposit);
                          } finally {
                            setActionBusy(false);
                          }
                        }}
                        className="w-full py-2.5 px-4 text-sm font-medium text-white bg-amber-700 rounded-lg hover:bg-amber-800 transition-colors cursor-pointer disabled:opacity-60"
                      >
                        Tandai Kedaluwarsa
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={async () => {
                        setActionBusy(true);
                        try {
                          await onCancelDeposit(selectedDeposit);
                        } finally {
                          setActionBusy(false);
                        }
                      }}
                      className="w-full py-2 px-4 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      Batalkan Invoice
                    </button>
                  </div>
                )}

                {selectedDeposit.status === 'paid' && (
                  <div className="pt-2 border-t border-slate-200 text-xs text-emerald-700 font-medium">
                    Invoice ini sudah lunas dan terkunci secara permanen.
                    {selectedDeposit.paidAt?.toDate && (
                      <span className="block font-normal text-slate-500 mt-0.5 tabular-nums">
                        Dikonfirmasi pada {selectedDeposit.paidAt.toDate().toLocaleString('id-ID')}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
