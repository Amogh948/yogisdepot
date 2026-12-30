import { OrderStatus } from "../../config/constants";
import { env } from "../../config/env";
import { Order, OrderDocument } from "../../models/Order";
import { getPlatformSettings } from "../../models/PlatformSettings";
import { User } from "../../models/User";
import { BadRequestError, NotFoundError } from "../../errors/AppError";
import { logger } from "../../utils/logger";
import { SquareProvider } from "../payments/square.provider";
import { estimatedDeliveryLabel } from "./deliveryEstimate";
import { enqueueEmail, sendEmail } from "./mailer.service";
import {
  buildOrderConfirmationEmail,
  buildOrderDetailsEmail,
  buildOrderStatusEmail,
  buildPaymentLinkEmail,
  buildStaffOrderNotifyEmail,
  type EmailBillInput,
} from "./orderEmail.templates";

/** Fulfillment updates worth an email. Placement itself is the confirmation message, not a status mail. */
const STATUS_EMAILS = new Set<OrderStatus>([
  "confirmed",
  "processing",
  "packed",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "returned",
  "refunded",
]);

export function shouldEmailOrderStatus(status: OrderStatus): boolean {
  return STATUS_EMAILS.has(status);
}

function orderPageUrl(orderId: string): string {
  const base = env.CLIENT_URL.replace(/\/$/, "");
  return `${base}/orders/${orderId}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Fire-and-forget. Payment success must not wait on SMTP. */
export function queueOrderConfirmationEmail(orderId: string): void {
  enqueueEmail(() => deliverOrderConfirmation(orderId));
}

/** Fire-and-forget. An admin status save must not wait on SMTP. */
export function queueOrderStatusEmail(
  orderId: string,
  status: OrderStatus,
  options?: { trackingUpdate?: boolean },
): void {
  if (!shouldEmailOrderStatus(status) && !options?.trackingUpdate) return;
  enqueueEmail(() => deliverOrderStatus(orderId, status));
}

async function customerRecipient(customerId: unknown): Promise<{ email: string; firstName?: string } | null> {
  const user = await User.findById(customerId).select("email firstName");
  const email = user?.email?.trim().toLowerCase();
  if (!email || !email.includes("@")) return null;
  return { email, firstName: user?.firstName };
}

async function cardOnFile(order: OrderDocument): Promise<{ last4?: string; brand?: string }> {
  if (order.paymentMethod !== "square") return {};
  const paymentId = order.transactionId || "";
  if (!paymentId || paymentId.startsWith("sq_") || paymentId.startsWith("mock_")) return {};
  try {
    const payment = await new SquareProvider().getPayment(paymentId);
    if (!payment?.last4) return {};
    return { last4: payment.last4, brand: payment.cardBrand };
  } catch (error) {
    logger.warn("Could not read card details for the order email", { message: errorMessage(error) });
    return {};
  }
}

async function deliveryLabelFor(order: OrderDocument): Promise<string> {
  try {
    const { deliveryLocationService } = await import("../delivery/deliveryLocation.service");
    const match = order.shippingAddress
      ? await deliveryLocationService.findMatchingLocation(order.shippingAddress)
      : null;
    const areaEnabled = match ? match.sameDayEnabled !== false : true;
    return estimatedDeliveryLabel({
      placedAt: order.createdAt || new Date(),
      postalCode: order.shippingAddress?.postalCode,
      config: {
        enabled: areaEnabled,
        cutoffTime: match?.sameDayCutoffTime || "16:00",
        timezone: "America/Edmonton",
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        postalPrefixes: [],
      },
    });
  } catch (error) {
    logger.warn("Could not compute estimated delivery for the order email", { message: errorMessage(error) });
    return "Within 5 days";
  }
}

/** Prefer stored cents; fall back to legacy dollar fields when cents are missing or zero. */
export function centsFromStored(cents?: number | null, dollars?: number | null): number {
  const fromCents = typeof cents === "number" && Number.isFinite(cents) ? Math.round(cents) : 0;
  const fromDollars =
    typeof dollars === "number" && Number.isFinite(dollars) ? Math.round(dollars * 100) : 0;
  if (fromCents !== 0) return fromCents;
  if (fromDollars !== 0) return fromDollars;
  return fromCents;
}

export function emailItemsFromOrder(order: Pick<OrderDocument, "items">) {
  return (order.items || []).map((item) => {
    const quantity = Math.max(1, Number(item.quantity) || 1);
    const unitPriceCents = centsFromStored(item.unitPriceCents ?? item.finalUnitPriceCents, item.unitPrice);
    const totalCents =
      centsFromStored(item.totalAmountCents, item.totalPrice) || unitPriceCents * quantity;
    return {
      name: item.productName,
      variant: item.variantName,
      quantity,
      unitPriceCents,
      totalCents,
      productId: item.productId ? String(item.productId) : undefined,
      parentProductId: item.parentProductId ? String(item.parentProductId) : undefined,
    };
  });
}

export function billFromOrder(order: OrderDocument): EmailBillInput {
  const couponDiscountCents = centsFromStored(
    order.couponDiscountCents || order.coupon?.amountCents,
    order.coupon?.amount,
  );
  const awaitingPayment = order.paymentMethod === "interac" && order.paymentStatus !== "paid";
  return {
    subtotalCents: centsFromStored(order.subtotalCents, order.subtotal),
    productDiscountCents: order.productDiscountCents || 0,
    couponDiscountCents,
    couponCode: order.coupon?.code,
    couponFeeCategory: order.couponFeeCategory || order.coupon?.feeCategory,
    scratchDiscountCents: order.scratchDiscountCents || 0,
    scratchRewardCode: order.scratchRewardCode,
    platformFeeCents: order.platformFeeCents || 0,
    handlingFeeCents: order.handlingFeeCents || 0,
    deliveryFeeCents: centsFromStored(order.deliveryFeeCents, order.shippingFee),
    deliverySpeed: order.deliverySpeed,
    taxCents: centsFromStored(order.taxCents, order.tax),
    taxJurisdiction: order.taxSnapshot?.jurisdiction,
    taxComponents: order.taxSnapshot?.components?.map((component) => ({
      type: component.type,
      taxAmountCents: component.taxAmountCents,
    })),
    totalCents: centsFromStored(order.totalCents, order.total),
    totalLabel: awaitingPayment ? "Total due" : "Total paid",
  };
}

async function deliverOrderConfirmation(orderId: string): Promise<void> {
  try {
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        confirmationEmailQueuedAt: { $exists: false },
        $or: [
          { paymentStatus: { $in: ["paid", "refunded"] } },
          { paymentMethod: "interac", paymentStatus: "pending" },
        ],
      },
      { $set: { confirmationEmailQueuedAt: new Date() } },
    );
    if (!order) return;

    const recipient = await customerRecipient(order.customerId);
    const [deliveryLabel, card, settings] = await Promise.all([
      deliveryLabelFor(order),
      cardOnFile(order),
      getPlatformSettings(),
    ]);

    const awaitingPayment = order.paymentMethod === "interac" && order.paymentStatus !== "paid";
    if (recipient) {
      const message = buildOrderConfirmationEmail({
        orderNumber: order.orderNumber,
        customerName: recipient.firstName,
        items: emailItemsFromOrder(order),
        bill: billFromOrder(order),
        address: order.shippingAddress,
        estimatedDelivery: deliveryLabel,
        paymentMethod: order.paymentMethod,
        cardLast4: card.last4,
        cardBrand: card.brand,
        orderUrl: orderPageUrl(String(order._id)),
        awaitingPayment,
        interacEmail: awaitingPayment ? settings.interacEmail : undefined,
        interacPhone: awaitingPayment ? settings.interacPhone : undefined,
        interacInstructions: awaitingPayment ? settings.interacInstructions : undefined,
      });
      const result = await sendEmail({ to: recipient.email, ...message });
      logger.info("Order confirmation email finished", {
        orderId,
        orderNumber: order.orderNumber,
        result,
      });
    } else {
      logger.warn("Order confirmation skipped; the account has no email", { orderId });
    }

    const notifyEmails = [
      ...new Set(
        (settings.orderNotifyEmails || [])
          .map((email) => email.trim().toLowerCase())
          .filter(Boolean),
      ),
    ].filter((email) => email !== recipient?.email);
    if (notifyEmails.length) {
      const staffMessage = buildStaffOrderNotifyEmail({
        orderNumber: order.orderNumber,
        customerName: recipient?.firstName,
        customerEmail: recipient?.email,
        totalCents: centsFromStored(order.totalCents, order.total),
        itemCount: order.items.reduce((sum, item) => sum + item.quantity, 0),
        orderUrl: `${env.CLIENT_URL.replace(/\/$/, "")}/admin/orders/${orderId}`,
      });
      for (const email of notifyEmails) {
        const staffResult = await sendEmail({ to: email, ...staffMessage });
        logger.info("Order staff notify email finished", {
          orderId,
          orderNumber: order.orderNumber,
          email,
          result: staffResult,
        });
      }
    }
  } catch (error) {
    logger.error("Order confirmation email failed", { orderId, message: errorMessage(error) });
  }
}

async function deliverOrderStatus(orderId: string, status: OrderStatus): Promise<void> {
  try {
    const order = await Order.findById(orderId);
    if (!order) return;
    const recipient = await customerRecipient(order.customerId);
    if (!recipient) {
      logger.warn("Order status email skipped; the account has no email", { orderId, status });
      return;
    }
    const message = buildOrderStatusEmail({
      orderNumber: order.orderNumber,
      status,
      customerName: recipient.firstName,
      orderUrl: orderPageUrl(String(order._id)),
      trackingNumber: order.trackingNumber,
      trackingUrl: order.trackingUrl,
    });
    const result = await sendEmail({ to: recipient.email, ...message });
    logger.info("Order status email finished", {
      orderId,
      orderNumber: order.orderNumber,
      status,
      result,
    });
  } catch (error) {
    logger.error("Order status email failed", { orderId, status, message: errorMessage(error) });
  }
}

function normalizeEmail(value: string): string {
  return String(value || "").trim().toLowerCase();
}

export async function sendOrderDetailsToEmail(orderId: string, email: string): Promise<{ to: string; result: "sent" | "skipped" }> {
  const to = normalizeEmail(email);
  if (!to.includes("@")) {
    throw new BadRequestError("Enter a valid email address");
  }
  const order = await Order.findById(orderId);
  if (!order) {
    throw new NotFoundError("Order not found");
  }
  const recipient = await customerRecipient(order.customerId);
  const message = buildOrderDetailsEmail({
    orderNumber: order.orderNumber,
    customerName: recipient?.firstName,
    items: emailItemsFromOrder(order),
    bill: billFromOrder(order),
    address: order.shippingAddress,
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
  });
  const result = await sendEmail({ to, ...message });
  logger.info("Admin order details email finished", {
    orderId,
    orderNumber: order.orderNumber,
    to,
    result,
  });
  return { to, result };
}

export async function sendPaymentLinkEmail(input: {
  orderId: string;
  token: string;
  email: string;
  expiresAt: Date;
}): Promise<{ to: string; result: "sent" | "skipped" }> {
  const to = normalizeEmail(input.email);
  const order = await Order.findById(input.orderId);
  if (!order) {
    throw new NotFoundError("Order not found");
  }
  const payUrl = `${env.CLIENT_URL.replace(/\/$/, "")}/pay/${encodeURIComponent(input.token)}`;
  const recipient = await customerRecipient(order.customerId);
  const message = buildPaymentLinkEmail({
    orderNumber: order.orderNumber,
    customerName: recipient?.firstName,
    items: emailItemsFromOrder(order),
    bill: { ...billFromOrder(order), totalLabel: "Total due" },
    payUrl,
    expiresAt: input.expiresAt,
    totalCents: centsFromStored(order.totalCents, order.total),
  });
  const result = await sendEmail({ to, ...message });
  logger.info("Payment link email finished", {
    orderId: input.orderId,
    orderNumber: order.orderNumber,
    to,
    result,
  });
  return { to, result };
}
