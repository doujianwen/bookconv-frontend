/**
 * Alipay AI Pay (Vibe Pay / AI web app payment) server-side config loader.
 *
 * Security rules (official alipay-aipay skill):
 * - The application PRIVATE KEY is never generated, stored or handled by AI.
 * - Keys are read only from the official sandbox config (.alipay-sandbox.json)
 *   or from operator-provided environment variables.
 */
import fs from "node:fs";
import path from "node:path";

export interface AlipayConfig {
  appId: string;
  privateKey: string; // PKCS#1 for Node alipay-sdk
  alipayPublicKey: string;
  gateway: string;
  sandbox: boolean;
}

function stripPemHeaders(key: string): string {
  return key
    .replace(/-----BEGIN [^-]+-----/g, "")
    .replace(/-----END [^-]+-----/g, "")
    .replace(/\s+/g, "")
    .trim();
}

/** Parse a flat KEY=VALUE env file written from the official tech-integration page. */
function readEnvFile(file: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!fs.existsSync(file)) return result;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#")) continue;
    const i = s.indexOf("=");
    if (i < 0) continue;
    result[s.slice(0, i).trim()] = s.slice(i + 1).trim();
  }
  return result;
}

/** Public base URL used for return_url / notify_url when behind a tunnel or proxy. */
export function getPublicOrigin(requestOrigin?: string): string {
  const explicit =
    (process.env.PAY_PUBLIC_BASE_URL || process.env.NEXT_PUBLIC_SITE_URL || "").trim();
  if (explicit) return explicit.replace(/\/$/, "");
  // Next.js does not auto-load custom .env filenames; read it directly.
  const online = readEnvFile(path.join(process.cwd(), ".env.alipay.online.local"));
  const fromFile = (online.PAY_PUBLIC_BASE_URL || "").trim();
  if (fromFile) return fromFile.replace(/\/$/, "");
  return (requestOrigin || "").replace(/\/$/, "");
}

export function loadAlipayConfig(): AlipayConfig | null {
  // 0) Official AI Pay ONLINE config from the online-verification page.
  //    Only used when the operator has filled in the private key locally.
  const onlineEnvPath = path.join(process.cwd(), ".env.alipay.online.local");
  const online = readEnvFile(onlineEnvPath);
  const onlinePrivate = (online.AIPAY_PRIVATE_PKCS_KEY || online.AIPAY_PRIVATE_KEY || "").trim();
  if (
    (online.AIPAY_ENV || "").toLowerCase() === "online" &&
    online.AIPAY_APP_ID && onlinePrivate &&
    !onlinePrivate.startsWith("（") && online.AIPAY_ALIPAY_PUBLIC_KEY
  ) {
    return {
      appId: online.AIPAY_APP_ID,
      privateKey: stripPemHeaders(onlinePrivate),
      alipayPublicKey: stripPemHeaders(online.AIPAY_ALIPAY_PUBLIC_KEY),
      gateway: "https://openapi.alipay.com/gateway.do",
      sandbox: false,
    };
  }

  // 0a) Official AI Pay sandbox env block copied from the tech-integration page.
  //    Node SDK requires the non-Java (PKCS#1) private key + Alipay public key.
  const sandboxEnvPath = path.join(process.cwd(), ".env.alipay.sandbox.local");
  const aiPay = readEnvFile(sandboxEnvPath);
  if (aiPay.AIPAY_APP_ID && aiPay.AIPAY_PRIVATE_PKCS_KEY && aiPay.AIPAY_ALIPAY_PUBLIC_KEY) {
    return {
      appId: aiPay.AIPAY_APP_ID,
      privateKey: stripPemHeaders(aiPay.AIPAY_PRIVATE_PKCS_KEY),
      alipayPublicKey: stripPemHeaders(aiPay.AIPAY_ALIPAY_PUBLIC_KEY),
      gateway: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
      sandbox: true,
    };
  }

  // 1) Official sandbox config (created by the alipay CLI, not by AI).
  const sandboxPath = path.join(process.cwd(), ".alipay-sandbox.json");
  if (fs.existsSync(sandboxPath)) {
    try {
      const data = JSON.parse(fs.readFileSync(sandboxPath, "utf8"));
      const app = data?.appIds?.[0];
      const privateKey = app?.appPrivatePkcsKey || app?.appPrivateKey;
      const alipayPublicKey = app?.alipayPublicKey || data?.alipayPublicKey;
      if (app?.appId && privateKey && alipayPublicKey) {
        return {
          appId: app.appId,
          privateKey: stripPemHeaders(privateKey),
          alipayPublicKey: stripPemHeaders(alipayPublicKey),
          gateway: "https://openapi-sandbox.dl.alipaydev.com/gateway.do",
          sandbox: true,
        };
      }
    } catch {
      // fall through to env
    }
  }

  // 2) Operator-provided environment variables (production or manual sandbox).
  const appId = (process.env.ALIPAY_APP_ID || "").trim();
  const privateKey = (process.env.ALIPAY_PRIVATE_KEY || "").trim();
  const alipayPublicKey = (process.env.ALIPAY_PUBLIC_KEY || "").trim();
  if (appId && privateKey && alipayPublicKey) {
    const sandbox = (process.env.ALIPAY_SANDBOX || "").toLowerCase() === "true";
    return {
      appId,
      privateKey: stripPemHeaders(privateKey),
      alipayPublicKey: stripPemHeaders(alipayPublicKey),
      gateway: sandbox
        ? "https://openapi-sandbox.dl.alipaydev.com/gateway.do"
        : "https://openapi.alipay.com/gateway.do",
      sandbox,
    };
  }

  return null;
}
