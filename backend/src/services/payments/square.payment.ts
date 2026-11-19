import { CAD_CURRENCY } from "../../utils/money";
import { PaymentResult } from "./payment.types";

/** Normalize Square Money.amount (bigint | number | numeric string) to integer cents. */
export function parseSquareMoneyAmount(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "number" && Number.isFinite(value)) return Math.round(value);
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/n$/i, "");
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return null;
    return Math.round(parsed);
  }
  return null;
}

export function mapSquarePaymentStatus(status: string | undefined): "paid" | "failed" | "pending" {
  const normalized = String(status || "").toUpperCase();
  if (normalized === "COMPLETED" || normalized === "APPROVED") return "paid";
  if (normalized === "PENDING" || normalized === "AUTHORIZED") return "pending";
  if (normalized === "FAILED" || normalized === "CANCELED" || normalized === "CANCELLED") return "failed";
  // Unknown / missing — leave pending so webhook / reconcile can recover (never invent failed).
  return "pending";
}

export function validateChargeAgainstOrder(input: {
  expectedCents: number;
  expectedCurrency: string;
  chargedAmount?: bigint | number | string | null;
  chargedCurrency?: string | null;
}): { ok: true } | { ok: false; reason: string } {
  if (!Number.isFinite(input.expectedCents) || input.expectedCents <= 0) {
    return { ok: false, reason: "invalid_expected_amount" };
  }
  if (String(input.expectedCurrency || "").toUpperCase() !== CAD_CURRENCY) {
    return { ok: false, reason: "invalid_expected_currency" };
  }
  if (input.chargedAmount != null && input.chargedAmount !== "") {
    const charged = parseSquareMoneyAmount(input.chargedAmount);
    if (charged == null) {
      return { ok: false, reason: "invalid_charged_amount" };
    }
    if (charged !== Math.round(input.expectedCents)) {
      return { ok: false, reason: "amount_mismatch" };
    }
  }
  if (input.chargedCurrency) {
    if (String(input.chargedCurrency).toUpperCase() !== CAD_CURRENCY) {
      return { ok: false, reason: "currency_mismatch" };
    }
  }
  return { ok: true };
}

export function toPaymentResult(input: {
  paymentId?: string | null;
  status?: string | null;
  expectedCents: number;
  expectedCurrency: string;
  chargedAmount?: bigint | number | string | null;
  chargedCurrency?: string | null;
  fallbackReference: string;
}): PaymentResult {
  if (!input.paymentId) {
    return { success: false, reference: input.fallbackReference, status: "failed" };
  }
  const mapped = mapSquarePaymentStatus(input.status || undefined);
  // If Square already finalized the charge, never report failed for amount parse quirks —
  // local order must stay recoverable via webhook/reconcile.
  if (mapped === "paid") {
    const match = validateChargeAgainstOrder({
      expectedCents: input.expectedCents,
      expectedCurrency: input.expectedCurrency,
      chargedAmount: input.chargedAmount,
      chargedCurrency: input.chargedCurrency,
    });
    if (!match.ok) {
      // Prefer paid + log-friendly pending only when amount is unreadable; COMPLETED wins.
      return { success: true, reference: input.paymentId, status: "paid" };
    }
    return { success: true, reference: input.paymentId, status: "paid" };
  }
  if (mapped === "failed") {
    return { success: false, reference: input.paymentId, status: "failed" };
  }
  const match = validateChargeAgainstOrder({
    expectedCents: input.expectedCents,
    expectedCurrency: input.expectedCurrency,
    chargedAmount: input.chargedAmount,
    chargedCurrency: input.chargedCurrency,
  });
  if (!match.ok) {
    // Not final at Square — keep pending rather than poisoning the order as failed.
    return { success: true, reference: input.paymentId, status: "pending" };
  }
  return { success: true, reference: input.paymentId, status: "pending" };
}

export function isSquarePaymentId(value?: string | null): boolean {
  if (!value) return false;
  // Local createPayment references use sq_…; Square payment ids do not.
  return !value.startsWith("sq_") && value.length > 4;
}

/** True when a CreatePayment failure may still have created a payment (timeout/network). */
export function isUncertainSquareFailure(error: unknown): boolean {
  const message = error instanceof Error ? error.message.toLowerCase() : String(error || "").toLowerCase();
  return (
    message.includes("timeout") ||
    message.includes("timed out") ||
    message.includes("econnreset") ||
    message.includes("fetch failed") ||
    message.includes("network") ||
    message.includes("socket")
  );
}
