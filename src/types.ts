import type { Timestamp } from 'firebase/firestore';

export type PaymentChannel = 'QRIS' | 'BCA' | 'MANDIRI' | 'BRI' | 'DANA';
export type DepositStatus = 'pending' | 'paid' | 'expired' | 'cancelled';
export type MutationDirection = 'CR' | 'DB';
export type MutationMatchStatus = 'matched' | 'unmatched';
export type WebhookEventType = 'deposit.paid' | 'deposit.expired' | 'webhook.test';

export type DashboardSection =
  | 'overview'
  | 'deposits'
  | 'qris'
  | 'mutations'
  | 'qrista'
  | 'api'
  | 'docs';

export interface QristaInboxEvent {
  id: string;
  event?: 'qris.payment_received';
  merchant?: string;
  status?: 'SETTLED';
  source: PaymentChannel;
  appLabel: string;
  packageName: string;
  amount: number | null;
  sender: string;
  title: string;
  text: string;
  confidence: 'high' | 'medium' | 'low';
  receivedAt: string;
  processed?: boolean;
  matchedInvoiceId?: string;
}

export interface QristaMonitorLog {
  id: string;
  method: string;
  path: string;
  httpStatus: number;
  outcome: 'accepted' | 'unauthorized' | 'forbidden' | 'bad_request' | 'probe';
  sourceKind: 'external' | 'internal';
  receivedAt: string;
  durationMs: number;
  sourceIp: string;
  userAgent: string;
  contentType: string;
  hasToken: boolean;
  tokenHeaderName: string;
  tokenPreview: string;
  headerNames: string[];
  message: string;
  rawBodyPreview: string;
  parsedSummary: {
    event?: string;
    merchant?: string;
    amount: number | null;
    customer?: string;
    status?: string;
  } | null;
}

export interface QristaMonitorSummary {
  total: number;
  external: number;
  internal: number;
  accepted: number;
  failed: number;
  probes: number;
  lastHitAt: string | null;
  lastExternalHitAt: string | null;
  serverTime: string;
}

export interface CronHeartbeatLog {
  id: string;
  receivedAt: string;
  method: string;
  source: string;
  sourceIp: string;
  userAgent: string;
  uptimeSeconds: number;
  prunedBuckets: number;
}

export interface CronStatusResponse {
  ok: boolean;
  uptimeSeconds: number;
  startedAt: string;
  totalPings: number;
  lastPingAt: string | null;
  lastPingSource: string | null;
  secretProtected: boolean;
  serverTime: string;
  recentPings: CronHeartbeatLog[];
}

export interface MerchantProfile {
  ownerId: string;
  businessName: string;
  email: string;
  phone?: string;
  staticQrisPayload?: string;
  qrisMerchantName?: string;
  qrisMerchantCity?: string;
  qrisNmid?: string;
  uniqueCodeEnabled: boolean;
  defaultExpiryMinutes: number;
  webhookUrl?: string;
  webhookSecretPreview?: string;
  apiKeyPrefix?: string;
  apiKeyHash?: string;
  qristaEnabled?: boolean;
  qristaAutoMatch?: boolean;
  qristaTokenPrefix?: string;
  qristaTokenHash?: string;
  qristaAllowedApps?: string[];
  balanceTotal: number;
  paidCount: number;
  totalPaidAmount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface DepositRecord {
  id: string;
  ownerId: string;
  invoiceId: string;
  externalRef?: string;
  customerName: string;
  customerEmail?: string;
  channel: PaymentChannel;
  amount: number;
  uniqueCode: number;
  totalAmount: number;
  fee: number;
  status: DepositStatus;
  qrisDynamicPayload?: string;
  note?: string;
  matchedMutationId?: string;
  expiresAt: Timestamp;
  paidAt?: Timestamp;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface MutationRecord {
  id: string;
  ownerId: string;
  source: PaymentChannel;
  direction: MutationDirection;
  amount: number;
  description: string;
  matchStatus: MutationMatchStatus;
  matchedDepositId?: string;
  matchedInvoiceId?: string;
  createdAt: Timestamp;
}

export interface WebhookLogRecord {
  id: string;
  ownerId: string;
  event: WebhookEventType;
  targetUrl: string;
  invoiceId?: string;
  httpStatus: number;
  responseSummary: string;
  delivered: boolean;
  createdAt: Timestamp;
}

export const CHANNEL_META: Record<
  PaymentChannel,
  {
    label: string;
    shortLabel: string;
    accountNumber: string;
    accountHolder: string;
    instruction: string;
  }
> = {
  QRIS: {
    label: 'QRIS Dinamis',
    shortLabel: 'QRIS',
    accountNumber: 'NMID Terverifikasi',
    accountHolder: 'Semua Bank & E-Wallet',
    instruction:
      'Scan kode QR menggunakan BCA Mobile, Livin’ Mandiri, BRImo, GoPay, OVO, DANA, ShopeePay, atau aplikasi perbankan lain yang mendukung QRIS.',
  },
  BCA: {
    label: 'Transfer BCA Otomatis',
    shortLabel: 'BCA',
    accountNumber: '8801 4920 1134',
    accountHolder: 'ArusPay Merchant Settlement',
    instruction:
      'Transfer tepat hingga 3 digit kode unik terakhir ke rekening BCA di atas agar mutasi otomatis terverifikasi dalam hitungan detik.',
  },
  MANDIRI: {
    label: 'Transfer Mandiri Otomatis',
    shortLabel: 'Mandiri',
    accountNumber: '1240 0098 4412 0',
    accountHolder: 'ArusPay Merchant Settlement',
    instruction:
      'Lakukan transfer melalui Livin’ by Mandiri atau ATM Mandiri dengan nominal persis termasuk kode unik.',
  },
  BRI: {
    label: 'Transfer BRI Otomatis',
    shortLabel: 'BRI',
    accountNumber: '0341 0100 7782 503',
    accountHolder: 'ArusPay Merchant Settlement',
    instruction:
      'Kirim pembayaran via BRImo atau ATM BRI tepat sesuai nominal tagihan agar sistem mutasi mengenali transaksi Anda.',
  },
  DANA: {
    label: 'DANA Bisnis Langsung',
    shortLabel: 'DANA',
    accountNumber: '0812 8890 4410',
    accountHolder: 'ArusPay Merchant Wallet',
    instruction:
      'Kirim saldo DANA ke nomor merchant di atas sesuai nominal persis termasuk kode unik.',
  },
};
