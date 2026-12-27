import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { formatRupiah } from '../lib/qris';
import type { QristaMonitorLog, QristaMonitorSummary } from '../types';

type MonitorFilter = 'external' | 'all' | 'accepted' | 'failed' | 'probe';

interface QristaMonitorPanelProps {
  receiverUrl: string;
  isDevPreview?: boolean;
  refreshSignal?: number;
}

const OUTCOME_META: Record<
  QristaMonitorLog['outcome'],
  { label: string; textClass: string }
> = {
  accepted: { label: 'Diterima', textClass: 'text-emerald-700' },
  unauthorized: { label: 'Ditolak', textClass: 'text-red-700' },
  forbidden: { label: 'Token Salah', textClass: 'text-red-700' },
  bad_request: { label: 'Payload Invalid', textClass: 'text-amber-700' },
  probe: { label: 'GET Probe', textClass: 'text-blue-800' },
};

function formatClockTime(iso: string | null): string {
  if (!iso) return '-';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatJsonPreview(raw: string): string {
  if (!raw) return '{}';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

export function QristaMonitorPanel({
  receiverUrl,
  isDevPreview = false,
  refreshSignal = 0,
}: QristaMonitorPanelProps) {
  const [logs, setLogs] = useState<QristaMonitorLog[]>([]);
  const [summary, setSummary] = useState<QristaMonitorSummary>({
    total: 0,
    external: 0,
    internal: 0,
    accepted: 0,
    failed: 0,
    probes: 0,
    lastHitAt: null,
    lastExternalHitAt: null,
    serverTime: '',
  });
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [filter, setFilter] = useState<MonitorFilter>('external');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [probing, setProbing] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const curlSnippet = useMemo(
    () =>
      `curl -X POST "${receiverUrl}" \\\n  -H "Content-Type: application/json" \\\n  -H "X-Qrista-Token: qrs_live_TOKEN_ANDA" \\\n  -d '{"packageName":"com.bca.merchant","title":"BCA Merchant: QRIS Berhasil","text":"Pembayaran QRIS Rp 75.000 dari Budi Santoso diterima."}'`,
    [receiverUrl]
  );

  const fetchLogs = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch('/api/v1/qrista/monitor?limit=50', {
        cache: 'no-store',
      });
      const json = (await res.json()) as {
        ok?: boolean;
        summary?: QristaMonitorSummary;
        data?: QristaMonitorLog[];
      };
      if (!res.ok || !json.ok) {
        if (!silent) {
          setErrorMsg('Gagal memuat data monitor dari server.');
        }
        return;
      }
      setErrorMsg(null);
      if (json.summary) setSummary(json.summary);
      if (Array.isArray(json.data)) setLogs(json.data);
    } catch {
      if (!silent) {
        setErrorMsg('Tidak dapat terhubung ke endpoint monitor server.');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchLogs(false);
  }, [fetchLogs, refreshSignal]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void fetchLogs(true);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, fetchLogs]);

  const handleTestProbe = async () => {
    setProbing(true);
    setErrorMsg(null);
    try {
      await fetch('/api/webhook/qris-paid', {
        cache: 'no-store',
        headers: { 'X-ArusPay-Source': 'dashboard-probe' },
      });
      setFilter('all');
      await fetchLogs(true);
    } catch {
      setErrorMsg('Gagal mengirim pemeriksaan GET ke /api/webhook/qris-paid.');
    } finally {
      setProbing(false);
    }
  };

  const handleClearLogs = async () => {
    setClearing(true);
    setErrorMsg(null);
    try {
      const res = await fetch('/api/v1/qrista/monitor', { method: 'DELETE' });
      if (!res.ok) {
        setErrorMsg('Gagal membersihkan log monitor.');
        return;
      }
      setExpandedId(null);
      await fetchLogs(true);
    } catch {
      setErrorMsg('Tidak dapat terhubung ke server untuk membersihkan log.');
    } finally {
      setClearing(false);
    }
  };

  const copyValue = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(
      () => setCopiedId((prev) => (prev === id ? null : prev)),
      1800
    );
  };

  const filteredLogs = useMemo(() => {
    if (filter === 'external') return logs.filter((l) => l.sourceKind === 'external');
    if (filter === 'all') return logs;
    if (filter === 'accepted') return logs.filter((l) => l.outcome === 'accepted');
    if (filter === 'probe') return logs.filter((l) => l.outcome === 'probe');
    return logs.filter(
      (l) =>
        l.outcome === 'unauthorized' ||
        l.outcome === 'forbidden' ||
        l.outcome === 'bad_request'
    );
  }, [logs, filter]);

  const filterButtons: Array<{ id: MonitorFilter; label: string; count: number }> = [
    { id: 'external', label: 'Eksternal Saja', count: summary.external },
    { id: 'all', label: 'Semua', count: summary.total },
    { id: 'accepted', label: '200 OK', count: summary.accepted },
    { id: 'failed', label: 'Ditolak (4xx/405)', count: summary.failed },
    { id: 'probe', label: 'GET Probe', count: summary.probes },
  ];

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      {/* Header & Actions */}
      <div className="px-6 py-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Monitor Kiriman Eksternal <span className="font-mono">/api/webhook/qris-paid</span>
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Secara bawaan hanya menampilkan request nyata dari luar browser (aplikasi Qrista Android, Postman, cURL, atau server eksternal), termasuk yang ditolak 4xx/405. Nama header dicatat untuk diagnosis; nilai token &amp; IP otomatis disamarkan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              autoRefresh
                ? 'bg-blue-50 border-blue-700 text-blue-900'
                : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
            }`}
          >
            Auto 3 dtk: {autoRefresh ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchLogs(false)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
          <button
            type="button"
            disabled={probing}
            onClick={() => void handleTestProbe()}
            className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            {probing ? 'Mengirim...' : 'Uji Probe GET'}
          </button>
          <button
            type="button"
            disabled={clearing || logs.length === 0}
            onClick={() => void handleClearLogs()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 bg-white border border-slate-300 rounded-lg hover:text-red-700 hover:border-red-300 hover:bg-red-50 cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Bersihkan Log</span>
          </button>
        </div>
      </div>

      {/* Dev Preview Warning */}
      {isDevPreview && (
        <div className="px-6 py-3.5 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 leading-relaxed">
          <span className="font-semibold">Perhatian URL Eksternal:</span> Anda sedang membuka mode preview privat (<span className="font-mono">ais-dev-…</span>) yang terkunci login Google sehingga aplikasi Qrista Android tidak bisa menembaknya. Gunakan URL publik (<span className="font-mono break-all">{receiverUrl}</span>) di aplikasi Qrista, lalu buka dashboard lewat URL publik yang sama agar log kiriman dari luar langsung muncul di panel ini.
        </div>
      )}

      {/* 4 Compact Hairline KPI Cells */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-slate-200 border-b border-slate-200 bg-slate-50/70">
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Kiriman Eksternal</p>
          <p className="mt-1 font-display text-xl font-bold text-blue-800 tabular-nums">
            {summary.external}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Diterima (200)</p>
          <p className="mt-1 font-display text-xl font-bold text-emerald-700 tabular-nums">
            {summary.accepted}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Ditolak (4xx/405)</p>
          <p className="mt-1 font-display text-xl font-bold text-red-700 tabular-nums">
            {summary.failed}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Eksternal Terakhir</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatClockTime(summary.lastExternalHitAt)}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="px-6 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {filterButtons.map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setFilter(btn.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer tabular-nums whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {btn.label} ({btn.count})
              </button>
            );
          })}
        </div>
        <p className="text-[11px] font-mono text-slate-500 truncate max-w-full">
          URL Publik: {receiverUrl}
        </p>
      </div>

      {errorMsg && (
        <div className="px-6 py-3 bg-red-50 border-b border-red-200 text-xs text-red-700">
          {errorMsg}
        </div>
      )}

      {/* Logs or Empty State */}
      {filteredLogs.length === 0 ? (
        <div className="px-6 py-10 space-y-5">
          <div className="text-center max-w-xl mx-auto">
            <p className="text-sm font-medium text-slate-900">
              {filter === 'external'
                ? 'Menunggu kiriman dari aplikasi Qrista Android di luar.'
                : logs.length === 0
                ? 'Belum ada request masuk ke endpoint webhook.'
                : 'Tidak ada request yang sesuai dengan filter ini.'}
            </p>
            <p className="mt-1 text-xs text-slate-500 leading-relaxed">
              {filter === 'external' && summary.internal > 0 ? (
                <>
                  Terdapat {summary.internal} request simulasi/internal tersembunyi.{' '}
                  <button
                    type="button"
                    onClick={() => setFilter('all')}
                    className="font-medium text-blue-800 hover:underline cursor-pointer"
                  >
                    Tampilkan semua
                  </button>{' '}
                  atau kirim langsung dari aplikasi Qrista Android ke URL di bawah.
                </>
              ) : (
                <>
                  Arahkan aplikasi Qrista Android Anda ke <span className="font-mono text-slate-700">{receiverUrl}</span>. Server juga menerima format <span className="font-mono">application/json</span>, <span className="font-mono">form-urlencoded</span>, atau <span className="font-mono">text/plain</span> JSON.
                </>
              )}
            </p>
          </div>

          {(filter === 'external' || logs.length === 0) && (
            <div className="max-w-3xl mx-auto bg-slate-950 border border-slate-800 rounded-xl overflow-hidden text-slate-100">
              <div className="px-4 py-2.5 border-b border-slate-800 flex items-center justify-between gap-3">
                <span className="text-xs font-mono text-slate-300">
                  Uji Kiriman Eksternal via cURL / Postman / HP
                </span>
                <button
                  type="button"
                  onClick={() => copyValue(curlSnippet, 'mon-curl')}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedId === 'mon-curl' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedId === 'mon-curl' ? 'Disalin' : 'Salin cURL'}</span>
                </button>
              </div>
              <pre className="p-4 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed">
                <code>{curlSnippet}</code>
              </pre>
            </div>
          )}
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {filteredLogs.map((log) => {
            const meta = OUTCOME_META[log.outcome];
            const isExpanded = expandedId === log.id;
            const formattedJson = formatJsonPreview(log.rawBodyPreview);

            return (
              <div key={log.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedId(isExpanded ? null : log.id)}
                  className="w-full px-6 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3 text-left hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 min-w-0">
                    <span
                      className={`font-mono text-xs font-bold tabular-nums w-32 shrink-0 ${meta.textClass}`}
                    >
                      {log.httpStatus} {meta.label}
                    </span>
                    <span
                      className={`text-xs font-semibold w-20 shrink-0 ${
                        log.sourceKind === 'external' ? 'text-blue-800' : 'text-slate-500'
                      }`}
                    >
                      {log.sourceKind === 'external' ? 'Eksternal' : 'Internal'}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-900 shrink-0">
                      {log.method}
                    </span>
                    <span className="font-mono text-xs text-slate-700 truncate max-w-[230px]">
                      {log.path}
                    </span>
                    <span className="text-xs text-slate-500 truncate max-w-[260px]">
                      {log.parsedSummary?.merchant
                        ? `${log.parsedSummary.merchant}${
                            log.parsedSummary.amount !== null
                              ? ` · ${formatRupiah(log.parsedSummary.amount)}`
                              : ''
                          }`
                        : log.message}
                    </span>
                  </div>

                  <div className="flex items-center gap-4 text-xs text-slate-500 font-mono tabular-nums shrink-0">
                    <span>{log.durationMs} ms</span>
                    <span>{formatClockTime(log.receivedAt)}</span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-6 pb-5 pt-1 bg-slate-50 border-t border-slate-100 space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4 text-xs">
                      <div>
                        <p className="text-slate-500">Asal Request</p>
                        <p className="font-semibold text-slate-900 mt-0.5">
                          {log.sourceKind === 'external'
                            ? 'Aplikasi Eksternal'
                            : 'Internal / Simulasi Browser'}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Sumber IP (Disamarkan)</p>
                        <p className="font-mono text-slate-900 mt-0.5 break-all">
                          {log.sourceIp || '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Token Autentikasi</p>
                        <p className="font-mono text-slate-900 mt-0.5 break-all">
                          {log.hasToken
                            ? `${log.tokenHeaderName || 'Token'} · ${log.tokenPreview}`
                            : 'Tidak dikirim'}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Content-Type</p>
                        <p className="font-mono text-slate-900 mt-0.5 break-all">
                          {log.contentType || '-'}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">User-Agent</p>
                        <p
                          className="font-mono text-slate-900 mt-0.5 truncate"
                          title={log.userAgent}
                        >
                          {log.userAgent || '-'}
                        </p>
                      </div>
                    </div>

                    {Array.isArray(log.headerNames) && log.headerNames.length > 0 && (
                      <div className="text-xs bg-white border border-slate-200 rounded-lg px-4 py-3">
                        <span className="font-medium text-slate-700">
                          Header Diterima (nama saja):{' '}
                        </span>
                        <span className="font-mono text-slate-600 break-words">
                          {log.headerNames.join(', ')}
                        </span>
                      </div>
                    )}

                    <div className="text-xs bg-white border border-slate-200 rounded-lg px-4 py-3">
                      <span className="font-medium text-slate-700">Diagnostik: </span>
                      <span className="text-slate-600">{log.message}</span>
                    </div>

                    {log.parsedSummary && (
                      <div className="bg-white border border-slate-200 rounded-lg p-4">
                        <p className="text-xs font-semibold text-slate-800 mb-2">
                          Ringkasan Hasil Parsing
                        </p>
                        <dl className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs">
                          <div>
                            <dt className="text-slate-500">Event</dt>
                            <dd className="font-mono text-slate-900 mt-0.5 break-all">
                              {log.parsedSummary.event || '-'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Merchant</dt>
                            <dd className="font-medium text-slate-900 mt-0.5">
                              {log.parsedSummary.merchant || '-'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Nominal</dt>
                            <dd className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                              {log.parsedSummary.amount !== null
                                ? formatRupiah(log.parsedSummary.amount)
                                : '-'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Pelanggan</dt>
                            <dd className="text-slate-900 mt-0.5">
                              {log.parsedSummary.customer || '-'}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-slate-500">Status</dt>
                            <dd className="font-mono font-semibold text-emerald-700 mt-0.5">
                              {log.parsedSummary.status || '-'}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}

                    <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden text-slate-100">
                      <div className="px-4 py-2 border-b border-slate-800 flex items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-slate-300">
                          Raw JSON Body Preview (nilai rahasia disamarkan)
                        </span>
                        <button
                          type="button"
                          onClick={() => copyValue(formattedJson, `json-${log.id}`)}
                          className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {copiedId === `json-${log.id}` ? (
                            <Check className="w-3 h-3 text-emerald-400" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                          <span>
                            {copiedId === `json-${log.id}` ? 'Disalin' : 'Salin JSON'}
                          </span>
                        </button>
                      </div>
                      <pre className="p-4 text-[11px] font-mono text-slate-200 overflow-x-auto leading-relaxed max-h-64">
                        <code>{formattedJson}</code>
                      </pre>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
