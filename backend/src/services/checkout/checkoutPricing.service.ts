import {
  DEFAULT_SUPERFAST_DELIVERY_FEE_CENTS,
  DELIVERY_SPEEDS,
  type CouponFeeCategory,
  type DeliverySpeed,
} from "../../config/constants";
import { BadRequestError } from "../../errors/AppError";
import { Cart } from "../../models/Cart";
import { getPlatformSettings } from "../../models/PlatformSettings";
import { Product } from "../../models/Product";
import { Sku } from "../../models/Sku";
import { TaxCategory, type Taxability } from "../../models/TaxCategory";
import { UserScratchReward } from "../../models/UserScratchReward";
import { addCents, applyBps, clampNonNegativeCents, dollarsToCents } from "../../utils/money";
import { couponService } from "../coupons/coupon.service";
import { deliveryLocationService } from "../delivery/deliveryLocation.service";
import { inventoryReservationService } from "../inventory/inventoryReservation.service";
import { canadianTaxService, TaxDestination } from "../tax/canadianTax.service";
import { skuOfferService } from "../catalog/skuOffer.service";
import { buildGroceryAwareTaxLines, resolveGroceryProductIds } from "./groceryTax.util";

export interface CheckoutLine {
  skuId: string;
  productId: string;
  vendorId: string;
  productName: string;
  variantName?: string;
  skuCode: string;
  productImage?: string;
  quantity: number;
  mrpCents: number;
  unitPriceCents: number;
  lineProductDiscountCents: number;
  lineTotalCents: number;
  taxCategoryId?: string;
  /** True when product is under Groceries (or a grocery subcategory). */
  isGrocery?: boolean;
  /** When true, inventory quantity is not enforced at quote/checkout. */
  unlimitedQuantity?: boolean;
  /** Set when this line was included by a parent product. */
  parentProductId?: string;
}

export interface CheckoutBreakdown {
  currency: "CAD";
  lines: CheckoutLine[];
  subtotalCents: number;
  productDiscountCents: number;
  scratchDiscountCents: number;
  couponDiscountCents: number;
  deliveryFeeCents: number;
  /** Threshold used for this quote (area when matched, else global fallback). */
  freeShippingThresholdCents: number;
  /** Base delivery after postal-code fee + free-shipping threshold (before superfast). */
  standardDeliveryFeeCents: number;
  /** Configured Superfast surcharge (always returned for UI). */
  superfastDeliveryFeeCents: number;
  /** Surcharge actually applied for the selected speed (0 for standard). */
  superfastSurchargeCents: number;
  deliverySpeed: DeliverySpeed;
  platformFeeCents: number;
  handlingFeeCents: number;
  smallCartFeeCents: number;
  taxCents: number;
  totalCents: number;
  taxSnapshot: Awaited<ReturnType<typeof canadianTaxService.calculate>> & {
    excludesGroceries?: boolean;
    groceryOnlyCart?: boolean;
    deliveryFeeTaxed?: boolean;
  };
  couponSnapshot?: {
    code: string;
    discountType: "percentage" | "fixed";
    discountValue: number;
    amountCents: number;
    feeCategory?: CouponFeeCategory;
  };
  /** Present when softCouponFailure is set and the coupon could not be applied. */
  couponError?: string;
  scratchRewardId?: string;
  scratchRewardCode?: string;
  /** Sum of original/MRP × qty (integer cents). */
  totalMrpCents: number;
  /** Alias of subtotalCents — sum of selling × qty. */
  sellingTotalCents: number;
  /** max(0, totalMrpCents - sellingTotalCents). */
  discountOnMrpCents: number;
  /** Product MRP discount + coupon + scratch (no double-count). */
  totalSavingsCents: number;
  /** Compat dollar fields */
  subtotal: number;
  discount: number;
  shippingFee: number;
  tax: number;
  total: number;
}

function computeScratchDiscountCents(
  reward: {
    discountType: "percentage" | "fixed";
    discountValue: number;
    maximumDiscountCents?: number;
    minimumOrderValueCents: number;
    status: string;
    expiresAt: Date;
  },
  subtotalAfterProductDiscount: number,
): number {
  if (reward.status !== "issued") {
    throw new BadRequestError("Scratch reward is not available");
  }
  if (reward.expiresAt.getTime() < Date.now()) {
    throw new BadRequestError("Scratch reward has expired");
  }
  if (subtotalAfterProductDiscount < reward.minimumOrderValueCents) {
    throw new BadRequestError("Order does not meet scratch reward minimum");
  }
  let amount =
    reward.discountType === "percentage"
      ? applyBps(subtotalAfterProductDiscount, reward.discountValue * 100)
      : reward.discountValue;
  if (reward.maximumDiscountCents != null) {
    amount = Math.min(amount, reward.maximumDiscountCents);
  }
  return clampNonNegativeCents(Math.min(amount, subtotalAfterProductDiscount));
}

