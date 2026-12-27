import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Plus } from 'lucide-react';
import { formatRupiah } from '../lib/qris';
import type { DashboardSection, DepositRecord, MerchantProfile, MutationRecord } from '../types';

interface OverviewViewProps {
  merchant: MerchantProfile;
  deposits: DepositRecord[];
  mutations: MutationRecord[];
  onNavigate: (section: DashboardSection) => void;
  onOpenNewDeposit: () => void;
  onSelectDeposit: (deposit: DepositRecord) => void;
}

const STATUS_LABEL: Record<DepositRecord['status'], string> = {
  pending: 'Menunggu',
  paid: 'Lunas',
  expired: 'Kedaluwarsa',
  cancelled: 'Dibatalkan',
};

const STATUS_COLOR: Record<DepositRecord['status'], string> = {
  pending: 'text-amber-700',
  paid: 'text-emerald-700',
  expired: 'text-red-700',
  cancelled: 'text-slate-500',
};

export function OverviewView({
  merchant,
  deposits,
  mutations,
  onNavigate,
  onOpenNewDeposit,
  onSelectDeposit,
}: OverviewViewProps) {
  const stats = useMemo(() => {
    const pendingDeposits = deposits.filter((d) => d.status === 'pending');
    const paidDeposits = deposits.filter((d) => d.status === 'paid');
    const pendingVolume = pendingDeposits.reduce((sum, d) => sum + d.totalAmount, 0);
    const totalSettled = deposits.length > 0 ? Math.round((paidDeposits.length / deposits.length) * 100) : 0;

    return {
      pendingCount: pendingDeposits.length,
      pendingVolume,
      paidRate: totalSettled,
      unmatchedMutations: mutations.filter((m) => m.matchStatus === 'unmatched').length,
    };
  }, [deposits, mutations]);

  // Build 7-day volume series from real Firestore deposit records
  const chartData = useMemo(() => {
    const days: Array<{ key: string; label: string; lunas: number; menunggu: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const label = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      days.push({ key, label, lunas: 0, menunggu: 0 });
    }

    const byKey = new Map(days.map((item) => [item.key, item]));
    for (const dep of deposits) {
      const ts = dep.createdAt?.toDate ? dep.createdAt.toDate() : new Date();
      const key = `${ts.getFullYear()}-${String(ts.getMonth() + 1).padStart(2, '0')}-${String(ts.getDate()).padStart(2, '0')}`;
      const bucket = byKey.get(key);
      if (!bucket) continue;
      if (dep.status === 'paid') {
        bucket.lunas += dep.totalAmount;
      } else if (dep.status === 'pending') {
        bucket.menunggu += dep.totalAmount;
      }
    }
    return days;
  }, [deposits]);

  const recentDeposits = deposits.slice(0, 6);

  return (
    <div className="space-y-8">
      {/* Top Action Row */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900">
            Ringkasan Merchant
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {merchant.businessName} · Potongan MDR 0% · {merchant.qrisMerchantName || 'QRIS Demo Aktif'}
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenNewDeposit}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Deposit Baru</span>
        </button>
      </div>

      {/* Flat Hairline KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white border border-slate-200 rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Saldo Terkumpul</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {formatRupiah(merchant.balanceTotal)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {merchant.paidCount} transaksi lunas
          </p>
        </div>

        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Menunggu Pembayaran</p>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {formatRupiah(stats.pendingVolume)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {stats.pendingCount} invoice aktif
          </p>
        </div>

        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Tingkat Keberhasilan</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.paidRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Dari {deposits.length} invoice tercatat
          </p>
        </div>

        <div className="p-6">
          <p className="text-xs font-medium text-slate-500">Mutasi Belum Cocok</p>
          <p className="mt-2 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {stats.unmatchedMutations}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            Total {mutations.length} entri mutasi
          </p>
        </div>
      </div>

      {/* Volume Chart */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Volume Deposit 7 Hari Terakhir
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Perbandingan dana lunas dan tagihan menunggu pembayaran
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-blue-800 inline-block" />
              Lunas
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-500 inline-block" />
              Menunggu
            </span>
          </div>
        </div>

        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: '#64748b' }}
                axisLine={{ stroke: '#e2e8f0' }}
                tickLine={false}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#64748b' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(val: number) =>
                  val >= 1000000 ? `${(val / 1000000).toFixed(1)}jt` : val >= 1000 ? `${Math.round(val / 1000)}rb` : `${val}`
                }
              />
              <Tooltip
                formatter={(value: unknown, name: unknown) => [
                  formatRupiah(Number(value) || 0),
                  name === 'lunas' ? 'Lunas' : 'Menunggu',
                ]}
                contentStyle={{
                  backgroundColor: '#ffffff',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              />
              <Area
                type="monotone"
                dataKey="lunas"
                stroke="#1e40af"
                strokeWidth={2}
                fill="#dbeafe"
                fillOpacity={0.7}
              />
              <Area
                type="monotone"
                dataKey="menunggu"
                stroke="#d97706"
                strokeWidth={2}
                fill="#fef3c7"
                fillOpacity={0.6}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Recent Deposits Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Deposit Terbaru
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('deposits')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-800 hover:underline cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Lihat semua</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {recentDeposits.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-900">Belum ada transaksi deposit</p>
            <p className="mt-1 text-xs text-slate-500">
              Buat invoice deposit pertama untuk menghasilkan kode QRIS dinamis dengan nominal terkunci.
            </p>
            <button
              type="button"
              onClick={onOpenNewDeposit}
              className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Buat Deposit Pertama</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Invoice</th>
                  <th className="py-3 px-6">Pelanggan</th>
                  <th className="py-3 px-6">Kanal</th>
                  <th className="py-3 px-6 text-right">Total Tagihan</th>
                  <th className="py-3 px-6">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {recentDeposits.map((dep) => (
                  <tr
                    key={dep.id}
                    onClick={() => onSelectDeposit(dep)}
                    className="hover:bg-slate-50 transition-colors cursor-pointer"
                  >
                    <td className="py-3.5 px-6 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                      {dep.invoiceId}
                    </td>
                    <td className="py-3.5 px-6 text-slate-700 truncate max-w-[180px]">
                      {dep.customerName}
                    </td>
                    <td className="py-3.5 px-6 text-xs text-slate-600 whitespace-nowrap">
                      {dep.channel}
                    </td>
                    <td className="py-3.5 px-6 font-mono text-xs font-semibold text-slate-900 text-right tabular-nums whitespace-nowrap">
                      {formatRupiah(dep.totalAmount)}
                    </td>
                    <td className={`py-3.5 px-6 text-xs font-semibold whitespace-nowrap ${STATUS_COLOR[dep.status]}`}>
                      {STATUS_LABEL[dep.status]}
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
