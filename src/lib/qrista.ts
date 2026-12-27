/**
 * Pure TypeScript parser for Indonesian QRIS merchant Android push notifications
 * forwarded by Qrista ("Listener Notifikasi Khusus Merchant QRIS") via POST /api/webhook/qris-paid.
 */
import type { PaymentChannel } from '../types';

export interface QristaAppDefinition {
  id: string;
  label: string;
  merchantDisplay: string;
  packageName: string;
  channel: PaymentChannel;
  sampleTitle: string;
  sampleTemplate: string;
  sampleCustomer: string;
}

export const QRISTA_SUPPORTED_APPS: QristaAppDefinition[] = [
  {
    id: 'bca_merchant',
    label: 'BCA Merchant',
    merchantDisplay: 'BCA Merchant QRIS',
    packageName: 'com.bca.merchant',
    channel: 'BCA',
    sampleTitle: 'BCA Merchant: QRIS Berhasil',
    sampleTemplate: 'Pembayaran QRIS Rp {AMOUNT} dari {CUSTOMER} diterima.',
    sampleCustomer: 'Budi Santoso',
  },
  {
    id: 'gobiz',
    label: 'GoBiz',
    merchantDisplay: 'GoBiz QRIS',
    packageName: 'com.gojek.partner',
    channel: 'QRIS',
    sampleTitle: 'GoBiz: Pembayaran QRIS Masuk',
    sampleTemplate: 'Pembayaran QRIS GoPay Rp {AMOUNT} untuk transaksi dari {CUSTOMER} berhasil.',
    sampleCustomer: 'Siti Rahma',
  },
  {
    id: 'dana_bisnis',
    label: 'DANA Bisnis',
    merchantDisplay: 'DANA Bisnis QRIS',
    packageName: 'id.dana',
    channel: 'DANA',
    sampleTitle: 'DANA Bisnis: QRIS Diterima',
    sampleTemplate: 'Pembayaran QRIS Rp {AMOUNT} dari {CUSTOMER} masuk ke DANA Bisnis.',
    sampleCustomer: 'Andi Wijaya',
  },
  {
    id: 'livin_merchant',
    label: 'Livin’ Merchant',
    merchantDisplay: 'Livin’ Merchant QRIS',
    packageName: 'id.bmri.livin.merchant',
    channel: 'MANDIRI',
    sampleTitle: 'Livin’ Merchant: Pembayaran Masuk',
    sampleTemplate: 'Dana masuk QRIS Rp {AMOUNT} dari {CUSTOMER} telah SETTLED.',
    sampleCustomer: 'Rina Kurnia',
  },
  {
    id: 'bri_merchant',
    label: 'BRI Merchant',
    merchantDisplay: 'BRI Merchant QRIS',
    packageName: 'id.co.bri.merchant',
    channel: 'BRI',
    sampleTitle: 'BRI Merchant: QRIS Berhasil',
    sampleTemplate: 'Pembayaran QRIS sebesar Rp {AMOUNT} dari {CUSTOMER} telah diterima.',
    sampleCustomer: 'Dedi Pratama',
  },
  {
    id: 'ovo',
    label: 'OVO',
    merchantDisplay: 'OVO Merchant QRIS',
    packageName: 'com.ovo.merchant',
    channel: 'QRIS',
    sampleTitle: 'OVO Merchant: QRIS Berhasil',
    sampleTemplate: 'Pembayaran QRIS OVO Rp {AMOUNT} dari {CUSTOMER} berhasil diterima.',
    sampleCustomer: 'Lestari Putri',
  },
  {
    id: 'shopeepartner',
    label: 'ShopeePartner',
    merchantDisplay: 'ShopeePartner QRIS',
    packageName: 'com.shopee.id.merchant',
    channel: 'QRIS',
    sampleTitle: 'ShopeePartner: QRIS Masuk',
    sampleTemplate: 'Pembayaran QRIS ShopeePay Rp {AMOUNT} dari {CUSTOMER} masuk ke saldo.',
    sampleCustomer: 'Hendra Saputra',
  },
];

export interface QristaStandardWebhookPayload {
  event: 'qris.payment_received';
  merchant: string;
  amount: number;
  customer: string;
  status: 'SETTLED';
}

export interface ParsedQristaNotification {
  source: PaymentChannel;
  appLabel: string;
  packageName: string;
  amount: number | null;
  sender: string;
  title: string;
  text: string;
  confidence: 'high' | 'medium' | 'low';
  standardPayload: QristaStandardWebhookPayload | null;
}

