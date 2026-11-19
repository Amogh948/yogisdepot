import { randomUUID } from "crypto";
import { SquareClient, SquareEnvironment } from "square";
import { env } from "../../config/env";
import { BadRequestError } from "../../errors/AppError";
import { CAD_CURRENCY } from "../../utils/money";
import {
  PaymentIntent,
  PaymentIntentInput,
  PaymentProvider,
  PaymentResult,
  PaymentVerifyExtra,
  RefundResult,
} from "./payment.types";
import {
  isSquarePaymentId,
  isUncertainSquareFailure,
  parseSquareMoneyAmount,
  toPaymentResult,
} from "./square.payment";

type SquareMoney = { amount?: bigint | number | string | null; currency?: string };

type PaymentsApi = {
  create: (body: Record<string, unknown>) => Promise<{
    payment?: {
      id?: string;
      status?: string;
      amountMoney?: SquareMoney;
      referenceId?: string;
    };
  }>;
  get: (body: { paymentId: string }) => Promise<{
    payment?: {
      id?: string;
      status?: string;
      referenceId?: string;
      amountMoney?: SquareMoney;
      refundedMoney?: SquareMoney;
      cardDetails?: { card?: { last4?: string; cardBrand?: string } };
    };
  }>;
};

type RefundsApi = {
  refundPayment: (body: Record<string, unknown>) => Promise<{ refund?: { id?: string } }>;
};

export type SquareApi = {
  payments: PaymentsApi;
  refunds: RefundsApi;
};

function assertConfigured() {
  if (!env.SQUARE_APPLICATION_ID || !env.SQUARE_ACCESS_TOKEN || !env.SQUARE_LOCATION_ID) {
    throw new BadRequestError("Square is not configured");
  }
}

function defaultClient(): SquareApi {
  assertConfigured();
  const client = new SquareClient({
    token: env.SQUARE_ACCESS_TOKEN,
    environment:
      env.SQUARE_ENVIRONMENT === "production" ? SquareEnvironment.Production : SquareEnvironment.Sandbox,
  });
  return client as unknown as SquareApi;
}

function amountCents(input: PaymentIntentInput): number {
  if (typeof input.amountCents === "number") return Math.round(input.amountCents);
  return Math.round(input.amount * 100);
}

function dollarsToCents(amount: number): number {
  return Math.round(amount * 100);
}

function moneyToCents(money?: SquareMoney): number {
  return parseSquareMoneyAmount(money?.amount) ?? 0;
}

function unwrapPaymentResponse(response: unknown): {
  id?: string;
  status?: string;
  amountMoney?: SquareMoney;
  currency?: string;
  referenceId?: string;
} | undefined {
  if (!response || typeof response !== "object") return undefined;
  const root = response as Record<string, unknown>;
  const payment =
    (root.payment as Record<string, unknown> | undefined) ||
    ((root.data as Record<string, unknown> | undefined)?.payment as Record<string, unknown> | undefined) ||
    ((root.result as Record<string, unknown> | undefined)?.payment as Record<string, unknown> | undefined);
  if (!payment || typeof payment !== "object") return undefined;
  return {
    id: typeof payment.id === "string" ? payment.id : undefined,
    status: typeof payment.status === "string" ? payment.status : undefined,
    amountMoney: payment.amountMoney as SquareMoney | undefined,
    referenceId:
      typeof payment.referenceId === "string"
        ? payment.referenceId
        : typeof payment.reference_id === "string"
          ? payment.reference_id
          : undefined,
  };
}

function squareErrorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return "Square refund failed";
}

export class SquareProvider implements PaymentProvider {
  constructor(private readonly apiFactory: () => SquareApi = defaultClient) {}

  private api(): SquareApi {
    return this.apiFactory();
  }

  async createPayment(input: PaymentIntentInput): Promise<PaymentIntent> {
    assertConfigured();
    const cents = amountCents(input);
    const reference = `sq_${input.orderNumber}_${randomUUID().slice(0, 8)}`;
    return {
      provider: "square",
      status: "created",
      reference,
      clientPayload: {
        applicationId: env.SQUARE_APPLICATION_ID,
        locationId: env.SQUARE_LOCATION_ID,
        environment: env.SQUARE_ENVIRONMENT,
        amountCents: cents,
        currency: CAD_CURRENCY,
        reference,
        name: "Yogis Depot",
      },
    };
  }

