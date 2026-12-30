import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button } from "../../components/ui/Button";
import { EmptyState, Skeleton } from "../../components/ui/Feedback";
import { paymentsApi } from "../../services/api/payments.api";
import { ApiError } from "../../services/api/client";
import {
  attachSquareCheckoutMethods,
  centsToSquareAmount,
  toSquareCountryCode,
  type SquareCheckoutMethods,
} from "../../utils/square";
import { formatCadFromCents } from "../../utils/money";
import { postalCodeForSquare } from "../../utils/postalCode";
import { useToastStore } from "../../store/toast.store";

export function PayOrderPage() {
  const { token = "" } = useParams();
  const toast = useToastStore((s) => s.push);
  const query = useQuery({
    queryKey: ["payment-link", token],
    queryFn: () => paymentsApi.paymentLink(token),
    enabled: Boolean(token),
    retry: false,
  });
  const data = query.data?.data;
  const squareCheckoutRef = useRef<SquareCheckoutMethods | null>(null);
  const [cardReady, setCardReady] = useState(false);
  const [paying, setPaying] = useState(false);
  const [paid, setPaid] = useState(false);

  const alreadyPaid = paid || data?.paymentStatus === "paid";
  const canPay = Boolean(data && data.paymentStatus !== "paid" && data.square.enabled);

  useEffect(() => {
    if (!canPay || !data) {
      setCardReady(false);
      return;
    }
    let cancelled = false;
    const address = data.shippingAddress;
    void attachSquareCheckoutMethods({
      applicationId: data.square.applicationId,
      locationId: data.square.locationId,
      environment: data.square.environment,
      containerSelector: "#pay-link-card-container",
      postalCode: address ? postalCodeForSquare(address.postalCode, address.country) : undefined,
      amount: centsToSquareAmount(data.totalCents),
      currencyCode: data.currency || "CAD",
      countryCode: address ? toSquareCountryCode(address.country) : "CA",
      label: "Yogis Depot",
      wallets: false,
    })
      .then((checkout) => {
        if (cancelled) {
          void checkout.destroy();
          return;
        }
        squareCheckoutRef.current = checkout;
        setCardReady(checkout.cardReady);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        toast(error instanceof Error ? error.message : "Unable to load payment form", "error");
      });

    return () => {
      cancelled = true;
      const current = squareCheckoutRef.current;
      squareCheckoutRef.current = null;
      void current?.destroy();
    };
  }, [canPay, data, toast]);

  const pay = async () => {
    if (!data || !squareCheckoutRef.current || paying) return;
    setPaying(true);
    try {
      const address = data.shippingAddress;
      const [givenName, ...familyParts] = (address?.fullName || "").trim().split(/\s+/);
      const familyName = familyParts.join(" ") || givenName;
      const tokenized = await squareCheckoutRef.current.tokenizeCard({
        amount: centsToSquareAmount(data.totalCents),
        currencyCode: data.currency || "CAD",
        intent: "CHARGE",
        customerInitiated: true,
        sellerKeyedIn: false,
        billingContact: {
          givenName: givenName || "Customer",
          familyName: familyName || "Customer",
          phone: address?.phone,
          addressLines: [address?.addressLine1, address?.addressLine2].filter(Boolean) as string[],
          city: address?.city,
          state: address?.state,
          postalCode: address ? postalCodeForSquare(address.postalCode, address.country) : undefined,
          countryCode: address ? toSquareCountryCode(address.country) : "CA",
        },
      });
      const result = await paymentsApi.verifyPaymentLink(token, { sourceId: tokenized.sourceId });
      if (result.data.paymentStatus === "paid") {
        setPaid(true);
        toast("Payment successful");
      } else {
        toast("Payment is processing — we will confirm shortly");
        await query.refetch();
      }
    } catch (error) {
      toast(error instanceof ApiError || error instanceof Error ? error.message : "Payment failed", "error");
    } finally {
      setPaying(false);
    }
  };

  if (query.isLoading) return <Skeleton className="h-48" />;
  if (query.isError || !data) {
    return (
      <EmptyState
        title="Payment link unavailable"
        body={query.error instanceof ApiError ? query.error.message : "This payment link is invalid or has expired."}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-xl space-y-4">
      <section className="rounded-2xl bg-white p-4 shadow-soft">
        <h1 className="font-display text-2xl text-yd-forest">Pay for order {data.orderNumber}</h1>
        <p className="mt-1 text-sm text-yd-muted">
          Amount due {formatCadFromCents(data.totalCents)}
          {data.expiresAt ? ` · link expires ${new Date(data.expiresAt).toLocaleString("en-CA")}` : ""}
        </p>
      </section>
      <section className="space-y-2 rounded-2xl bg-white p-4 shadow-soft">
        <h2 className="font-display text-lg">Items</h2>
        {data.items.map((item, index) => (
          <div key={`${item.productName}-${index}`} className="flex justify-between gap-3 text-sm">
            <p>
              {item.productName}
              {item.variantName ? ` · ${item.variantName}` : ""} × {item.quantity}
            </p>
            <p>{formatCadFromCents(Math.round((item.totalPrice || 0) * 100))}</p>
          </div>
        ))}
        <p className="border-t border-yd-border pt-2 text-right font-semibold">
          Total {formatCadFromCents(data.totalCents)}
        </p>
      </section>
      {alreadyPaid ? (
        <section className="rounded-2xl bg-white p-4 shadow-soft">
          <p className="font-semibold text-yd-forest">Payment received. Thank you.</p>
        </section>
      ) : !data.square.enabled ? (
        <EmptyState title="Card payments unavailable" body="Please contact the store to complete payment." />
      ) : (
        <section className="space-y-3 rounded-2xl bg-white p-4 shadow-soft">
          <h2 className="font-display text-lg">Pay using card</h2>
          <div id="pay-link-card-container" className="min-h-[90px]" />
          <Button type="button" loading={paying} disabled={!cardReady} onClick={() => void pay()}>
            Pay {formatCadFromCents(data.totalCents)}
          </Button>
        </section>
      )}
    </div>
  );
}
