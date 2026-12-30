import { api, unwrap } from "./client";

export const paymentsApi = {
  config: () =>
    unwrap<{
      squareApplicationId: string;
      squareLocationId: string;
      squareEnvironment: "sandbox" | "production";
      squareEnabled: boolean;
      interacEnabled: boolean;
      interacEmail: string;
      interacPhone: string;
      interacInstructions: string;
    }>(api.get("/payments/config")),
  paymentLink: (token: string) =>
    unwrap<{
      orderNumber: string;
      paymentStatus: string;
      orderStatus: string;
      totalCents: number;
      currency: string;
      expiresAt?: string;
      items: Array<{
        productName: string;
        variantName?: string;
        quantity: number;
        totalPrice: number;
        parentProductId?: string;
      }>;
      shippingAddress?: {
        fullName: string;
        phone?: string;
        addressLine1: string;
        addressLine2?: string;
        city: string;
        state: string;
        postalCode: string;
        country: string;
      };
      square: {
        applicationId: string;
        locationId: string;
        environment: "sandbox" | "production";
        enabled: boolean;
      };
    }>(api.get(`/payments/pay/${encodeURIComponent(token)}`)),
  verifyPaymentLink: (token: string, payload: { sourceId: string; verificationToken?: string }) =>
    unwrap<{ orderNumber: string; paymentStatus: string; orderStatus: string }>(
      api.post(`/payments/pay/${encodeURIComponent(token)}/verify`, payload),
    ),
};