async function buildCheckoutLines(
  items: Array<{ skuId?: string; productId?: string; quantity: number; parentProductId?: string }>,
  options?: { includeAdmin?: boolean },
): Promise<CheckoutLine[]> {
  const lines: CheckoutLine[] = [];
  for (const item of items) {
    let skuId = item.skuId ? String(item.skuId) : "";
    if (!skuId && item.productId) {
      const resolved = await skuOfferService.resolveSkuForProductId(String(item.productId));
      if (resolved) skuId = String(resolved._id);
    }

    if (skuId) {
      const offer = await skuOfferService.getOfferBySkuId(skuId, {
        includeAdmin: options?.includeAdmin,
      });
      const unlimited = offer.unlimitedQuantity !== false;
      if (!offer.available || (!unlimited && offer.availableQuantity < item.quantity)) {
        throw new BadRequestError(`${offer.name} does not have enough stock`);
      }
      const lineProductDiscountCents = offer.discountCents * item.quantity;
      const lineTotalCents = offer.sellingPriceCents * item.quantity;
      lines.push({
        skuId: offer.skuId,
        productId: offer.productId,
        vendorId: offer.vendorId,
        productName: offer.name,
        variantName: offer.variant,
        skuCode: offer.sku,
        productImage: offer.images[0],
        quantity: item.quantity,
        mrpCents: offer.mrpCents,
        unitPriceCents: offer.sellingPriceCents,
        lineProductDiscountCents,
        lineTotalCents,
        taxCategoryId: offer.taxCategoryId,
        unlimitedQuantity: unlimited,
        parentProductId: item.parentProductId ? String(item.parentProductId) : undefined,
      });
    } else if (item.productId) {
      const product = await Product.findById(item.productId);
      if (!product || product.isActive === false) {
        throw new BadRequestError("One or more products are no longer available");
      }
      const unlimited = product.unlimitedQuantity !== false;
      if (!unlimited && (product.stock ?? 0) < item.quantity) {
        throw new BadRequestError(`${product.name} does not have enough stock`);
      }
      const unitPriceCents = dollarsToCents(product.price ?? 0);
      const mrpCents = dollarsToCents(product.compareAtPrice ?? product.price ?? 0);
      lines.push({
        skuId: "",
        productId: String(product._id),
        vendorId: String(product.vendorId),
        productName: product.name,
        skuCode: product.sku || "",
        productImage:
          product.thumbnail ||
          (typeof product.images?.[0] === "string" ? (product.images[0] as unknown as string) : undefined),
        quantity: item.quantity,
        mrpCents,
        unitPriceCents,
        lineProductDiscountCents: Math.max(0, mrpCents - unitPriceCents) * item.quantity,
        lineTotalCents: unitPriceCents * item.quantity,
        unlimitedQuantity: unlimited,
        parentProductId: item.parentProductId ? String(item.parentProductId) : undefined,
      });
    } else {
      throw new BadRequestError("Item is missing skuId or productId");
    }
  }
  return lines;
}

