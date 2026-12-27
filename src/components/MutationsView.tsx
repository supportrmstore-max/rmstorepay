import { useMemo, useState } from 'react';
import { Download, Plus, Search } from 'lucide-react';
import { formatRupiah } from '../lib/qris';
import {
  CHANNEL_META,
  type DepositRecord,
  type MutationMatchStatus,
  type MutationRecord,
  type PaymentChannel,
} from '../types';

interface MutationsViewProps {
  deposits: DepositRecord[];
  mutations: MutationRecord[];
  onRecordMutation: (input: {
    source: PaymentChannel;
    amount: number;
    description: string;
  }) => Promise<{ matchedInvoiceId?: string }>;
}

export function MutationsView({
  deposits,
  mutations,
  onRecordMutation,
}: MutationsViewProps) {
  const [filter, setFilter] = useState<'all' | MutationMatchStatus>('all');
  const [search, setSearch] = useState('');

  // Manual incoming mutation simulator
  const [source, setSource] = useState<PaymentChannel>('QRIS');
  const [amountInput, setAmountInput] = useState('');
  const [description, setDescription] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'info' | 'err'; text: string } | null>(null);

  const pendingDeposits = useMemo(
    () => deposits.filter((d) => d.status === 'pending'),
    [deposits]
  );

  const filteredMutations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mutations.filter((m) => {
      if (filter !== 'all' && m.matchStatus !== filter) return false;
      if (!q) return true;
      return (
        m.description.toLowerCase().includes(q) ||
        m.source.toLowerCase().includes(q) ||
        (m.matchedInvoiceId || '').toLowerCase().includes(q)
      );
    });
  }, [mutations, filter, search]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const amount = Number.parseInt(amountInput.replace(/\D/g, ''), 10);
    if (!Number.isFinite(amount) || amount < 1 || amount > 50000000) {
      setFeedback({ type: 'err', text: 'Masukkan nominal mutasi antara Rp 1 hingga Rp 50.000.000.' });
      return;
    }

    const cleanDesc = description.trim() || `Dana masuk ${CHANNEL_META[source].shortLabel}`;
    setBusy(true);
    try {
      const result = await onRecordMutation({
        source,
        amount,
        description: cleanDesc.slice(0, 200),
      });
      setAmountInput('');
      setDescription('');
      if (result.matchedInvoiceId) {
        setFeedback({
          type: 'ok',
          text: `Mutasi cocok otomatis dengan invoice ${result.matchedInvoiceId}. Status deposit berubah menjadi Lunas.`,
        });
      } else {
        setFeedback({
          type: 'info',
          text: 'Mutasi dicatat sebagai Belum Cocok karena tidak ada invoice menunggu dengan nominal yang persis sama.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mencatat mutasi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleExportCsv = () => {
    const header = ['Sumber', 'Tipe', 'Nominal', 'Keterangan', 'Status Pencocokan', 'Invoice Cocok', 'Waktu'];
    const rows = filteredMutations.map((m) => [
      m.source,
      m.direction,
      m.amount,
      `"${m.description.replace(/"/g, '""')}"`,
      m.matchStatus === 'matched' ? 'Cocok Otomatis' : 'Belum Cocok',
      m.matchedInvoiceId || '',
      m.createdAt?.toDate ? m.createdAt.toDate().toISOString() : '',
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `aruspay-mutasi-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Mutasi Otomatis
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Catat dana masuk atau simulasikan callback mutasi bank/QRIS untuk mencocokkan invoice pending secara otomatis berdasarkan nominal tepat.
          </p>
        </div>
        <button
          type="button"
          onClick={handleExportCsv}
          disabled={filteredMutations.length === 0}
          className="inline-flex items-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Download className="w-4 h-4" />
          <span>Ekspor CSV</span>
        </button>
      </div>

      {/* Record / Match Incoming Mutation Panel */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Uji Pencocokan Mutasi Masuk
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Masukkan nominal persis (termasuk kode unik) untuk memicu rekonsiliasi otomatis ke invoice menunggu.
            </p>
          </div>
          {pendingDeposits.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-slate-500">Nominal pending:</span>
              {pendingDeposits.slice(0, 3).map((dep) => (
                <button
                  key={dep.id}
                  type="button"
                  onClick={() => {
                    setSource(dep.channel);
                    setAmountInput(String(dep.totalAmount));
                    setDescription(`Pembayaran masuk ${dep.invoiceId}`);
                  }}
                  className="text-xs font-mono text-blue-800 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-md px-2.5 py-1 cursor-pointer tabular-nums whitespace-nowrap shrink-0"
                >
                  {formatRupiah(dep.totalAmount)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
          <div className="md:col-span-3">
            <label htmlFor="mut-src" className="block text-xs font-medium text-slate-600">
              Sumber Mutasi
            </label>
            <select
              id="mut-src"
              value={source}
              onChange={(e) => setSource(e.target.value as PaymentChannel)}
              className="mt-1.5 w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {(Object.keys(CHANNEL_META) as PaymentChannel[]).map((ch) => (
                <option key={ch} value={ch}>
                  {CHANNEL_META[ch].shortLabel}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-3">
            <label htmlFor="mut-amt" className="block text-xs font-medium text-slate-600">
              Nominal Masuk (IDR)
            </label>
            <input
              id="mut-amt"
              type="text"
              inputMode="numeric"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value.replace(/\D/g, '').slice(0, 8))}
              placeholder="50127"
              required
              className="mt-1.5 w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="mut-desc" className="block text-xs font-medium text-slate-600">
              Keterangan Bank / E-Wallet
            </label>
            <input
              id="mut-desc"
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="QRIS CR / TRANSFER DANA"
              maxLength={200}
              className="mt-1.5 w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
          <div className="md:col-span-2 flex items-end">
            <button
              type="submit"
              disabled={busy}
              className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{busy ? 'Mencocokkan...' : 'Catat'}</span>
            </button>
          </div>
        </div>

        {feedback && (
          <p
            className={`text-xs rounded-lg px-3.5 py-2.5 border ${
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
      </form>

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
          {(
            [
              { id: 'all', label: 'Semua' },
              { id: 'matched', label: 'Cocok Otomatis' },
              { id: 'unmatched', label: 'Belum Cocok' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari mutasi atau invoice..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
          />
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        {filteredMutations.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">Belum ada catatan mutasi</p>
            <p className="mt-1 text-xs text-slate-500">
              Mutasi akan muncul otomatis saat deposit dilunasi atau ketika Anda mencatat mutasi masuk di atas.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Sumber</th>
                  <th className="py-3 px-6">Keterangan</th>
                  <th className="py-3 px-6 text-right">Nominal</th>
                  <th className="py-3 px-6">Status Cocok</th>
                  <th className="py-3 px-6">Invoice</th>
                  <th className="py-3 px-6">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredMutations.map((m) => (
                  <tr key={m.id} className="hover:bg-slate-50 transition-colors">
                    <td className="py-3.5 px-6 text-xs font-medium text-slate-900 whitespace-nowrap">
                      {m.source} · {m.direction}
                    </td>
                    <td className="py-3.5 px-6 text-xs text-slate-700 truncate max-w-[240px]">
                      {m.description}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs font-semibold text-emerald-700 text-right tabular-nums whitespace-nowrap">
                      +{formatRupiah(m.amount)}
                    </td>
                    <td
                      className={`py-3.5 px-6 text-xs font-semibold whitespace-nowrap ${
                        m.matchStatus === 'matched' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {m.matchStatus === 'matched' ? 'Cocok Otomatis' : 'Belum Cocok'}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {m.matchedInvoiceId || '-'}
                    </td>
                    <td className="py-3.5 px-6 text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {m.createdAt?.toDate
                        ? m.createdAt.toDate().toLocaleString('id-ID', {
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
