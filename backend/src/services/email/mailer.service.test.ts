import { describe, expect, it } from "vitest";
import { enqueueEmail, sendWithRetry } from "./mailer.service";
import { billFromOrder, centsFromStored, emailItemsFromOrder, shouldEmailOrderStatus } from "./orderEmail.service";
import type { OrderDocument } from "../../models/Order";

describe("sendWithRetry", () => {
  it("succeeds after a transient failure", async () => {
    let calls = 0;
    await sendWithRetry(
      async () => {
        calls += 1;
        if (calls === 1) throw new Error("smtp timeout");
      },
      { attempts: 3, delayMs: 0 },
    );
    expect(calls).toBe(2);
  });

  it("throws after the last attempt", async () => {
    await expect(
      sendWithRetry(
        async () => {
          throw new Error("mailbox unavailable");
        },
        { attempts: 2, delayMs: 0 },
      ),
    ).rejects.toThrow("mailbox unavailable");
  });
});

describe("enqueueEmail", () => {
  it("does not reject the caller when sending fails", async () => {
    let ran = false;
    enqueueEmail(async () => {
      ran = true;
      throw new Error("smtp down");
    });
    expect(ran).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(ran).toBe(true);
  });
});

describe("status email policy", () => {
  it("emails fulfillment changes and skips the initial placed state", () => {
    expect(shouldEmailOrderStatus("pending")).toBe(false);
    expect(shouldEmailOrderStatus("confirmed")).toBe(true);
    expect(shouldEmailOrderStatus("shipped")).toBe(true);
    expect(shouldEmailOrderStatus("out_for_delivery")).toBe(true);
    expect(shouldEmailOrderStatus("delivered")).toBe(true);
    expect(shouldEmailOrderStatus("cancelled")).toBe(true);
  });
});

describe("order email bill mapping", () => {
  it("falls back to legacy dollar fields when cents are missing", () => {
    expect(centsFromStored(0, 12.5)).toBe(1250);
    expect(centsFromStored(undefined, 4)).toBe(400);
    expect(centsFromStored(199, 9.99)).toBe(199);
  });

  it("maps item prices and bill totals from mixed stored fields", () => {
    const order = {
      items: [
        {
          productName: "Rice",
          quantity: 2,
          unitPrice: 5.5,
          totalPrice: 11,
        },
      ],
      subtotal: 11,
      deliveryFeeCents: 0,
      shippingFee: 4.99,
      tax: 0.55,
      total: 16.54,
      paymentMethod: "interac",
      paymentStatus: "pending",
    } as unknown as OrderDocument;
    const items = emailItemsFromOrder(order);
    expect(items[0]?.unitPriceCents).toBe(550);
    expect(items[0]?.totalCents).toBe(1100);
    const bill = billFromOrder(order);
    expect(bill.subtotalCents).toBe(1100);
    expect(bill.deliveryFeeCents).toBe(499);
    expect(bill.taxCents).toBe(55);
    expect(bill.totalCents).toBe(1654);
    expect(bill.totalLabel).toBe("Total due");
  });
});
