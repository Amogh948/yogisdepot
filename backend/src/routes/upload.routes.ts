import { Router } from "express";
import { Request, Response } from "express";
import { authenticate } from "../middleware/auth.middleware";
import { uploadImage } from "../middleware/upload.middleware";
import { uploadController } from "../controllers/admin/admin.controller";
import { squareWebhookController } from "../controllers/payments/squareWebhook.controller";
import { paymentLinkController } from "../controllers/orders/order.controller";
import { PaymentService } from "../services/payments/payment.service";
import { sendSuccess } from "../utils/apiResponse";
import { asyncHandler } from "../utils/asyncHandler";
import { validate } from "../middleware/validation.middleware";
import { squareVerifySchema } from "../schemas/orders/order.schema";
import { paymentLinkRateLimiter } from "../middleware/rateLimit.middleware";

export const uploadRoutes = Router();
uploadRoutes.use(authenticate);
uploadRoutes.post("/", uploadImage.array("files", 8), uploadController.upload);
uploadRoutes.get("/", uploadController.retrieve);

export const paymentRoutes = Router();
paymentRoutes.get(
  "/config",
  asyncHandler(async (_req: Request, res: Response) => {
    sendSuccess(res, await PaymentService.publicConfig(), "Payment config fetched");
  }),
);
paymentRoutes.get("/pay/:token", paymentLinkRateLimiter, paymentLinkController.get);
paymentRoutes.post(
  "/pay/:token/verify",
  paymentLinkRateLimiter,
  validate(squareVerifySchema),
  paymentLinkController.verify,
);

/** Mounted with express.raw in app.ts so the Square signature can be verified. */
export const squareWebhookRoutes = Router();
squareWebhookRoutes.post("/", squareWebhookController.handle);
