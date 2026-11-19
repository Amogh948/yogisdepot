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
};
