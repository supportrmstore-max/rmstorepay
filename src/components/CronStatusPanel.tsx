import { useCallback, useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Send } from 'lucide-react';
import type { CronStatusResponse } from '../types';

function formatUptime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const days = Math.floor(s / 86400);
  const hours = Math.floor((s % 86400) / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (days > 0) return `${days}h ${hours}j ${mins}m`;
  if (hours > 0) return `${hours}j ${mins}m ${secs}d`;
  if (mins > 0) return `${mins}m ${secs}d`;
  return `${secs} dtk`;
}

function formatClock(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function CronStatusPanel() {
  const [status, setStatus] = useState<CronStatusResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [pinging, setPinging] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const isDevPreview =
    typeof window !== 'undefined' &&
    window.location.hostname.startsWith('ais-dev-');

  const publicOrigin =
    typeof window !== 'undefined'
      ? isDevPreview
        ? window.location.origin.replace('://ais-dev-', '://ais-pre-')
        : window.location.origin
      : 'https://aruspay.id';

  const heartbeatUrl = `${publicOrigin}/api/v1/cron/heartbeat`;
  const healthUrl = `${publicOrigin}/api/health`;

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/cron/status', { cache: 'no-store' });
      const json = (await res.json()) as CronStatusResponse;
      if (res.ok && json.ok) {
        setStatus(json);
      }
    } catch {
      setMessage({ type: 'err', text: 'Gagal memuat status cronjob dari server.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
  }, [fetchStatus]);

  const handleTestHeartbeat = async () => {
    setPinging(true);
    setMessage(null);
    try {
      const res = await fetch('/api/v1/cron/heartbeat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Cron-Source': 'dashboard-test',
        },
        body: JSON.stringify({ source: 'dashboard-test' }),
      });
      const json = (await res.json()) as { ok?: boolean; message?: string; error?: string };
      if (!res.ok || !json.ok) {
        setMessage({
          type: 'err',
          text: json.error || 'Heartbeat ditolak (periksa CRON_SECRET bila diaktifkan).',
        });
      } else {
        setMessage({
          type: 'ok',
          text: json.message || 'Heartbeat berhasil dicatat oleh server.',
        });
      }
      await fetchStatus();
    } catch {
      setMessage({ type: 'err', text: 'Tidak dapat menghubungi endpoint heartbeat.' });
    } finally {
      setPinging(false);
    }
  };

  const copyValue = (text: string, id: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
      <div className="px-6 py-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900">
            Sistem Aktif 24/7 (GitHub Actions + Firebase + Cronjob)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Workflow <span className="font-mono text-slate-700">.github/workflows/keepalive-cron.yml</span> memanggil endpoint ini setiap 5 menit agar server tetap responsif dan membersihkan cache memori lama otomatis.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchStatus()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Segarkan</span>
          </button>
          <button
            type="button"
            disabled={pinging}
            onClick={() => void handleTestHeartbeat()}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-800 rounded-lg hover:bg-blue-900 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{pinging ? 'Mengirim...' : 'Uji Heartbeat'}</span>
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-x divide-y lg:divide-y-0 divide-slate-200 border-b border-slate-200 bg-slate-50/70">
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Uptime Server</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {status ? formatUptime(status.uptimeSeconds) : '-'}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Total Heartbeat</p>
          <p className="mt-1 font-display text-xl font-bold text-blue-800 tabular-nums">
            {status ? status.totalPings : 0}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Ping Terakhir</p>
          <p className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
            {formatClock(status?.lastPingAt || null)}
          </p>
        </div>
        <div className="px-6 py-4">
          <p className="text-xs text-slate-500">Proteksi CRON_SECRET</p>
          <p
            className={`mt-1 text-sm font-semibold ${
              status?.secretProtected ? 'text-emerald-700' : 'text-slate-600'
            }`}
          >
            {status?.secretProtected ? 'Aktif' : 'Opsional (Off)'}
          </p>
        </div>
      </div>

      {message && (
        <div
          className={`px-6 py-3 border-b text-xs ${
            message.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {message.text}
        </div>
      )}

      {/* Endpoints & 3-Layer Stack */}
      <div className="p-6 grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <div>
            <p className="text-xs font-medium text-slate-600">URL Cronjob Heartbeat (POST / GET)</p>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 break-all">
                {heartbeatUrl}
              </code>
              <button
                type="button"
                onClick={() => copyValue(heartbeatUrl, 'cron-hb')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedId === 'cron-hb' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'cron-hb' ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-600">URL Uptime Health Check (GET)</p>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-slate-50 border border-slate-300 rounded-lg px-3 py-2 text-slate-900 break-all">
                {healthUrl}
              </code>
              <button
                type="button"
                onClick={() => copyValue(healthUrl, 'cron-hl')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedId === 'cron-hl' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'cron-hl' ? 'Disalin' : 'Salin'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2.5 text-xs text-slate-600 leading-relaxed">
          <p className="font-semibold text-slate-900">Arsitektur 24/7 ArusPay</p>
          <p>
            <span className="font-semibold text-slate-900">Firebase Firestore:</span> Database cloud aktif nonstop 24/7 untuk menyimpan invoice, mutasi, dan profil merchant.
          </p>
          <p>
            <span className="font-semibold text-slate-900">GitHub Actions:</span> Otomatis menjalankan ping tiap 5 menit setelah repo di-push ke GitHub.
          </p>
          <p>
            <span className="font-semibold text-slate-900">Cron Eksternal:</span> Untuk interval 1 menit tanpa jeda, arahkan <span className="font-mono">cron-job.org</span> atau UptimeRobot ke URL di samping.
          </p>
        </div>
      </div>

      {/* Recent Pings Table */}
      <div className="border-t border-slate-200">
        {!status || status.recentPings.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-slate-500">
            Belum ada heartbeat tercatat pada sesi server ini. Klik <span className="font-medium text-slate-700">Uji Heartbeat</span> atau aktifkan workflow di tab GitHub Actions.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[600px]">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-6">Waktu</th>
                  <th className="py-2.5 px-6">Sumber</th>
                  <th className="py-2.5 px-6">Metode</th>
                  <th className="py-2.5 px-6">IP (Disamarkan)</th>
                  <th className="py-2.5 px-6 text-right">Uptime</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {status.recentPings.map((ping) => (
                  <tr key={ping.id} className="hover:bg-slate-50">
                    <td className="py-3 px-6 font-mono text-slate-900 tabular-nums whitespace-nowrap">
                      {formatClock(ping.receivedAt)}
                    </td>
                    <td className="py-3 px-6 font-medium text-blue-800 whitespace-nowrap">
                      {ping.source}
                    </td>
                    <td className="py-3 px-6 font-mono text-slate-600 whitespace-nowrap">
                      {ping.method}
                    </td>
                    <td className="py-3 px-6 font-mono text-slate-500 whitespace-nowrap">
                      {ping.sourceIp}
                    </td>
                    <td className="py-3 px-6 font-mono text-slate-700 text-right tabular-nums whitespace-nowrap">
                      {formatUptime(ping.uptimeSeconds)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