  async verifyPayment(
    reference: string,
    amount: number,
    extra?: PaymentVerifyExtra,
  ): Promise<PaymentResult> {
    if (!extra?.sourceId) {
      return { success: false, reference, status: "failed" };
    }

    const expectedCents =
      typeof extra.amountCents === "number" ? Math.round(extra.amountCents) : dollarsToCents(amount);
    const currency = (extra.currency || CAD_CURRENCY).toUpperCase();
    const idempotencyKey = extra.idempotencyKey || randomUUID();

    try {
      const response = await this.api().payments.create({
        sourceId: extra.sourceId,
        idempotencyKey,
        amountMoney: {
          amount: BigInt(expectedCents),
          currency: CAD_CURRENCY,
        },
        locationId: env.SQUARE_LOCATION_ID,
        referenceId: reference.slice(0, 40),
        note: extra.orderId ? `Yogis Depot order ${extra.orderId}` : `Yogis Depot ${reference}`,
        autocomplete: true,
        // Optional legacy field; modern Card.tokenize embeds SCA in sourceId.
        ...(extra.verificationToken ? { verificationToken: extra.verificationToken } : {}),
        customerDetails: {
          customerInitiated: true,
          sellerKeyedIn: false,
        },
      });

      const payment = unwrapPaymentResponse(response);
      return toPaymentResult({
        paymentId: payment?.id || response.payment?.id,
        status: payment?.status || response.payment?.status,
        expectedCents,
        expectedCurrency: currency,
        chargedAmount: payment?.amountMoney?.amount ?? response.payment?.amountMoney?.amount,
        chargedCurrency: payment?.amountMoney?.currency ?? response.payment?.amountMoney?.currency,
        fallbackReference: reference,
      });
    } catch (error) {
      // Do not invent a paid state on uncertain failures; leave pending for reconcile/webhook.
      if (isUncertainSquareFailure(error)) {
        return { success: true, reference: "", status: "pending" };
      }
      const embedded = unwrapPaymentResponse(
        (error as { body?: unknown; result?: unknown })?.body ||
          (error as { result?: unknown })?.result ||
          error,
      );
      if (embedded?.id) {
        return toPaymentResult({
          paymentId: embedded.id,
          status: embedded.status,
          expectedCents,
          expectedCurrency: currency,
          chargedAmount: embedded.amountMoney?.amount,
          chargedCurrency: embedded.amountMoney?.currency,
          fallbackReference: reference,
        });
      }
      return { success: false, reference, status: "failed" };
    }
  }

  async getPayment(paymentId: string): Promise<{
    id: string;
    status: string;
    referenceId?: string;
    totalCents?: number;
    refundedCents?: number;
    last4?: string;
    cardBrand?: string;
  } | null> {
    if (!paymentId || !isSquarePaymentId(paymentId)) return null;
    try {
      const response = await this.api().payments.get({ paymentId });
      const unwrapped = unwrapPaymentResponse(response);
      const payment = response.payment;
      const id = unwrapped?.id || payment?.id;
      if (!id) return null;
      const last4 = payment?.cardDetails?.card?.last4;
      return {
        id,
        status: String(unwrapped?.status || payment?.status || ""),
        referenceId: unwrapped?.referenceId || payment?.referenceId || undefined,
        totalCents: moneyToCents(unwrapped?.amountMoney || payment?.amountMoney),
        refundedCents: moneyToCents(payment?.refundedMoney),
        last4: last4 && /^\d{4}$/.test(last4) ? last4 : undefined,
        cardBrand: payment?.cardDetails?.card?.cardBrand || undefined,
      };
    } catch {
      return null;
    }
  }

  async refundPayment(paymentId: string, amount: number): Promise<RefundResult> {
    if (!paymentId) {
      throw new BadRequestError("Missing Square payment id for refund");
    }
    // Local createPayment references (sq_…) are not Square payment ids.
    if (paymentId.startsWith("sq_")) {
      throw new BadRequestError("Missing Square payment id for refund");
    }

    const requestedCents = dollarsToCents(amount);
    let refundCents = requestedCents;

    const live = await this.getPayment(paymentId);
    if (live && typeof live.totalCents === "number") {
      const available = Math.max(0, (live.totalCents || 0) - (live.refundedCents || 0));
      if (available <= 0) {
        // Already fully refunded at Square — treat as success for idempotent cancel.
        return { success: true, reference: paymentId };
      }
      // Never request more than Square reports as refundable (avoids REFUND_AMOUNT_INVALID).
      refundCents = Math.min(requestedCents, available);
    }

    if (refundCents <= 0) {
      return { success: true, reference: paymentId };
    }

    try {
      const response = await this.api().refunds.refundPayment({
        idempotencyKey: `refund_${paymentId}`,
        paymentId,
        amountMoney: {
          amount: BigInt(refundCents),
          currency: CAD_CURRENCY,
        },
      });
      return { success: true, reference: response.refund?.id || paymentId };
    } catch (error) {
      throw new BadRequestError(squareErrorMessage(error));
    }
  }
}
