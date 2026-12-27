import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';
import { formatRupiah } from '../lib/qris';

interface QrCodeCanvasProps {
  payload: string;
  size?: number;
  merchantName?: string;
  amount?: number;
  invoiceId?: string;
  showDownload?: boolean;
  downloadLabel?: string;
}

export function QrCodeCanvas({
  payload,
  size = 240,
  merchantName = 'ArusPay Merchant',
  amount,
  invoiceId,
  showDownload = false,
  downloadLabel = 'Unduh QR PNG',
}: QrCodeCanvasProps) {
  const [dataUrl, setDataUrl] = useState<string>('');
  const [error, setError] = useState<string>('');

  useEffect(() => {
    let active = true;
    if (!payload) {
      setDataUrl('');
      return;
    }
    setError('');
    QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: Math.max(size, 320),
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError('Gagal merender gambar QRIS.');
      });
    return () => {
      active = false;
    };
  }, [payload, size]);

  const handleDownloadStandee = async () => {
    if (!payload) return;
    try {
      const qrImageUrl = await QRCode.toDataURL(payload, {
        errorCorrectionLevel: 'H',
        margin: 2,
        width: 520,
        color: { dark: '#0f172a', light: '#ffffff' },
      });

      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = amount ? 820 : 760;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // White printable background
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Top dark slate header bar
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, 108);

      ctx.fillStyle = '#ffffff';
      ctx.font = '700 32px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('QRIS DINAMIS', canvas.width / 2, 54);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '500 18px sans-serif';
      ctx.fillText('STANDAR PEMBAYARAN NASIONAL', canvas.width / 2, 84);

      // Merchant name
      ctx.fillStyle = '#0f172a';
      ctx.font = '700 26px sans-serif';
      ctx.fillText(merchantName.slice(0, 32), canvas.width / 2, 162);

      // QR Image
      const img = new Image();
      img.src = qrImageUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('load failed'));
      });
      ctx.drawImage(img, 80, 190, 480, 480);

      // Optional amount & invoice ID
      let y = 706;
      if (typeof amount === 'number') {
        ctx.fillStyle = '#1e3a8a';
        ctx.font = '700 34px monospace';
        ctx.fillText(formatRupiah(amount), canvas.width / 2, y);
        y += 40;
      }

      ctx.fillStyle = '#64748b';
      ctx.font = '500 16px monospace';
      ctx.fillText(
        invoiceId ? `REF: ${invoiceId} · ArusPay` : 'Powered by ArusPay Gateway',
        canvas.width / 2,
        y
      );

      // Border stroke
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 4;
      ctx.strokeRect(2, 2, canvas.width - 4, canvas.height - 4);

      const link = document.createElement('a');
      link.download = `QRIS-${invoiceId || 'ArusPay'}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
    } catch {
      setError('Gagal mengunduh gambar QRIS.');
    }
  };

  if (error) {
    return (
      <div className="border border-red-200 bg-red-50 text-red-700 text-xs rounded-lg p-4 text-center">
        {error}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="bg-white border border-slate-200 rounded-xl p-3 flex items-center justify-center">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt={`Kode QRIS dinamis ${merchantName}`}
            width={size}
            height={size}
            className="block rounded-md"
            referrerPolicy="no-referrer"
          />
        ) : (
          <div
            className="bg-slate-100 rounded-md animate-pulse"
            style={{ width: size, height: size }}
          />
        )}
      </div>

      {showDownload && dataUrl && (
        <button
          type="button"
          onClick={() => void handleDownloadStandee()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{downloadLabel}</span>
        </button>
      )}
    </div>
  );
}
