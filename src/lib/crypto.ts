import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "crypto";
import { getEnv } from "@/lib/env";

/** Hash opaque tokens before storing them (session + verification tokens). */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Constant-time string comparison for secrets/tokens. */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("hex");
}

/**
 * AES-256 needs exactly 32 bytes. 64 hex characters are used as they are. Any
 * other value (a base64 string, say) passes the length check in env.ts, so it is
 * hashed to 32 bytes instead of failing when the first user connects a broker.
 */
function encryptionKey(): Buffer {
  const key = getEnv().TOKEN_ENCRYPTION_KEY;
  return /^[0-9a-f]{64}$/i.test(key) ? Buffer.from(key, "hex") : createHash("sha256").update(key).digest();
}

export interface SealedValue {
  cipher: string; // base64
  iv: string; // base64
  tag: string; // base64
}

/**
 * AES-256-GCM encryption for broker OAuth tokens at rest.
 * Plaintext never touches the database, logs or the client.
 */
export function sealToken(plaintext: string): SealedValue {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    cipher: enc.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function openToken(sealed: SealedValue): string {
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(),
    Buffer.from(sealed.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(sealed.cipher, "base64")),
    decipher.final(),
  ]);
  return dec.toString("utf8");
}

/** HMAC used for signed public tokens (e.g. unsubscribe links). */
export function hmac(payload: string): string {
  return createHmac("sha256", getEnv().SESSION_SECRET).update(payload).digest("hex");
}
