import { createHash, randomBytes, timingSafeEqual } from "crypto";

const TOKEN_BYTES = 32;

export const PAYMENT_LINK_TTL_MS = 72 * 60 * 60 * 1000;

export function createPaymentLinkToken(): { token: string; hash: string } {
  const token = randomBytes(TOKEN_BYTES).toString("base64url");
  return { token, hash: hashPaymentLinkToken(token) };
}

export function hashPaymentLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function paymentLinkHashesMatch(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

export function paymentLinkExpiresAt(from = new Date()): Date {
  return new Date(from.getTime() + PAYMENT_LINK_TTL_MS);
}
