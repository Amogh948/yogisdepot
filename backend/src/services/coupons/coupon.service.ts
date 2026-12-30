import { CouponFeeCategory } from "../../config/constants";
import { BadRequestError, NotFoundError } from "../../errors/AppError";
import { Coupon, CouponDocument } from "../../models/Coupon";
import { CouponRedemption } from "../../models/CouponRedemption";
import { User } from "../../models/User";
import { applyBps, clampNonNegativeCents, dollarsToCents } from "../../utils/money";
import { buildPagination, parsePagination } from "../../utils/pagination";

export interface AppliedCoupon {
  coupon: CouponDocument;
  /** @deprecated dollar amount */
  amount: number;
  amountCents: number;
}

export type CouponWriteInput = Partial<CouponDocument> & {
  couponCode?: string;
  customerEmail?: string;
};

export type CouponFeeBases = {
  deliveryFeeCents?: number;
  platformFeeCents?: number;
  handlingFeeCents?: number;
  smallCartFeeCents?: number;
};

function feeCategoryLabel(category: CouponFeeCategory): string {
  if (category === "delivery") return "delivery fee";
  if (category === "platform") return "platform fee";
  if (category === "handling") return "handling fee";
  if (category === "small_cart") return "small cart fee";
  return "product cost";
}

function feeBaseCents(category: CouponFeeCategory, fees?: CouponFeeBases): number | undefined {
  if (category === "product") return undefined;
  if (category === "delivery") return Math.max(0, Number(fees?.deliveryFeeCents ?? 0));
  if (category === "platform") return Math.max(0, Number(fees?.platformFeeCents ?? 0));
  if (category === "handling") return Math.max(0, Number(fees?.handlingFeeCents ?? 0));
  return Math.max(0, Number(fees?.smallCartFeeCents ?? 0));
}

function minOrderCents(coupon: CouponDocument): number {
  if (typeof coupon.minimumOrderValueCents === "number" && coupon.minimumOrderValueCents > 0) {
    return coupon.minimumOrderValueCents;
  }
  if (typeof coupon.minimumOrderValue === "number") {
    return dollarsToCents(coupon.minimumOrderValue);
  }
  return 0;
}

function maxDiscountCents(coupon: CouponDocument): number | undefined {
  if (typeof coupon.maximumDiscountCents === "number") return coupon.maximumDiscountCents;
  if (typeof coupon.maximumDiscount === "number") return dollarsToCents(coupon.maximumDiscount);
  return undefined;
}

function feeCategoryOf(coupon: CouponDocument): CouponFeeCategory {
  return coupon.feeCategory || "product";
}

function computeDiscountCents(coupon: CouponDocument, baseCents: number): number {
  let amountCents: number;
  if (coupon.discountType === "percentage") {
    amountCents = applyBps(baseCents, coupon.discountValue * 100);
  } else {
    // Prefer treating fixed discountValue as cents when >= 100 or when maxDiscountCents is set;
    // migration converts legacy dollar fixed values to cents.
    amountCents = coupon.discountValue;
    if (coupon.discountValue > 0 && coupon.discountValue < 100 && !coupon.maximumDiscountCents && coupon.minimumOrderValue) {
      amountCents = dollarsToCents(coupon.discountValue);
    }
  }
  const maxCents = maxDiscountCents(coupon);
  if (maxCents !== undefined) {
    amountCents = Math.min(amountCents, maxCents);
  }
  return clampNonNegativeCents(Math.min(amountCents, Math.max(0, baseCents)));
}

async function resolveAssignment(customerEmail?: string) {
  const email = String(customerEmail || "").trim().toLowerCase();
  if (!email) {
    return { assignedCustomerId: undefined, assignedCustomerEmail: undefined };
  }
  const customer = await User.findOne({ email, role: "customer" });
  if (!customer) {
    throw new BadRequestError("No customer account found for that email. Create the customer first.");
  }
  return { assignedCustomerId: customer._id, assignedCustomerEmail: customer.email };
}

function withMoneyFields(input: CouponWriteInput) {
  const payload: CouponWriteInput = { ...input };
  if (payload.couponCode) payload.couponCode = payload.couponCode.toUpperCase();
  if (payload.minimumOrderValue != null && payload.minimumOrderValueCents == null) {
    payload.minimumOrderValueCents = dollarsToCents(payload.minimumOrderValue);
  }
  if (payload.maximumDiscount != null && payload.maximumDiscountCents == null) {
    payload.maximumDiscountCents = dollarsToCents(payload.maximumDiscount);
  }
  return payload;
}

