import { beforeEach, describe, expect, it, vi } from "vitest";

const couponsFixture = [
  {
    couponCode: "FLAT5",
    discountType: "fixed" as const,
    discountValue: 500,
    minimumOrderValueCents: 0,
    maximumDiscountCents: undefined,
    startDate: new Date("2020-01-01"),
    endDate: new Date("2030-01-01"),
    usageLimit: undefined,
    usedCount: 0,
    perUserLimit: 5,
    isActive: true,
    _id: "c1",
  },
  {
    couponCode: "SAVE10",
    discountType: "percentage" as const,
    discountValue: 10,
    minimumOrderValueCents: 0,
    maximumDiscountCents: 2000,
    startDate: new Date("2020-01-01"),
    endDate: new Date("2030-01-01"),
    usageLimit: undefined,
    usedCount: 0,
    perUserLimit: 5,
    isActive: true,
    _id: "c2",
  },
  {
    couponCode: "BIG",
    discountType: "percentage" as const,
    discountValue: 20,
    minimumOrderValueCents: 5000,
    maximumDiscountCents: undefined,
    startDate: new Date("2020-01-01"),
    endDate: new Date("2030-01-01"),
    usageLimit: undefined,
    usedCount: 0,
    perUserLimit: 1,
    isActive: true,
    _id: "c3",
  },
];

vi.mock("../../models/Coupon", () => ({
  Coupon: {
    find: vi.fn(() => ({
      sort: vi.fn(async () => couponsFixture.filter((c) => c.couponCode !== "BIG")),
    })),
    findOne: vi.fn(async ({ couponCode }: { couponCode: string }) =>
      couponsFixture.find((c) => c.couponCode === couponCode) || null,
    ),
  },
}));

vi.mock("../../models/CouponRedemption", () => ({
  CouponRedemption: { countDocuments: vi.fn(async () => 0) },
}));

vi.mock("../../models/User", () => ({
  User: { findOne: vi.fn() },
}));

import { Coupon } from "../../models/Coupon";
import { couponService } from "./coupon.service";

describe("couponService.listEligible", () => {
  beforeEach(() => {
    vi.mocked(Coupon.find).mockImplementation(
      () =>
        ({
          sort: vi.fn(async () => couponsFixture.filter((c) => c.couponCode !== "BIG")),
        }) as never,
    );
    vi.mocked(Coupon.findOne).mockImplementation(
      (async ({ couponCode }: { couponCode: string }) =>
        couponsFixture.find((c) => c.couponCode === couponCode) || null) as never,
    );
  });

  it("marks coupons applicable and sorts by discount amount", async () => {
    const rows = await couponService.listEligible("user1", 10000);
    expect(rows[0].code).toBe("SAVE10");
    expect(rows[0].discountAmountCents).toBe(1000);
    expect(rows[0].isApplicable).toBe(true);
    expect(rows[1].code).toBe("FLAT5");
    expect(rows[1].discountAmountCents).toBe(500);
  });

  it("explains minimum order shortfall", async () => {
    vi.mocked(Coupon.find).mockImplementation(
      () =>
        ({
          sort: vi.fn(async () => couponsFixture.filter((c) => c.couponCode === "BIG")),
        }) as never,
    );
    const rows = await couponService.listEligible("user1", 2000);
    expect(rows[0].isApplicable).toBe(false);
    expect(rows[0].reason).toMatch(/Add \$30\.00 more/i);
  });

  it("prices a delivery-fee coupon against the delivery fee", async () => {
    vi.mocked(Coupon.find).mockImplementation(
      () =>
        ({
          sort: vi.fn(async () => [
            {
              couponCode: "SHIP10",
              discountType: "percentage" as const,
              discountValue: 10,
              minimumOrderValueCents: 0,
              startDate: new Date("2020-01-01"),
              endDate: new Date("2030-01-01"),
              usedCount: 0,
              perUserLimit: 5,
              isActive: true,
              _id: "c4",
              feeCategory: "delivery",
            },
          ]),
        }) as never,
    );
    vi.mocked(Coupon.findOne).mockImplementation(
      (async ({ couponCode }: { couponCode: string }) =>
        couponCode === "SHIP10"
          ? {
              couponCode: "SHIP10",
              discountType: "percentage",
              discountValue: 10,
              minimumOrderValueCents: 0,
              startDate: new Date("2020-01-01"),
              endDate: new Date("2030-01-01"),
              usedCount: 0,
              perUserLimit: 5,
              isActive: true,
              _id: "c4",
              feeCategory: "delivery",
            }
          : couponsFixture.find((c) => c.couponCode === couponCode) || null) as never,
    );
    const rows = await couponService.listEligible("user1", 389, { deliveryFeeCents: 999 });
    expect(rows[0].discountAmountCents).toBe(100);
    expect(rows[0].isApplicable).toBe(true);
    expect(rows[0].description).toMatch(/delivery fee/i);
  });

  it("does not cap a platform-fee coupon at merchandise MRP", async () => {
    const platformCoupon = {
      couponCode: "PLAT299",
      discountType: "fixed" as const,
      discountValue: 299,
      minimumOrderValueCents: 0,
      startDate: new Date("2020-01-01"),
      endDate: new Date("2030-01-01"),
      usedCount: 0,
      perUserLimit: 5,
      isActive: true,
      _id: "c5",
      feeCategory: "platform",
    };
    vi.mocked(Coupon.find).mockImplementation(
      () =>
        ({
          sort: vi.fn(async () => [platformCoupon]),
        }) as never,
    );
    vi.mocked(Coupon.findOne).mockImplementation(
      (async ({ couponCode }: { couponCode: string }) =>
        couponCode === "PLAT299" ? platformCoupon : null) as never,
    );
    const rows = await couponService.listEligible("user1", 159, { platformFeeCents: 299 });
    expect(rows[0].discountAmountCents).toBe(299);
    expect(rows[0].isApplicable).toBe(true);
    expect(rows[0].description).toMatch(/platform fee/i);
  });
});