export const checkoutPricingService = {
  /**
   * Quote checkout. Does NOT reserve or deduct inventory permanently.
   * Validates available quantity only.
   */
  async quote(input: {
    userId: string;
    couponCode?: string;
    /** When true, invalid coupons do not fail the quote — fees/tax still return. */
    softCouponFailure?: boolean;
    scratchRewardId?: string;
    shippingDestination?: TaxDestination;
    deliverySpeed?: DeliverySpeed;
    transactionDate?: Date;
  }): Promise<CheckoutBreakdown> {
    const cart = await Cart.findOne({ userId: input.userId });
    if (!cart || cart.items.length === 0) {
      throw new BadRequestError("Your cart is empty");
    }
    return this.quoteItems({
      userId: input.userId,
      items: cart.items.map((item) => ({
        skuId: item.skuId ? String(item.skuId) : undefined,
        productId: item.productId ? String(item.productId) : undefined,
        quantity: item.quantity,
        parentProductId: item.parentProductId ? String(item.parentProductId) : undefined,
      })),
      couponCode: input.couponCode,
      softCouponFailure: input.softCouponFailure,
      scratchRewardId: input.scratchRewardId,
      shippingDestination: input.shippingDestination,
      deliverySpeed: input.deliverySpeed,
      transactionDate: input.transactionDate,
    });
  },

  async quoteItems(input: {
    userId: string;
    items: Array<{ skuId?: string; productId?: string; quantity: number; parentProductId?: string }>;
    couponCode?: string;
    softCouponFailure?: boolean;
    scratchRewardId?: string;
    shippingDestination?: TaxDestination;
    deliverySpeed?: DeliverySpeed;
    transactionDate?: Date;
    includeAdminOffers?: boolean;
  }): Promise<CheckoutBreakdown> {
    if (!input.items.length) {
      throw new BadRequestError("Add at least one item");
    }
    const settings = await getPlatformSettings();
    const lines = await buildCheckoutLines(input.items, { includeAdmin: input.includeAdminOffers });

    // Kit pricing: when a parent opts out of adding child prices, zero the child charges
    // if the parent itself has a selling price. Children remain on the invoice for display.
    const parentIds = [
      ...new Set(lines.map((line) => line.parentProductId).filter(Boolean) as string[]),
    ];
    if (parentIds.length) {
      const parents = await Product.find({ _id: { $in: parentIds } }).select("addChildPricesToParent");
      const chargeChildren = new Map(
        parents.map((parent) => [String(parent._id), parent.addChildPricesToParent !== false]),
      );
      for (const line of lines) {
        if (!line.parentProductId) continue;
        if (chargeChildren.get(line.parentProductId) !== false) continue;
        const parentLine = lines.find((row) => row.productId === line.parentProductId && !row.parentProductId);
        if ((parentLine?.unitPriceCents || 0) <= 0) continue;
        line.unitPriceCents = 0;
        line.lineTotalCents = 0;
        line.lineProductDiscountCents = 0;
        line.mrpCents = 0;
      }
    }

    const subtotalCents = lines.reduce((s, l) => s + l.lineTotalCents, 0);
    const productDiscountCents = lines.reduce((s, l) => s + l.lineProductDiscountCents, 0);

    let couponDiscountCents = 0;
    let couponFeeCategory: CouponFeeCategory = "product";
    let couponSnapshot: CheckoutBreakdown["couponSnapshot"];
    let couponError: string | undefined;
    let pendingCouponCode: string | undefined;
    if (input.couponCode) {
      try {
        const coupon = await couponService.assertRedeemable(input.couponCode, input.userId, subtotalCents);
        couponFeeCategory = couponService.feeCategoryOf(coupon);
        pendingCouponCode = coupon.couponCode;
        if (couponFeeCategory === "product") {
          const applied = await couponService.applyCents(input.couponCode, input.userId, subtotalCents);
          couponDiscountCents = applied.amountCents;
          couponSnapshot = {
            code: applied.coupon.couponCode,
            discountType: applied.coupon.discountType,
            discountValue: applied.coupon.discountValue,
            amountCents: applied.amountCents,
            feeCategory: couponFeeCategory,
          };
        }
      } catch (error) {
        if (input.softCouponFailure && error instanceof BadRequestError) {
          couponError = error.message;
          couponFeeCategory = "product";
        } else {
          throw error;
        }
      }
    }

    const productCouponDiscountCents = couponFeeCategory === "product" ? couponDiscountCents : 0;

    let scratchDiscountCents = 0;
    let scratchRewardId: string | undefined;
    let scratchRewardCode: string | undefined;
    if (input.scratchRewardId) {
      const reward = await UserScratchReward.findOne({
        _id: input.scratchRewardId,
        userId: input.userId,
      });
      if (!reward) throw new BadRequestError("Scratch reward not found");
      scratchDiscountCents = computeScratchDiscountCents(
        reward,
        subtotalCents - productCouponDiscountCents,
      );
      scratchRewardId = String(reward._id);
      scratchRewardCode = reward.code;
    }

    const afterDiscounts = clampNonNegativeCents(
      subtotalCents - productCouponDiscountCents - scratchDiscountCents,
    );

    // Delivery fee + free-shipping threshold come from the matched postal area.
    // Global PlatformSettings values are only a pre-address / no-areas / legacy-missing fallback.
    let standardDeliveryFeeCents = settings.deliveryFeeCents ?? 0;
    let freeShippingThresholdCents = settings.freeShippingThresholdCents ?? 0;
    let locationSuperfastFeeCents: number | undefined;
    if (input.shippingDestination) {
      const match = await deliveryLocationService.findMatchingLocation(input.shippingDestination);
      if (match) {
        standardDeliveryFeeCents = Number(match.deliveryFeeCents ?? 0);
        if (typeof match.freeShippingThresholdCents === "number") {
          freeShippingThresholdCents = Number(match.freeShippingThresholdCents);
        }
        if (match.superfastDeliveryFeeCents != null) {
          locationSuperfastFeeCents = Number(match.superfastDeliveryFeeCents);
        }
      } else {
        const activeAreas = await deliveryLocationService.listActive();
        if (activeAreas.length) {
          // Destination provided but not in any delivery area — do not invent a global fee.
          standardDeliveryFeeCents = 0;
        }
      }
    }
    if (afterDiscounts >= freeShippingThresholdCents) {
      standardDeliveryFeeCents = 0;
    }
    const deliverySpeed: DeliverySpeed =
      input.deliverySpeed && (DELIVERY_SPEEDS as readonly string[]).includes(input.deliverySpeed)
        ? input.deliverySpeed
        : "standard";
    // Prefer the matched delivery area's Superfast surcharge; fall back to platform default.
    const superfastDeliveryFeeCents =
      locationSuperfastFeeCents ??
      settings.superfastDeliveryFeeCents ??
      DEFAULT_SUPERFAST_DELIVERY_FEE_CENTS;
    const superfastSurchargeCents = deliverySpeed === "superfast" ? superfastDeliveryFeeCents : 0;
    const deliveryFeeCents = addCents(standardDeliveryFeeCents, superfastSurchargeCents);
    const platformFeeCents = settings.platformFeeCents ?? 0;
    const handlingFeeCents = settings.handlingFeeCents ?? 0;
    let smallCartFeeCents = 0;
    if (afterDiscounts < (settings.smallCartThresholdCents ?? 0)) {
      smallCartFeeCents = settings.smallCartFeeCents ?? 0;
    }

    if (pendingCouponCode && couponFeeCategory !== "product") {
      const feeBaseCents =
        couponFeeCategory === "delivery"
          ? deliveryFeeCents
          : couponFeeCategory === "platform"
            ? platformFeeCents
            : couponFeeCategory === "handling"
              ? handlingFeeCents
              : smallCartFeeCents;
      try {
        if (feeBaseCents <= 0) {
          throw new BadRequestError("This coupon does not apply because the selected fee is currently zero");
        }
        const applied = await couponService.applyCents(pendingCouponCode, input.userId, subtotalCents, {
          baseCents: feeBaseCents,
          fees: {
            deliveryFeeCents,
            platformFeeCents,
            handlingFeeCents,
            smallCartFeeCents,
          },
        });
        couponDiscountCents = applied.amountCents;
        couponSnapshot = {
          code: applied.coupon.couponCode,
          discountType: applied.coupon.discountType,
          discountValue: applied.coupon.discountValue,
          amountCents: applied.amountCents,
          feeCategory: couponFeeCategory,
        };
      } catch (error) {
        if (input.softCouponFailure && error instanceof BadRequestError) {
          couponError = error.message;
          couponDiscountCents = 0;
          couponSnapshot = undefined;
          couponFeeCategory = "product";
        } else {
          throw error;
        }
      }
    }

    const feeCouponDiscountCents = couponFeeCategory === "product" ? 0 : couponDiscountCents;
    const feesCents = addCents(deliveryFeeCents, platformFeeCents, handlingFeeCents, smallCartFeeCents);
    const feesAfterCouponCents = clampNonNegativeCents(feesCents - feeCouponDiscountCents);
    const taxedPlatformFeeCents =
      couponFeeCategory === "platform"
        ? clampNonNegativeCents(platformFeeCents - couponDiscountCents)
        : platformFeeCents;
    const taxedDeliveryFeeCents =
      couponFeeCategory === "delivery"
        ? clampNonNegativeCents(deliveryFeeCents - couponDiscountCents)
        : deliveryFeeCents;

    // Grocery tax rules:
    // - Non-taxable groceries are excluded from the product tax base.
    // - Taxable groceries (admin Taxable flag → TAXABLE category) are included.
    // - Platform fee is always taxed.
    // - Delivery is taxed when the cart has taxable groceries and/or any non-grocery items.
    const groceryProductIds = await resolveGroceryProductIds(lines.map((line) => line.productId));
    for (const line of lines) {
      line.isGrocery = groceryProductIds.has(line.productId);
    }

    const taxCategoryIds = [
      ...new Set(lines.map((line) => line.taxCategoryId).filter((id): id is string => Boolean(id))),
    ];
    const taxCategories = taxCategoryIds.length
      ? await TaxCategory.find({ _id: { $in: taxCategoryIds } }).select("_id taxability").lean()
      : [];
    const taxabilityByCategoryId = new Map(
      taxCategories.map((category) => [String(category._id), category.taxability as Taxability]),
    );

    const discountPool = productCouponDiscountCents + scratchDiscountCents;
    const groceryTax = buildGroceryAwareTaxLines({
      lines: lines.map((line) => ({
        skuId: line.skuId,
        productId: line.productId,
        lineTotalCents: line.lineTotalCents,
        taxCategoryId: line.taxCategoryId,
        isGrocery: Boolean(line.isGrocery),
        taxability: line.taxCategoryId ? taxabilityByCategoryId.get(line.taxCategoryId) : null,
      })),
      subtotalCents,
      discountPoolCents: discountPool,
      platformFeeCents: taxedPlatformFeeCents,
      deliveryFeeCents: taxedDeliveryFeeCents,
    });

    const destination: TaxDestination = input.shippingDestination || {
      country: "Canada",
      state: "ON",
    };
    const calculatedTax = await canadianTaxService.calculate({
      shippingDestination: destination,
      transactionDate: input.transactionDate || new Date(),
      lineItems: groceryTax.taxLines,
    });
    const taxSnapshot = {
      ...calculatedTax,
      excludesNonTaxableItems:
        calculatedTax.excludesNonTaxableItems || groceryTax.excludedGroceryAmountCents > 0,
      excludedNonTaxableAmountCents:
        calculatedTax.excludedNonTaxableAmountCents + groceryTax.excludedGroceryAmountCents,
      excludesGroceries: groceryTax.excludedGroceryAmountCents > 0,
      groceryOnlyCart: groceryTax.groceryOnlyCart,
      hasTaxableGrocery: groceryTax.hasTaxableGrocery,
      deliveryFeeTaxed: groceryTax.deliveryFeeTaxed,
    };

    const totalCents = addCents(afterDiscounts, feesAfterCouponCents, calculatedTax.totalTaxCents);
    const totalMrpCents = lines.reduce((sum, line) => sum + line.mrpCents * line.quantity, 0);
    const discountOnMrpCents = clampNonNegativeCents(totalMrpCents - subtotalCents);
    const totalSavingsCents = clampNonNegativeCents(
      discountOnMrpCents + couponDiscountCents + scratchDiscountCents,
    );

    return {
      currency: "CAD",
      lines,
      subtotalCents,
      productDiscountCents,
      scratchDiscountCents,
      couponDiscountCents,
      deliveryFeeCents,
      freeShippingThresholdCents,
      standardDeliveryFeeCents,
      superfastDeliveryFeeCents,
      superfastSurchargeCents,
      deliverySpeed,
      platformFeeCents,
      handlingFeeCents,
      smallCartFeeCents,
      taxCents: calculatedTax.totalTaxCents,
      totalCents,
      totalMrpCents,
      sellingTotalCents: subtotalCents,
      discountOnMrpCents,
      totalSavingsCents,
      taxSnapshot,
      couponSnapshot,
      couponError,
      scratchRewardId,
      scratchRewardCode,
      subtotal: subtotalCents / 100,
      discount: (couponDiscountCents + scratchDiscountCents) / 100,
      shippingFee: addCents(deliveryFeeCents, smallCartFeeCents) / 100,
      tax: calculatedTax.totalTaxCents / 100,
      total: totalCents / 100,
    };
  },

  /** Soft availability check used by cart hydration (no reservation). */
  async assertAvailable(skuId: string, quantity: number) {
    if (!skuId) return;
    const available = await inventoryReservationService.availableQuantity(skuId);
    if (available < quantity) {
      const sku = await Sku.findById(skuId);
      throw new BadRequestError(`${sku?.skuCode || "Item"} does not have enough stock`);
    }
  },
};