export const couponService = {
  async create(input: CouponWriteInput & { couponCode: string }) {
    const { customerEmail, ...rest } = input;
    const payload = withMoneyFields(rest);
    const assignment = customerEmail !== undefined ? await resolveAssignment(customerEmail) : {};
    return Coupon.create({
      ...payload,
      ...assignment,
      feeCategory: payload.feeCategory || "product",
    });
  },

  async update(id: string, input: CouponWriteInput) {
    const { customerEmail, ...rest } = input;
    const payload = withMoneyFields(rest);
    const email = customerEmail !== undefined ? String(customerEmail || "").trim() : undefined;
    const assignment = email !== undefined ? await resolveAssignment(email) : {};
    const update =
      email === ""
        ? { $set: payload, $unset: { assignedCustomerId: 1, assignedCustomerEmail: 1 } }
        : { ...payload, ...assignment };
    const coupon = await Coupon.findByIdAndUpdate(id, update, { new: true });
    if (!coupon) {
      throw new NotFoundError("Coupon not found");
    }
    return coupon;
  },

  async list(query: { page?: number; limit?: number }) {
    const { page, limit, skip } = parsePagination(query);
    const [data, total] = await Promise.all([
      Coupon.find().sort({ createdAt: -1 }).skip(skip).limit(limit),
      Coupon.countDocuments(),
    ]);
    return { data, pagination: buildPagination(page, limit, total) };
  },

  async remove(id: string) {
    const coupon = await Coupon.findByIdAndUpdate(id, { isActive: false }, { new: true });
    if (!coupon) {
      throw new NotFoundError("Coupon not found");
    }
    return coupon;
  },

  async assertRedeemable(code: string, userId: string, subtotalCents: number) {
    const coupon = await Coupon.findOne({ couponCode: code.toUpperCase() });
    if (!coupon || !coupon.isActive) {
      throw new BadRequestError("Invalid coupon code");
    }
    if (coupon.assignedCustomerId && String(coupon.assignedCustomerId) !== String(userId)) {
      throw new BadRequestError("This coupon is not valid for your account");
    }
    const now = new Date();
    if (now < coupon.startDate || now > coupon.endDate) {
      throw new BadRequestError("This coupon is not currently valid");
    }
    if (coupon.usageLimit && coupon.usedCount >= coupon.usageLimit) {
      throw new BadRequestError("This coupon has reached its usage limit");
    }
    const minCents = minOrderCents(coupon);
    if (subtotalCents < minCents) {
      throw new BadRequestError(`Minimum order value is CAD $${(minCents / 100).toFixed(2)}`);
    }
    const userUses = await CouponRedemption.countDocuments({ couponId: coupon._id, userId });
    if (userUses >= coupon.perUserLimit) {
      throw new BadRequestError("You have already used this coupon");
    }
    return coupon;
  },

  discountBaseCents(
    coupon: CouponDocument,
    subtotalCents: number,
    options?: { baseCents?: number; fees?: CouponFeeBases },
  ): number {
    if (typeof options?.baseCents === "number") {
      return Math.max(0, options.baseCents);
    }
    const category = feeCategoryOf(coupon);
    if (category === "product") {
      return Math.max(0, subtotalCents);
    }
    const feeBase = feeBaseCents(category, options?.fees) ?? 0;
    if (feeBase <= 0) {
      throw new BadRequestError("This coupon does not apply because the selected fee is currently zero");
    }
    return feeBase;
  },

  async applyCents(
    code: string,
    userId: string,
    subtotalCents: number,
    options?: { baseCents?: number; fees?: CouponFeeBases },
  ): Promise<AppliedCoupon> {
    const coupon = await this.assertRedeemable(code, userId, subtotalCents);
    const baseCents = this.discountBaseCents(coupon, subtotalCents, options);
    const amountCents = computeDiscountCents(coupon, baseCents);
    return { coupon, amountCents, amount: amountCents / 100 };
  },

  /** @deprecated Use applyCents */
  async apply(code: string, userId: string, subtotal: number): Promise<AppliedCoupon> {
    return this.applyCents(code, userId, dollarsToCents(subtotal));
  },

  feeCategoryOf,
  feeCategoryLabel,
  feeBaseCents,

  /**
   * List active coupons for the current cart subtotal (selling cents).
   * Fee-category coupons use the matching fee as the discount base.
   * Uses the same applyCents rules as checkout; does not mutate usage.
   */
  async listEligible(userId: string, subtotalCents: number, fees?: CouponFeeBases) {
    const now = new Date();
    const coupons = await Coupon.find({
      isActive: true,
      startDate: { $lte: now },
      endDate: { $gte: now },
      $or: [
        { assignedCustomerId: { $exists: false } },
        { assignedCustomerId: null },
        { assignedCustomerId: userId },
      ],
    }).sort({ couponCode: 1 });

    const rows = await Promise.all(
      coupons.map(async (coupon) => {
        const category = feeCategoryOf(coupon);
        const categoryLabel = feeCategoryLabel(category);
        const base = {
          code: coupon.couponCode,
          description:
            coupon.discountType === "percentage"
              ? `${coupon.discountValue}% off ${categoryLabel}`
              : `$${(coupon.discountValue / 100).toFixed(2)} off ${categoryLabel}`,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          minOrderValueCents: minOrderCents(coupon),
          maxDiscountAmountCents: maxDiscountCents(coupon) ?? null,
          feeCategory: category,
        };
        try {
          const applied = await this.applyCents(coupon.couponCode, userId, subtotalCents, {
            fees,
          });
          return {
            ...base,
            discountAmountCents: applied.amountCents,
            isApplicable: true,
            reason: null as string | null,
          };
        } catch (error) {
          const message = error instanceof Error ? error.message : "Coupon not applicable";
          const minCents = minOrderCents(coupon);
          let reason = message;
          if (subtotalCents < minCents) {
            const need = ((minCents - subtotalCents) / 100).toFixed(2);
            reason = `Add $${need} more to use this coupon.`;
          }
          return {
            ...base,
            discountAmountCents: 0,
            isApplicable: false,
            reason,
          };
        }
      }),
    );

    return rows.sort((a, b) => {
      if (a.isApplicable !== b.isApplicable) return a.isApplicable ? -1 : 1;
      if (b.discountAmountCents !== a.discountAmountCents) {
        return b.discountAmountCents - a.discountAmountCents;
      }
      return a.code.localeCompare(b.code);
    });
  },
};
