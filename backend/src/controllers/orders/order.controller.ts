import { Request, Response } from "express";
import { orderExportService } from "../../services/orders/orderExport.service";
import { orderService } from "../../services/orders/order.service";
import { sendOrderDetailsToEmail } from "../../services/email/orderEmail.service";
import { sendSuccess } from "../../utils/apiResponse";
import { asyncHandler } from "../../utils/asyncHandler";
import { assertVendorId } from "../vendor/vendor.controller";
import { BadRequestError } from "../../errors/AppError";

export const customerOrderController = {
  quote: asyncHandler(async (req: Request, res: Response) => {
    const speed = req.query.deliverySpeed;
    const deliverySpeed =
      speed === "standard" || speed === "superfast" ? speed : undefined;
    const quote = await orderService.quote(req.user!.id, req.query.coupon as string | undefined, {
      scratchRewardId: req.query.scratchRewardId as string | undefined,
      addressId: req.query.addressId as string | undefined,
      deliverySpeed,
    });
    sendSuccess(res, quote, "Order quote calculated");
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const result = await orderService.create(req.user!.id, req.body);
    sendSuccess(res, result, "Order placed successfully", 201);
  }),

  verifyPayment: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.confirmOnlinePayment(req.user!.id, req.params.id, req.body);
    sendSuccess(res, order, "Payment verified successfully");
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const result = await orderService.listForCustomer(req.user!.id, req.query);
    sendSuccess(res, result.data, "Orders fetched successfully", 200, result.pagination);
  }),

  get: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.getForCustomer(req.user!.id, req.params.id);
    sendSuccess(res, order, "Order fetched successfully");
  }),

  cancel: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.cancel(req.user!.id, req.params.id);
    sendSuccess(res, order, "Order cancelled successfully");
  }),

  requestRefund: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.requestRefund(req.user!.id, req.params.id, req.body);
    sendSuccess(res, order, "Refund request submitted");
  }),

  cancellationFeedback: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.submitCancellationFeedback(req.user!.id, req.params.id, req.body);
    sendSuccess(res, order, "Cancellation feedback saved");
  }),
};

export const vendorOrderController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const vendorId = assertVendorId(req);
    const result = await orderService.listForVendor(vendorId, req.query);
    sendSuccess(res, result.data, "Orders fetched successfully", 200, result.pagination);
  }),

  get: asyncHandler(async (req: Request, res: Response) => {
    const vendorId = assertVendorId(req);
    const order = await orderService.getById(req.params.id);
    const items = order.items.filter((item) => String(item.vendorId) === vendorId);
    sendSuccess(res, { ...order.toJSON(), items }, "Order fetched successfully");
  }),

  updateStatus: asyncHandler(async (req: Request, res: Response) => {
    const vendorId = assertVendorId(req);
    const order = await orderService.updateVendorFulfillment(req.params.id, vendorId, req.body.status);
    sendSuccess(res, order, "Fulfillment status updated");
  }),
};

export const adminOrderController = {
  exportDaily: asyncHandler(async (req: Request, res: Response) => {
    const date = typeof req.query.date === "string" ? req.query.date : undefined;
    const { date: reportDate, buffer } = await orderExportService.buildDailyWorkbook(date);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="orders-${reportDate}.xlsx"`);
    res.send(buffer);
  }),

  list: asyncHandler(async (req: Request, res: Response) => {
    const result = await orderService.listAll(req.query);
    sendSuccess(res, result.data, "Orders fetched successfully", 200, result.pagination);
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.adminCreate(req.body);
    sendSuccess(res, order, "Order created successfully", 201);
  }),

  get: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.getById(req.params.id);
    sendSuccess(res, order, "Order fetched successfully");
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const result = await orderService.adminDelete(req.params.id);
    sendSuccess(res, result, "Order deleted successfully");
  }),

  updateStatus: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.updateStatus(req.params.id, req.body);
    sendSuccess(res, order, "Order status updated");
  }),

  approveRefund: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.approveRefundRequest(req.params.id, req.body?.adminNote);
    sendSuccess(res, order, "Refund request approved");
  }),

  rejectRefund: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.rejectRefundRequest(req.params.id, req.body?.adminNote);
    sendSuccess(res, order, "Refund request rejected");
  }),

  syncSquarePayment: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.syncSquarePayment(req.params.id);
    sendSuccess(res, order, "Square payment synced");
  }),

  markPaymentReceived: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.markPaymentReceived(req.params.id, req.body);
    sendSuccess(res, order, "Payment marked as received");
  }),

  sendEmail: asyncHandler(async (req: Request, res: Response) => {
    const result = await sendOrderDetailsToEmail(req.params.id, req.body.email);
    if (result.result === "skipped") {
      throw new BadRequestError("Email is not configured on the server, so the message was not sent");
    }
    sendSuccess(res, result, "Order details sent");
  }),

  sendPaymentLink: asyncHandler(async (req: Request, res: Response) => {
    const result = await orderService.issuePaymentLink(req.params.id, req.body?.email);
    if (result.email.result === "skipped") {
      throw new BadRequestError("Email is not configured on the server, so the payment link was not sent");
    }
    sendSuccess(res, { sentTo: result.email.to, expiresAt: result.order.paymentLinkExpiresAt }, "Payment link sent");
  }),
};

export const paymentLinkController = {
  get: asyncHandler(async (req: Request, res: Response) => {
    const data = await orderService.getPaymentLink(req.params.token);
    sendSuccess(res, data, "Payment link loaded");
  }),

  verify: asyncHandler(async (req: Request, res: Response) => {
    const order = await orderService.confirmPaymentLink(req.params.token, req.body);
    sendSuccess(res, {
      orderNumber: order.orderNumber,
      paymentStatus: order.paymentStatus,
      orderStatus: order.orderStatus,
    }, "Payment verified successfully");
  }),
};
