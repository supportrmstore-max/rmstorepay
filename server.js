// server.ts
import crypto2 from "crypto";
import dns from "dns/promises";
import express from "express";
import net from "net";
import path from "path";
import QRCode from "qrcode";
import { fileURLToPath } from "url";
import "dotenv/config";

// src/lib/qris.ts
function computeCrc16Ccitt(payload) {
  let crc = 65535;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      if ((crc & 32768) !== 0) {
        crc = (crc << 1 ^ 4129) & 65535;
      } else {
        crc = crc << 1 & 65535;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function formatTlv(tag, value) {
  const len = String(value.length).padStart(2, "0");
  return `${tag}${len}${value}`;
}
function parseTlv(input) {
  const entries = [];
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
      value: input.slice(start, start + length)
    });
    idx = start + length;
  }
  return entries;
}
function parseQrisPayload(raw) {
  const trimmed = raw.trim();
  const baseInvalid = (error) => ({
    valid: false,
    crcValid: false,
    crcExpected: "",
    crcActual: "",
    pointOfInitiation: "unknown",
    merchantName: "",
    merchantCity: "",
    postalCode: "",
    countryCode: "",
    currency: "",
    mcc: "",
    nmid: "",
    acquirerDomain: "",
    amount: null,
    billNumber: "",
    rawEntries: [],
    error
  });
  if (trimmed.length < 24) {
    return baseInvalid("Payload QRIS terlalu pendek atau kosong.");
  }
  const crcTagIndex = trimmed.lastIndexOf("6304");
  if (crcTagIndex === -1 || crcTagIndex + 8 !== trimmed.length) {
    return baseInvalid("Tag checksum CRC (6304) tidak ditemukan di akhir payload QRIS.");
  }
  const bodyWithCrcTag = trimmed.slice(0, crcTagIndex + 4);
  const crcActual = trimmed.slice(crcTagIndex + 4).toUpperCase();
  const crcExpected = computeCrc16Ccitt(bodyWithCrcTag);
  const crcValid = crcActual === crcExpected;
  const entries = parseTlv(trimmed);
  const map = /* @__PURE__ */ new Map();
  for (const entry of entries) {
    map.set(entry.tag, entry.value);
  }
  if (map.get("00") !== "01") {
    return baseInvalid("Payload Format Indicator (tag 00) bukan standar EMVCo 01.");
  }
  const poi = map.get("01");
  const pointOfInitiation = poi === "11" ? "static" : poi === "12" ? "dynamic" : "unknown";
  let nmid = "";
  let acquirerDomain = "";
  const tag51 = map.get("51");
  if (tag51) {
    const sub51 = parseTlv(tag51);
    for (const s of sub51) {
      if (s.tag === "00" && !acquirerDomain) acquirerDomain = s.value;
      if (s.tag === "02" && !nmid) nmid = s.value;
    }
  }
  for (let t = 26; t <= 45; t++) {
    const val = map.get(String(t));
    if (val) {
      const sub = parseTlv(val);
      for (const s of sub) {
        if (s.tag === "00" && !acquirerDomain) acquirerDomain = s.value;
        if (s.tag === "01" && !nmid && s.value.startsWith("ID")) nmid = s.value;
      }
    }
  }
  let billNumber = "";
  const tag62 = map.get("62");
  if (tag62) {
    const sub62 = parseTlv(tag62);
    const refEntry = sub62.find((s) => s.tag === "01" || s.tag === "05");
    if (refEntry) billNumber = refEntry.value;
  }
  const amountStr = map.get("54");
  const amount = amountStr && /^\d+(\.\d+)?$/.test(amountStr) ? Math.round(Number(amountStr)) : null;
  return {
    valid: crcValid && Boolean(map.get("59")),
    crcValid,
    crcExpected,
    crcActual,
    pointOfInitiation,
    merchantName: map.get("59") || "",
    merchantCity: map.get("60") || "",
    postalCode: map.get("61") || "",
    countryCode: map.get("58") || "",
    currency: map.get("53") || "",
    mcc: map.get("52") || "",
    nmid,
    acquirerDomain,
    amount,
    billNumber,
    rawEntries: entries,
    error: crcValid ? void 0 : `Checksum CRC16 tidak cocok (terbaca ${crcActual}, seharusnya ${crcExpected}).`
  };
}
function convertStaticToDynamicQris(staticPayload, amountIdr, referenceId) {
  const sanitized = staticPayload.trim();
  const parsedStatic = parseQrisPayload(sanitized);
  if (!parsedStatic.crcValid) {
    throw new Error(parsedStatic.error || "Payload QRIS statis tidak valid.");
  }
  const roundedAmount = Math.round(amountIdr);
  if (!Number.isFinite(roundedAmount) || roundedAmount < 1 || roundedAmount > 5e7) {
    throw new Error("Nominal transaksi QRIS harus di antara Rp 1 hingga Rp 50.000.000.");
  }
  const entries = parsedStatic.rawEntries.filter((e) => e.tag !== "63" && e.tag !== "54" && e.tag !== "55" && e.tag !== "56" && e.tag !== "57");
  const rebuilt = [];
  let amountInserted = false;
  let tag62Handled = false;
  const cleanRef = referenceId ? referenceId.replace(/[^a-zA-Z0-9\-]/g, "").slice(0, 25) : "";
  for (const entry of entries) {
    if (entry.tag === "01") {
      rebuilt.push(formatTlv("01", "12"));
      continue;
    }
    if (entry.tag === "58" && !amountInserted) {
      rebuilt.push(formatTlv("54", String(roundedAmount)));
      amountInserted = true;
    }
    if (entry.tag === "62") {
      tag62Handled = true;
      if (cleanRef) {
        const subEntries = parseTlv(entry.value).filter((s) => s.tag !== "05");
        subEntries.push({ tag: "05", length: cleanRef.length, value: cleanRef });
        const joined = subEntries.map((s) => formatTlv(s.tag, s.value)).join("");
        rebuilt.push(formatTlv("62", joined));
      } else {
        rebuilt.push(formatTlv("62", entry.value));
      }
      continue;
    }
    rebuilt.push(formatTlv(entry.tag, entry.value));
  }
  if (!amountInserted) {
    rebuilt.push(formatTlv("54", String(roundedAmount)));
  }
  if (!tag62Handled && cleanRef) {
    rebuilt.push(formatTlv("62", formatTlv("05", cleanRef)));
  }
  const bodyWithCrcPrefix = `${rebuilt.join("")}6304`;
  const crc = computeCrc16Ccitt(bodyWithCrcPrefix);
  const dynamicPayload = `${bodyWithCrcPrefix}${crc}`;
  return {
    dynamicPayload,
    parsed: parseQrisPayload(dynamicPayload)
  };
}
function buildDemoStaticQris(merchantName = "ARUSPAY DEMO STORE", merchantCity = "JAKARTA SELATAN", nmid = "ID1026000000001") {
  const safeName = merchantName.toUpperCase().replace(/[^A-Z0-9 ]/g, "").slice(0, 25) || "ARUSPAY DEMO";
  const safeCity = merchantCity.toUpperCase().replace(/[^A-Z0-9 ]/g, "").slice(0, 15) || "JAKARTA";
  const merchantAccount26 = [
    formatTlv("00", "ID.CO.ARUSPAY.WWW"),
    formatTlv("01", "93600999000000001"),
    formatTlv("02", nmid),
    formatTlv("03", "UMI")
  ].join("");
  const national51 = [
    formatTlv("00", "ID.CO.QRIS.WWW"),
    formatTlv("02", nmid),
    formatTlv("03", "UMI")
  ].join("");
  const body = [
    formatTlv("00", "01"),
    formatTlv("01", "11"),
    formatTlv("26", merchantAccount26),
    formatTlv("51", national51),
    formatTlv("52", "5411"),
    formatTlv("53", "360"),
    formatTlv("58", "ID"),
    formatTlv("59", safeName),
    formatTlv("60", safeCity),
    formatTlv("61", "12190")
  ].join("") + "6304";
  return `${body}${computeCrc16Ccitt(body)}`;
}
var DEFAULT_DEMO_STATIC_QRIS = buildDemoStaticQris();

