import { Request, Response } from "express";
import { BadRequestError } from "../../errors/AppError";
import { Address } from "../../models/Address";
import { couponService } from "../../services/coupons/coupon.service";
import { checkoutPricingService } from "../../services/checkout/checkoutPricing.service";
import { sendSuccess } from "../../utils/apiResponse";
import { asyncHandler } from "../../utils/asyncHandler";

async function defaultShippingDestination(userId: string) {
  const address = await Address.findOne({ customerId: userId }).sort({ isDefault: -1, createdAt: -1 });
  if (!address) return undefined;
  return {
    country: address.country,
    state: address.state,
    postalCode: address.postalCode,
  };
}

export const couponController = {
  validate: asyncHandler(async (req: Request, res: Response) => {
    const quote = await checkoutPricingService.quote({
      userId: req.user!.id,
      couponCode: req.body.code,
      shippingDestination: await defaultShippingDestination(req.user!.id),
    });
    if (!quote.couponSnapshot) {
      throw new BadRequestError(quote.couponError || "Invalid coupon code");
    }
    sendSuccess(
      res,
      {
        code: quote.couponSnapshot.code,
        discountType: quote.couponSnapshot.discountType,
        discountValue: quote.couponSnapshot.discountValue,
        amount: quote.couponSnapshot.amountCents / 100,
        amountCents: quote.couponSnapshot.amountCents,
        feeCategory: quote.couponSnapshot.feeCategory,
      },
      "Coupon applied",
    );
  }),

  eligible: asyncHandler(async (req: Request, res: Response) => {
    const quote = await checkoutPricingService.quote({
      userId: req.user!.id,
      softCouponFailure: true,
      shippingDestination: await defaultShippingDestination(req.user!.id),
    });
    const offers = await couponService.listEligible(req.user!.id, quote.subtotalCents, {
      deliveryFeeCents: quote.deliveryFeeCents,
      platformFeeCents: quote.platformFeeCents,
      handlingFeeCents: quote.handlingFeeCents,
      smallCartFeeCents: quote.smallCartFeeCents,
    });
    sendSuccess(res, offers, "Eligible coupons fetched");
  }),
};

export const adminCouponController = {
  list: asyncHandler(async (req: Request, res: Response) => {
    const result = await couponService.list(req.query);
    sendSuccess(res, result.data, "Coupons fetched successfully", 200, result.pagination);
  }),

  create: asyncHandler(async (req: Request, res: Response) => {
    const coupon = await couponService.create(req.body);
    sendSuccess(res, coupon, "Coupon created successfully", 201);
  }),

  update: asyncHandler(async (req: Request, res: Response) => {
    const coupon = await couponService.update(req.params.id, req.body);
    sendSuccess(res, coupon, "Coupon updated successfully");
  }),

  remove: asyncHandler(async (req: Request, res: Response) => {
    const coupon = await couponService.remove(req.params.id);
    sendSuccess(res, coupon, "Coupon deactivated successfully");
  }),
};
