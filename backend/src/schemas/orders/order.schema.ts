import { z } from "zod";
import {
  CANCELLATION_REASONS,
  DELIVERY_SPEEDS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
} from "../../config/constants";

export const createOrderSchema = z.object({
  addressId: z.string().min(1),
  paymentMethod: z.enum(PAYMENT_METHODS),
  deliverySpeed: z.enum(DELIVERY_SPEEDS).optional().default("standard"),
  couponCode: z.string().max(40).optional(),
  scratchRewardId: z.string().min(1).optional(),
  notes: z.string().max(500).optional(),
});

export const squareVerifySchema = z.object({
  sourceId: z.string().min(1),
  /** Optional SCA token from legacy verifyBuyer; modern tokenize embeds verification in sourceId. */
  verificationToken: z.string().min(1).optional(),
});

export const orderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  trackingNumber: z.string().trim().max(80).optional(),
  trackingUrl: z.union([z.string().trim().url().max(500), z.literal("")]).optional(),
});

export const orderQuerySchema = z.object({
  page: z.coerce.number().optional(),
  limit: z.coerce.number().optional(),
  status: z.string().optional(),
  search: z.string().optional(),
  refundRequest: z.enum(["requested", "approved", "rejected"]).optional(),
});

export const cancellationFeedbackSchema = z.object({
  reason: z.enum(CANCELLATION_REASONS),
  betterDealDetails: z.string().trim().max(500).optional(),
});

export const refundRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const adminRefundDecisionSchema = z.object({
  adminNote: z.string().trim().max(500).optional(),
});

export const markPaymentReceivedSchema = z.object({
  adminNote: z.string().trim().max(500).optional(),
  confirmOrder: z.boolean().optional().default(true),
});

export const sendOrderEmailSchema = z.object({
  email: z.string().trim().email(),
});

export const paymentLinkSchema = z.object({
  email: z.string().trim().email().optional(),
});

export const adminCreateOrderSchema = z.object({
  customerId: z.string().min(1),
  addressId: z.string().min(1).optional(),
  shippingAddress: z
    .object({
      fullName: z.string().min(2),
      phone: z.string().min(8),
      addressLine1: z.string().min(3),
      addressLine2: z.string().optional(),
      city: z.string().min(2),
      state: z.string().min(2),
      postalCode: z.string().min(3),
      country: z.string().min(2).default("Canada"),
      landmark: z.string().optional(),
    })
    .optional(),
  items: z
    .array(
      z.object({
        skuId: z.string().min(1).optional(),
        productId: z.string().min(1).optional(),
        quantity: z.coerce.number().int().min(1).max(999),
      }),
    )
    .min(1),
  paymentMethod: z.enum(["manual", "interac", "cod", "square"]),
  paymentStatus: z.enum(["pending", "paid"]).optional().default("pending"),
  deliverySpeed: z.enum(DELIVERY_SPEEDS).optional().default("standard"),
  notes: z.string().max(500).optional(),
  confirmOrder: z.boolean().optional().default(false),
  paymentEmail: z.string().trim().email().optional(),
}).superRefine((value, ctx) => {
  if (!value.addressId && !value.shippingAddress) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["addressId"],
      message: "Provide addressId or shippingAddress",
    });
  }
  if (value.paymentMethod === "square" && value.paymentStatus === "paid") {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["paymentStatus"],
      message: "Pay Using Card orders stay pending until the customer pays",
    });
  }
  for (const [index, item] of value.items.entries()) {
    if (!item.skuId && !item.productId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["items", index],
        message: "Each item needs skuId or productId",
      });
    }
  }
});