// src/lib/qrista.ts
var QRISTA_SUPPORTED_APPS = [
  {
    id: "bca_merchant",
    label: "BCA Merchant",
    merchantDisplay: "BCA Merchant QRIS",
    packageName: "com.bca.merchant",
    channel: "BCA",
    sampleTitle: "BCA Merchant: QRIS Berhasil",
    sampleTemplate: "Pembayaran QRIS Rp {AMOUNT} dari {CUSTOMER} diterima.",
    sampleCustomer: "Budi Santoso"
  },
  {
    id: "gobiz",
    label: "GoBiz",
    merchantDisplay: "GoBiz QRIS",
    packageName: "com.gojek.partner",
    channel: "QRIS",
    sampleTitle: "GoBiz: Pembayaran QRIS Masuk",
    sampleTemplate: "Pembayaran QRIS GoPay Rp {AMOUNT} untuk transaksi dari {CUSTOMER} berhasil.",
    sampleCustomer: "Siti Rahma"
  },
  {
    id: "dana_bisnis",
    label: "DANA Bisnis",
    merchantDisplay: "DANA Bisnis QRIS",
    packageName: "id.dana",
    channel: "DANA",
    sampleTitle: "DANA Bisnis: QRIS Diterima",
    sampleTemplate: "Pembayaran QRIS Rp {AMOUNT} dari {CUSTOMER} masuk ke DANA Bisnis.",
    sampleCustomer: "Andi Wijaya"
  },
  {
    id: "livin_merchant",
    label: "Livin\u2019 Merchant",
    merchantDisplay: "Livin\u2019 Merchant QRIS",
    packageName: "id.bmri.livin.merchant",
    channel: "MANDIRI",
    sampleTitle: "Livin\u2019 Merchant: Pembayaran Masuk",
    sampleTemplate: "Dana masuk QRIS Rp {AMOUNT} dari {CUSTOMER} telah SETTLED.",
    sampleCustomer: "Rina Kurnia"
  },
  {
    id: "bri_merchant",
    label: "BRI Merchant",
    merchantDisplay: "BRI Merchant QRIS",
    packageName: "id.co.bri.merchant",
    channel: "BRI",
    sampleTitle: "BRI Merchant: QRIS Berhasil",
    sampleTemplate: "Pembayaran QRIS sebesar Rp {AMOUNT} dari {CUSTOMER} telah diterima.",
    sampleCustomer: "Dedi Pratama"
  },
  {
    id: "ovo",
    label: "OVO",
    merchantDisplay: "OVO Merchant QRIS",
    packageName: "com.ovo.merchant",
    channel: "QRIS",
    sampleTitle: "OVO Merchant: QRIS Berhasil",
    sampleTemplate: "Pembayaran QRIS OVO Rp {AMOUNT} dari {CUSTOMER} berhasil diterima.",
    sampleCustomer: "Lestari Putri"
  },
  {
    id: "shopeepartner",
    label: "ShopeePartner",
    merchantDisplay: "ShopeePartner QRIS",
    packageName: "com.shopee.id.merchant",
    channel: "QRIS",
    sampleTitle: "ShopeePartner: QRIS Masuk",
    sampleTemplate: "Pembayaran QRIS ShopeePay Rp {AMOUNT} dari {CUSTOMER} masuk ke saldo.",
    sampleCustomer: "Hendra Saputra"
  }
];
function detectChannelFromPackageOrText(packageName, title, text, explicitMerchant) {
  const pkg = packageName.toLowerCase().trim();
  const combined = `${explicitMerchant || ""} ${title} ${text}`.toLowerCase();
  for (const app of QRISTA_SUPPORTED_APPS) {
    if (pkg && pkg === app.packageName) {
      return { source: app.channel, appLabel: app.label, merchantDisplay: explicitMerchant || app.merchantDisplay };
    }
  }
  if (combined.includes("bca")) {
    return { source: "BCA", appLabel: "BCA Merchant", merchantDisplay: explicitMerchant || "BCA Merchant QRIS" };
  }
  if (combined.includes("livin") || combined.includes("mandiri")) {
    return { source: "MANDIRI", appLabel: "Livin\u2019 Merchant", merchantDisplay: explicitMerchant || "Livin\u2019 Merchant QRIS" };
  }
  if (combined.includes("bri")) {
    return { source: "BRI", appLabel: "BRI Merchant", merchantDisplay: explicitMerchant || "BRI Merchant QRIS" };
  }
  if (combined.includes("dana")) {
    return { source: "DANA", appLabel: "DANA Bisnis", merchantDisplay: explicitMerchant || "DANA Bisnis QRIS" };
  }
  if (combined.includes("gobiz") || combined.includes("gopay")) {
    return { source: "QRIS", appLabel: "GoBiz", merchantDisplay: explicitMerchant || "GoBiz QRIS" };
  }
  if (combined.includes("shopee")) {
    return { source: "QRIS", appLabel: "ShopeePartner", merchantDisplay: explicitMerchant || "ShopeePartner QRIS" };
  }
  if (combined.includes("ovo")) {
    return { source: "QRIS", appLabel: "OVO", merchantDisplay: explicitMerchant || "OVO Merchant QRIS" };
  }
  return {
    source: "QRIS",
    appLabel: explicitMerchant || packageName || "Merchant QRIS",
    merchantDisplay: explicitMerchant || "Merchant QRIS"
  };
}
function extractRupiahAmount(rawText, explicitAmount) {
  if (explicitAmount !== void 0 && explicitAmount !== null && explicitAmount !== "") {
    const cleanedExplicit = typeof explicitAmount === "number" ? Math.round(explicitAmount) : Number.parseInt(String(explicitAmount).replace(/[^\d]/g, ""), 10);
    if (Number.isFinite(cleanedExplicit) && cleanedExplicit >= 1 && cleanedExplicit <= 5e7) {
      return cleanedExplicit;
    }
  }
  const text = rawText.trim();
  if (!text) return null;
  const patterns = [
    /(?:rp\.?|idr)\s*([\d]{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?/i,
    /(?:cr|masuk|diterima|sebesar)\s*(?:rp\.?|idr)?\s*([\d]{1,3}(?:[.,]\d{3})+|\d+)(?:[.,]\d{1,2})?/i
  ];
  for (const regex of patterns) {
    const match = regex.exec(text);
    if (!match || !match[1]) continue;
    const digitsOnly = match[1].replace(/[^\d]/g, "");
    const value = Number.parseInt(digitsOnly, 10);
    if (Number.isFinite(value) && value >= 1 && value <= 5e7) {
      return value;
    }
  }
  return null;
}
function extractSenderName(rawText, explicitSender) {
  if (typeof explicitSender === "string" && explicitSender.trim().length > 0) {
    return explicitSender.trim().slice(0, 80);
  }
  const match = /\bdari\s+([A-Za-z0-9 .,'_-]{2,40})/i.exec(rawText);
  if (match && match[1]) {
    return match[1].replace(/\s+(?:melalui|via|ke|pada|diterima|berhasil|masuk|telah)\b.*$/i, "").replace(/[.,]+$/, "").trim().slice(0, 80);
  }
  return "";
}
function buildQristaStandardPayload(input) {
  return {
    event: "qris.payment_received",
    merchant: input.merchant.trim().slice(0, 80) || "Merchant QRIS",
    amount: Math.round(input.amount),
    customer: (input.customer || "").trim().slice(0, 80) || "Pelanggan QRIS",
    status: "SETTLED"
  };
}
function parseQristaNotification(input) {
  const packageName = (input.packageName || "").trim().slice(0, 120);
  const explicitMerchant = (input.merchant || "").trim().slice(0, 80);
  const title = (input.title || "").trim().slice(0, 160);
  const text = (input.text || "").trim().slice(0, 500);
  const { source, appLabel, merchantDisplay } = detectChannelFromPackageOrText(
    packageName,
    title,
    text,
    explicitMerchant || void 0
  );
  const amount = extractRupiahAmount(`${title} ${text}`, input.amount);
  const sender = extractSenderName(`${title} ${text}`, input.customer ?? input.sender);
  let confidence = "low";
  if (amount !== null && /(rp|idr|qris|berhasil|diterima|masuk|cr|settled)/i.test(`${explicitMerchant} ${title} ${text}`)) {
    confidence = "high";
  } else if (amount !== null) {
    confidence = "medium";
  }
  const standardPayload = amount !== null ? buildQristaStandardPayload({
    merchant: merchantDisplay,
    amount,
    customer: sender
  }) : null;
  return {
    source,
    appLabel,
    packageName,
    amount,
    sender,
    title,
    text,
    confidence,
    standardPayload
  };
}

// server.ts
var MAX_QRISTA_BUCKETS = 200;
var MAX_QRISTA_EVENTS_PER_BUCKET = 50;
var qristaInboxByTokenHash = /* @__PURE__ */ new Map();
function hashSecret(raw) {
  return crypto2.createHash("sha256").update(raw).digest("hex");
}
function safeHexEqual(a, b) {
  if (a.length !== b.length || a.length === 0) return false;
  return crypto2.timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
}
function extractRequestToken(req) {
  const headerToken = req.get("X-Qrista-Token")?.trim();
  if (headerToken) return headerToken;
  const authHeader = req.get("Authorization")?.trim() || "";
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  return "";
}
function pushQristaEvent(tokenHash, event) {
  if (!qristaInboxByTokenHash.has(tokenHash) && qristaInboxByTokenHash.size >= MAX_QRISTA_BUCKETS) {
    const oldestKey = qristaInboxByTokenHash.keys().next().value;
    if (oldestKey) qristaInboxByTokenHash.delete(oldestKey);
  }
  const bucket = qristaInboxByTokenHash.get(tokenHash) || [];
  bucket.unshift(event);
  if (bucket.length > MAX_QRISTA_EVENTS_PER_BUCKET) {
    bucket.length = MAX_QRISTA_EVENTS_PER_BUCKET;
  }
  qristaInboxByTokenHash.set(tokenHash, bucket);
}
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var PORT = Number(process.env.PORT || 3e3);
var isProd = process.env.NODE_ENV === "production";
function isPrivateIpAddress(ip) {
  const version = net.isIP(ip);
  if (version === 4) {
    const parts = ip.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    const normalized = ip.toLowerCase();
    if (normalized === "::1" || normalized === "::") return true;
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
    if (normalized.startsWith("fe80:")) return true;
    if (normalized.startsWith("::ffff:")) {
      return isPrivateIpAddress(normalized.slice(7));
    }
    return false;
  }
  return true;
}
async function validateWebhookTargetUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: "Format URL webhook tidak valid." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { ok: false, reason: "URL webhook wajib menggunakan protokol http atau https." };
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    return { ok: false, reason: "Alamat host lokal/internal tidak diizinkan untuk keamanan webhook." };
  }
  if (net.isIP(host)) {
    if (isPrivateIpAddress(host)) {
      return { ok: false, reason: "IP privat atau loopback tidak diizinkan untuk webhook." };
    }
    return { ok: true, url: parsed };
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      return { ok: false, reason: "Domain webhook tidak dapat di-resolve." };
    }
    for (const record of records) {
      if (isPrivateIpAddress(record.address)) {
        return { ok: false, reason: "Domain webhook mengarah ke alamat IP privat yang diblokir." };
      }
    }
  } catch {
    return { ok: false, reason: "Gagal melakukan resolusi DNS untuk URL webhook." };
  }
  return { ok: true, url: parsed };
}
async function startServer() {
  const app = express();
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "256kb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });
  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", service: "aruspay-gateway", timestamp: (/* @__PURE__ */ new Date()).toISOString() });
  });
  app.post("/api/v1/qris/parse", (req, res) => {
    const rawPayload = typeof req.body?.payload === "string" ? req.body.payload : "";
    if (!rawPayload || rawPayload.length > 1024) {
      res.status(400).json({ ok: false, error: "Payload QRIS harus diisi dan maksimal 1024 karakter." });
      return;
    }
    const parsed = parseQrisPayload(rawPayload);
    res.json({ ok: parsed.valid, data: parsed });
  });
  app.post("/api/v1/qris/generate", async (req, res) => {
    try {
      const staticPayloadInput = typeof req.body?.staticPayload === "string" && req.body.staticPayload.trim().length > 0 ? req.body.staticPayload.trim() : DEFAULT_DEMO_STATIC_QRIS;
      if (staticPayloadInput.length > 1024) {
        res.status(400).json({ ok: false, error: "Payload QRIS statis terlalu panjang." });
        return;
      }
      const amount = Number(req.body?.amount);
      if (!Number.isInteger(amount) || amount < 1e3 || amount > 5e7) {
        res.status(400).json({
          ok: false,
          error: "Nominal transaksi harus bilangan bulat antara Rp 1.000 hingga Rp 50.000.000."
        });
        return;
      }
      const referenceId = typeof req.body?.referenceId === "string" ? req.body.referenceId.trim().slice(0, 32) : void 0;
      const { dynamicPayload, parsed } = convertStaticToDynamicQris(
        staticPayloadInput,
        amount,
        referenceId
      );
      const qrDataUrl = await QRCode.toDataURL(dynamicPayload, {
        errorCorrectionLevel: "M",
        margin: 2,
        width: 360,
        color: {
          dark: "#0f172a",
          light: "#ffffff"
        }
      });
      res.json({
        ok: true,
        data: {
          dynamicPayload,
          qrDataUrl,
          amount,
          merchantName: parsed.merchantName,
          merchantCity: parsed.merchantCity,
          nmid: parsed.nmid,
          crc: parsed.crcActual,
          pointOfInitiation: parsed.pointOfInitiation,
          isDemoTemplate: staticPayloadInput === DEFAULT_DEMO_STATIC_QRIS
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Gagal membuat QRIS dinamis.";
      res.status(400).json({ ok: false, error: message });
    }
  });
  app.post("/api/v1/keys/generate", (_req, res) => {
    const rawKey = `ap_live_${crypto2.randomBytes(24).toString("base64url")}`;
    const apiKeyHash = crypto2.createHash("sha256").update(rawKey).digest("hex");
    const apiKeyPrefix = `${rawKey.slice(0, 14)}\u2022\u2022\u2022\u2022${rawKey.slice(-4)}`;
    const rawWebhookSecret = `whsec_${crypto2.randomBytes(20).toString("hex")}`;
    const webhookSecretPreview = `${rawWebhookSecret.slice(0, 12)}\u2022\u2022\u2022\u2022${rawWebhookSecret.slice(-4)}`;
    res.json({
      ok: true,
      data: {
        apiKey: rawKey,
        apiKeyPrefix,
        apiKeyHash,
        webhookSecret: rawWebhookSecret,
        webhookSecretPreview
      }
    });
  });
  app.post("/api/v1/qrista/token", (_req, res) => {
    const rawToken = `qrs_live_${crypto2.randomBytes(24).toString("base64url")}`;
    const tokenHash = hashSecret(rawToken);
    const tokenPrefix = `${rawToken.slice(0, 15)}\u2022\u2022\u2022\u2022${rawToken.slice(-4)}`;
    res.json({
      ok: true,
      data: {
        token: rawToken,
        tokenPrefix,
        tokenHash
      }
    });
  });
  app.post("/api/v1/qrista/parse-notif", (req, res) => {
    const body = req.body || {};
    const parsed = parseQristaNotification({
      packageName: String(body.packageName || body.package || body.app || ""),
      merchant: typeof body.merchant === "string" ? body.merchant : void 0,
      title: String(body.title || ""),
      text: String(body.text || body.message || body.body || ""),
      amount: body.amount,
      customer: body.customer,
      sender: body.sender
    });
    res.json({ ok: true, data: parsed });
  });
  const handleQristaWebhook = (req, res) => {
    const rawToken = extractRequestToken(req);
    const expectedHashHeader = (req.get("X-Qrista-Expected-Hash") || "").trim().toLowerCase();
    if (!rawToken || rawToken.length < 16 || rawToken.length > 160) {
      res.status(401).json({
        ok: false,
        error: "Token X-Qrista-Token wajib dikirim pada header Authorization Bearer atau X-Qrista-Token."
      });
      return;
    }
    const tokenHash = hashSecret(rawToken);
    if (expectedHashHeader && !safeHexEqual(tokenHash, expectedHashHeader)) {
      res.status(403).json({
        ok: false,
        error: "Token Qrista tidak cocok dengan konfigurasi merchant."
      });
      return;
    }
    const body = req.body || {};
    const parsed = parseQristaNotification({
      packageName: String(body.packageName || body.package || body.app || ""),
      merchant: typeof body.merchant === "string" ? body.merchant : void 0,
      title: String(body.title || ""),
      text: String(body.text || body.message || body.body || ""),
      amount: body.amount,
      customer: body.customer,
      sender: body.sender
    });
    if (!parsed.title && !parsed.text && parsed.amount === null) {
      res.status(400).json({
        ok: false,
        error: "Payload notifikasi kosong. Kirim minimal field title, text/message, atau amount."
      });
      return;
    }
    const event = {
      id: `qevt_${Date.now()}_${crypto2.randomBytes(4).toString("hex")}`,
      event: parsed.standardPayload?.event,
      merchant: parsed.standardPayload?.merchant,
      status: parsed.standardPayload?.status,
      source: parsed.source,
      appLabel: parsed.appLabel,
      packageName: parsed.packageName,
      amount: parsed.amount,
      sender: parsed.standardPayload?.customer || parsed.sender,
      title: parsed.title,
      text: parsed.text,
      confidence: parsed.confidence,
      receivedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    pushQristaEvent(tokenHash, event);
    res.status(200).json({
      ok: true,
      message: "Pembayaran QRIS diterima dan diparsing otomatis.",
      payload: parsed.standardPayload,
      data: event
    });
  };
  app.post("/api/webhook/qris-paid", handleQristaWebhook);
  app.post("/api/v1/qrista/webhook", handleQristaWebhook);
  app.get("/api/v1/qrista/inbox", (req, res) => {
    const rawToken = extractRequestToken(req);
    if (!rawToken || rawToken.length < 16 || rawToken.length > 160) {
      res.status(401).json({
        ok: false,
        error: "Header X-Qrista-Token diperlukan untuk menarik kotak masuk Qrista."
      });
      return;
    }
    const tokenHash = hashSecret(rawToken);
    const events = qristaInboxByTokenHash.get(tokenHash) || [];
    res.json({
      ok: true,
      count: events.length,
      data: events
    });
  });
  app.post("/api/v1/webhook/test", async (req, res) => {
    const targetUrl = typeof req.body?.targetUrl === "string" ? req.body.targetUrl.trim() : "";
    const event = req.body?.event === "deposit.paid" || req.body?.event === "deposit.expired" || req.body?.event === "webhook.test" ? req.body.event : "webhook.test";
    const invoiceId = typeof req.body?.invoiceId === "string" && req.body.invoiceId.trim() ? req.body.invoiceId.trim().slice(0, 64) : `ARP-${(/* @__PURE__ */ new Date()).toISOString().slice(0, 10).replace(/-/g, "")}-TEST01`;
    const amount = Number.isInteger(Number(req.body?.amount)) ? Math.max(0, Math.min(5e7, Number(req.body.amount))) : 50123;
    const payloadBody = {
      event,
      invoice_id: invoiceId,
      status: event === "deposit.expired" ? "expired" : "paid",
      channel: "QRIS",
      amount,
      fee: 0,
      net_amount: amount,
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    };
    const rawJson = JSON.stringify(payloadBody);
    const signingKey = typeof req.body?.secretHint === "string" && req.body.secretHint.length >= 8 ? req.body.secretHint : crypto2.randomBytes(16).toString("hex");
    const signature = crypto2.createHmac("sha256", signingKey).update(rawJson).digest("hex");
    if (!targetUrl) {
      res.json({
        ok: true,
        delivered: false,
        httpStatus: 200,
        signature,
        payload: payloadBody,
        responseSummary: "Simulasi dry-run berhasil (URL webhook belum diisi)."
      });
      return;
    }
    const validation = await validateWebhookTargetUrl(targetUrl);
    if (!validation.ok) {
      res.status(400).json({
        ok: false,
        delivered: false,
        httpStatus: 0,
        signature,
        payload: payloadBody,
        responseSummary: validation.reason
      });
      return;
    }
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5e3);
      const upstream = await fetch(validation.url.toString(), {
        method: "POST",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "ArusPay-Webhook/1.0",
          "X-ArusPay-Event": event,
          "X-ArusPay-Signature": `sha256=${signature}`
        },
        body: rawJson
      });
      clearTimeout(timeout);
      const delivered = upstream.status >= 200 && upstream.status < 300;
      const summary = delivered ? `Webhook diterima oleh server tujuan (HTTP ${upstream.status}).` : `Server tujuan merespons HTTP ${upstream.status}.`;
      res.json({
        ok: true,
        delivered,
        httpStatus: upstream.status,
        signature,
        payload: payloadBody,
        responseSummary: summary
      });
    } catch (error) {
      const message = error instanceof Error && error.name === "AbortError" ? "Permintaan timeout setelah 5 detik." : "Tidak dapat terhubung ke endpoint webhook tujuan.";
      res.json({
        ok: false,
        delivered: false,
        httpStatus: 0,
        signature,
        payload: payloadBody,
        responseSummary: message
      });
    }
  });
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(distDir, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`ArusPay server listening on http://localhost:${PORT}`);
  });
}
void startServer();
