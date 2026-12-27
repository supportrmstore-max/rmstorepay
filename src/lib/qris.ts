/**
 * Pure TypeScript EMVCo / ASPI QRIS TLV parser, dynamic converter, and CRC16-CCITT engine.
 * Safe to use in both browser and Node.js server environments.
 */

export interface QrisTlvEntry {
  tag: string;
  length: number;
  value: string;
}

export interface ParsedQris {
  valid: boolean;
  crcValid: boolean;
  crcExpected: string;
  crcActual: string;
  pointOfInitiation: 'static' | 'dynamic' | 'unknown';
  merchantName: string;
  merchantCity: string;
  postalCode: string;
  countryCode: string;
  currency: string;
  mcc: string;
  nmid: string;
  acquirerDomain: string;
  amount: number | null;
  billNumber: string;
  rawEntries: QrisTlvEntry[];
  error?: string;
}

/** Computes CRC16-CCITT (polynomial 0x1021, initial value 0xFFFF) as 4-char uppercase hex. */
export function computeCrc16Ccitt(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function formatTlv(tag: string, value: string): string {
  const len = String(value.length).padStart(2, '0');
  return `${tag}${len}${value}`;
}

export function parseTlv(input: string): QrisTlvEntry[] {
  const entries: QrisTlvEntry[] = [];
  let idx = 0;
  while (idx + 4 <= input.length) {
    const tag = input.slice(idx, idx + 2);
    const lenStr = input.slice(idx + 2, idx + 4);
    if (!/^\d{2}$/.test(lenStr)) {
      break;
    }
    const length = Number.parseInt(lenStr, 10);
    const start = idx + 4;
    if (start + length > input.length) {
      break;
    }
    entries.push({
      tag,
      length,
      value: input.slice(start, start + length),
    });
    idx = start + length;
  }
  return entries;
}

export function parseQrisPayload(raw: string): ParsedQris {
  const trimmed = raw.trim();
  const baseInvalid = (error: string): ParsedQris => ({
    valid: false,
    crcValid: false,
    crcExpected: '',
    crcActual: '',
    pointOfInitiation: 'unknown',
    merchantName: '',
    merchantCity: '',
    postalCode: '',
    countryCode: '',
    currency: '',
    mcc: '',
    nmid: '',
    acquirerDomain: '',
    amount: null,
    billNumber: '',
    rawEntries: [],
    error,
  });

  if (trimmed.length < 24) {
    return baseInvalid('Payload QRIS terlalu pendek atau kosong.');
  }

  const crcTagIndex = trimmed.lastIndexOf('6304');
  if (crcTagIndex === -1 || crcTagIndex + 8 !== trimmed.length) {
    return baseInvalid('Tag checksum CRC (6304) tidak ditemukan di akhir payload QRIS.');
  }

  const bodyWithCrcTag = trimmed.slice(0, crcTagIndex + 4);
  const crcActual = trimmed.slice(crcTagIndex + 4).toUpperCase();
  const crcExpected = computeCrc16Ccitt(bodyWithCrcTag);
  const crcValid = crcActual === crcExpected;

  const entries = parseTlv(trimmed);
  const map = new Map<string, string>();
  for (const entry of entries) {
    map.set(entry.tag, entry.value);
  }

  if (map.get('00') !== '01') {
    return baseInvalid('Payload Format Indicator (tag 00) bukan standar EMVCo 01.');
  }

  const poi = map.get('01');
  const pointOfInitiation: ParsedQris['pointOfInitiation'] =
    poi === '11' ? 'static' : poi === '12' ? 'dynamic' : 'unknown';

  let nmid = '';
  let acquirerDomain = '';

  const tag51 = map.get('51');
  if (tag51) {
    const sub51 = parseTlv(tag51);
    for (const s of sub51) {
      if (s.tag === '00' && !acquirerDomain) acquirerDomain = s.value;
      if (s.tag === '02' && !nmid) nmid = s.value;
    }
  }

  for (let t = 26; t <= 45; t++) {
    const val = map.get(String(t));
    if (val) {
      const sub = parseTlv(val);
      for (const s of sub) {
        if (s.tag === '00' && !acquirerDomain) acquirerDomain = s.value;
        if (s.tag === '01' && !nmid && s.value.startsWith('ID')) nmid = s.value;
      }
    }
  }

  let billNumber = '';
  const tag62 = map.get('62');
  if (tag62) {
    const sub62 = parseTlv(tag62);
    const refEntry = sub62.find((s) => s.tag === '01' || s.tag === '05');
    if (refEntry) billNumber = refEntry.value;
  }

  const amountStr = map.get('54');
  const amount = amountStr && /^\d+(\.\d+)?$/.test(amountStr) ? Math.round(Number(amountStr)) : null;

  return {
    valid: crcValid && Boolean(map.get('59')),
    crcValid,
    crcExpected,
    crcActual,
    pointOfInitiation,
    merchantName: map.get('59') || '',
    merchantCity: map.get('60') || '',
    postalCode: map.get('61') || '',
    countryCode: map.get('58') || '',
    currency: map.get('53') || '',
    mcc: map.get('52') || '',
    nmid,
    acquirerDomain,
    amount,
    billNumber,
    rawEntries: entries,
    error: crcValid ? undefined : `Checksum CRC16 tidak cocok (terbaca ${crcActual}, seharusnya ${crcExpected}).`,
  };
}

/**
 * Converts a validated static (or existing) EMVCo QRIS string into a dynamic QRIS string
 * locking the exact IDR amount and optional bill reference number, with recomputed CRC16.
 */
export function convertStaticToDynamicQris(
  staticPayload: string,
  amountIdr: number,
  referenceId?: string
): { dynamicPayload: string; parsed: ParsedQris } {
  const sanitized = staticPayload.trim();
  const parsedStatic = parseQrisPayload(sanitized);
  if (!parsedStatic.crcValid) {
    throw new Error(parsedStatic.error || 'Payload QRIS statis tidak valid.');
  }

  const roundedAmount = Math.round(amountIdr);
  if (!Number.isFinite(roundedAmount) || roundedAmount < 1 || roundedAmount > 50000000) {
    throw new Error('Nominal transaksi QRIS harus di antara Rp 1 hingga Rp 50.000.000.');
  }

  // Rebuild TLV entries in order, swapping tag 01 -> "12", updating/inserting tag 54,
  // optionally setting bill ref in tag 62, and excluding old tag 63.
  const entries = parsedStatic.rawEntries.filter((e) => e.tag !== '63' && e.tag !== '54' && e.tag !== '55' && e.tag !== '56' && e.tag !== '57');

  const rebuilt: string[] = [];
  let amountInserted = false;
  let tag62Handled = false;

  const cleanRef = referenceId ? referenceId.replace(/[^a-zA-Z0-9\-]/g, '').slice(0, 25) : '';

  for (const entry of entries) {
    if (entry.tag === '01') {
      rebuilt.push(formatTlv('01', '12'));
      continue;
    }

    if (entry.tag === '58' && !amountInserted) {
      rebuilt.push(formatTlv('54', String(roundedAmount)));
      amountInserted = true;
    }

    if (entry.tag === '62') {
      tag62Handled = true;
      if (cleanRef) {
        const subEntries = parseTlv(entry.value).filter((s) => s.tag !== '05');
        subEntries.push({ tag: '05', length: cleanRef.length, value: cleanRef });
        const joined = subEntries.map((s) => formatTlv(s.tag, s.value)).join('');
        rebuilt.push(formatTlv('62', joined));
      } else {
        rebuilt.push(formatTlv('62', entry.value));
      }
      continue;
    }

    rebuilt.push(formatTlv(entry.tag, entry.value));
  }

  if (!amountInserted) {
    rebuilt.push(formatTlv('54', String(roundedAmount)));
  }

  if (!tag62Handled && cleanRef) {
    rebuilt.push(formatTlv('62', formatTlv('05', cleanRef)));
  }

  const bodyWithCrcPrefix = `${rebuilt.join('')}6304`;
  const crc = computeCrc16Ccitt(bodyWithCrcPrefix);
  const dynamicPayload = `${bodyWithCrcPrefix}${crc}`;

  return {
    dynamicPayload,
    parsed: parseQrisPayload(dynamicPayload),
  };
}

/** Builds a mathematically valid sample static QRIS payload (clearly marked for sandbox/demo). */
export function buildDemoStaticQris(
  merchantName = 'ARUSPAY DEMO STORE',
  merchantCity = 'JAKARTA SELATAN',
  nmid = 'ID1026000000001'
): string {
  const safeName = merchantName.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 25) || 'ARUSPAY DEMO';
  const safeCity = merchantCity.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 15) || 'JAKARTA';

  const merchantAccount26 = [
    formatTlv('00', 'ID.CO.ARUSPAY.WWW'),
    formatTlv('01', '93600999000000001'),
    formatTlv('02', nmid),
    formatTlv('03', 'UMI'),
  ].join('');

  const national51 = [
    formatTlv('00', 'ID.CO.QRIS.WWW'),
    formatTlv('02', nmid),
    formatTlv('03', 'UMI'),
  ].join('');

  const body =
    [
      formatTlv('00', '01'),
      formatTlv('01', '11'),
      formatTlv('26', merchantAccount26),
      formatTlv('51', national51),
      formatTlv('52', '5411'),
      formatTlv('53', '360'),
      formatTlv('58', 'ID'),
      formatTlv('59', safeName),
      formatTlv('60', safeCity),
      formatTlv('61', '12190'),
    ].join('') + '6304';

  return `${body}${computeCrc16Ccitt(body)}`;
}

export const DEFAULT_DEMO_STATIC_QRIS = buildDemoStaticQris();

export function formatRupiah(amount: number): string {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function generateInvoiceId(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  const bytes = new Uint8Array(6);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  for (let i = 0; i < bytes.length; i++) {
    suffix += chars[bytes[i] % chars.length];
  }
  return `ARP-${y}${m}${d}-${suffix}`;
}