export function detectChannelFromPackageOrText(
  packageName: string,
  title: string,
  text: string,
  explicitMerchant?: string
): { source: PaymentChannel; appLabel: string; merchantDisplay: string } {
  const pkg = packageName.toLowerCase().trim();
  const combined = `${explicitMerchant || ''} ${title} ${text}`.toLowerCase();

  for (const app of QRISTA_SUPPORTED_APPS) {
    if (pkg && pkg === app.packageName) {
      return { source: app.channel, appLabel: app.label, merchantDisplay: explicitMerchant || app.merchantDisplay };
    }
  }

  if (combined.includes('bca')) {
    return { source: 'BCA', appLabel: 'BCA Merchant', merchantDisplay: explicitMerchant || 'BCA Merchant QRIS' };
  }
  if (combined.includes('livin') || combined.includes('mandiri')) {
    return { source: 'MANDIRI', appLabel: 'Livin’ Merchant', merchantDisplay: explicitMerchant || 'Livin’ Merchant QRIS' };
  }
  if (combined.includes('bri')) {
    return { source: 'BRI', appLabel: 'BRI Merchant', merchantDisplay: explicitMerchant || 'BRI Merchant QRIS' };
  }
  if (combined.includes('dana')) {
    return { source: 'DANA', appLabel: 'DANA Bisnis', merchantDisplay: explicitMerchant || 'DANA Bisnis QRIS' };
  }
  if (combined.includes('gobiz') || combined.includes('gopay')) {
    return { source: 'QRIS', appLabel: 'GoBiz', merchantDisplay: explicitMerchant || 'GoBiz QRIS' };
  }
  if (combined.includes('shopee')) {
    return { source: 'QRIS', appLabel: 'ShopeePartner', merchantDisplay: explicitMerchant || 'ShopeePartner QRIS' };
  }
  if (combined.includes('ovo')) {
    return { source: 'QRIS', appLabel: 'OVO', merchantDisplay: explicitMerchant || 'OVO Merchant QRIS' };
  }
  return {
    source: 'QRIS',
    appLabel: explicitMerchant || packageName || 'Merchant QRIS',
    merchantDisplay: explicitMerchant || 'Merchant QRIS',
  };
}

/**
 * Extracts Indonesian Rupiah integer amount from common push notification formats:
 * - "Rp 75.000" / "Rp75.000,00" / "Rp35,000" / "IDR 75.000" / "CR 75000.00"
 */
export function extractRupiahAmount(rawText: string, explicitAmount?: unknown): number | null {
  if (explicitAmount !== undefined && explicitAmount !== null && explicitAmount !== '') {
    const cleanedExplicit =
      typeof explicitAmount === 'number'
        ? Math.round(explicitAmount)
        : Number.parseInt(String(explicitAmount).replace(/[^\d]/g, ''), 10);
    if (Number.isFinite(cleanedExplicit) && cleanedExplicit >= 1 && cleanedExplicit <= 50000000) {
      return cleanedExplicit;
    }
  }

  const text = rawText.trim();
  if (!text) return null;

  const patterns = [
    /(?:rp\.?|idr)\s*([\d]{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?/i,
    /(?:cr|masuk|diterima|sebesar)\s*(?:rp\.?|idr)?\s*([\d]{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?/i,
  ];

  for (const regex of patterns) {
    const match = regex.exec(text);
    if (!match || !match[1]) continue;
    const digitsOnly = match[1].replace(/[^\d]/g, '');
    const value = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(value) && value >= 1 && value <= 50000000) {
      return value;
    }
  }

  return null;
}

export function extractSenderName(rawText: string, explicitSender?: unknown): string {
  if (typeof explicitSender === 'string' && explicitSender.trim().length > 0) {
    return explicitSender.trim().slice(0, 80);
  }
  const match = /\bdari\s+([A-Za-z0-9 .,'_-]{2,40})/i.exec(rawText);
  if (match && match[1]) {
    return match[1]
      .replace(/\s+(?:melalui|via|ke|pada|diterima|berhasil|masuk|telah)\b.*$/i, '')
      .replace(/[.,]+$/, '')
      .trim()
      .slice(0, 80);
  }
  return '';
}

export function buildQristaStandardPayload(input: {
  merchant: string;
  amount: number;
  customer?: string;
}): QristaStandardWebhookPayload {
  return {
    event: 'qris.payment_received',
    merchant: input.merchant.trim().slice(0, 80) || 'Merchant QRIS',
    amount: Math.round(input.amount),
    customer: (input.customer || '').trim().slice(0, 80) || 'Pelanggan QRIS',
    status: 'SETTLED',
  };
}

export function parseQristaNotification(input: {
  packageName?: string;
  title?: string;
  text?: string;
  amount?: unknown;
  sender?: unknown;
  customer?: unknown;
  merchant?: string;
}): ParsedQristaNotification {
  const packageName = (input.packageName || '').trim().slice(0, 120);
  const explicitMerchant = (input.merchant || '').trim().slice(0, 80);
  const title = (input.title || '').trim().slice(0, 160);
  const text = (input.text || '').trim().slice(0, 500);
  const { source, appLabel, merchantDisplay } = detectChannelFromPackageOrText(
    packageName,
    title,
    text,
    explicitMerchant || undefined
  );
  const amount = extractRupiahAmount(`${title} ${text}`, input.amount);
  const sender = extractSenderName(`${title} ${text}`, input.customer ?? input.sender);

  let confidence: ParsedQristaNotification['confidence'] = 'low';
  if (amount !== null && /(rp|idr|qris|berhasil|diterima|masuk|cr|settled)/i.test(`${explicitMerchant} ${title} ${text}`)) {
    confidence = 'high';
  } else if (amount !== null) {
    confidence = 'medium';
  }

  const standardPayload =
    amount !== null
      ? buildQristaStandardPayload({
          merchant: merchantDisplay,
          amount,
          customer: sender,
        })
      : null;

  return {
    source,
    appLabel,
    packageName,
    amount,
    sender,
    title,
    text,
    confidence,
    standardPayload,
  };
}
