import { PaymentMethod } from "../../config/constants";
import { env } from "../../config/env";
import { BadRequestError } from "../../errors/AppError";
import { getPlatformSettings } from "../../models/PlatformSettings";
import { SquareProvider } from "./square.provider";
import {
  PaymentIntent,
  PaymentIntentInput,
  PaymentProvider,
  PaymentResult,
  PaymentVerifyExtra,
  RefundResult,
} from "./payment.types";

export type {
  PaymentIntent,
  PaymentIntentInput,
  PaymentProvider,
  PaymentResult,
  PaymentVerifyExtra,
  RefundResult,
} from "./payment.types";

class MockOnlineProvider implements PaymentProvider {
  async createPayment(input: PaymentIntentInput): Promise<PaymentIntent> {
    const reference = `mock_${input.orderNumber}_${Date.now()}`;
    return {
      provider: "mock_online",
      status: "created",
      reference,
      clientPayload: {
        mockCheckoutId: reference,
        amount: input.amount,
        autoCapture: 1,
      },
    };
  }

  async verifyPayment(reference: string): Promise<PaymentResult> {
    if (!reference.startsWith("mock_")) {
      return { success: false, reference, status: "failed" };
    }
    return { success: true, reference, status: "paid" };
  }

  async refundPayment(reference: string): Promise<RefundResult> {
    return { success: true, reference };
  }
}

class InteracProvider implements PaymentProvider {
  async createPayment(input: PaymentIntentInput): Promise<PaymentIntent> {
    const settings = await getPlatformSettings();
    if (!settings.interacEnabled) {
      throw new BadRequestError("Interac e-Transfer is not enabled");
    }
    const email = (settings.interacEmail || "").trim();
    const phone = (settings.interacPhone || "").trim();
    if (!email && !phone) {
      throw new BadRequestError("Interac payment details are not configured");
    }
    const reference = `interac_${input.orderNumber}_${Date.now()}`;
    return {
      provider: "interac",
      status: "pending",
      reference,
      clientPayload: {
        interacEmail: email,
        interacPhone: phone,
        interacInstructions:
          settings.interacInstructions ||
          "Send an Interac e-Transfer for the order total. Your order will be processed after we manually verify the payment.",
        amountCents: input.amountCents ?? Math.round(input.amount * 100),
        orderNumber: input.orderNumber,
        reference,
      },
    };
  }

  async verifyPayment(reference: string): Promise<PaymentResult> {
    // Manual admin verification only — never auto-mark paid.
    return { success: true, reference, status: "pending" };
  }

  async refundPayment(reference: string): Promise<RefundResult> {
    return { success: true, reference };
  }
}

function providers(): Record<PaymentMethod, PaymentProvider> {
  return {
    mock_online: new MockOnlineProvider(),
    square: new SquareProvider(),
    interac: new InteracProvider(),
  };
}

export const PaymentService = {
  async publicConfig() {
    const squareEnabled = Boolean(
      env.SQUARE_APPLICATION_ID && env.SQUARE_ACCESS_TOKEN && env.SQUARE_LOCATION_ID,
    );
    const settings = await getPlatformSettings();
    const interacEmail = (settings.interacEmail || "").trim();
    const interacPhone = (settings.interacPhone || "").trim();
    const interacEnabled = Boolean(settings.interacEnabled && (interacEmail || interacPhone));
    return {
      squareApplicationId: env.SQUARE_APPLICATION_ID,
      squareLocationId: env.SQUARE_LOCATION_ID,
      squareEnvironment: env.SQUARE_ENVIRONMENT,
      squareEnabled,
      interacEnabled,
      interacEmail: interacEnabled ? interacEmail : "",
      interacPhone: interacEnabled ? interacPhone : "",
      interacInstructions: interacEnabled
        ? settings.interacInstructions ||
          "Send an Interac e-Transfer for the order total. Your order will be processed after we manually verify the payment."
        : "",
    };
  },

  async createPayment(input: PaymentIntentInput): Promise<PaymentIntent> {
    const provider = providers()[input.method];
    if (!provider) {
      throw new BadRequestError("Unsupported payment method");
    }
    return provider.createPayment(input);
  },

  async verifyPayment(
    method: PaymentMethod,
    reference: string,
    amount: number,
    extra?: PaymentVerifyExtra,
  ): Promise<PaymentResult> {
    return providers()[method].verifyPayment(reference, amount, extra);
  },

  async refundPayment(method: PaymentMethod, reference: string, amount: number): Promise<RefundResult> {
    return providers()[method].refundPayment(reference, amount);
  },
};
